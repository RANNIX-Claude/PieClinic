-- 325 · Catálogo de productos del proveedor (lo que el proveedor ofrece en su catálogo, distinto de piefirme.productos que es lo que la clínica vende/almacena).
-- Una fila por ficha del catálogo: clave del proveedor + clave del producto + nombre + descripción + descripción ampliada + medidas + presentación + demás datos.
-- Alimentada con la transcripción (OCR + lectura de imagen) de «Catalogo de proveedores/Archivo-SC-baja.pdf» (Super Confort). Se liga luego a piefirme.productos con producto_id.
create table piefirme.catalogo_proveedor_productos (
  id                   uuid primary key default gen_random_uuid(),
  organizacion_id      uuid not null references piefirme.organizaciones(id) on delete cascade,
  proveedor_id         uuid references piefirme.proveedores(id) on delete set null,
  proveedor_clave      text not null,                    -- clave del proveedor (piefirme.proveedores.clave), p. ej. SUPERCONFORT
  clave_producto       text,                             -- clave impresa en el catálogo; varias claves de variante van separadas por « / »; puede faltar en el catálogo
  nombre               text not null,
  descripcion          text,                             -- resumen corto
  descripcion_ampliada text,                             -- «Características» completas
  indicaciones         text,                             -- viñetas separadas por « | »
  medidas              text,                             -- tallas, medidas, dimensiones, capacidades
  presentacion         text,                             -- caja a color, bolsa, par, pieza…
  color                text,
  material             text,
  otros                text,                             -- datos extra, variantes y observaciones de la transcripción
  seccion              text,                             -- sección/categoría del catálogo
  pagina_catalogo      integer,                          -- número impreso
  pagina_pdf           integer,                          -- índice 0 en el PDF
  orden                integer not null default 0,
  producto_id          uuid references piefirme.productos(id) on delete set null,   -- vínculo opcional con el producto propio
  fuente               text not null default 'catalogo_pdf',
  sintetico            boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organizacion_id, proveedor_clave, orden)
);
create index on piefirme.catalogo_proveedor_productos (organizacion_id, proveedor_clave, clave_producto);
create index on piefirme.catalogo_proveedor_productos (organizacion_id, seccion);
create index on piefirme.catalogo_proveedor_productos (producto_id);

select piefirme_app.c_politicas('catalogo_proveedor_productos', p_ver => array['administrador', 'recepcion'], p_ins => array['administrador'], p_upd => array['administrador'], p_del => array['administrador'], p_sede => 'no');
select piefirme_app.c_triggers('catalogo_proveedor_productos');
