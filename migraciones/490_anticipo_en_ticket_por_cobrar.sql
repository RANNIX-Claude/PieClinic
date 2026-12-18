-- 490 · Anticipo en el ticket y cuentas por cobrar (zapatos, plantillas y otros que se pagan en dos partes)
-- El ticket se guarda como CUENTA ABIERTA con el cliente y sus características, se cobra un anticipo (p. ej. $1,000 de $2,000) y queda
-- el saldo por cobrar con su fecha. Al entregar, Caja retoma la cuenta y el anticipo se aplica solo como pago «anticipo».
-- No pasa por la aprobación del propietario (eso es el pedido especial a proveedor); no cambia ese flujo.

alter table piefirme.anticipos
  add column if not exists venta_cuenta_id uuid references piefirme.ventas(id),
  add column if not exists fecha_saldo date;
alter table piefirme.anticipos drop constraint if exists anticipos_check;
alter table piefirme.anticipos add constraint anticipos_check
  check (cita_id is not null or plan_adquirido_id is not null or orden_plantilla_id is not null or reserva_portal_id is not null or pedido_especial_id is not null or venta_cuenta_id is not null);
create index if not exists anticipos_venta_cuenta_idx on piefirme.anticipos (venta_cuenta_id) where venta_cuenta_id is not null;

