-- 612 · Precio de compra de referencia y «qué productos compramos en realidad» (pedido del dueño, 2026-12-24).
-- El catálogo de un proveedor puede traer miles de productos y aquí solo se compran unos cientos: se cruza lo comprado (compras_renglones) con el catálogo.
-- El precio de referencia NO se guarda en productos: se calcula de la compra más reciente con precio, así cada factura nueva lo actualiza solo.
-- Artículo: el mismo producto puede estar dado de alta dos veces («E43 AMB M» por la factura y «E43-AMB-M» por la lista). Se reconocen por el SKU sin espacios
--   ni guiones (4 caracteres o más) y comparten compras; aquí no se fusiona nada (eso lo confirma una persona en Posibles duplicados).
-- precio_origen: compra (factura del mismo producto) · compra_equivalente (factura del mismo artículo con otra alta) · lista (costo cargado sin compra) · nulo.
-- Costos sin IVA. Solo administrador y supervisor (ve_costos); además manda el RLS de cada tabla. ADITIVA. Depende de 080, 270 y 327.
set search_path = piefirme, piefirme_app, extensions;

create or replace function piefirme_app.articulo_clave(p_sku text, p_id uuid) returns text
language sql immutable set search_path = '' as $$
  select case when length(k) >= 4 then k else p_id::text end from (select regexp_replace(upper(coalesce(p_sku, '')), '[^A-Z0-9]', '', 'g') as k) x
$$;
revoke all on function piefirme_app.articulo_clave(text, uuid) from public, anon;
grant execute on function piefirme_app.articulo_clave(text, uuid) to authenticated, service_role;

create or replace view piefirme.prp_productos_compra with (security_invoker = true) as
with art as (
  select p.id, p.organizacion_id, piefirme_app.articulo_clave(p.sku, p.id) as articulo from piefirme.productos p
), comp as (
  select a.organizacion_id, a.articulo, r.producto_id, r.documento_id, r.cantidad, r.importe, r.costo_unitario, d.fecha, d.proveedor_id, r.created_at
    from piefirme.compras_renglones r join piefirme.compras_documentos d on d.id = r.documento_id join art a on a.id = r.producto_id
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
  select producto_id, sum(existencia) as existencia from piefirme.inventario_sede group by 1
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

-- Un renglón por proveedor y producto: lo que ofrece (su catálogo) contra lo que de verdad se le compra.
create or replace view piefirme.prp_proveedor_productos_compra with (security_invoker = true) as
with comp as (
  select r.organizacion_id, d.proveedor_id, r.producto_id, count(distinct r.documento_id)::integer as compras, sum(r.cantidad) as piezas, sum(r.importe) as importe, max(d.fecha) as ultima_compra,
         (array_agg(r.costo_unitario order by d.fecha desc, r.created_at desc) filter (where r.costo_unitario > 0))[1] as precio
    from piefirme.compras_renglones r join piefirme.compras_documentos d on d.id = r.documento_id group by 1, 2, 3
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

revoke all on piefirme.prp_productos_compra, piefirme.prp_proveedor_productos_compra from public, anon;
grant select on piefirme.prp_productos_compra, piefirme.prp_proveedor_productos_compra to authenticated, service_role;
