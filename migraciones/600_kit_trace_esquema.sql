-- 600 · KIT TRACE (1/4) · ESQUEMA: kits individuales con folio y token QR, lotes armados con receta, remisiones, lecturas y arqueos por folio.
-- Fuente: docs/KIT_TRACE.md (propuesta RANNIX dic-2026). Ataca el robo «por servicios» de Pie Clinic: se abre el kit de una extracción y se cobra una
-- curación, el servicio se cobra por fuera sin nota, o el kit desaparece del anaquel.
--   · kit_tipo: qué servicio consume el kit (uno por servicio). La RECETA no es tabla nueva: es ctl_consumo_esperado de ese servicio (Auditoría F5.5).
--   · kit_lote: lo arma el almacén (Centenario); guarda la receta congelada (cantidades). El COSTO vive aparte en kit_lote_costo (solo administrador y supervisor).
--   · kit: folio legible (EXT-26-L014-0037 = tipo, año, lote, pieza) y estado armado → enviado → recibido → usado → cobrado.
--   · kit_token: el código aleatorio del QR (128 bits). NADIE lo lee por la API: solo la RPC de etiquetas, mientras el kit sigue armado.
--   · kit_remision: el envío a la sucursal (se arma sola al escanear) y su recepción firmada (como la de traspasos, 470–471).
--   · kit_lectura: TODA lectura del QR, aceptada o rechazada, con usuario y hora del servidor (solo inserción).
--   · kit_arqueo / kit_arqueo_kit: arqueo sorpresa por folio de la supervisora (solo administrador y supervisor).
--   · movimientos_inventario gana el tipo 'armado_kit' (salida de insumos al armar). No cuenta como consumo de la sucursal en el cuadre F3.4.
-- Todo se escribe por RPC SECURITY DEFINER (601–603): la app solo tiene SELECT y el RLS filtra por organización, rol y sucursal.
-- Depende de: 001, 020, 026, 040, 200, 230 (ctl_consumo_esperado.activo), 281 (ctl_o_salidas_insumo), 350–351 (roles operario/encargado).
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── inventario: salida por armado de kit ─────────────────────────────
alter table piefirme.movimientos_inventario drop constraint if exists movimientos_inventario_tipo_check;
alter table piefirme.movimientos_inventario add constraint movimientos_inventario_tipo_check check (tipo in ('compra', 'venta', 'traspaso_salida', 'traspaso_entrada', 'merma', 'conteo', 'ajuste',
  'consumo_consulta', 'devolucion_proveedor', 'devolucion_cliente', 'armado_kit'));
alter table piefirme.movimientos_inventario drop constraint if exists movimientos_inventario_check;
alter table piefirme.movimientos_inventario add constraint movimientos_inventario_check check (
     (tipo in ('compra', 'traspaso_entrada', 'devolucion_cliente') and cantidad > 0)
  or (tipo in ('venta', 'traspaso_salida', 'merma', 'consumo_consulta', 'devolucion_proveedor', 'armado_kit') and cantidad < 0)
  or tipo in ('conteo', 'ajuste'));

-- El insumo que sale de Centenario para armar kits no es consumo de servicios de Centenario: el cuadre de insumos (F3.4/F5.5) lo excluye, igual que un traspaso.
create or replace function piefirme_app.ctl_o_salidas_insumo(p_org uuid, p_sedes uuid[], p_insumos uuid[], p_ini timestamptz, p_fin timestamptz)
returns table (sucursal_id uuid, producto_id uuid, tipo text, cantidad numeric, fecha timestamptz)
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select m.sede_id, m.producto_id, m.tipo, -m.cantidad, m.fecha
    from piefirme.movimientos_inventario m
   where m.organizacion_id = p_org and m.sede_id = any (p_sedes) and m.producto_id = any (p_insumos) and m.cantidad < 0
     and m.tipo not in ('traspaso_salida', 'devolucion_proveedor', 'armado_kit') and m.fecha >= p_ini and m.fecha < p_fin
$$;
revoke all on function piefirme_app.ctl_o_salidas_insumo(uuid, uuid[], uuid[], timestamptz, timestamptz) from public, anon, authenticated;

