-- 338 · TARIFARIO de pedidos especiales (zapatos, plantillas y arreglos ortopédicos) capturado por PARÁMETROS.
-- No es un catálogo de productos: el precio sale de la combinación elegida (familia · concepto · talla · variante), como en la hoja de precios del dueño:
--   zapato/tenis ortopédico  → rango de talla × {sin adaptaciones, con adaptaciones, horma inversa, horma inversa con adaptaciones}
--   zapato para diabético    → rango de talla × {estándar, medidas especiales}
--   arreglos ortopédicos     → concepto (virón y cuña, cambio de suelas…) · algunos se cobran por centímetro
--   plantillas               → material (pelite, piel, plastazote…) · alce por centímetro · toma de molde
--   otros                    → espuma, charcotte, con receta, medidas especiales (liquidan al 100 %) y el CASO ESPECIAL con descripción y monto abiertos.
-- Un precio nulo significa «lo fija el propietario al aprobar el pedido». `liquida_100`: el pedido se paga completo antes de pedirlo al proveedor.
-- Solo administración edita (RPC); todos los roles de la clínica leen. Cada cambio de precio queda en un historial inmutable.
set search_path = piefirme, piefirme_app, extensions;

create or replace function piefirme_app.tipo_de_familia(p_familia text) returns text language sql immutable as
$$ select case p_familia when 'zapato_ortopedico' then 'zapato' when 'zapato_diabetico' then 'zapato' when 'plantilla' then 'plantilla' when 'arreglo' then 'aditamento' else 'otro' end $$;

create table if not exists piefirme.pedido_tarifas (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id),
  familia          text not null check (familia in ('zapato_ortopedico', 'zapato_diabetico', 'arreglo', 'plantilla', 'otro')),
  concepto         text not null check (btrim(concepto) <> ''),
  variante         text check (variante is null or variante ~ '^[a-z][a-z0-9_]*$'),
  talla_desde      numeric(4,1) check (talla_desde is null or talla_desde > 0),
  talla_hasta      numeric(4,1),
  unidad           text not null default 'pieza' check (unidad in ('pieza', 'centimetro', 'gramo', 'par')),
  precio           numeric(14,2) check (precio is null or precio >= 0),
  liquida_100      boolean not null default false,
  nota             text,
  orden            integer not null default 0,
  activa           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((talla_desde is null) = (talla_hasta is null)),
  check (talla_hasta is null or talla_hasta >= talla_desde)
);
create unique index if not exists pedido_tarifas_uq on piefirme.pedido_tarifas (organizacion_id, familia, concepto, coalesce(variante, ''), coalesce(talla_desde, -1));
create index if not exists pedido_tarifas_buscar_idx on piefirme.pedido_tarifas (organizacion_id, familia, activa);
create trigger t_upd before update on piefirme.pedido_tarifas for each row execute function piefirme_app.tocar_updated_at();

create table if not exists piefirme.pedido_tarifas_hist (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null,
  tarifa_id        uuid,
  accion           text not null,
  familia          text, concepto text, variante text, talla_desde numeric(4,1), talla_hasta numeric(4,1),
  precio_anterior  numeric(14,2),
  precio_nuevo     numeric(14,2),
  usuario_id       uuid,
  en               timestamptz not null default clock_timestamp()
);
create index if not exists pedido_tarifas_hist_idx on piefirme.pedido_tarifas_hist (organizacion_id, en desc);
create trigger t_inm_upd before update or delete on piefirme.pedido_tarifas_hist for each row execute function piefirme_app.c_inmutable();

create or replace function piefirme_app.pedido_tarifa_ai() returns trigger language plpgsql security definer
  set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into piefirme.pedido_tarifas_hist (organizacion_id, tarifa_id, accion, familia, concepto, variante, talla_desde, talla_hasta, precio_nuevo, usuario_id)
    values (new.organizacion_id, new.id, 'alta', new.familia, new.concepto, new.variante, new.talla_desde, new.talla_hasta, new.precio, auth.uid());
  elsif new.precio is distinct from old.precio or new.activa is distinct from old.activa then
    insert into piefirme.pedido_tarifas_hist (organizacion_id, tarifa_id, accion, familia, concepto, variante, talla_desde, talla_hasta, precio_anterior, precio_nuevo, usuario_id)
    values (new.organizacion_id, new.id, case when new.activa is distinct from old.activa then case when new.activa then 'activada' else 'desactivada' end else 'precio' end,
            new.familia, new.concepto, new.variante, new.talla_desde, new.talla_hasta, old.precio, new.precio, auth.uid());
  end if;
  return null;
end $$;
create trigger t_hist after insert or update on piefirme.pedido_tarifas for each row execute function piefirme_app.pedido_tarifa_ai();

