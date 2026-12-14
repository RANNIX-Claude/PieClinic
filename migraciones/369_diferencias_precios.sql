-- 369 · Diferencias de precios entre sucursales (inventario inicial).
--  · Cada sucursal conserva SU precio capturado (conteo_capturas.precio_observado = su «hoja»); nada se aplica al catálogo hasta que Administración decide.
--  · inv_precios_en_conflicto(): productos con 2 o más precios distintos capturados en conteos iniciales abiertos.
--  · invm_precios_diferencias(): para el grid de Administración: producto, foto, precio por sucursal, precio del catálogo y proveedor (nuevos: combo).
--  · invm_precio_decidir(producto, precio, proveedor?): el administrador elige el precio correcto → catálogo (versión nueva, histórico) y las hojas
--    de todas las sucursales quedan con ese precio; si el producto es nuevo se liga al proveedor elegido.
--  · inventario_inicial_aplicar ya no resuelve conflictos solo: una sucursal con productos en conflicto queda «bloqueada» hasta decidir.

create or replace function piefirme.inv_precios_en_conflicto(p_org uuid) returns setof uuid
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select k.producto_id
    from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
   where k.organizacion_id = p_org and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado') and k.precio_observado is not null
   group by k.producto_id having count(distinct k.precio_observado) > 1
$$;
revoke all on function piefirme.inv_precios_en_conflicto(uuid) from public, anon;

create or replace function piefirme.invm_precios_diferencias() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_hoy date;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  return coalesce((select jsonb_agg(x order by (x->>'nuevo') desc, x->>'producto') from (
    select jsonb_build_object('producto_id', p.id, 'producto', p.nombre, 'sku', p.sku, 'codigo', p.codigo_barras, 'nuevo', p.estado = 'provisional',
      'conflicto', p.id in (select piefirme.inv_precios_en_conflicto(v_org)),
      'foto_path', (select k.foto_path from piefirme.conteo_capturas k where k.producto_id = p.id and k.foto_path is not null order by k.actualizado_en desc limit 1),
      'precio_catalogo', (select pr.precio from piefirme.precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id is null
                           and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1),
      'proveedor_id', (select pp.proveedor_id from piefirme.proveedor_productos pp where pp.producto_id = p.id order by pp.created_at limit 1),
      'sedes', (select jsonb_agg(jsonb_build_object('sede_id', k.sede_id, 'sede', s.nombre, 'precio', k.precio_observado, 'piezas', k.cantidad, 'persona', pf.nombre, 'hora', k.actualizado_en) order by s.nombre)
                  from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id join piefirme.sedes s on s.id = k.sede_id
                  left join piefirme.perfiles pf on pf.id = k.actualizado_por
                 where k.producto_id = p.id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado'))) as x
      from piefirme.productos p
     where p.organizacion_id = v_org and (p.estado = 'provisional' or p.id in (select piefirme.inv_precios_en_conflicto(v_org)))
       and exists (select 1 from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id where k.producto_id = p.id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado'))
  ) t), '[]'::jsonb);
end $$;

create or replace function piefirme.invm_precio_decidir(p_producto uuid, p_precio numeric, p_proveedor uuid default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); p piefirme.productos%rowtype; v_hoy date; v_ant piefirme.precios%rowtype; v_hay boolean; v_n int; v_cat boolean := false;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración decide el precio' using errcode = '42501'; end if;
  if p_precio is null or p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p_proveedor is not null and not exists (select 1 from piefirme.proveedores where id = p_proveedor and organizacion_id = v_org) then raise exception 'proveedor inexistente' using errcode = 'PF404'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  -- 1) catálogo: un producto nuevo (provisional) toma su precio al completarlo; uno activo recibe la versión nueva
  if p.estado <> 'provisional' then
    select * into v_ant from piefirme.precios where producto_id = p_producto and item_tipo = 'producto' and sede_id is null
       and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
    v_hay := found;
    if not v_hay or v_ant.precio <> p_precio then
      if v_hay and v_ant.vigente_desde >= v_hoy then
        update piefirme.precios set precio = p_precio, motivo = 'Decidido por Administración (diferencia entre sucursales)' where id = v_ant.id;
      else
        insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo)
        values (v_org, 'producto', p_producto, v_hoy, p_precio, 'fijo', 'Decidido por Administración (diferencia entre sucursales)');
      end if;
      v_cat := true;
    end if;
  end if;
  -- 2) la hoja de cada sucursal (conteos iniciales abiertos) queda con el precio decidido
  update piefirme.conteo_capturas k set precio_observado = p_precio
    from piefirme.conteos_fisicos c where c.id = k.conteo_id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado') and k.producto_id = p_producto and k.precio_observado is distinct from p_precio;
  get diagnostics v_n = row_count;
  update piefirme.inv_precios_observados o set estado = case when o.precio = p_precio then 'aprobado' else 'rechazado' end, resuelto_por = auth.uid(), resuelto_en = now()
   where o.producto_id = p_producto and o.organizacion_id = v_org and o.estado = 'pendiente';
  -- 3) proveedor (producto nuevo)
  if p_proveedor is not null then
    insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values (v_org, p_proveedor, p_producto) on conflict (proveedor_id, producto_id) do nothing;
  end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'precio_diferencia', p_producto::text, jsonb_build_object('precio', p_precio, 'catalogo', v_cat, 'hojas', v_n, 'proveedor', p_proveedor));
  return jsonb_build_object('ok', true, 'catalogo', v_cat, 'hojas_actualizadas', v_n);