-- ───────────────────────────── tipos de kit ─────────────────────────────
create table if not exists piefirme.kit_tipo (
  id                 uuid primary key default gen_random_uuid(),
  organizacion_id    uuid not null references piefirme.organizaciones(id) on delete cascade,
  codigo             text not null check (codigo ~ '^[A-Z]{2,5}$'),                 -- va en el folio: EXT, CUR, QRP…
  nombre             text not null check (length(btrim(nombre)) between 2 and 80),
  servicio_id        uuid not null references piefirme.servicios(id),               -- el servicio que consume el kit: su receta es ctl_consumo_esperado
  precio_referencia  numeric(14,2) not null default 0 check (precio_referencia >= 0), -- valuación si el servicio no tiene precio de catálogo vigente
  activo             boolean not null default true,
  nota               text,
  creado_en          timestamptz not null default now(),
  creado_por         uuid,
  actualizado_en     timestamptz not null default now(),
  unique (organizacion_id, codigo),
  unique (organizacion_id, servicio_id)                                             -- un servicio = un tipo de kit (amarre de Caja y alerta «cobro sin kit»)
);

-- ───────────────────────────── folios consecutivos (lote, remisión, arqueo) ─────────────────────────────
create table if not exists piefirme.kit_folio_seq (
  organizacion_id uuid not null references piefirme.organizaciones(id) on delete cascade,
  serie           text not null check (serie in ('LOTE', 'REM', 'ARQ')),
  anio            integer not null,
  ultimo          integer not null default 0,
  primary key (organizacion_id, serie, anio)
);

-- ───────────────────────────── lotes ─────────────────────────────
create table if not exists piefirme.kit_lote (
  id                 uuid primary key default gen_random_uuid(),
  organizacion_id    uuid not null references piefirme.organizaciones(id) on delete cascade,
  folio              text not null,                                     -- EXT-26-L014
  anio               integer not null,
  numero             integer not null,
  kit_tipo_id        uuid not null references piefirme.kit_tipo(id),
  sede_id            uuid not null references piefirme.sedes(id),       -- dónde se armó (Centenario)
  cantidad           integer not null check (cantidad between 1 and 500),
  receta             jsonb not null default '[]'::jsonb,                -- [{producto_id, nombre, por_kit, total}] congelada al armar (sin costos)
  insumo_insuficiente boolean not null default false,                   -- se armó sin existencia suficiente (solo el administrador lo permite)
  nota               text,
  creado_en          timestamptz not null default now(),
  creado_por         uuid,
  unique (organizacion_id, folio),
  unique (organizacion_id, anio, numero)
);
create index if not exists kit_lote_sede_idx on piefirme.kit_lote (organizacion_id, sede_id, creado_en desc);

-- Costo real del lote (receta × costo promedio al momento de armar). Separado para que el RLS lo cierre a administrador y supervisor.
create table if not exists piefirme.kit_lote_costo (
  lote_id            uuid primary key references piefirme.kit_lote(id) on delete cascade,
  organizacion_id    uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id            uuid not null references piefirme.sedes(id),
  detalle            jsonb not null default '[]'::jsonb,                -- [{producto_id, por_kit, costo_unitario, costo_por_kit}]
  costo_kit          numeric(14,4) not null default 0 check (costo_kit >= 0),
  costo_total        numeric(14,2) not null default 0 check (costo_total >= 0),
  creado_en          timestamptz not null default now()
);

