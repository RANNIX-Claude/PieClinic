-- 360 · Monedero del cliente (saldo a favor): saldo por cliente + libro de movimientos inmutable + pago «Monedero» en Caja.
-- Decisiones del dueño (2026-12-10): el saldo vale en TODAS las sucursales de la organización, no caduca, no se canjea por efectivo,
-- se abona al devolver (361) y se gasta como forma de pago en Caja, combinable con otras (pago parcial) sin pasar del saldo.
-- Reglas: el saldo SOLO se mueve por las funciones security definer de esta migración (nunca por UPDATE directo); cada movimiento guarda
-- usuario, sucursal, hora, ticket de origen y quién autorizó. Costos no aplican. Un ticket cancelado que se pagó con monedero regresa el monto.
-- Dependencias: 001, 026 (ventas, pagos, cortes_caja), 043 (ingresos), 049 (c_pago_a_ingreso), 350-353 (roles operario/encargado).
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── saldo por cliente ─────────────────────────────
create table piefirme.monedero_saldos (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  paciente_id      uuid not null references piefirme.pacientes(id),       -- el «cliente» es una fila de pacientes (tipo_registro cliente|paciente)
  saldo            numeric(14,2) not null default 0 check (saldo >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organizacion_id, paciente_id)
);
create index on piefirme.monedero_saldos (organizacion_id, saldo) where saldo > 0;

-- ───────────────────────────── libro de movimientos (inmutable) ─────────────────────────────
create table piefirme.monedero_movimientos (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  paciente_id      uuid not null references piefirme.pacientes(id),
  sede_id          uuid not null references piefirme.sedes(id),
  tipo             text not null check (tipo in ('abono_devolucion', 'cargo_pago', 'reversa_pago')),
  monto            numeric(14,2) not null check (monto <> 0),             -- con signo: + abona, − cobra
  saldo_despues    numeric(14,2) not null check (saldo_despues >= 0),
  venta_id         uuid references piefirme.ventas(id),                   -- ticket de origen (abono) o ticket donde se usó (cargo)
  devolucion_id    uuid,                                                  -- FK abajo (361 crea devoluciones_ticket)
  pago_id          uuid references piefirme.pagos(id) deferrable initially deferred,
  autorizado_por   uuid references piefirme.perfiles(id) on delete set null,
  nota             text,
  created_by       uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  check ((tipo = 'cargo_pago' and monto < 0) or (tipo <> 'cargo_pago' and monto > 0))
);
create index on piefirme.monedero_movimientos (organizacion_id, paciente_id, created_at desc);
create index on piefirme.monedero_movimientos (organizacion_id, venta_id) where venta_id is not null;
create unique index monedero_un_cargo_por_pago on piefirme.monedero_movimientos (pago_id) where tipo = 'cargo_pago';
create unique index monedero_una_reversa_por_pago on piefirme.monedero_movimientos (pago_id) where tipo = 'reversa_pago';

-- Nadie escribe por la API: solo las funciones de abajo (ponen app.monedero_rpc) y ningún movimiento se edita ni se borra.
create or replace function piefirme_app.monedero_guarda() returns trigger language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if tg_table_name = 'monedero_movimientos' and tg_op in ('UPDATE', 'DELETE') then
    raise exception 'los movimientos del monedero son evidencia: no se editan ni se borran' using errcode = 'PF409';
  end if;
  if coalesce(current_setting('app.monedero_rpc', true), '') <> 'on' then
    raise exception 'el saldo del monedero solo se mueve con las funciones del sistema' using errcode = 'PF403';
  end if;
  if tg_op = 'DELETE' then raise exception 'el saldo del monedero no se borra' using errcode = 'PF409'; end if;
  return new;
end $$;
create trigger t_monedero_saldo_guarda before insert or update or delete on piefirme.monedero_saldos for each row execute function piefirme_app.monedero_guarda();
create trigger t_monedero_mov_guarda before insert or update or delete on piefirme.monedero_movimientos for each row execute function piefirme_app.monedero_guarda();
create trigger t_upd before update on piefirme.monedero_saldos for each row execute function piefirme_app.tocar_updated_at();

