-- 331 · GRAN PRODUCTO (modelo) con variantes de COLOR y TALLA · ESQUEMA.
-- El MODELO es el producto padre («Zapato ortopédico Confort»): marca, línea (categoría), precio base y sus ejes de variante (color y/o talla).
-- La VARIANTE sigue siendo una fila de `productos` (color × talla, con su SKU y su código de barras): por eso caja, inventario, compras, traspasos,
-- conteos y códigos de barras funcionan sin reescribirse. `productos.modelo_id` la liga a su modelo; `productos.modelo` (texto, migración 328) se conserva
-- sincronizado con el código del modelo. Las escrituras del modelo pasan por RPC (332); las tablas solo se LEEN con el token del usuario.
-- Los productos que ya traían `modelo` en texto (328) se agrupan aquí en su modelo, sin tocar su SKU, código ni precio.

-- Contadores: además de servicio y producto, el folio de modelos (MOD) y el consecutivo de códigos de barras internos.
alter table piefirme.contadores_catalogo drop constraint if exists contadores_catalogo_tipo_check;
alter table piefirme.contadores_catalogo add constraint contadores_catalogo_tipo_check check (tipo in ('servicio', 'producto', 'modelo', 'ean_interno'));

-- ───────────────────────────── modelo (producto padre) ─────────────────────────────
create table if not exists piefirme.producto_modelos (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id),
  folio            text,
  codigo           text not null check (btrim(codigo) <> ''),                -- ID del modelo: «SCN1», «CONFORT-100»
  nombre           text not null check (btrim(nombre) <> ''),
  marca            text,
  categoria        text not null default 'General',                          -- la «línea» del producto
  descripcion      text,
  precio_base      numeric(14,2) check (precio_base is null or precio_base >= 0),   -- precio de lista con IVA incluido; las variantes que no tienen precio propio lo heredan
  iva_tipo         text not null default '16' check (iva_tipo in ('exento', '16', 'tasa0')),
  tipo             text not null default 'venta' check (tipo in ('venta', 'insumo_clinico', 'por_encargo')),
  eje_color        boolean not null default false,
  eje_talla        boolean not null default false,
  estado           text not null default 'activo' check (estado in ('activo', 'pausado')),
  imagen_path      text,
  datos_prueba     boolean not null default false,                           -- modelos de ejemplo sembrados solo en QA
  creado_por       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists producto_modelos_codigo_uq on piefirme.producto_modelos (organizacion_id, lower(codigo));
create unique index if not exists producto_modelos_folio_uq on piefirme.producto_modelos (organizacion_id, folio) where folio is not null;
create index if not exists producto_modelos_busqueda_idx on piefirme.producto_modelos (organizacion_id, estado, categoria);

-- ───────────────────────────── catálogo de colores y tallas (por organización) ─────────────────────────────
-- Sugerencias para capturar sin errores de dedo; el alta de variantes también acepta valores nuevos y los agrega solos (texto libre normalizado).
create table if not exists piefirme.variante_valores (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id),
  eje              text not null check (eje in ('color', 'talla')),
  valor            text not null check (btrim(valor) <> ''),
  orden            integer not null default 1000,
  activo           boolean not null default true,
  created_at       timestamptz not null default now()
);
create unique index if not exists variante_valores_uq on piefirme.variante_valores (organizacion_id, eje, lower(valor));

-- ───────────────────────────── productos: liga al modelo y herencia de precio ─────────────────────────────
alter table piefirme.productos add column if not exists modelo_id uuid references piefirme.producto_modelos(id) on delete restrict;
alter table piefirme.productos add column if not exists precio_hereda boolean not null default false;   -- true = su precio sigue al precio base del modelo
create index if not exists productos_modelo_id_idx on piefirme.productos (organizacion_id, modelo_id) where modelo_id is not null;

create or replace function piefirme_app.siguiente_folio_modelo(p_org uuid) returns text
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare n integer;
begin
  insert into piefirme.contadores_catalogo (organizacion_id, tipo, ultimo) values (p_org, 'modelo', 1)
  on conflict (organizacion_id, tipo) do update set ultimo = piefirme.contadores_catalogo.ultimo + 1
  returning ultimo into n;
  return 'MOD-' || lpad(n::text, 6, '0');
end $$;

