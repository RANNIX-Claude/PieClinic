-- 473 · Diferencia de capturas: revisión en hoja (pedido del dueño 2026-12-17, sobre la 472).
--  Tres columnas por captura: la FOTO, los DATOS DE HOY y los DATOS CORREGIDOS (cuadros y listas) con Guardar, que deja el registro «palomeado».
--  · invm_diferencias_captura(): capturas de conteos iniciales abiertos que no cuadran con su foto (inconsistencias no vacías), con los datos del
--    producto que se revisan: precio, talla, color, medidas, modelo, fabricante (marca), proveedor, línea (categoría) y tipo. Administración o supervisión.
--  · invm_captura_revisar(captura, cambios): SOLO Administración. Claves admitidas (solo las presentes se cambian):
--      nombre, modelo, talla, color, ancho, alto  → producto (vía invm_captura_corregir, la de la 370)
--      marca, categoria, tipo_producto_id         → producto
--      proveedor_id                               → liga proveedor-producto (no borra las que ya hay)
--      precio                                     → invm_captura_precio_corregir (472): catálogo + hoja de todas las sucursales
--    y al final deja la captura SIN diferencias (palomeada). Lo que tenía queda en la bitácora.

create or replace function piefirme.invm_diferencias_captura() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_hoy date;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  return coalesce((select jsonb_agg(x order by (x->>'hora') desc) from (
    select jsonb_build_object('id', k.id, 'producto_id', k.producto_id, 'sede_id', k.sede_id, 'sede', s.nombre, 'persona', coalesce(pf.nombre, '—'),
        'producto', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras, 'nuevo', pr.estado = 'provisional',
        'cantidad', k.cantidad, 'precio_observado', k.precio_observado, 'foto_path', k.foto_path, 'foto_atras_path', pr.provisional_foto_atras_path,
        'hora', k.actualizado_en, 'inconsistencias', k.inconsistencias, 'con_inconsistencia', k.con_inconsistencia,
        'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color, 'medida_ancho', pr.medida_ancho, 'medida_alto', pr.medida_alto,
        'marca', pr.marca, 'categoria', pr.categoria, 'tipo_producto_id', pr.tipo_producto_id,
        'tipo', (select t.nombre from piefirme.tipos_producto t where t.id = pr.tipo_producto_id),
        'proveedor_id', (select pp.proveedor_id from piefirme.proveedor_productos pp where pp.producto_id = pr.id order by pp.created_at desc limit 1),
        'proveedor', (select string_agg(v.nombre, ', ' order by v.nombre) from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = pr.id),
        'precio_catalogo', (select p2.precio from piefirme.precios p2 where p2.producto_id = pr.id and p2.item_tipo = 'producto' and p2.sede_id is null
                             and p2.vigente_desde <= v_hoy and (p2.vigente_hasta is null or p2.vigente_hasta >= v_hoy) order by p2.vigente_desde desc limit 1)) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      join piefirme.conteos_fisicos c on c.id = k.conteo_id
      left join piefirme.perfiles pf on pf.id = k.actualizado_por
     where k.organizacion_id = v_org and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado') and k.con_inconsistencia
     order by k.actualizado_en desc limit 3000) t), '[]'::jsonb);
end $$;

create or replace function piefirme.invm_captura_revisar(p_captura uuid, p_cambios jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); k piefirme.conteo_capturas%rowtype; v_desc jsonb; v_prov uuid; v_tipo uuid; v_precio numeric; r jsonb := '{}'::jsonb;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración corrige la captura' using errcode = '42501'; end if;
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' then raise exception 'cambios inválidos' using errcode = '22023'; end if;
  select * into k from piefirme.conteo_capturas where id = p_captura and organizacion_id = v_org;
  if not found then raise exception 'captura inexistente' using errcode = 'PF404'; end if;
  if not exists (select 1 from piefirme.conteos_fisicos c where c.id = k.conteo_id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado')) then
    raise exception 'el conteo de esa captura ya está cerrado' using errcode = 'PF409';
  end if;

  -- 1) descriptivos que ya sabe corregir la 370
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_desc from jsonb_each(p_cambios) where key in ('nombre', 'modelo', 'talla', 'color', 'ancho', 'alto');
  if v_desc <> '{}'::jsonb then perform piefirme.invm_captura_corregir(p_captura, v_desc); end if;

  -- 2) fabricante, línea y tipo
  if p_cambios ? 'tipo_producto_id' and nullif(p_cambios->>'tipo_producto_id', '') is not null then
    v_tipo := (p_cambios->>'tipo_producto_id')::uuid;
    if not exists (select 1 from piefirme.tipos_producto where id = v_tipo and organizacion_id = v_org) then raise exception 'tipo de producto inexistente' using errcode = 'PF404'; end if;
  end if;
  if p_cambios ?| array['marca', 'categoria', 'tipo_producto_id'] then
    update piefirme.productos set
      marca     = case when p_cambios ? 'marca'     then nullif(btrim(coalesce(p_cambios->>'marca', '')), '')     else marca end,
      categoria = case when p_cambios ? 'categoria' then nullif(btrim(coalesce(p_cambios->>'categoria', '')), '') else categoria end,
      tipo_producto_id = case when p_cambios ? 'tipo_producto_id' then v_tipo else tipo_producto_id end
     where id = k.producto_id and organizacion_id = v_org;
  end if;

  -- 3) proveedor
  if nullif(p_cambios->>'proveedor_id', '') is not null then
    v_prov := (p_cambios->>'proveedor_id')::uuid;
    if not exists (select 1 from piefirme.proveedores where id = v_prov and organizacion_id = v_org) then raise exception 'proveedor inexistente' using errcode = 'PF404'; end if;
    insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values (v_org, v_prov, k.producto_id) on conflict (proveedor_id, producto_id) do nothing;
  end if;

  -- 4) precio: catálogo + hoja de todas las sucursales (472)
  if nullif(p_cambios->>'precio', '') is not null then
    v_precio := (p_cambios->>'precio')::numeric;
    r := piefirme.invm_captura_precio_corregir(p_captura, v_precio);
  end if;

  -- 5) palomeada: la captura queda sin diferencias
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'captura_revisada', p_captura::text,
          jsonb_build_object('producto', k.producto_id, 'cambios', p_cambios, 'diferencias_que_tenia', (select inconsistencias from piefirme.conteo_capturas where id = p_captura)));
  update piefirme.conteo_capturas set inconsistencias = '[]'::jsonb where id = p_captura;
  return jsonb_build_object('ok', true, 'precio', r);
end $$;

revoke all on function piefirme.invm_diferencias_captura(), piefirme.invm_captura_revisar(uuid, jsonb) from public, anon;
grant execute on function piefirme.invm_diferencias_captura(), piefirme.invm_captura_revisar(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
