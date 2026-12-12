-- 371 · TIPO DE PRODUCTO: catálogo de la organización (silla de ruedas, andadera, faja, rodillera, media de compresión…).
-- Es un eje distinto de los que ya había:
--   · LÍNEA (productos.categoria)   → la línea del catálogo del fabricante («Rodilla», «Medipar codo», «Deportiva»).
--   · FABRICANTE (productos.marca)  → la marca de origen.
--   · PROVEEDOR (proveedor_productos) → el mayorista que se lo vende a la clínica.
--   · TIPO (esta migración)         → QUÉ ES el artículo, para consultar «todas las fajas» sin importar línea, marca ni proveedor.
-- Cada tipo trae PALABRAS CLAVE para sugerir el tipo de un producto por su nombre (clasificación masiva desde la pantalla «Tipos de producto»).
-- Los tipos son DATOS de la organización (nada fijo en el código): la RPC tipos_producto_sugeridos() solo da una lista de arranque, idempotente.

create table if not exists piefirme.tipos_producto (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  nombre           text not null check (length(btrim(nombre)) > 0),
  palabras_clave   text[] not null default '{}',
  orden            integer not null default 0,
  activo           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists tipos_producto_nombre_uq on piefirme.tipos_producto (organizacion_id, lower(btrim(nombre)));
create index if not exists tipos_producto_org_idx on piefirme.tipos_producto (organizacion_id, activo, orden);
drop trigger if exists t_upd on piefirme.tipos_producto;
create trigger t_upd before update on piefirme.tipos_producto for each row execute function piefirme_app.tocar_updated_at();
drop trigger if exists t_aud on piefirme.tipos_producto;
create trigger t_aud after insert or update or delete on piefirme.tipos_producto for each row execute function piefirme_app.auditar();

alter table piefirme.productos add column if not exists tipo_producto_id uuid references piefirme.tipos_producto(id) on delete set null;
create index if not exists productos_tipo_producto_idx on piefirme.productos (organizacion_id, tipo_producto_id);

-- Todos los roles de clínica lo leen (es un filtro del catálogo); solo Administración lo edita. Borrar solo si ningún producto lo usa (si no, se desactiva).
select piefirme_app.c_politicas('tipos_producto',
  p_ver => array['administrador', 'podologo', 'operario', 'encargado', 'supervisor'],
  p_ins => array['administrador'], p_upd => array['administrador'], p_del => array['administrador'], p_sede => 'no',
  p_cond_del => 'not exists (select 1 from piefirme.productos p where p.tipo_producto_id = id)');
revoke all on piefirme.tipos_producto from public, anon;
grant select, insert, update, delete on piefirme.tipos_producto to authenticated;
grant all on piefirme.tipos_producto to service_role;

-- Lista de arranque (solo Administración; idempotente: no pisa ni duplica lo que ya exista). Devuelve cuántos tipos agregó.
create or replace function piefirme.tipos_producto_sugeridos() returns integer
language plpgsql security invoker set search_path = piefirme, piefirme_app, public as $$
declare v_org uuid := piefirme_app.org_id(); n integer;
begin
  if v_org is null or piefirme_app.rol()::text <> 'administrador' then raise exception 'Solo Administración puede cargar los tipos de producto'; end if;
  insert into piefirme.tipos_producto (organizacion_id, nombre, palabras_clave, orden)
  select v_org, t.nombre, t.palabras, t.orden
    from (values
      ('Silla de ruedas', array['silla de ruedas', 'silla ruedas'], 1),
      ('Andadera', array['andadera', 'andador'], 2),
      ('Bastón', array['baston'], 3),
      ('Muleta', array['muleta'], 4),
      ('Faja', array['faja', 'cinturon lumbar', 'lumbar', 'sacrolumbar', 'abdominal'], 5),
      ('Collarín', array['collarin', 'cervical'], 6),
      ('Rodillera', array['rodillera'], 7),
      ('Tobillera', array['tobillera'], 8),
      ('Muñequera', array['muñequera', 'munequera'], 9),
      ('Codera', array['codera', 'epicondil'], 10),
      ('Hombrera / cabestrillo', array['hombrera', 'cabestrillo', 'inmovilizador de hombro'], 11),
      ('Férula', array['ferula'], 12),
      ('Media de compresión', array['media', 'pantimedia', 'calceta', 'compresion', 'mmhg'], 13),
      ('Plantilla', array['plantilla'], 14),
      ('Calzado', array['zapato', 'calzado', 'sandalia', 'tenis', 'bota'], 15),
      ('Separador / corrector de dedos', array['separador', 'corrector', 'juanete', 'hallux', 'dedo'], 16),
      ('Talonera / almohadilla', array['talonera', 'almohadilla', 'metatarsal', 'taloneta'], 17),
      ('Auxiliar de baño', array['baño', 'bano', 'regadera', 'excusado', 'elevador', 'asiento para'], 18),
      ('Cojín', array['cojin', 'almohada'], 19),
      ('Cuidado del pie (cremas y lociones)', array['crema', 'locion', 'gel', 'spray', 'talco', 'antimicotico'], 20),
      ('Instrumental e insumo', array['gasa', 'venda', 'guante', 'alcohol', 'bisturi', 'fresa', 'pinza'], 21)
    ) as t(nombre, palabras, orden)
   where not exists (select 1 from piefirme.tipos_producto x where x.organizacion_id = v_org and lower(btrim(x.nombre)) = lower(t.nombre));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function piefirme.tipos_producto_sugeridos() from public, anon;
grant execute on function piefirme.tipos_producto_sugeridos() to authenticated;

-- Tipos con cuántos productos (activos y totales) para la pantalla de administración.
create or replace view piefirme.prp_tipos_producto with (security_invoker = true) as
select t.id, t.organizacion_id, t.nombre, t.palabras_clave, t.orden, t.activo, t.created_at, t.updated_at,
       (select count(*) from piefirme.productos p where p.tipo_producto_id = t.id) as productos,
       (select count(*) from piefirme.productos p where p.tipo_producto_id = t.id and p.estado <> 'pausado') as productos_activos
  from piefirme.tipos_producto t;
revoke all on piefirme.prp_tipos_producto from public, anon;
grant select on piefirme.prp_tipos_producto to authenticated;

-- ───────────────────────────── prp_productos: mismas columnas de 331 y, AL FINAL, tipo_producto_id y tipo_producto ─────────────────────────────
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
    p.precio_hereda,
    p.tipo_producto_id,
    tp.nombre AS tipo_producto
   FROM ((piefirme.productos p
     LEFT JOIN ( SELECT DISTINCT ON (pr.producto_id) pr.producto_id,
            (pr.precio)::numeric AS precio
           FROM piefirme.precios pr
          WHERE ((pr.item_tipo = 'producto'::text) AND (pr.sede_id IS NULL) AND (pr.producto_id IS NOT NULL) AND (pr.vigente_desde <= ( SELECT piefirme_app.hoy_org(piefirme_app.org_id()) AS hoy_org)) AND ((pr.vigente_hasta IS NULL) OR (pr.vigente_hasta >= ( SELECT piefirme_app.hoy_org(piefirme_app.org_id()) AS hoy_org))))
          ORDER BY pr.producto_id, pr.vigente_desde DESC) pv ON ((pv.producto_id = p.id)))
     LEFT JOIN piefirme.tipos_producto tp ON ((tp.id = p.tipo_producto_id)));

notify pgrst, 'reload schema';
