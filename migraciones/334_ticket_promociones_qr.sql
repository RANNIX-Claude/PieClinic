-- 334 · PROMOCIONES en el ticket + QR configurable por sucursal + espacio de corte.
-- Origen: módulo de promociones de IwolPark (campañas con vigencia, horario, día y cupo; se imprimen al pie del ticket y registran su impacto).
--   · sedes.ticket_qr_url: a dónde lleva el QR impreso (promociones, página de la clínica, reservar cita, etc.). Admite {folio} y {token}.
--   · sedes.ticket_qr_leyenda: texto bajo el QR. sedes.ticket_espacio_corte: líneas en blanco al final para liberar el corte.
--   · promociones: las crea el administrador; sede_id nulo = todas las sucursales. «imprimir_en_ticket» decide si salen en el ticket.
--   · promocion_impactos: una fila por ticket que imprimió la promoción (conteo y cupo).
set search_path = piefirme, piefirme_app, extensions;

alter table piefirme.sedes add column if not exists ticket_qr_url text;
alter table piefirme.sedes add column if not exists ticket_qr_leyenda text;
alter table piefirme.sedes add column if not exists ticket_espacio_corte integer not null default 6;
do $$ begin
  alter table piefirme.sedes add constraint sedes_ticket_qr_url_chk check (ticket_qr_url is null or ticket_qr_url ~* '^https?://\S+$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table piefirme.sedes add constraint sedes_ticket_espacio_corte_chk check (ticket_espacio_corte between 0 and 30);
exception when duplicate_object then null; end $$;

create table if not exists piefirme.promociones (
  id                  uuid primary key default gen_random_uuid(),
  organizacion_id     uuid not null references piefirme.organizaciones(id),
  sede_id             uuid references piefirme.sedes(id) on delete cascade,      -- nulo = todas las sucursales
  nombre              text not null check (btrim(nombre) <> ''),                 -- nombre interno de la campaña
  titulo              text not null check (btrim(titulo) <> ''),                 -- grande: «2×1», «20% DESC.»
  subtitulo           text,
  texto               text,
  codigo              text,                                                      -- código promocional opcional (se imprime en recuadro)
  fecha_inicio        date not null default current_date,
  fecha_fin           date not null,
  dias_semana         text[] not null default '{}',                              -- vacío = todos: Dom Lun Mar Mié Jue Vie Sáb
  hora_inicio         time not null default '00:00',
  hora_fin            time not null default '23:59',
  tope_impresiones    integer check (tope_impresiones is null or tope_impresiones > 0),
  impresiones         integer not null default 0,
  imprimir_en_ticket  boolean not null default true,
  activa              boolean not null default true,
  creado_por          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (fecha_fin >= fecha_inicio)
);
create index if not exists promociones_vigentes_idx on piefirme.promociones (organizacion_id, activa, fecha_fin);

create table if not exists piefirme.promocion_impactos (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id),
  promocion_id     uuid not null references piefirme.promociones(id) on delete cascade,
  venta_id         uuid,
  sede_id          uuid,
  impreso_por      uuid,
  created_at       timestamptz not null default now()
);
create index if not exists promocion_impactos_promo_idx on piefirme.promocion_impactos (promocion_id, created_at);

-- Registrar impacto: suma 1 de forma atómica y respeta el cupo (devuelve false si ya no hay cupo). Lo llama quien imprime el ticket.
create or replace function piefirme.registrar_impacto_promocion(p_promocion uuid, p_venta uuid default null, p_sede uuid default null) returns boolean
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); n integer;
begin
  if v_org is null then raise exception 'sin sesión' using errcode = 'PF401'; end if;
  update piefirme.promociones set impresiones = impresiones + 1, updated_at = now()
   where id = p_promocion and organizacion_id = v_org and activa
     and (tope_impresiones is null or impresiones < tope_impresiones);
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  insert into piefirme.promocion_impactos (organizacion_id, promocion_id, venta_id, sede_id, impreso_por)
  values (v_org, p_promocion, p_venta, p_sede, auth.uid());
  return true;
end $$;
revoke all on function piefirme.registrar_impacto_promocion(uuid, uuid, uuid) from public, anon;
grant execute on function piefirme.registrar_impacto_promocion(uuid, uuid, uuid) to authenticated, service_role;

alter table piefirme.promociones enable row level security;
alter table piefirme.promocion_impactos enable row level security;
drop policy if exists promociones_sel on piefirme.promociones;
create policy promociones_sel on piefirme.promociones for select to authenticated using (organizacion_id = piefirme_app.org_id());
drop policy if exists promociones_ins on piefirme.promociones;
create policy promociones_ins on piefirme.promociones for insert to authenticated with check (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin() and piefirme_app.org_activa());
drop policy if exists promociones_upd on piefirme.promociones;
create policy promociones_upd on piefirme.promociones for update to authenticated using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin()) with check (organizacion_id = piefirme_app.org_id());
drop policy if exists promociones_del on piefirme.promociones;
create policy promociones_del on piefirme.promociones for delete to authenticated using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin());
drop policy if exists promocion_impactos_sel on piefirme.promocion_impactos;
create policy promocion_impactos_sel on piefirme.promocion_impactos for select to authenticated using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin());

grant select, insert, update, delete on piefirme.promociones to authenticated;
grant select on piefirme.promocion_impactos to authenticated;
grant all on piefirme.promociones, piefirme.promocion_impactos to service_role;
notify pgrst, 'reload schema';