-- ───────────────────────────── remisiones (envío y recepción) ─────────────────────────────
create table if not exists piefirme.kit_remision (
  id                  uuid primary key default gen_random_uuid(),
  organizacion_id     uuid not null references piefirme.organizaciones(id) on delete cascade,
  folio               text not null,                                    -- KR-26-0001
  sede_origen_id      uuid not null references piefirme.sedes(id),
  sede_destino_id     uuid not null references piefirme.sedes(id),
  estado              text not null default 'armando' check (estado in ('armando', 'enviada', 'recibida', 'recibida_con_faltantes', 'cancelada')),
  nota                text,
  enviada_en          timestamptz,
  enviada_por         uuid,
  entrego_nombre      text,
  recibida_en         timestamptz,
  recibida_por        uuid,
  recibio_nombre      text,
  recibio_perfil_id   uuid references piefirme.perfiles(id) on delete set null,
  recibio_empleado_id uuid references piefirme.empleados(id) on delete set null,
  recibio_firma_path  text,
  recibio_nota        text,
  kits_enviados       integer not null default 0,
  kits_recibidos      integer not null default 0,
  caso_id             uuid,                                             -- ctl_caso diferencia_kits si llegó incompleta
  creado_en           timestamptz not null default now(),
  creado_por          uuid,
  unique (organizacion_id, folio),
  check (sede_origen_id <> sede_destino_id),
  check (estado not in ('enviada', 'recibida', 'recibida_con_faltantes') or enviada_en is not null),
  check (estado not in ('recibida', 'recibida_con_faltantes') or (recibida_en is not null and recibio_firma_path is not null and nullif(btrim(recibio_nombre), '') is not null))
);
create index if not exists kit_remision_destino_idx on piefirme.kit_remision (organizacion_id, sede_destino_id, estado);
create index if not exists kit_remision_origen_idx on piefirme.kit_remision (organizacion_id, sede_origen_id, estado);

-- ───────────────────────────── kits ─────────────────────────────
create table if not exists piefirme.kit (
  id                 uuid primary key default gen_random_uuid(),
  organizacion_id    uuid not null references piefirme.organizaciones(id) on delete cascade,
  lote_id            uuid not null references piefirme.kit_lote(id),
  kit_tipo_id        uuid not null references piefirme.kit_tipo(id),
  pieza              integer not null check (pieza between 1 and 9999),
  folio              text not null,                                     -- EXT-26-L014-0037: solo sirve para buscar
  estado             text not null default 'armado' check (estado in ('armado', 'enviado', 'recibido', 'usado', 'cobrado')),
  sede_id            uuid not null references piefirme.sedes(id),       -- quién lo custodia: armado/enviado = origen · recibido en adelante = la sucursal
  remision_id        uuid references piefirme.kit_remision(id),
  enviado_en         timestamptz,
  recibido_en        timestamptz,
  recibido_por       uuid,
  paciente_id        uuid references piefirme.pacientes(id) on delete set null,
  cita_id            uuid references piefirme.citas(id) on delete set null,
  usado_por          uuid,
  usado_en           timestamptz,
  venta_id           uuid,                                              -- ticket en el que entró (mientras no se cancele)
  venta_linea_id     uuid,
  cobrado_en         timestamptz,
  no_localizado_desde timestamptz,                                      -- faltó en un arqueo o en una recepción; se limpia con la siguiente lectura aceptada
  creado_en          timestamptz not null default now(),
  creado_por         uuid,
  actualizado_en     timestamptz not null default now(),
  unique (organizacion_id, folio),
  unique (lote_id, pieza),
  check (estado not in ('usado', 'cobrado') or (usado_en is not null and usado_por is not null and (paciente_id is not null or cita_id is not null))),
  check (estado <> 'cobrado' or (cobrado_en is not null and venta_id is not null)),
  check (estado not in ('recibido', 'usado', 'cobrado') or recibido_en is not null)
);
create index if not exists kit_sede_estado_idx on piefirme.kit (organizacion_id, sede_id, estado);
create index if not exists kit_remision_idx on piefirme.kit (remision_id) where remision_id is not null;
create index if not exists kit_venta_idx on piefirme.kit (venta_id) where venta_id is not null;
create index if not exists kit_usado_idx on piefirme.kit (organizacion_id, usado_en) where estado = 'usado';
create index if not exists kit_lote_idx on piefirme.kit (lote_id);

create table if not exists piefirme.kit_token (
  kit_id           uuid primary key references piefirme.kit(id) on delete cascade,
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  token            text not null unique check (token ~ '^[0-9a-f]{32}$')
);

