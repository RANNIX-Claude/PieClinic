-- 613 · Productos que compramos en UNA llamada (corrige la lentitud de la 612, vista en línea el 2026-12-24: «statement timeout» y cifras parciales).
-- Las vistas se leían en tandas de 1,000 y cada tanda recalculaba todo con la RLS renglón por renglón. compras_productos() calcula una sola vez y entrega jsonb.
-- La función es security definer, así que las reglas de la RLS quedan escritas en las vistas: compras solo administrador, existencias solo de las
--   sucursales de quien consulta (puede_sede) y costos solo con ve_costos(). La organización se filtra en la función.
-- p_solo_precio = true: solo productos con precio o proveedor y las columnas del precio (Catálogo y Consulta completa). Depende de 612.
set search_path = piefirme, piefirme_app, extensions;

create or replace view piefirme.prp_productos_compra with (security_invoker = true) as
with art as (
  select p.id, p.organizacion_id, piefirme_app.articulo_clave(p.sku, p.id) as articulo from piefirme.productos p
), comp as (
  select a.organizacion_id, a.articulo, r.producto_id, r.documento_id, r.cantidad, r.importe, r.costo_unitario, d.fecha, d.proveedor_id, r.created_at
    from piefirme.compras_renglones r join piefirme.compras_documentos d on d.id = r.documento_id join art a on a.id = r.producto_id
   where (select piefirme_app.es_admin() or auth.uid() is null)
), tot as (
  select organizacion_id, articulo, count(distinct documento_id)::integer as compras, sum(cantidad) as piezas, sum(importe) as importe, max(fecha) as ultima_compra,
         count(distinct proveedor_id)::integer as proveedores from comp group by 1, 2
), propio as (
  select producto_id, bool_or(costo_unitario > 0) as con_precio from comp group by 1
), ult as (   -- la compra más reciente que sí trae precio
  select distinct on (organizacion_id, articulo) organizacion_id, articulo, costo_unitario, fecha, documento_id
    from comp where costo_unitario > 0 order by organizacion_id, articulo, fecha desc, created_at desc
), prov as (   -- a quién se le compró la última vez (con o sin precio)
  select distinct on (organizacion_id, articulo) organizacion_id, articulo, proveedor_id
    from comp where proveedor_id is not null order by organizacion_id, articulo, fecha desc, created_at desc
), liga as (
  select distinct on (producto_id) producto_id, proveedor_id, ultimo_costo from piefirme.proveedor_productos
   order by producto_id, ultima_compra desc nulls last, (coalesce(ultimo_costo, 0) > 0) desc, updated_at desc
), inv as (
  select producto_id, sum(existencia) as existencia from piefirme.inventario_sede
   where sede_id in (select s.id from piefirme.sedes s where auth.uid() is null or piefirme_app.puede_sede(s.id)) group by 1
)
select p.id, p.organizacion_id, p.id as producto_id, a.articulo, p.sku, p.codigo_barras, p.nombre, p.categoria as linea, p.marca, p.modelo, p.talla, p.color, p.estado, p.imagen_path,
       coalesce(i.existencia, 0) as existencia, p.precio_lista as precio_venta,
       (t.articulo is not null) as comprado, (o.producto_id is not null) as comprado_directo,
       coalesce(t.compras, 0) as compras, coalesce(t.piezas, 0) as piezas_compradas, coalesce(t.importe, 0) as importe_comprado, t.ultima_compra, coalesce(t.proveedores, 0) as proveedores,
       coalesce(v.proveedor_id, l.proveedor_id) as proveedor_id, pr.nombre as proveedor_nombre,
       case when u.articulo is not null then u.costo_unitario when l.ultimo_costo > 0 then l.ultimo_costo end::numeric(14,4) as precio_compra,
       case when u.articulo is not null and coalesce(o.con_precio, false) then 'compra' when u.articulo is not null then 'compra_equivalente' when l.ultimo_costo > 0 then 'lista' end as precio_origen,
       u.fecha as precio_fecha, u.documento_id as precio_documento_id
  from piefirme.prp_productos p
  join art a on a.id = p.id
  left join tot t on t.organizacion_id = a.organizacion_id and t.articulo = a.articulo
  left join ult u on u.organizacion_id = a.organizacion_id and u.articulo = a.articulo
  left join prov v on v.organizacion_id = a.organizacion_id and v.articulo = a.articulo
  left join propio o on o.producto_id = p.id
  left join liga l on l.producto_id = p.id
  left join inv i on i.producto_id = p.id
  left join piefirme.proveedores pr on pr.id = coalesce(v.proveedor_id, l.proveedor_id)
 where (select piefirme_app.ve_costos());