create or replace function piefirme_app.modelo_folio_bi() returns trigger
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if new.folio is null then new.folio := piefirme_app.siguiente_folio_modelo(new.organizacion_id); end if;
  return new;
end $$;
drop trigger if exists t_folio on piefirme.producto_modelos;
create trigger t_folio before insert on piefirme.producto_modelos for each row execute function piefirme_app.modelo_folio_bi();
drop trigger if exists t_upd on piefirme.producto_modelos;
create trigger t_upd before update on piefirme.producto_modelos for each row execute function piefirme_app.tocar_updated_at();
drop trigger if exists t_aud on piefirme.producto_modelos;
create trigger t_aud after insert or update or delete on piefirme.producto_modelos for each row execute function piefirme_app.auditar();

-- Un producto que trae `modelo` en texto (compras, conteo, importaciones, SICAR) queda ligado a su modelo; si el modelo no existe se crea.
-- Si trae `modelo_id`, el texto sigue al código del modelo. SECURITY DEFINER porque quien captura el producto no tiene permiso de alta de modelos.
create or replace function piefirme_app.producto_vincular_modelo() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_cod text; v_org uuid;
begin
  if new.modelo_id is not null and (tg_op = 'INSERT' or new.modelo_id is distinct from old.modelo_id or new.modelo is not distinct from old.modelo) then
    select codigo, organizacion_id into v_cod, v_org from piefirme.producto_modelos where id = new.modelo_id;
    if not found or v_org is distinct from new.organizacion_id then raise exception 'modelo de otra clínica o inexistente' using errcode = '42501'; end if;
    new.modelo := v_cod;
  elsif nullif(btrim(coalesce(new.modelo, '')), '') is not null then
    new.modelo := btrim(new.modelo);
    select id into new.modelo_id from piefirme.producto_modelos where organizacion_id = new.organizacion_id and lower(codigo) = lower(new.modelo);
    if new.modelo_id is null then
      insert into piefirme.producto_modelos (organizacion_id, codigo, nombre, marca, categoria, iva_tipo, tipo, eje_color, eje_talla, estado)
      values (new.organizacion_id, new.modelo, new.nombre, new.marca, coalesce(nullif(btrim(coalesce(new.categoria, '')), ''), 'General'), new.iva_tipo, new.tipo,
              nullif(btrim(coalesce(new.color, '')), '') is not null, nullif(btrim(coalesce(new.talla, '')), '') is not null, 'activo')
      returning id into new.modelo_id;
    end if;
  elsif tg_op = 'UPDATE' and new.modelo is null and new.modelo_id is not null then
    new.modelo_id := null;   -- se le quitó el modelo en texto: deja de ser variante
  end if;
  return new;
end $$;
drop trigger if exists t_00_modelo on piefirme.productos;
create trigger t_00_modelo before insert or update on piefirme.productos for each row execute function piefirme_app.producto_vincular_modelo();

-- ───────────────────────────── agrupa lo que ya existe (328) ─────────────────────────────
-- Un modelo por (organización, código en minúsculas). Nombre = el más corto de sus variantes; marca y línea = las más frecuentes.
insert into piefirme.producto_modelos (organizacion_id, codigo, nombre, marca, categoria, iva_tipo, tipo, eje_color, eje_talla, estado)
select g.organizacion_id, g.codigo, g.nombre, g.marca, g.categoria, g.iva_tipo, g.tipo, g.con_color, g.con_talla, 'activo'
  from (
    select p.organizacion_id, min(btrim(p.modelo)) as codigo,
           (array_agg(p.nombre order by length(p.nombre), p.nombre))[1] as nombre,
           mode() within group (order by p.marca) as marca,
           coalesce(mode() within group (order by p.categoria), 'General') as categoria,
           coalesce(mode() within group (order by p.iva_tipo), '16') as iva_tipo,
           coalesce(mode() within group (order by p.tipo), 'venta') as tipo,
           bool_or(nullif(btrim(coalesce(p.color, '')), '') is not null) as con_color,
           bool_or(nullif(btrim(coalesce(p.talla, '')), '') is not null) as con_talla
      from piefirme.productos p
     where nullif(btrim(coalesce(p.modelo, '')), '') is not null
     group by p.organizacion_id, lower(btrim(p.modelo))) g