-- ───────────────────────────── lecturas (solo inserción) ─────────────────────────────
create table if not exists piefirme.kit_lectura (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  kit_id           uuid references piefirme.kit(id),                   -- null = código desconocido
  folio            text,
  token_parcial    text,                                                -- 6 primeros caracteres de lo leído (nunca el token completo)
  accion           text not null check (accion in ('armado', 'envio', 'retiro_envio', 'recepcion', 'uso', 'caja', 'retiro_caja', 'cobro', 'cobro_cancelado', 'arqueo', 'etiquetas')),
  resultado        text not null check (resultado in ('aceptada', 'rechazada')),
  motivo           text,
  estado_antes     text,
  estado_despues   text,
  sede_id          uuid,
  usuario_id       uuid,
  referencia_tipo  text,
  referencia_id    uuid,
  detalle          jsonb not null default '{}'::jsonb,
  hora_cliente     timestamptz,
  creado_en        timestamptz not null default now()
);
create index if not exists kit_lectura_kit_idx on piefirme.kit_lectura (kit_id, creado_en desc);
create index if not exists kit_lectura_org_idx on piefirme.kit_lectura (organizacion_id, creado_en desc);
create index if not exists kit_lectura_rech_idx on piefirme.kit_lectura (organizacion_id, creado_en desc) where resultado = 'rechazada';

-- ───────────────────────────── arqueo por folio ─────────────────────────────
create table if not exists piefirme.kit_arqueo (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  folio            text not null,                                       -- KA-26-0001
  sede_id          uuid not null references piefirme.sedes(id),
  estado           text not null default 'abierto' check (estado in ('abierto', 'cerrado', 'cancelado')),
  esperados        integer not null default 0,
  encontrados      integer not null default 0,
  faltantes        integer not null default 0,
  ajenos           integer not null default 0,
  usados_durante   integer not null default 0,
  valor_faltante   numeric(14,2) not null default 0,
  firma_path       text,
  nota             text,
  abierto_por      uuid,
  abierto_en       timestamptz not null default now(),
  cerrado_por      uuid,
  cerrado_en       timestamptz,
  caso_id          uuid,
  creado_en        timestamptz not null default now(),
  creado_por       uuid,
  unique (organizacion_id, folio),
  check (estado <> 'cerrado' or (cerrado_en is not null and firma_path is not null))
);
create unique index if not exists kit_arqueo_uno_abierto on piefirme.kit_arqueo (sede_id) where estado = 'abierto';

create table if not exists piefirme.kit_arqueo_kit (
  arqueo_id        uuid not null references piefirme.kit_arqueo(id) on delete cascade,
  kit_id           uuid not null references piefirme.kit(id),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  esperado         boolean not null,                                    -- estaba «recibido» en la sucursal al abrir el arqueo
  encontrado       boolean not null default false,
  leido_en         timestamptz,
  resultado        text check (resultado in ('encontrado', 'faltante', 'usado_durante', 'otra_sucursal', 'ya_usado', 'en_transito', 'sin_recibir')),
  precio           numeric(14,2),
  primary key (arqueo_id, kit_id)
);

-- ───────────────────────────── sellado y protección ─────────────────────────────
-- Hora y autor los pone el servidor.
create or replace function piefirme_app.kit_trg_sellar() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  new.creado_en := now();
  if tg_table_name <> 'kit_lectura' then new.creado_por := coalesce(auth.uid(), new.creado_por);
  else new.usuario_id := coalesce(auth.uid(), new.usuario_id); end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['kit_tipo', 'kit_lote', 'kit_remision', 'kit', 'kit_lectura', 'kit_arqueo'] loop
    execute format('drop trigger if exists t_00_sellar on piefirme.%I', t);
    execute format('create trigger t_00_sellar before insert on piefirme.%I for each row execute function piefirme_app.kit_trg_sellar()', t);
  end loop;
end $$;