create or replace view piefirme.prp_proveedor_productos_compra with (security_invoker = true) as
with comp as (
  select r.organizacion_id, d.proveedor_id, r.producto_id, count(distinct r.documento_id)::integer as compras, sum(r.cantidad) as piezas, sum(r.importe) as importe, max(d.fecha) as ultima_compra,
         (array_agg(r.costo_unitario order by d.fecha desc, r.created_at desc) filter (where r.costo_unitario > 0))[1] as precio
    from piefirme.compras_renglones r join piefirme.compras_documentos d on d.id = r.documento_id
   where (select piefirme_app.es_admin() or auth.uid() is null) group by 1, 2, 3
), pares as (
  select organizacion_id, proveedor_id, producto_id from comp union select organizacion_id, proveedor_id, producto_id from piefirme.proveedor_productos
)
select coalesce(x.proveedor_id::text, 'sin') || ':' || x.producto_id::text as id, x.organizacion_id, x.proveedor_id, pr.nombre as proveedor_nombre, pr.categoria as proveedor_categoria, x.producto_id,
       piefirme_app.articulo_clave(p.sku, p.id) as articulo, (c.producto_id is not null) as comprado, coalesce(c.compras, 0) as compras, coalesce(c.piezas, 0) as piezas,
       coalesce(c.importe, 0) as importe, c.ultima_compra, coalesce(c.precio, nullif(pp.ultimo_costo, 0))::numeric(14,4) as precio, (c.precio is not null) as precio_de_compra
  from pares x
  join piefirme.productos p on p.id = x.producto_id
  left join comp c on c.producto_id = x.producto_id and c.proveedor_id is not distinct from x.proveedor_id and c.organizacion_id = x.organizacion_id
  left join piefirme.proveedor_productos pp on pp.producto_id = x.producto_id and pp.proveedor_id = x.proveedor_id
  left join piefirme.proveedores pr on pr.id = x.proveedor_id
 where (select piefirme_app.ve_costos());

create or replace function piefirme.compras_productos(p_solo_precio boolean default false) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if auth.uid() is null or v_org is null or not piefirme_app.ve_costos() then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if p_solo_precio then
    return jsonb_build_object('productos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'precio_compra', x.precio_compra, 'precio_origen', x.precio_origen, 'precio_fecha', x.precio_fecha,
             'proveedor_id', x.proveedor_id, 'proveedor_nombre', x.proveedor_nombre)), '[]'::jsonb)
        from piefirme.prp_productos_compra x where x.organizacion_id = v_org and (x.precio_compra is not null or x.proveedor_id is not null)));
  end if;
  return jsonb_build_object(
    'productos', (select coalesce(jsonb_agg(to_jsonb(x) - 'organizacion_id' order by x.id), '[]'::jsonb) from piefirme.prp_productos_compra x where x.organizacion_id = v_org),
    'pares', (select coalesce(jsonb_agg(to_jsonb(y) - 'organizacion_id' order by y.id), '[]'::jsonb) from piefirme.prp_proveedor_productos_compra y where y.organizacion_id = v_org));
end $$;
revoke all on function piefirme.compras_productos(boolean) from public, anon;
grant execute on function piefirme.compras_productos(boolean) to authenticated;
