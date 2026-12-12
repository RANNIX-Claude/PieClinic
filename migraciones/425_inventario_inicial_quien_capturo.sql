-- 425 · Inventario inicial: quién capturó y cuándo (pedido del dueño, 2026-12-12).
-- prp_inventario_inicial suma al final (mismas columnas y mismo orden que la 401):
--   · capturado_en      → fecha y hora de la PRIMERA captura de ese producto en esa sucursal (conteo_capturas.creado_en).
--   · capturado_por     → nombre(s) de quien lo capturó (perfiles.nombre de conteo_capturas.creado_por); varios separados por coma
--                         si el mismo producto se contó en varias zonas por distintas personas.
--   · capturas          → cuántas capturas (zonas) suman las piezas del renglón.
-- La sucursal ya venía en sede_nombre. ultima_captura sigue siendo la fecha de la última modificación.
create or replace view piefirme.prp_inventario_inicial with (security_invoker = true) as
  select c.organizacion_id, c.sede_id, s.nombre as sede_nombre, c.id as conteo_id, c.folio, c.estado as conteo_estado,
         k.producto_id, p.sku, p.codigo_barras, p.nombre, p.categoria, p.marca, p.estado as producto_estado,
         k.piezas, k.ultima_captura,
         pv.precio as precio_vigente, k.precio_propuesto,
         coalesce(k.precio_propuesto, pv.precio) as precio_aplicar,
         round(k.piezas * coalesce(k.precio_propuesto, pv.precio, 0), 2) as importe,
         coalesce((select sum(i.existencia) from piefirme.inventario_sede i where i.sede_id = c.sede_id and i.producto_id = k.producto_id), 0) as existencia_sistema,
         p.costo_promedio as costo_unitario,
         round(k.piezas * p.costo_promedio, 2) as importe_costo,
         cl.aplicado_en, cl.aplicado_cantidad,
         (cl.aplicado_en is not null and cl.aplicado_cantidad = k.piezas) as aplicado,
         k.capturado_en, k.capturado_por, k.capturas
    from piefirme.conteos_fisicos c
    join piefirme.sedes s on s.id = c.sede_id
    join lateral (
      select x.producto_id, sum(x.cantidad) as piezas, max(x.actualizado_en) as ultima_captura,
             (array_agg(x.precio_observado order by x.actualizado_en desc) filter (where x.precio_observado is not null))[1] as precio_propuesto,
             min(x.creado_en) as capturado_en,
             string_agg(distinct coalesce(pf.nombre, '—'), ', ') as capturado_por,
             count(*)::int as capturas
        from piefirme.conteo_capturas x
        left join piefirme.perfiles pf on pf.id = x.creado_por
       where x.conteo_id = c.id group by x.producto_id) k on true
    join piefirme.productos p on p.id = k.producto_id
    left join piefirme.conteo_lineas cl on cl.conteo_id = c.id and cl.producto_id = k.producto_id and cl.lote_id is null
    left join lateral (
      select pr.precio from piefirme.precios pr
       where pr.producto_id = k.producto_id and pr.item_tipo = 'producto' and pr.sede_id is null
         and pr.vigente_desde <= piefirme_app.hoy_org(c.organizacion_id) and (pr.vigente_hasta is null or pr.vigente_hasta >= piefirme_app.hoy_org(c.organizacion_id))
       order by pr.vigente_desde desc limit 1) pv on true
   where c.tipo = 'inicial' and c.estado in ('borrador', 'capturado', 'autorizado')
     and piefirme_app.ve_costos();

notify pgrst, 'reload schema';