-- ───────────── líneas del pedido: ligadas a la tarifa elegida (precio y parámetros congelados al solicitar) ─────────────
alter table piefirme.pedido_especial_lineas
  add column if not exists tarifa_id   uuid references piefirme.pedido_tarifas(id) on delete set null,
  add column if not exists parametros  jsonb not null default '{}'::jsonb,       -- {familia, concepto, variante, talla, unidad}: lo que se eligió, tal como se eligió
  add column if not exists por_cotizar boolean not null default false;           -- caso abierto: descripción libre y el propietario fija el monto
alter table piefirme.pedido_especial_lineas drop constraint if exists pedido_especial_lineas_precio_unitario_check;
alter table piefirme.pedido_especial_lineas add constraint pedido_especial_lineas_precio_unitario_check check (precio_unitario >= 0);

-- ───────────── lectura y escritura ─────────────
alter table piefirme.pedido_tarifas      enable row level security;
alter table piefirme.pedido_tarifas_hist enable row level security;
create policy pedido_tarifas_sel on piefirme.pedido_tarifas for select to authenticated using (
  organizacion_id = piefirme_app.org_id() and (piefirme_app.rol())::text = any ('{administrador,recepcion,podologo,supervisor}'::text[]));
create policy pedido_tarifas_hist_sel on piefirme.pedido_tarifas_hist for select to authenticated using (
  organizacion_id = piefirme_app.org_id() and (piefirme_app.rol())::text = any ('{administrador,supervisor}'::text[]));
revoke all on piefirme.pedido_tarifas, piefirme.pedido_tarifas_hist from public, anon, authenticated;
grant select on piefirme.pedido_tarifas, piefirme.pedido_tarifas_hist to authenticated;
grant all on piefirme.pedido_tarifas, piefirme.pedido_tarifas_hist to service_role;

-- Alta / edición de una tarifa (solo administración). p: {id?, familia, concepto, variante?, talla_desde?, talla_hasta?, unidad?, precio?, liquida_100?, nota?, orden?, activa?}
create or replace function piefirme.pedido_tarifa_guardar(p jsonb) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_id uuid := nullif(p ->> 'id', '')::uuid; v_precio numeric;
begin
  if not piefirme_app.es_admin() then raise exception 'solo administración edita las tarifas' using errcode = '42501'; end if;
  if not piefirme_app.org_activa() then raise exception 'la clínica está en solo lectura' using errcode = '42501'; end if;
  v_precio := nullif(p ->> 'precio', '')::numeric;
  if v_precio is not null and v_precio < 0 then raise exception 'el precio no puede ser negativo' using errcode = '22023'; end if;
  if v_id is null then
    insert into piefirme.pedido_tarifas (organizacion_id, familia, concepto, variante, talla_desde, talla_hasta, unidad, precio, liquida_100, nota, orden, activa)
    values (v_org, p ->> 'familia', btrim(p ->> 'concepto'), nullif(btrim(p ->> 'variante'), ''), nullif(p ->> 'talla_desde', '')::numeric, nullif(p ->> 'talla_hasta', '')::numeric,
            coalesce(nullif(p ->> 'unidad', ''), 'pieza'), v_precio, coalesce((p ->> 'liquida_100')::boolean, false), nullif(btrim(p ->> 'nota'), ''),
            coalesce((p ->> 'orden')::int, 0), coalesce((p ->> 'activa')::boolean, true))
    returning id into v_id;
  else
    update piefirme.pedido_tarifas set
      concepto = coalesce(nullif(btrim(p ->> 'concepto'), ''), concepto),
      variante = case when p ? 'variante' then nullif(btrim(p ->> 'variante'), '') else variante end,
      talla_desde = case when p ? 'talla_desde' then nullif(p ->> 'talla_desde', '')::numeric else talla_desde end,
      talla_hasta = case when p ? 'talla_hasta' then nullif(p ->> 'talla_hasta', '')::numeric else talla_hasta end,
      unidad = coalesce(nullif(p ->> 'unidad', ''), unidad),
      precio = case when p ? 'precio' then v_precio else precio end,
      liquida_100 = coalesce((p ->> 'liquida_100')::boolean, liquida_100),
      nota = case when p ? 'nota' then nullif(btrim(p ->> 'nota'), '') else nota end,
      orden = coalesce((p ->> 'orden')::int, orden),
      activa = coalesce((p ->> 'activa')::boolean, activa)
     where id = v_id and organizacion_id = v_org;
    if not found then raise exception 'tarifa inexistente' using errcode = 'PF404'; end if;
  end if;
  return v_id;
end $$;