on conflict (organizacion_id, lower(codigo)) do nothing;

update piefirme.productos p
   set modelo_id = m.id, precio_hereda = false
  from piefirme.producto_modelos m
 where p.modelo_id is null and nullif(btrim(coalesce(p.modelo, '')), '') is not null
   and m.organizacion_id = p.organizacion_id and lower(m.codigo) = lower(btrim(p.modelo));

-- catálogo de colores y tallas a partir de lo que ya hay
insert into piefirme.variante_valores (organizacion_id, eje, valor)
select distinct on (p.organizacion_id, lower(btrim(p.color))) p.organizacion_id, 'color', btrim(p.color)
  from piefirme.productos p where nullif(btrim(coalesce(p.color, '')), '') is not null
on conflict do nothing;
insert into piefirme.variante_valores (organizacion_id, eje, valor)
select distinct on (p.organizacion_id, lower(btrim(p.talla))) p.organizacion_id, 'talla', btrim(p.talla)
  from piefirme.productos p where nullif(btrim(coalesce(p.talla, '')), '') is not null
on conflict do nothing;

-- Valores de arranque (configuración, no datos de prueba): tallas de uso común y colores básicos para cada organización.
insert into piefirme.variante_valores (organizacion_id, eje, valor, orden)
select o.id, 'talla', t.valor, t.orden
  from piefirme.organizaciones o
 cross join (values ('Única', 1), ('CH', 2), ('M', 3), ('G', 4), ('XG', 5), ('XL', 6),
                    ('15', 15), ('16', 16), ('17', 17), ('18', 18), ('19', 19), ('20', 20), ('21', 21), ('22', 22), ('23', 23), ('24', 24), ('25', 25), ('26', 26),
                    ('27', 27), ('28', 28), ('29', 29), ('30', 30)) as t(valor, orden)
on conflict do nothing;
insert into piefirme.variante_valores (organizacion_id, eje, valor, orden)
select o.id, 'color', c.valor, c.orden
  from piefirme.organizaciones o
 cross join (values ('Negro', 1), ('Blanco', 2), ('Beige', 3), ('Café', 4), ('Gris', 5), ('Azul', 6), ('Rojo', 7), ('Verde', 8)) as c(valor, orden)
on conflict do nothing;

-- ───────────────────────────── RLS: lectura por organización; escritura solo por RPC ─────────────────────────────
alter table piefirme.producto_modelos enable row level security;
alter table piefirme.variante_valores enable row level security;
drop policy if exists producto_modelos_sel on piefirme.producto_modelos;
create policy producto_modelos_sel on piefirme.producto_modelos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and (piefirme_app.rol())::text = any ('{administrador,supervisor,recepcion,podologo}'::text[]));
drop policy if exists variante_valores_sel on piefirme.variante_valores;
create policy variante_valores_sel on piefirme.variante_valores for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and (piefirme_app.rol())::text = any ('{administrador,supervisor,recepcion,podologo}'::text[]));
revoke all on piefirme.producto_modelos, piefirme.variante_valores from public, anon, authenticated;
grant select on piefirme.producto_modelos, piefirme.variante_valores to authenticated;
grant all on piefirme.producto_modelos, piefirme.variante_valores to service_role;

-- ───────────────────────────── prp_productos: mismas columnas de siempre y, AL FINAL, modelo_id y precio_hereda ─────────────────────────────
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
    p.talla,
    p.modelo_id,
    p.precio_hereda
   FROM (piefirme.productos p
     LEFT JOIN ( SELECT DISTINCT ON (pr.producto_id) pr.producto_id,
            (pr.precio)::numeric AS precio
           FROM piefirme.precios pr
          WHERE ((pr.item_tipo = 'producto'::text) AND (pr.sede_id IS NULL) AND (pr.producto_id IS NOT NULL) AND (pr.vigente_desde <= ( SELECT piefirme_app.hoy_org(piefirme_app.org_id()) AS hoy_org)) AND ((pr.vigente_hasta IS NULL) OR (pr.vigente_hasta >= ( SELECT piefirme_app.hoy_org(piefirme_app.org_id()) AS hoy_org))))
          ORDER BY pr.producto_id, pr.vigente_desde DESC) pv ON ((pv.producto_id = p.id)));

notify pgrst, 'reload schema';
