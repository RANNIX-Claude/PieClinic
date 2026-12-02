-- 328 · Modelo, color y talla en productos.
-- El PRODUCTO REAL es la variante (modelo + color + talla): tiene su propio SKU (ID interno, el que lleva el QR / Code128) y su código de barras.
-- `modelo` es el ID del modelo, el agrupador con el que se busca («SCN1» con sus tallas, «1111-BEI» con sus colores). No hay tabla de modelos:
-- el modelo se arma agrupando las variantes. Las filas que no son variantes (modelo vacío) siguen funcionando igual.
alter table piefirme.productos add column if not exists modelo text;
alter table piefirme.productos add column if not exists color  text;
alter table piefirme.productos add column if not exists talla  text;
create index if not exists productos_modelo_idx on piefirme.productos (organizacion_id, modelo) where modelo is not null;
-- una variante (modelo + color + talla) no se repite entre los productos no pausados
create unique index if not exists productos_variante_unica on piefirme.productos (organizacion_id, modelo, lower(coalesce(color, '')), lower(coalesce(talla, '')))
  where modelo is not null and estado <> 'pausado';

-- La vista del frontend: mismas columnas de siempre y, AL FINAL, modelo, color y talla.
create or replace view piefirme.prp_productos with (security_invoker = true) as
SELECT p.id,
    p.organizacion_id,
    p.sku,
    p.codigo_barras,
    p.nombre,
    p.categoria,
    p.marca,
    p.presentacion,
    p.tipo,
    (CASE WHEN piefirme_app.ve_costos() THEN p.costo_promedio END)::numeric(14,2) AS costo_promedio,
    p.iva_tipo,
    p.maneja_lote,
    p.maneja_caducidad,
    p.precio_por_sede,
    p.visible_portal,
    p.clave_sat,
    p.unidad_sat,
    p.renglon_edr,
    p.estado,
    p.sintetico,
    p.created_at,
    p.updated_at,
    pv.precio AS precio_lista,
    CASE WHEN piefirme_app.ve_costos() THEN CASE
            WHEN (COALESCE(pv.precio, (0)::numeric) > (0)::numeric) THEN round(((((pv.precio /
            CASE
                WHEN (p.iva_tipo = '16'::text) THEN 1.16
                ELSE (1)::numeric
            END) - p.costo_promedio) / (pv.precio /
            CASE
                WHEN (p.iva_tipo = '16'::text) THEN 1.16
                ELSE (1)::numeric
            END)) * (100)::numeric), 2)
            ELSE NULL::numeric
        END END AS margen_pct,
    p.imagen_path,
    p.descripcion_web,
    p.precio_web,
    p.clave_alterna,
    p.departamento_id,
    p.unidad_compra,
    p.unidad_venta,
    p.factor,
    (CASE WHEN piefirme_app.ve_costos() THEN p.margen_objetivo_pct END)::numeric(7,2) AS margen_objetivo_pct,
    p.regla_precio_compra,
    p.origen,
    p.precio_sugerido,
    p.costo_estimado,
    p.minimo_sicar,
    p.maximo_sicar,
    p.folio,
    p.modelo,
    p.color,
    p.talla
   FROM (piefirme.productos p
     LEFT JOIN ( SELECT DISTINCT ON (pr.producto_id) pr.producto_id,
            (pr.precio)::numeric AS precio
           FROM piefirme.precios pr
          WHERE ((pr.item_tipo = 'producto'::text) AND (pr.sede_id IS NULL) AND (pr.producto_id IS NOT NULL) AND (pr.vigente_desde <= ( SELECT piefirme_app.hoy_org(piefirme_app.org_id()) AS hoy_org)) AND ((pr.vigente_hasta IS NULL) OR (pr.vigente_hasta >= ( SELECT piefirme_app.hoy_org(piefirme_app.org_id()) AS hoy_org))))
          ORDER BY pr.producto_id, pr.vigente_desde DESC) pv ON ((pv.producto_id = p.id)));
