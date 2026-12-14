-- Consultas de lectura para el SQL Editor de Supabase (QA: cruvkwgziksavetxtrvk, esquema piefirme).
-- Solo SELECT: no modifican datos. En producción el esquema es pieclinic (cambiar el prefijo).

-- 1) Lista de sucursales (sedes)
select
  s.clave,
  s.nombre,
  s.direccion,
  s.telefono,
  s.activa,
  o.nombre as organizacion
from piefirme.sedes s
join piefirme.organizaciones o on o.id = s.organizacion_id
order by o.nombre, s.nombre;

-- 2) Lista de productos
select
  p.sku,
  p.codigo_barras,
  p.nombre,
  p.categoria,
  p.marca,
  p.presentacion,
  p.tipo,
  p.costo_promedio,
  p.iva_tipo,
  p.estado,
  o.nombre as organizacion
from piefirme.productos p
join piefirme.organizaciones o on o.id = p.organizacion_id
order by p.categoria, p.nombre;

-- 3) Productos con existencia por sucursal (inventario_sede)
select
  s.nombre   as sucursal,
  p.sku,
  p.nombre   as producto,
  p.categoria,
  i.*
from piefirme.inventario_sede i
join piefirme.sedes     s on s.id = i.sede_id
join piefirme.productos p on p.id = i.producto_id
order by s.nombre, p.nombre;

-- 3b) Productos con PRECIO DE LISTA (el que ve el cajero) y, si existe, el precio propio de cada sucursal.
--     precio_general = precio vigente sin sede (es el "precio_lista" de prp_productos).
--     precio_sede    = precio vigente propio de esa sucursal (si no hay, en Caja se usa el general).
select
  p.sku,
  p.codigo_barras,
  p.nombre,
  p.categoria,
  g.precio                  as precio_general,
  s.nombre                  as sucursal_con_precio_propio,
  ps.precio                 as precio_sede
from piefirme.productos p
left join lateral (
  select pr.precio from piefirme.precios pr
   where pr.item_tipo = 'producto' and pr.producto_id = p.id and pr.sede_id is null
     and pr.vigente_desde <= current_date and (pr.vigente_hasta is null or pr.vigente_hasta >= current_date)
   order by pr.vigente_desde desc limit 1
) g on true
left join lateral (
  select pr.sede_id, pr.precio from piefirme.precios pr
   where pr.item_tipo = 'producto' and pr.producto_id = p.id and pr.sede_id is not null
     and pr.vigente_desde <= current_date and (pr.vigente_hasta is null or pr.vigente_hasta >= current_date)
) ps on true
left join piefirme.sedes s on s.id = ps.sede_id
where p.estado in ('activo', 'sin_existencia') and p.tipo in ('venta', 'por_encargo')
order by p.nombre, s.nombre;

-- 4) Conteos rápidos
select (select count(*) from piefirme.sedes)     as sucursales,
       (select count(*) from piefirme.productos) as productos;
