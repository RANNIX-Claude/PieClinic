-- 431 · Matriz por sucursal: corregir y eliminar cada registro desde su ficha (pedido del dueño, 2026-12-14).
--  1) inv_matriz_productos ahora trae, por captura, su id, el conteo y el estado del conteo (para editar o eliminar ESE registro).
--  2) inv_captura_eliminar: Administración elimina una captura del inventario inicial (aunque la zona ya esté cerrada) mientras el
--     conteo no se haya aplicado; borra también el precio propuesto pendiente de esa sucursal y deja copia completa en la bitácora.
--     Editar precio y piezas usa invm_captura_corregir (370); los datos del producto (código, nombre…) el editor del catálogo.

create or replace function piefirme.inv_matriz_productos(p_todo boolean default false) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'nombre') from (
    select jsonb_build_object(
      'id', p.id, 'folio', p.folio, 'sku', p.sku, 'codigo', p.codigo_barras, 'codigo_estado', p.codigo_estado, 'marca', p.marca, 'modelo', p.modelo,
      'nombre', p.nombre, 'nombre_original', p.nombre_original, 'nombre_normalizado', p.nombre_normalizado, 'categoria', p.categoria,
      'tipo_producto', (select t.nombre from piefirme.tipos_producto t where t.id = p.tipo_producto_id), 'talla', p.talla, 'color', p.color,
      'estado', p.estado, 'precio_catalogo', piefirme_app.producto_precio_catalogo(p.id), 'precio_pendiente', piefirme_app.producto_precio_pendiente(p.id),
      'imagen_catalogo', p.imagen_path is not null or exists (select 1 from piefirme.producto_imagenes i where i.producto_id = p.id),
      'creado_en', coalesce(pc.creado_en, p.provisional_en, p.created_at), 'creado_por', coalesce(pc.persona, pf0.nombre),
      'sede_origen_id', pc.sede_id, 'sede_origen', pc.sede,
      'sedes', coalesce((select jsonb_agg(jsonb_build_object('sede_id', k.sede_id, 'precio', k.precio_observado, 'piezas', k.cantidad,
                  'existencia', (select i.existencia from piefirme.inventario_sede i where i.producto_id = p.id and i.sede_id = k.sede_id),
                  'capturo', pf.nombre, 'fecha', k.actualizado_en, 'foto', k.foto_path, 'foto_atras', k.foto_atras_path,
                  'inconsistencias', k.inconsistencias,
                  'captura_id', k.id, 'conteo_id', k.conteo_id, 'conteo_estado', c.estado) order by k.sede_id)
                  from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
                  left join piefirme.perfiles pf on pf.id = coalesce(k.actualizado_por, k.creado_por)
                 where k.producto_id = p.id and c.tipo = 'inicial' and c.estado <> 'cancelado'), '[]'::jsonb),
      'existencias', coalesce((select jsonb_agg(jsonb_build_object('sede_id', i.sede_id, 'existencia', i.existencia)) from piefirme.inventario_sede i where i.producto_id = p.id and i.existencia <> 0), '[]'::jsonb)
    ) as x
      from piefirme.productos p
      left join piefirme.perfiles pf0 on pf0.id = p.provisional_por
      left join lateral (select k.sede_id, s.nombre as sede, k.creado_en, pf.nombre as persona
                           from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id join piefirme.sedes s on s.id = k.sede_id
                           left join piefirme.perfiles pf on pf.id = k.creado_por
                          where k.producto_id = p.id and c.tipo = 'inicial' and c.estado <> 'cancelado' order by k.creado_en limit 1) pc on true
     where p.organizacion_id = v_org and p.estado <> 'pausado'
       and (p_todo or exists (select 1 from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
                               where k.producto_id = p.id and c.tipo = 'inicial' and c.estado <> 'cancelado'))
  ) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.inv_matriz_productos(boolean) from public, anon;
grant execute on function piefirme.inv_matriz_productos(boolean) to authenticated;

create or replace function piefirme.inv_captura_eliminar(p_captura uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); k piefirme.conteo_capturas%rowtype; c piefirme.conteos_fisicos%rowtype; v_prop int; v_quedan int;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then
    raise exception 'solo Administración elimina registros del inventario' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'escribe el motivo de la eliminación' using errcode = '22023'; end if;
  select * into k from piefirme.conteo_capturas where id = p_captura and organizacion_id = v_org for update;
  if not found then raise exception 'el registro ya no existe' using errcode = 'PF404'; end if;
  select * into c from piefirme.conteos_fisicos where id = k.conteo_id;
  if c.estado not in ('borrador', 'capturado') then
    raise exception 'el inventario de esta sucursal ya se aplicó (%): corrígelo con un ajuste de inventario', c.estado using errcode = 'PF409';
  end if;
  delete from piefirme.inv_precios_observados
   where conteo_id = k.conteo_id and producto_id = k.producto_id and sede_id = k.sede_id and estado = 'pendiente';
  get diagnostics v_prop = row_count;
  delete from piefirme.conteo_capturas where id = k.id;
  select count(*) into v_quedan from piefirme.conteo_capturas where producto_id = k.producto_id;
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), k.sede_id, 'eliminar', 'conteo_capturas', k.id::text,
          jsonb_build_object('motivo', btrim(p_motivo), 'captura', to_jsonb(k), 'precios_propuestos_borrados', v_prop, 'origen', 'matriz por sucursal'));
  return jsonb_build_object('ok', true, 'precios_propuestos', v_prop, 'capturas_restantes_del_producto', v_quedan);
end $$;
revoke all on function piefirme.inv_captura_eliminar(uuid, text) from public, anon;
grant execute on function piefirme.inv_captura_eliminar(uuid, text) to authenticated;
notify pgrst, 'reload schema';
