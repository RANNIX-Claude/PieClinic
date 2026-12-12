-- 390 · RH · Expediente completo del empleado (estándar IRP): contratos, capacitación, evaluaciones de desempeño,
-- beneficios e historial laboral (ingreso, cambios de puesto/sede, promociones, reconocimientos, actas, baja).
-- Completa lo que ya existía (050–052: empleados, documentos, sueldo, asistencia, vacaciones, incidencias, nómina, comisiones).
-- Seguridad igual que empleado_documentos: el administrador ve y escribe; la persona ve lo suyo (empleado_id()).
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── contratos ─────────────────────────────
create table piefirme.empleado_contratos (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  empleado_id      uuid not null references piefirme.empleados(id) on delete cascade,
  folio            text,
  tipo             text not null check (tipo in ('prueba', 'capacitacion_inicial', 'determinado', 'indeterminado', 'honorarios')),
  puesto           text,
  sede_id          uuid references piefirme.sedes(id),
  fecha_inicio     date not null,
  fecha_fin        date,                                   -- null = sin vencimiento
  salario_periodo  numeric(14,2),
  periodicidad     text check (periodicidad is null or periodicidad in ('semanal', 'quincenal', 'mensual')),
  comisiones       text,                                   -- descripción del esquema de comisiones pactado
  jornada          text,
  estado           text not null default 'vigente' check (estado in ('vigente', 'concluido', 'rescindido')),
  documento_id     uuid references piefirme.empleado_documentos(id) on delete set null,   -- PDF firmado
  notas            text,
  created_at       timestamptz not null default now(),
  check (fecha_fin is null or fecha_fin >= fecha_inicio)
);
create index on piefirme.empleado_contratos (organizacion_id, empleado_id, fecha_inicio desc);

-- ───────────────────────────── capacitación ─────────────────────────────
create table piefirme.empleado_capacitaciones (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  empleado_id      uuid not null references piefirme.empleados(id) on delete cascade,
  curso            text not null,
  institucion      text,
  modalidad        text check (modalidad is null or modalidad in ('interna', 'externa', 'en_linea')),
  fecha_inicio     date not null,
  fecha_fin        date,
  horas            numeric(6,1),
  calificacion     numeric(5,2),
  costo            numeric(14,2),
  constancia       boolean not null default false,          -- DC-3 / diploma entregado
  estado           text not null default 'concluida' check (estado in ('programada', 'en_curso', 'concluida', 'no_acreditada')),
  notas            text,
  created_at       timestamptz not null default now()
);
create index on piefirme.empleado_capacitaciones (organizacion_id, empleado_id, fecha_inicio desc);

-- ───────────────────────────── evaluaciones de desempeño ─────────────────────────────
create table piefirme.empleado_evaluaciones (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  empleado_id      uuid not null references piefirme.empleados(id) on delete cascade,
  fecha            date not null,
  periodo          text not null,                          -- p. ej. «2026-S1», «Anual 2025»
  evaluador        text,
  calificacion     numeric(5,2) check (calificacion is null or calificacion between 0 and 100),
  nivel            text check (nivel is null or nivel in ('sobresaliente', 'satisfactorio', 'en_desarrollo', 'insuficiente')),
  competencias     jsonb not null default '{}'::jsonb,       -- { "atencion": 92, "puntualidad": 85, ... }
  fortalezas       text,
  areas_mejora     text,
  metas            text,
  created_at       timestamptz not null default now()
);
create index on piefirme.empleado_evaluaciones (organizacion_id, empleado_id, fecha desc);

-- ───────────────────────────── beneficios ─────────────────────────────
create table piefirme.empleado_beneficios (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  empleado_id      uuid not null references piefirme.empleados(id) on delete cascade,
  tipo             text not null,                          -- vales de despensa, seguro de gastos médicos, uniformes, fondo de ahorro…
  descripcion      text,
  monto            numeric(14,2),
  periodicidad     text,                                   -- mensual, anual, única…
  fecha_inicio     date not null,
  fecha_fin        date,
  activo           boolean not null default true,
  created_at       timestamptz not null default now()
);
create index on piefirme.empleado_beneficios (organizacion_id, empleado_id);

-- ───────────────────────────── historial laboral ─────────────────────────────
create table piefirme.empleado_historial (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  empleado_id      uuid not null references piefirme.empleados(id) on delete cascade,
  fecha            date not null,
  tipo             text not null check (tipo in ('ingreso', 'cambio_puesto', 'cambio_sede', 'promocion', 'reconocimiento', 'acta_administrativa', 'cambio_esquema', 'baja', 'reingreso', 'otro')),
  descripcion      text not null,
  valor_anterior   text,
  valor_nuevo      text,
  registrado_por   uuid default auth.uid(),
  created_at       timestamptz not null default now()
);
create index on piefirme.empleado_historial (organizacion_id, empleado_id, fecha desc);

-- ───────────────────────────── auditoría y RLS ─────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['empleado_contratos', 'empleado_capacitaciones', 'empleado_evaluaciones', 'empleado_beneficios', 'empleado_historial'] loop
    execute format('create trigger t_aud after insert or update or delete on piefirme.%I for each row execute function piefirme_app.auditar()', t);
    execute format('alter table piefirme.%I enable row level security', t);
    execute format($p$create policy %1$s_sel on piefirme.%1$I for select to authenticated
      using (organizacion_id = piefirme_app.org_id() and (piefirme_app.es_admin() or empleado_id = piefirme_app.empleado_id()))$p$, t);
    execute format($p$create policy %1$s_ins on piefirme.%1$I for insert to authenticated
      with check (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin() and piefirme_app.org_activa())$p$, t);
    execute format($p$create policy %1$s_upd on piefirme.%1$I for update to authenticated
      using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin())
      with check (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin() and piefirme_app.org_activa())$p$, t);
    execute format($p$create policy %1$s_del on piefirme.%1$I for delete to authenticated
      using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin() and piefirme_app.org_activa())$p$, t);
    execute format('grant select, insert, update, delete on piefirme.%I to authenticated', t);
  end loop;
end $$;

-- ───────────────────────────── vistas prp_* ─────────────────────────────
create or replace view piefirme.prp_empleado_contratos with (security_invoker = true) as
select c.id, c.organizacion_id, c.empleado_id, c.folio, c.tipo, c.puesto, c.sede_id, s.nombre as sede_nombre,
       c.fecha_inicio, c.fecha_fin, c.salario_periodo, c.periodicidad, c.comisiones, c.jornada, c.estado,
       c.documento_id, d.storage_path as documento_path, d.nombre as documento_nombre, c.notas, c.created_at
  from piefirme.empleado_contratos c
  left join piefirme.sedes s on s.id = c.sede_id
  left join piefirme.empleado_documentos d on d.id = c.documento_id;

create or replace view piefirme.prp_empleado_capacitaciones with (security_invoker = true) as
select * from piefirme.empleado_capacitaciones;

create or replace view piefirme.prp_empleado_evaluaciones with (security_invoker = true) as
select * from piefirme.empleado_evaluaciones;

create or replace view piefirme.prp_empleado_beneficios with (security_invoker = true) as
select * from piefirme.empleado_beneficios;

create or replace view piefirme.prp_empleado_historial with (security_invoker = true) as
select * from piefirme.empleado_historial;

grant select on piefirme.prp_empleado_contratos, piefirme.prp_empleado_capacitaciones, piefirme.prp_empleado_evaluaciones,
                piefirme.prp_empleado_beneficios, piefirme.prp_empleado_historial to authenticated;

notify pgrst, 'reload schema';