-- Solo inserción (lecturas y costo del lote): nada se edita ni se borra. Salida única: baja en cascada de la clínica o purga de datos de prueba.
create or replace function piefirme_app.kit_trg_inmutable() returns trigger
language plpgsql set search_path = piefirme, piefirme_app, pg_temp as $$
begin
  if tg_op = 'DELETE' and (pg_trigger_depth() > 1 or coalesce(current_setting('app.ctl_purga', true), '') = 'on') then return old; end if;
  raise exception 'Los registros de % son evidencia de Kit Trace y no se modifican ni se borran.', tg_table_name using errcode = 'PF403';
end $$;
drop trigger if exists t_10_inmutable on piefirme.kit_lectura;
create trigger t_10_inmutable before update or delete on piefirme.kit_lectura for each row execute function piefirme_app.kit_trg_inmutable();
drop trigger if exists t_10_inmutable on piefirme.kit_lote_costo;
create trigger t_10_inmutable before update or delete on piefirme.kit_lote_costo for each row execute function piefirme_app.kit_trg_inmutable();
drop trigger if exists t_10_inmutable on piefirme.kit_token;
create trigger t_10_inmutable before update or delete on piefirme.kit_token for each row execute function piefirme_app.kit_trg_inmutable();

-- Tablas con estado: solo cambian dentro de una RPC de Kit Trace (app.kit_rpc), sin tocar identidad y con transiciones válidas.
create or replace function piefirme_app.kit_trg_estado() returns trigger
language plpgsql set search_path = piefirme, piefirme_app, pg_temp as $$
declare k text; v_fijos text[]; v_ok boolean; v_a text; v_n text; v_folio text;
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 or coalesce(current_setting('app.ctl_purga', true), '') = 'on' then return old; end if;
    raise exception 'Los registros de % no se borran: son evidencia de Kit Trace.', tg_table_name using errcode = 'PF403';
  end if;
  if coalesce(current_setting('app.kit_rpc', true), '') <> 'on' then
    raise exception 'Los registros de % solo cambian con las operaciones de Kit Trace (escaneo).', tg_table_name using errcode = 'PF403';
  end if;
  v_fijos := case tg_table_name
    when 'kit' then array['id', 'organizacion_id', 'lote_id', 'kit_tipo_id', 'pieza', 'folio', 'creado_en', 'creado_por']
    when 'kit_lote' then array['id', 'organizacion_id', 'folio', 'anio', 'numero', 'kit_tipo_id', 'sede_id', 'cantidad', 'receta', 'creado_en', 'creado_por']
    when 'kit_remision' then array['id', 'organizacion_id', 'folio', 'sede_origen_id', 'sede_destino_id', 'creado_en', 'creado_por']
    when 'kit_arqueo' then array['id', 'organizacion_id', 'folio', 'sede_id', 'esperados', 'abierto_por', 'abierto_en', 'creado_en', 'creado_por']
    when 'kit_arqueo_kit' then array['arqueo_id', 'kit_id', 'organizacion_id', 'esperado']
    else array['id', 'organizacion_id'] end;
  foreach k in array v_fijos loop
    if (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
      raise exception 'El campo % de % no se puede cambiar.', k, tg_table_name using errcode = 'PF403';
    end if;
  end loop;
  -- kit_arqueo_kit no tiene «estado»: se lee por jsonb para que la expresión no falle en esa tabla
  v_a := to_jsonb(old) ->> 'estado'; v_n := to_jsonb(new) ->> 'estado'; v_folio := to_jsonb(old) ->> 'folio';
  if v_a is distinct from v_n then
    if tg_table_name = 'kit' then
      v_ok := (v_a, v_n) in (('armado', 'enviado'), ('enviado', 'armado'), ('enviado', 'recibido'), ('armado', 'recibido'),
                             ('recibido', 'usado'), ('usado', 'cobrado'), ('cobrado', 'usado'));
      if not v_ok then raise exception 'Transición no permitida del kit %: % → %', v_folio, v_a, v_n using errcode = 'PF409'; end if;
    elsif tg_table_name = 'kit_remision' then
      v_ok := (v_a, v_n) in (('armando', 'enviada'), ('armando', 'cancelada'), ('enviada', 'recibida'), ('enviada', 'recibida_con_faltantes'));
      if not v_ok then raise exception 'Transición no permitida de la remisión %: % → %', v_folio, v_a, v_n using errcode = 'PF409'; end if;
    elsif tg_table_name = 'kit_arqueo' then
      if v_a <> 'abierto' then raise exception 'El arqueo % ya está %: no se modifica.', v_folio, v_a using errcode = 'PF409'; end if;
    end if;
  end if;
  if tg_table_name in ('kit', 'kit_tipo') then new.actualizado_en := now(); end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['kit_tipo', 'kit_lote', 'kit_remision', 'kit', 'kit_arqueo', 'kit_arqueo_kit'] loop
    execute format('drop trigger if exists t_10_estado on piefirme.%I', t);
    execute format('create trigger t_10_estado before update or delete on piefirme.%I for each row execute function piefirme_app.kit_trg_estado()', t);
  end loop;
end $$;

-- ───────────────────────────── seguridad: RLS de lectura; escritura solo por RPC ─────────────────────────────
-- ¿Ve el kit? administrador y supervisor de sus sucursales; la sucursal que lo custodia o a la que va en camino.
create or replace function piefirme_app.kit_es_revisor() returns boolean
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(piefirme_app.rol()::text in ('administrador', 'supervisor'), false)
$$;

do $$
declare t text;
begin
  foreach t in array array['kit_tipo', 'kit_folio_seq', 'kit_lote', 'kit_lote_costo', 'kit_remision', 'kit', 'kit_token', 'kit_lectura', 'kit_arqueo', 'kit_arqueo_kit'] loop
    execute format('alter table piefirme.%I enable row level security', t);
    execute format('revoke all on table piefirme.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on table piefirme.%I from authenticated', t);
    execute format('drop policy if exists %I on piefirme.%I', t || '_sel', t);
  end loop;
  -- el token y los contadores no se leen por la API
  revoke all on table piefirme.kit_token from authenticated;
  revoke all on table piefirme.kit_folio_seq from authenticated;
  foreach t in array array['kit_tipo', 'kit_lote', 'kit_lote_costo', 'kit_remision', 'kit', 'kit_lectura', 'kit_arqueo', 'kit_arqueo_kit'] loop
    execute format('grant select on table piefirme.%I to authenticated', t);
  end loop;
end $$;

create policy kit_tipo_sel on piefirme.kit_tipo for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()));
create policy kit_lote_sel on piefirme.kit_lote for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and piefirme_app.puede_sede(sede_id));
create policy kit_lote_costo_sel on piefirme.kit_lote_costo for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and (select piefirme_app.kit_es_revisor()) and piefirme_app.puede_sede(sede_id));
create policy kit_remision_sel on piefirme.kit_remision for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and (piefirme_app.puede_sede(sede_origen_id) or piefirme_app.puede_sede(sede_destino_id)));
create policy kit_sel on piefirme.kit for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id())
         and (piefirme_app.puede_sede(sede_id)
              or (remision_id is not null and exists (select 1 from piefirme.kit_remision r where r.id = kit.remision_id and piefirme_app.puede_sede(r.sede_destino_id)))));
create policy kit_lectura_sel on piefirme.kit_lectura for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and (select piefirme_app.kit_es_revisor()) and (sede_id is null or piefirme_app.puede_sede(sede_id)));
-- el arqueo es del supervisor y del dueño: la sucursal nunca ve qué folios faltaron (captura a ciegas, D5 de Auditoría)
create policy kit_arqueo_sel on piefirme.kit_arqueo for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and (select piefirme_app.kit_es_revisor()) and piefirme_app.puede_sede(sede_id));
create policy kit_arqueo_kit_sel on piefirme.kit_arqueo_kit for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and (select piefirme_app.kit_es_revisor())
         and exists (select 1 from piefirme.kit_arqueo a where a.id = kit_arqueo_kit.arqueo_id and piefirme_app.puede_sede(a.sede_id)));

revoke all on function piefirme_app.kit_es_revisor() from public, anon;
grant execute on function piefirme_app.kit_es_revisor() to authenticated;   -- lo usan las políticas
revoke all on function piefirme_app.kit_trg_sellar() from public, anon, authenticated;

notify pgrst, 'reload schema';