-- Tarifas base de la hoja de precios (idempotente: no pisa lo que la clínica ya editó). Las llama la migración y el botón «Cargar tarifas base».
create or replace function piefirme_app.pedido_tarifas_sembrar(p_org uuid) returns integer
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare n integer := 0; r record; t record; v_o integer := 0;
begin
  -- zapatos y tenis ortopédicos: rango × {sin_adaptaciones, con_adaptaciones, horma_inversa, horma_inversa_adaptaciones}
  for r in select * from (values
      (12.0, 14.0, 1750, 2350, 1970, 2570), (14.5, 17.0, 1850, 2450, 1970, 2570), (17.5, 21.5, 1950, 2550, 2040, 2640),
      (22.0, 25.5, 1980, 2580, 2080, 2680), (26.0, 28.0, 2100, 2700, null, null), (28.5, 30.0, 2100, 2700, null, null)) as x(d, h, a, b, c, e) loop
    for t in select * from (values ('sin_adaptaciones', r.a), ('con_adaptaciones', r.b), ('horma_inversa', r.c), ('horma_inversa_adaptaciones', r.e)) as y(v, pr) where pr is not null loop
      v_o := v_o + 1;
      insert into piefirme.pedido_tarifas (organizacion_id, familia, concepto, variante, talla_desde, talla_hasta, precio, orden)
      values (p_org, 'zapato_ortopedico', 'Zapato o tenis ortopédico', t.v, r.d, r.h, t.pr, v_o) on conflict do nothing;
      n := n + 1;
    end loop;
  end loop;
  -- zapatos para diabético: rango × {estandar (precio nuevo), medidas_especiales}
  for r in select * from (values (22.0, 24.0, 2300, 4600), (24.5, 25.5, 2300, 4600), (26.0, 28.0, 2950, 4800), (28.5, 30.0, 2950, 4800)) as x(d, h, a, b) loop
    for t in select * from (values ('estandar', r.a), ('medidas_especiales', r.b)) as y(v, pr) loop
      v_o := v_o + 1;
      insert into piefirme.pedido_tarifas (organizacion_id, familia, concepto, variante, talla_desde, talla_hasta, precio, orden)
      values (p_org, 'zapato_diabetico', 'Zapato para diabético', t.v, r.d, r.h, t.pr, v_o) on conflict do nothing;
      n := n + 1;
    end loop;
  end loop;
  -- arreglos ortopédicos, plantillas y otros (concepto con precio fijo; unidad 'centimetro' = precio por cm)
  for r in select * from (values
      ('arreglo', 'Virón y cuña', 'pieza', 600, false, null), ('arreglo', 'Virón corrido', 'pieza', 600, false, null),
      ('arreglo', 'Compenso por centímetro', 'centimetro', 750, false, null), ('arreglo', 'Cambio de suelas', 'pieza', 950, false, null), ('arreglo', 'Antiderrapante', 'pieza', 450, false, null),
      ('plantilla', 'Plantilla de pelite', 'pieza', 1950, false, null), ('plantilla', 'Plantilla de piel', 'pieza', 1950, false, null),
      ('plantilla', 'Plantilla de plastazote o poron', 'pieza', 2000, false, null), ('plantilla', 'Plantilla deportiva o de resina', 'pieza', 2750, false, null),
      ('plantilla', 'Dona, herradura o alce', 'pieza', 450, false, null), ('plantilla', 'Alce por centímetro', 'centimetro', 500, false, null),
      ('plantilla', 'Plantilla de espuma feno', 'pieza', 3500, false, null),
      ('plantilla', 'Toma de molde', 'pieza', 2000, false, '$2,000 por pieza (confirmar con el dueño)'),
      ('otro', 'Espuma', 'pieza', 850, false, null), ('otro', 'Charcotte', 'pieza', 2500, false, null),
      ('otro', 'Plantilla con receta', 'pieza', null, true, 'Se liquida al 100 %; el propietario fija el monto'),
      ('otro', 'Medidas especiales', 'pieza', null, true, 'Se liquida al 100 %; el propietario fija el monto'),
      ('otro', 'Ortoplastia (hasta 17 g)', 'pieza', null, false, 'Hasta 17 g; el propietario fija el monto (confirmar tarifa)'),
      ('otro', 'Caso especial (descripción y monto abiertos)', 'pieza', null, false, 'El pedido describe el caso con sus palabras y el propietario fija el monto')
    ) as x(fam, con, uni, pr, liq, nt) loop
    v_o := v_o + 1;
    insert into piefirme.pedido_tarifas (organizacion_id, familia, concepto, unidad, precio, liquida_100, nota, orden)
    values (p_org, r.fam, r.con, r.uni, r.pr, r.liq, r.nt, v_o) on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function piefirme.pedido_tarifas_cargar_base() returns integer
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() then raise exception 'solo administración carga las tarifas base' using errcode = '42501'; end if;
  return piefirme_app.pedido_tarifas_sembrar(piefirme_app.org_id());
end $$;

-- Siembra para las clínicas existentes (el catálogo es configuración de la organización, no código)
do $$
declare o record;
begin
  for o in select id from piefirme.organizaciones loop perform piefirme_app.pedido_tarifas_sembrar(o.id); end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array['piefirme.pedido_tarifa_guardar(jsonb)', 'piefirme.pedido_tarifas_cargar_base()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['piefirme_app.pedido_tarifas_sembrar(uuid)', 'piefirme_app.tipo_de_familia(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