alter table piefirme.monedero_saldos enable row level security;
alter table piefirme.monedero_movimientos enable row level security;
create policy monedero_saldos_sel on piefirme.monedero_saldos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'supervisor', 'operario', 'encargado'));
create policy monedero_mov_sel on piefirme.monedero_movimientos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'supervisor', 'operario', 'encargado'));
revoke insert, update, delete, truncate on piefirme.monedero_saldos, piefirme.monedero_movimientos from authenticated, anon;

-- ───────────────────────────── el único camino para mover saldo ─────────────────────────────
-- p_monto con signo. Bloquea la fila del cliente, no deja pasar de cero y escribe el libro. Devuelve el saldo resultante.
create or replace function piefirme_app.monedero_mover(p_org uuid, p_paciente uuid, p_sede uuid, p_tipo text, p_monto numeric, p_venta uuid,
                                                        p_devolucion uuid, p_pago uuid, p_autorizado uuid, p_nota text) returns numeric
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_saldo numeric;
begin
  if p_paciente is null then raise exception 'el monedero es de un cliente: el ticket no tiene cliente' using errcode = 'PF409'; end if;
  if not exists (select 1 from piefirme.pacientes where id = p_paciente and organizacion_id = p_org) then raise exception 'cliente inexistente' using errcode = 'PF404'; end if;
  perform set_config('app.monedero_rpc', 'on', true);
  insert into piefirme.monedero_saldos (organizacion_id, paciente_id, saldo) values (p_org, p_paciente, 0) on conflict (organizacion_id, paciente_id) do nothing;
  select saldo into v_saldo from piefirme.monedero_saldos where organizacion_id = p_org and paciente_id = p_paciente for update;
  if v_saldo + p_monto < 0 then
    perform set_config('app.monedero_rpc', 'off', true);
    raise exception 'el monedero no alcanza: saldo % y se piden %', v_saldo, -p_monto using errcode = 'PF409';
  end if;
  v_saldo := round(v_saldo + p_monto, 2);
  update piefirme.monedero_saldos set saldo = v_saldo where organizacion_id = p_org and paciente_id = p_paciente;
  insert into piefirme.monedero_movimientos (organizacion_id, paciente_id, sede_id, tipo, monto, saldo_despues, venta_id, devolucion_id, pago_id, autorizado_por, nota)
  values (p_org, p_paciente, p_sede, p_tipo, p_monto, v_saldo, p_venta, p_devolucion, p_pago, p_autorizado, p_nota);
  perform set_config('app.monedero_rpc', 'off', true);
  return v_saldo;
