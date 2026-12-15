-- 452 · Ligar un cliente registrado a un ticket que se cobró como «cliente general», para poder abonarle una devolución al monedero.
-- Regla (dueño, 2026-12-14): sin cliente no hay monedero; si quien compró como cliente general regresa a devolver y quiere saldo a favor, primero se
-- registra (o se busca) y se liga al ticket. Solo se permite cuando el ticket NO tiene cliente (nunca se cambia uno por otro), no está cancelado y es de la
-- organización; queda evidencia inmutable (quién, cuándo, motivo) en `ventas_cliente_ligas` y en bitácora.
-- Cómo: el candado de 026 (`venta_bi`) impide cambiar el cliente de un ticket cobrado a profundidad 1. La liga se inserta y su trigger hace el UPDATE
-- (profundidad 2, igual que los recálculos internos), de modo que solo este camino puede hacerlo.
-- Depende de: 026, 360, 361.
set search_path = piefirme, piefirme_app, extensions;

create table piefirme.ventas_cliente_ligas (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id          uuid not null references piefirme.sedes(id),
  venta_id         uuid not null unique references piefirme.ventas(id),
  paciente_id      uuid not null references piefirme.pacientes(id),
  motivo           text not null check (length(btrim(motivo)) > 0),
  created_by       uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now()
);
create index on piefirme.ventas_cliente_ligas (organizacion_id, paciente_id);

alter table piefirme.ventas_cliente_ligas enable row level security;
create policy ventas_cliente_ligas_sel on piefirme.ventas_cliente_ligas for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'supervisor', 'operario', 'encargado'));
revoke insert, update, delete, truncate on piefirme.ventas_cliente_ligas from authenticated, anon;

create or replace function piefirme_app.venta_cliente_liga_guarda() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if tg_op <> 'INSERT' then raise exception 'la liga de cliente es evidencia: no se edita ni se borra' using errcode = 'PF409'; end if;
  if coalesce(current_setting('app.venta_cliente_rpc', true), '') <> 'on' then
    raise exception 'el cliente se liga con venta_cliente_asignar()' using errcode = 'PF403';
  end if;
  return new;
end $$;
create trigger t_venta_cliente_liga_guarda before insert or update or delete on piefirme.ventas_cliente_ligas
  for each row execute function piefirme_app.venta_cliente_liga_guarda();

create or replace function piefirme_app.venta_cliente_liga_aplicar() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  update piefirme.ventas set paciente_id = new.paciente_id where id = new.venta_id and paciente_id is null;
  if not found then raise exception 'el ticket ya tiene cliente' using errcode = 'PF409'; end if;
  return null;
end $$;
create trigger t_venta_cliente_liga_aplicar after insert on piefirme.ventas_cliente_ligas
  for each row execute function piefirme_app.venta_cliente_liga_aplicar();

create or replace function piefirme.venta_cliente_asignar(p_venta uuid, p_paciente uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.ventas%rowtype; v_rol text := piefirme_app.rol()::text; v_nombre text;
begin
  select * into v from piefirme.ventas where id = p_venta for update;
  if not found or v.organizacion_id <> piefirme_app.org_id() then raise exception 'ticket inexistente' using errcode = 'PF404'; end if;
  if not (v_rol in ('administrador', 'supervisor') or (v_rol in ('encargado', 'operario') and piefirme_app.puede_sede(v.sede_id))) then
    raise exception 'sin permiso para ligar el cliente a este ticket' using errcode = '42501';
  end if;
  if v.paciente_id is not null then raise exception 'el ticket ya tiene cliente: no se cambia' using errcode = 'PF409'; end if;
  if v.estado not in ('cobrada', 'por_facturar', 'facturada') then raise exception 'solo se liga el cliente a un ticket cobrado' using errcode = 'PF409'; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'falta el motivo' using errcode = 'PF400'; end if;
  select btrim(concat_ws(' ', nombre, apellido_paterno, apellido_materno)) into v_nombre
    from piefirme.pacientes where id = p_paciente and organizacion_id = v.organizacion_id;
  if not found then raise exception 'cliente inexistente' using errcode = 'PF404'; end if;

  perform set_config('app.venta_cliente_rpc', 'on', true);
  insert into piefirme.ventas_cliente_ligas (organizacion_id, sede_id, venta_id, paciente_id, motivo)
  values (v.organizacion_id, v.sede_id, v.id, p_paciente, btrim(p_motivo));
  perform set_config('app.venta_cliente_rpc', 'off', true);

  perform piefirme.registrar_bitacora('actualizar', 'ventas', v.id::text,
    jsonb_build_object('cliente_ligado', p_paciente, 'nombre', v_nombre, 'motivo', btrim(p_motivo)), v.sede_id);
  return jsonb_build_object('ok', true, 'venta_id', v.id, 'paciente_id', p_paciente, 'nombre', v_nombre);
end $$;
revoke all on function piefirme.venta_cliente_asignar(uuid, uuid, text) from public, anon;
grant execute on function piefirme.venta_cliente_asignar(uuid, uuid, text) to authenticated;

notify pgrst, 'reload schema';
