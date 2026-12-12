-- 402 · Diferencias de precios: «Guardar» de un producto NUEVO lo deja completo (activo) en un solo paso (pedido del dueño, 2026-12-12).
-- Antes guardaba precio y proveedor pero el producto seguía provisional: había que completarlo además en «Productos provisionales»
-- y mientras tanto no se podía aplicar ni el producto ni la sucursal. Ahora se pide también la categoría (y opcional marca y costo).

create or replace function piefirme.invm_precios_diferencias() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_hoy date;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  return coalesce((select jsonb_agg(x order by (x->>'nuevo') desc, x->>'producto') from (
    select jsonb_build_object('producto_id', p.id, 'producto', p.nombre, 'marca', p.marca, 'categoria', nullif(p.categoria, 'Por clasificar'), 'sku', p.sku, 'codigo', p.codigo_barras, 'nuevo', p.estado = 'provisional',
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

create or replace function piefirme.invm_producto_nuevo_completar(p_producto uuid, p_precio numeric, p_proveedor uuid, p_categoria text,
                                                                   p_nombre text default null, p_marca text default null, p_costo numeric default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.productos%rowtype; r jsonb;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración da de alta productos nuevos' using errcode = '42501'; end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p.estado <> 'provisional' then raise exception 'el producto ya está dado de alta' using errcode = 'PF409'; end if;
  if p_proveedor is null then raise exception 'elige el proveedor' using errcode = '22023'; end if;
  -- precio en las hojas de cada sucursal + proveedor
  r := piefirme.invm_precio_decidir(p_producto, p_precio, p_proveedor);
  -- queda activo con su precio de venta en el catálogo
  perform piefirme.producto_provisional_completar(p_producto, coalesce(nullif(btrim(p_nombre), ''), p.nombre), coalesce(p_marca, p.marca), p_categoria,
                                                  coalesce(p_costo, p.costo_promedio, 0), p_precio, null);
  return r || jsonb_build_object('completado', true);
end $$;
revoke all on function piefirme.invm_producto_nuevo_completar(uuid, numeric, uuid, text, text, text, numeric) from public, anon;
grant execute on function piefirme.invm_producto_nuevo_completar(uuid, numeric, uuid, text, text, text, numeric) to authenticated;

notify pgrst, 'reload schema';