end $$;
revoke all on function piefirme_app.monedero_mover(uuid, uuid, uuid, text, numeric, uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function piefirme_app.monedero_guarda() from public, anon, authenticated;

-- Saldo disponible de un cliente (para la Caja y la ficha). Cualquier rol de caja; no revela nada de otros clientes.
create or replace function piefirme.monedero_saldo(p_paciente uuid) returns numeric
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce((select s.saldo from piefirme.monedero_saldos s
                    where s.organizacion_id = piefirme_app.org_id() and s.paciente_id = p_paciente
                      and piefirme_app.rol()::text in ('administrador', 'supervisor', 'operario', 'encargado')), 0)
$$;
revoke all on function piefirme.monedero_saldo(uuid) from public, anon;
grant execute on function piefirme.monedero_saldo(uuid) to authenticated;

-- ───────────────────────────── pago «monedero» en la Caja ─────────────────────────────
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'piefirme.pagos'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%metodo%'
              and pg_get_constraintdef(oid) like '%''gift_card''%' and pg_get_constraintdef(oid) like '%''cortesia''%' and pg_get_constraintdef(oid) not like '%<>%' loop
    execute format('alter table piefirme.pagos drop constraint %I', c.conname);
  end loop;
end $$;
alter table piefirme.pagos add constraint pagos_metodo_check check (metodo in ('efectivo', 'tarjeta', 'transferencia', 'clip', 'gift_card', 'cortesia', 'anticipo', 'monedero'));

-- Cobra del monedero al registrar el pago (corre después de las validaciones de venta_pago_bi: ticket abierto, turno abierto, suma ≤ total)
create or replace function piefirme_app.monedero_pago_bi() returns trigger language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.ventas%rowtype; v_saldo numeric;
begin
  if new.metodo <> 'monedero' then return new; end if;
  select * into v from piefirme.ventas where id = new.venta_id;
  if v.paciente_id is null then raise exception 'el monedero es de un cliente: elige al cliente del ticket' using errcode = 'PF409'; end if;
  if exists (select 1 from piefirme.venta_lineas l where l.venta_id = v.id and l.tipo = 'gift_card') then
    raise exception 'el monedero no paga la compra de una gift card' using errcode = 'PF409';
  end if;
  perform piefirme_app.monedero_mover(new.organizacion_id, v.paciente_id, v.sede_id, 'cargo_pago', -new.monto, v.id, null, new.id, null,
                                      'Pago del ticket ' || coalesce(v.folio, ''));
  return new;
end $$;
create trigger t_venta_pago_monedero_bi before insert on piefirme.pagos for each row execute function piefirme_app.monedero_pago_bi();

-- Ticket cancelado: lo cobrado del monedero regresa al cliente (una sola vez por pago)
create or replace function piefirme_app.monedero_venta_cancelada() returns trigger language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p record;
begin
  for p in select * from piefirme.pagos x where x.venta_id = new.id and x.metodo = 'monedero'
              and not exists (select 1 from piefirme.monedero_movimientos m where m.pago_id = x.id and m.tipo = 'reversa_pago') loop
    perform piefirme_app.monedero_mover(new.organizacion_id, new.paciente_id, new.sede_id, 'reversa_pago', p.monto, new.id, null, p.id, null,
                                        'Cancelación del ticket ' || coalesce(new.folio, ''));
  end loop;
  return null;
end $$;
create trigger t_monedero_cancel_venta after update of estado on piefirme.ventas for each row
  when (new.estado = 'cancelada' and old.estado <> 'cancelada') execute function piefirme_app.monedero_venta_cancelada();
revoke all on function piefirme_app.monedero_pago_bi(), piefirme_app.monedero_venta_cancelada() from public, anon, authenticated;

-- ───────────────────────────── ingresos y reportes: «monedero» es una forma de pago distinta, NO es dinero del turno ─────────────────────────────
-- El ingreso se reconoce al cobrar con el monedero (igual que la gift card); al abonarlo por una devolución se reversa el ingreso original (361).
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'piefirme.ingresos'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%forma_pago%' and pg_get_constraintdef(oid) like '%tarjeta_clip%' loop
    execute format('alter table piefirme.ingresos drop constraint %I', c.conname);
  end loop;
end $$;
alter table piefirme.ingresos add constraint ingresos_forma_pago_check
  check (forma_pago in ('transferencia', 'deposito', 'efectivo', 'tarjeta_clip', 'tarjeta', 'cheque', 'gift_card', 'monedero'));

-- La conciliación bancaria no busca depósitos para lo cobrado con efectivo, gift card ni monedero
do $$
declare r record; v_def text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('piefirme', 'piefirme_app') and p.prosrc like '%forma_pago not in (''efectivo'', ''gift_card'')%' loop
    v_def := pg_get_functiondef(r.oid);
    execute replace(v_def, 'forma_pago not in (''efectivo'', ''gift_card'')', 'forma_pago not in (''efectivo'', ''gift_card'', ''monedero'')');
  end loop;
end $$;

-- Ventas por día: lo cobrado con monedero tampoco es dinero de ese día (la misma lógica que gift card, anticipo y cortesía)
create or replace view piefirme.prp_ventas_por_dia with (security_invoker = true) as
select v.organizacion_id, v.sede_id, se.nombre as sede_nombre,
       (v.cobrada_en at time zone piefirme_app.zona_org(v.organizacion_id))::date as dia,
       count(*) as tickets, sum(v.total) as ventas_total, sum(v.descuento_total) as descuentos, sum(v.iva_total) as iva_incluido,
       sum(v.anticipo_aplicado) as anticipos_aplicados, sum(x.dinero) as cobrado_dinero
  from piefirme.ventas v
  join piefirme.sedes se on se.id = v.sede_id
  cross join lateral (select coalesce(sum(p.monto), 0) as dinero from piefirme.pagos p
                       where p.venta_id = v.id and p.metodo not in ('anticipo', 'gift_card', 'cortesia', 'monedero')) x
 where v.estado in ('cobrada', 'por_facturar', 'facturada')
 group by v.organizacion_id, v.sede_id, se.nombre, 4;

-- Data warehouse: catálogo de métodos
create or replace view piefirme.dw_dim_metodo_pago with (security_invoker = true) as
select * from (values
  ('efectivo', 'Efectivo', true), ('tarjeta', 'Tarjeta (terminal)', true), ('clip', 'Clip (terminal/liga)', true),
  ('transferencia', 'Transferencia', true), ('anticipo', 'Anticipo aplicado', false), ('gift_card', 'Gift card', false), ('monedero', 'Monedero del cliente', false)
) v(metodo, nombre, es_ingreso_de_caja);

-- ───────────────────────────── corte de caja: el monedero va en su propia columna ─────────────────────────────
alter table piefirme.cortes_caja add column if not exists ventas_monedero numeric(14,2) not null default 0;
-- cerrar_turno no se reescribe: este disparador llena la columna con los pagos «monedero» de los tickets del turno (no entra al efectivo esperado)
create or replace function piefirme_app.corte_monedero_bi() returns trigger language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  new.ventas_monedero := coalesce((select sum(vp.monto) from piefirme.pagos vp join piefirme.ventas v on v.id = vp.venta_id
                                    where v.turno_id = new.turno_id and vp.metodo = 'monedero'), 0);
  return new;
end $$;
create trigger t_corte_monedero_bi before insert on piefirme.cortes_caja for each row execute function piefirme_app.corte_monedero_bi();
revoke all on function piefirme_app.corte_monedero_bi() from public, anon, authenticated;

-- Resumen para la ficha del cliente (saldo + últimos movimientos con quién y dónde)
create or replace view piefirme.prp_monedero_movimientos with (security_invoker = true) as
select m.id, m.organizacion_id, m.paciente_id, m.sede_id, se.nombre as sede_nombre, m.tipo, m.monto, m.saldo_despues, m.venta_id, v.folio as venta_folio,
       m.devolucion_id, m.pago_id, m.autorizado_por, nullif(btrim(coalesce(au.nombre, '') || ' ' || coalesce(au.apellidos, '')), '') as autorizo_nombre,
       m.nota, m.created_by, nullif(btrim(coalesce(cr.nombre, '') || ' ' || coalesce(cr.apellidos, '')), '') as usuario_nombre, m.created_at
  from piefirme.monedero_movimientos m
  join piefirme.sedes se on se.id = m.sede_id
  left join piefirme.ventas v on v.id = m.venta_id
  left join piefirme.perfiles au on au.id = m.autorizado_por
  left join piefirme.perfiles cr on cr.id = m.created_by;
grant select on piefirme.prp_monedero_movimientos to authenticated;
create or replace view piefirme.prp_monedero_saldos with (security_invoker = true) as
select s.id, s.organizacion_id, s.paciente_id, s.saldo, s.updated_at from piefirme.monedero_saldos s;
grant select on piefirme.prp_monedero_saldos to authenticated;

select piefirme_app.b_triggers('monedero_saldos', false);