end $$;
revoke all on function piefirme.invm_precios_diferencias(), piefirme.invm_precio_decidir(uuid, numeric, uuid) from public, anon;
grant execute on function piefirme.invm_precios_diferencias(), piefirme.invm_precio_decidir(uuid, numeric, uuid) to authenticated;

-- Aplicar: una sucursal con productos en conflicto de precio queda bloqueada hasta que Administración decida (ya no gana «el último»).
create or replace function piefirme.inventario_inicial_aplicar(p_sede uuid default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); c record; o record; z record; r jsonb; v_sedes jsonb := '[]'::jsonb; v_prov int; v_conf int; v_pa int; v_pe int; v_valor numeric;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración de una clínica activa' using errcode = '42501'; end if;
  for c in
    select cf.id, cf.sede_id, cf.folio, s.nombre as sede from piefirme.conteos_fisicos cf join piefirme.sedes s on s.id = cf.sede_id
     where cf.organizacion_id = v_org and cf.tipo = 'inicial' and cf.estado in ('borrador', 'capturado') and (p_sede is null or cf.sede_id = p_sede)
       and exists (select 1 from piefirme.conteo_capturas k where k.conteo_id = cf.id)
     order by s.nombre
  loop
    select count(distinct k.producto_id) into v_prov from piefirme.conteo_capturas k join piefirme.productos p on p.id = k.producto_id where k.conteo_id = c.id and p.estado = 'provisional';
    select count(distinct k.producto_id) into v_conf from piefirme.conteo_capturas k where k.conteo_id = c.id and k.producto_id in (select piefirme.inv_precios_en_conflicto(v_org));
    if v_prov > 0 or v_conf > 0 then
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'bloqueada', 'provisionales', v_prov, 'conflictos', v_conf));
      continue;
    end if;
    begin
      v_pa := 0; v_pe := 0;
      for o in select * from piefirme.inv_precios_observados where conteo_id = c.id and estado = 'pendiente' order by propuesto_en desc loop
        begin
          perform piefirme.conteo_precio_fijar(o.conteo_id, o.producto_id, o.precio, true);
          update piefirme.inv_precios_observados set estado = 'aprobado', resuelto_por = auth.uid(), resuelto_en = now() where id = o.id;
          v_pa := v_pa + 1;
        exception when others then v_pe := v_pe + 1;
        end;
      end loop;
      for z in select id from piefirme.conteo_zonas where conteo_id = c.id and estado = 'abierta' loop perform piefirme.conteo_zona_cerrar(z.id); end loop;
      r := piefirme.conteo_inicial_aprobar(c.id);
      select coalesce(sum(importe), 0) into v_valor from piefirme.prp_inventario_inicial where conteo_id = c.id;
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'aplicada', 'folio', c.folio,
        'movimientos', r->'movimientos', 'puestos_en_cero', r->'puestos_en_cero', 'precios_aplicados', v_pa, 'precios_pendientes', v_pe, 'valor', v_valor));
    exception when others then
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'error', 'mensaje', sqlerrm));
    end;
  end loop;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'inventario_inicial', coalesce(p_sede::text, 'todas'), jsonb_build_object('resultado', v_sedes));
  return jsonb_build_object('sedes', v_sedes);
end $$;
revoke all on function piefirme.inventario_inicial_aplicar(uuid) from public, anon;
grant execute on function piefirme.inventario_inicial_aplicar(uuid) to authenticated;
notify pgrst, 'reload schema';
