-- 453 · Folio del monedero. Decisión del dueño (2026-12-15): en una devolución NO se regresa el dinero; se deposita en el MONEDERO del cliente, que tiene
-- un FOLIO propio (MON-000001, consecutivo por clínica). Con ese folio el cliente paga en cualquier sucursal: en Caja se teclea el folio, aparece su dueño y
-- su saldo, se toma lo que alcance del monedero y la diferencia se paga con otro método (p. ej. saldo $1,000, compra $1,500: $1,000 monedero + $500 efectivo).
-- Un monedero por cliente (360): el folio nace con su primer abono y no cambia. Se imprime en el comprobante de abono y se ve en la ficha del cliente.
-- Depende de: 360, 361.
set search_path = piefirme, piefirme_app, extensions;

alter table piefirme.monedero_saldos add column if not exists folio text;

create or replace function piefirme_app.monedero_folio_biu() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_n int;
begin
  if tg_op = 'UPDATE' and old.folio is not null then new.folio := old.folio; return new; end if;   -- el folio no cambia
  if new.folio is null then
    perform pg_advisory_xact_lock(hashtext('monedero_folio:' || new.organizacion_id::text));
    select coalesce(max(substring(folio from '[0-9]+$')::int), 0) + 1 into v_n
      from piefirme.monedero_saldos where organizacion_id = new.organizacion_id and folio ~ '^MON-[0-9]+$';
    new.folio := 'MON-' || lpad(v_n::text, 6, '0');
  end if;
  return new;
end $$;
drop trigger if exists t_monedero_folio on piefirme.monedero_saldos;
create trigger t_monedero_folio before insert or update on piefirme.monedero_saldos for each row execute function piefirme_app.monedero_folio_biu();

-- folios para los monederos que ya existen (en orden de creación)
do $$ declare r record; begin
  perform set_config('app.monedero_rpc', 'on', true);
  for r in select id from piefirme.monedero_saldos where folio is null order by organizacion_id, created_at, id loop
    update piefirme.monedero_saldos set updated_at = updated_at where id = r.id;
  end loop;
  perform set_config('app.monedero_rpc', 'off', true);
end $$;
alter table piefirme.monedero_saldos alter column folio set not null;
create unique index if not exists monedero_saldos_folio_uq on piefirme.monedero_saldos (organizacion_id, folio);

create or replace view piefirme.prp_monedero_saldos with (security_invoker = true) as
select s.id, s.organizacion_id, s.paciente_id, s.saldo, s.updated_at, s.folio from piefirme.monedero_saldos s;
grant select on piefirme.prp_monedero_saldos to authenticated;

create or replace view piefirme.prp_devoluciones_ticket with (security_invoker = true) as
select d.id, d.organizacion_id, d.sede_id, se.nombre as sede_nombre, d.venta_id, v.folio as venta_folio, v.paciente_id, d.destino, d.folio, d.monto_total, d.monto_monedero, d.monto_reembolso,
       d.motivo, d.autorizado_por, nullif(btrim(coalesce(au.nombre, '') || ' ' || coalesce(au.apellidos, '')), '') as autorizo_nombre,
       d.estado_reembolso, d.reembolsado_en, d.referencia_reembolso, d.movimiento_caja_id,
       d.created_by, nullif(btrim(coalesce(cr.nombre, '') || ' ' || coalesce(cr.apellidos, '')), '') as usuario_nombre, d.created_at,
       nullif(btrim(coalesce(pa.nombre, '') || ' ' || coalesce(pa.apellido_paterno, '') || ' ' || coalesce(pa.apellido_materno, '')), '') as cliente_nombre,
       mm.saldo_despues - mm.monto as saldo_monedero_antes, mm.saldo_despues as saldo_monedero_despues, se.direccion as sede_direccion, se.telefono as sede_telefono, v.cobrada_en as venta_cobrada_en,
       coalesce((select jsonb_agg(jsonb_build_object('descripcion', l.descripcion, 'cantidad', dv.cantidad, 'monto', dv.monto, 'reingresa', dv.reingresa_inventario) order by l.orden)
                   from piefirme.devoluciones_venta dv join piefirme.venta_lineas l on l.id = dv.venta_linea_id where dv.devolucion_ticket_id = d.id), '[]'::jsonb) as detalle,
       ms.folio as monedero_folio
  from piefirme.devoluciones_ticket d
  join piefirme.sedes se on se.id = d.sede_id
  join piefirme.ventas v on v.id = d.venta_id
  left join piefirme.perfiles au on au.id = d.autorizado_por
  left join piefirme.perfiles cr on cr.id = d.created_by
  left join piefirme.pacientes pa on pa.id = v.paciente_id
  left join piefirme.monedero_movimientos mm on mm.devolucion_id = d.id and mm.tipo = 'abono_devolucion'
  left join piefirme.monedero_saldos ms on ms.organizacion_id = d.organizacion_id and ms.paciente_id = v.paciente_id;
grant select on piefirme.prp_devoluciones_ticket to authenticated;

-- Caja: buscar el monedero por su folio («MON-000012», «mon 12» o «12») → su dueño y su saldo
create or replace function piefirme.monedero_por_folio(p_folio text) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_num text; r record;
begin
  if v_org is null or piefirme_app.rol()::text not in ('administrador', 'supervisor', 'operario', 'encargado') then
    raise exception 'sin permiso' using errcode = '42501';
  end if;
  v_num := substring(upper(coalesce(p_folio, '')) from '^\s*(?:MON)?[\s-]*0*([0-9]+)\s*$');
  if v_num is null then return null; end if;
  select s.folio, s.saldo, p.id, p.nombre, p.apellido_paterno, p.apellido_materno, p.telefono_celular, p.numero_expediente, p.tipo_registro
    into r
    from piefirme.monedero_saldos s join piefirme.pacientes p on p.id = s.paciente_id
   where s.organizacion_id = v_org and s.folio = 'MON-' || lpad(v_num, 6, '0');
  if not found then return null; end if;
  return jsonb_build_object('folio', r.folio, 'saldo', r.saldo, 'id', r.id, 'nombre', r.nombre, 'apellido_paterno', r.apellido_paterno,
    'apellido_materno', r.apellido_materno, 'nombre_completo', btrim(concat_ws(' ', r.nombre, r.apellido_paterno, r.apellido_materno)),
    'telefono_celular', r.telefono_celular, 'numero_expediente', r.numero_expediente, 'tipo_registro', r.tipo_registro);
end $$;
revoke all on function piefirme.monedero_por_folio(text) from public, anon;
grant execute on function piefirme.monedero_por_folio(text) to authenticated;

notify pgrst, 'reload schema';