-- ───────────── RPC: dejar un anticipo sobre una cuenta abierta (puede haber varios) ─────────────
create or replace function piefirme.anticipo_dejar_en_ticket(p_venta uuid, p_monto numeric, p_metodo text, p_fecha_saldo date,
  p_referencia text default null, p_efectivo_recibido numeric default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.ventas%rowtype; t piefirme.turnos_caja%rowtype; v_ant uuid := gen_random_uuid(); v_folio text; v_monto numeric; v_previo numeric; v_hoy date;
begin
  if piefirme_app.rol()::text not in ('administrador', 'operario', 'encargado') then raise exception 'solo Caja cobra anticipos' using errcode = 'PF403'; end if;
  if p_metodo not in ('efectivo', 'tarjeta', 'transferencia', 'clip') then raise exception 'método de pago inválido' using errcode = '22023'; end if;
  v_monto := round(coalesce(p_monto, 0), 2);
  if v_monto <= 0 then raise exception 'el anticipo debe ser mayor a cero' using errcode = '22023'; end if;
  select * into v from piefirme.ventas where id = p_venta and organizacion_id = piefirme_app.org_id() for update;
  if not found then raise exception 'ticket inexistente' using errcode = 'PF404'; end if;
  if v.estado <> 'cuenta_abierta' then raise exception 'el ticket está % y no recibe anticipos (debe ser una cuenta abierta)', v.estado using errcode = 'PF409'; end if;
  if v.paciente_id is null then raise exception 'el anticipo se liga al cliente: elige al cliente del ticket' using errcode = 'PF409'; end if;
  if not piefirme_app.puede_sede(v.sede_id) then raise exception 'sucursal no permitida' using errcode = '42501'; end if;
  v_hoy := piefirme_app.hoy_org(v.organizacion_id);
  if p_fecha_saldo is null or p_fecha_saldo < v_hoy then raise exception 'la fecha del siguiente pago no puede estar en el pasado' using errcode = '22023'; end if;
  select coalesce(sum(monto), 0) into v_previo from piefirme.anticipos where venta_cuenta_id = v.id and estado = 'pagado';
  if v_monto + v_previo >= v.total - 0.004 then raise exception 'el anticipo ($%) cubre todo el ticket ($%): cóbralo completo en Caja', v_monto + v_previo, v.total using errcode = 'PF409'; end if;
  select * into t from piefirme.turnos_caja where sede_id = v.sede_id and cajero_id = auth.uid() and estado = 'abierto';
  if not found then raise exception 'abra su turno de caja en esta sucursal' using errcode = 'PF409'; end if;
  if p_metodo = 'efectivo' and p_efectivo_recibido is not null and p_efectivo_recibido < v_monto then raise exception 'el efectivo recibido no cubre el anticipo' using errcode = 'PF409'; end if;
  insert into piefirme.anticipos (id, organizacion_id, sede_id, paciente_id, origen, monto, metodo, estado, pagado_en, referencia, venta_cuenta_id, fecha_saldo, turno_id, created_by, nota)
  values (v_ant, v.organizacion_id, v.sede_id, v.paciente_id, 'mostrador', v_monto, p_metodo, 'pagado', now(), nullif(btrim(p_referencia), ''), v.id, p_fecha_saldo, t.id, auth.uid(),
          'Anticipo del ticket ' || coalesce(v.folio, '')) returning folio into v_folio;
  if p_metodo = 'efectivo' then   -- el efectivo entra al cajón del turno: queda en el corte como depósito
    insert into piefirme.movimientos_caja (organizacion_id, sede_id, turno_id, tipo, monto, concepto, created_by)
    values (v.organizacion_id, v.sede_id, t.id, 'deposito', v_monto, 'Anticipo del ticket ' || coalesce(v.folio, v.id::text), auth.uid());
  end if;
  -- la fecha del siguiente pago vale para toda la cuenta: se actualiza en todos sus anticipos
  update piefirme.anticipos set fecha_saldo = p_fecha_saldo where venta_cuenta_id = v.id and estado = 'pagado';
  return jsonb_build_object('anticipo_id', v_ant, 'folio', v_folio, 'venta_id', v.id, 'ticket', v.folio, 'monto', v_monto, 'metodo', p_metodo, 'total', v.total,
    'abonado', v_previo + v_monto, 'pendiente', round(v.total - v_previo - v_monto, 2), 'fecha_saldo', p_fecha_saldo,
    'cambio', case when p_metodo = 'efectivo' and p_efectivo_recibido is not null then p_efectivo_recibido - v_monto end);
end $$;
revoke all on function piefirme.anticipo_dejar_en_ticket(uuid, numeric, text, date, text, numeric) from public, anon;
grant execute on function piefirme.anticipo_dejar_en_ticket(uuid, numeric, text, date, text, numeric) to authenticated;

-- ───────────── vistas ─────────────
-- Un anticipo de cuenta abierta solo se aplica a su propio ticket (no a cualquier venta del cliente), salvo que el ticket se cancele.
create or replace view piefirme.prp_anticipos with (security_invoker = true) as
 SELECT a.id, a.organizacion_id, a.sede_id, se.nombre AS sede_nombre, a.folio, a.origen, a.metodo, a.monto, a.estado, a.paciente_id,
        btrim(((p.nombre || ' '::text) || COALESCE(p.apellido_paterno, ''::text))) AS paciente_nombre,
        a.cita_id, c.folio AS cita_folio, c.inicio AS cita_inicio, c.estado AS cita_estado, a.plan_adquirido_id, a.pagado_en, a.aplicado_en, a.venta_id,
        a.reembolso_estado, a.reembolso_monto, a.reembolso_solicitado_en, a.reembolso_cerrado_en, a.liga_pago_url, a.liga_vence_en,
        ((a.estado = 'pendiente'::text) AND (a.liga_vence_en < now())) AS liga_vencida,
        ((a.estado = 'pagado'::text)
          AND NOT EXISTS (SELECT 1 FROM piefirme.pedidos_especiales pe WHERE pe.id = a.pedido_especial_id AND pe.estado NOT IN ('en_espera', 'cancelado'))
          AND NOT EXISTS (SELECT 1 FROM piefirme.ventas vc WHERE vc.id = a.venta_cuenta_id AND vc.estado <> 'cancelada')) AS aplicable_en_caja,
        a.pedido_especial_id, a.venta_cuenta_id, a.fecha_saldo
   FROM (((piefirme.anticipos a
     JOIN piefirme.sedes se ON ((se.id = a.sede_id)))
     JOIN piefirme.pacientes p ON ((p.id = a.paciente_id)))
     LEFT JOIN piefirme.citas c ON ((c.id = a.cita_id)));

-- Cuentas por cobrar con anticipo: ticket abierto, lo abonado, lo que falta y cuándo se paga.
create or replace view piefirme.prp_por_cobrar with (security_invoker = true) as
 SELECT v.id AS venta_id, v.organizacion_id, v.sede_id, se.nombre AS sede_nombre, v.folio, v.created_at, v.paciente_id,
        btrim(((p.nombre || ' '::text) || COALESCE(p.apellido_paterno, ''::text))) AS paciente_nombre, p.telefono_celular AS paciente_telefono,
        v.total, x.abonado, round(v.total - x.abonado, 2) AS saldo, x.fecha_saldo, x.anticipos, x.ultimo_abono_en,
        (x.fecha_saldo < current_date) AS vencida, (x.fecha_saldo - current_date) AS dias_para_pagar,
        (SELECT string_agg(l.descripcion, ', ' ORDER BY l.orden) FROM piefirme.venta_lineas l WHERE l.venta_id = v.id) AS conceptos
   FROM piefirme.ventas v
   JOIN piefirme.sedes se ON se.id = v.sede_id
   JOIN piefirme.pacientes p ON p.id = v.paciente_id
   JOIN LATERAL (SELECT sum(a.monto) AS abonado, max(a.fecha_saldo) AS fecha_saldo, count(*) AS anticipos, max(a.pagado_en) AS ultimo_abono_en
                   FROM piefirme.anticipos a WHERE a.venta_cuenta_id = v.id AND a.estado = 'pagado') x ON x.abonado IS NOT NULL
  WHERE v.estado = 'cuenta_abierta';
grant select on piefirme.prp_por_cobrar to authenticated;

notify pgrst, 'reload schema';
