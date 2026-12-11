-- 361 · Devoluciones desde un ticket COBRADO con tres destinos: monedero del cliente (360), reembolso en efectivo (sale de caja como
-- movimiento «devolucion») o reembolso a tarjeta (queda pendiente hasta que Administración lo marca como reembolsado).
-- Reglas del dueño (2026-12-10): se eligen líneas y piezas con motivo obligatorio; si es producto, se marca si la pieza reingresa al inventario de ESA
-- sucursal (movimiento de kardex `devolucion_cliente`, nunca se edita la existencia); autoriza Administración, el supervisor hasta el tope que fijan
-- los dueños (`supervisor_devolucion_max`, 073) y, fuera de eso, con la clave (PIN) de un administrador, como P-065. Si el ticket se pagó (en parte) con
-- monedero, esa parte regresa al monedero sin elegir destino. Un ticket facturado se corrige con nota de crédito (027), no aquí.
-- Se apoya en `devoluciones_venta` (026, una fila por línea) y en el reembolso contable de `c_devolucion_a_finanzas` (049).
-- Dependencias: 026, 043, 049, 073, 290-292 (control de cancelaciones), 350-353 (roles), 360.
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── cabecera de la devolución ─────────────────────────────
create table piefirme.devoluciones_ticket (
  id                    uuid primary key default gen_random_uuid(),
  organizacion_id       uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id               uuid not null references piefirme.sedes(id),
  venta_id              uuid not null references piefirme.ventas(id),
  folio                 text not null,                                                          -- DEV-{código corto de la sucursal}-{NNNNNN}: consecutivo por sucursal
  destino               text not null check (destino in ('monedero', 'efectivo', 'tarjeta')),   -- destino elegido para lo que NO regresa solo al monedero
  monto_total           numeric(14,2) not null check (monto_total > 0),
  monto_monedero        numeric(14,2) not null default 0 check (monto_monedero >= 0),            -- abonado al monedero (elegido o por pago original con monedero)
  monto_reembolso       numeric(14,2) not null default 0 check (monto_reembolso >= 0),          -- efectivo o tarjeta
  motivo                text not null check (length(btrim(motivo)) > 0),
  autorizado_por        uuid references piefirme.perfiles(id) on delete set null,
  movimiento_caja_id    uuid references piefirme.movimientos_caja(id),
  estado_reembolso      text not null default 'no_aplica' check (estado_reembolso in ('no_aplica', 'pendiente', 'reembolsado')),   -- 'pendiente' = tarjeta por reembolsar
  reembolsado_en        timestamptz,
  reembolsado_por       uuid references piefirme.perfiles(id) on delete set null,
  referencia_reembolso  text,
  created_by            uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at            timestamptz not null default now(),
  check (monto_monedero + monto_reembolso = monto_total),
  check (destino <> 'tarjeta' or monto_reembolso > 0 or monto_monedero = monto_total)
);
create unique index devoluciones_ticket_folio_uq on piefirme.devoluciones_ticket (organizacion_id, folio);
create index on piefirme.devoluciones_ticket (organizacion_id, venta_id);
create index on piefirme.devoluciones_ticket (organizacion_id, sede_id, created_at desc);
create index on piefirme.devoluciones_ticket (organizacion_id, estado_reembolso) where estado_reembolso = 'pendiente';

alter table piefirme.devoluciones_venta add column if not exists devolucion_ticket_id uuid references piefirme.devoluciones_ticket(id);
alter table piefirme.devoluciones_venta add column if not exists destino text check (destino is null or destino in ('monedero', 'efectivo', 'tarjeta'));
alter table piefirme.monedero_movimientos add constraint monedero_mov_devolucion_fk foreign key (devolucion_id) references piefirme.devoluciones_ticket(id);

-- La cabecera es evidencia: solo se completa el movimiento de caja y el estado del reembolso a tarjeta, por las funciones de este archivo
create or replace function piefirme_app.devolucion_ticket_guarda() returns trigger language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'las devoluciones no se borran' using errcode = 'PF409'; end if;
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.dev_ticket', true), '') <> 'on' then raise exception 'las devoluciones se registran con devolver_ticket()' using errcode = 'PF403'; end if;
    return new;
  end if;
  if coalesce(current_setting('app.dev_ticket', true), '') <> 'on'
     or (new.id, new.organizacion_id, new.sede_id, new.venta_id, new.folio, new.destino, new.monto_total, new.monto_monedero, new.monto_reembolso, new.motivo, new.autorizado_por, new.created_at)
        is distinct from (old.id, old.organizacion_id, old.sede_id, old.venta_id, old.folio, old.destino, old.monto_total, old.monto_monedero, old.monto_reembolso, old.motivo, old.autorizado_por, old.created_at) then
    raise exception 'la devolución no se modifica' using errcode = 'PF409';
  end if;
  return new;
end $$;
create trigger t_devolucion_ticket_guarda before insert or update or delete on piefirme.devoluciones_ticket for each row execute function piefirme_app.devolucion_ticket_guarda();
revoke all on function piefirme_app.devolucion_ticket_guarda() from public, anon, authenticated;

alter table piefirme.devoluciones_ticket enable row level security;
create policy devoluciones_ticket_sel on piefirme.devoluciones_ticket for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.puede_sede(sede_id) and piefirme_app.rol()::text in ('administrador', 'supervisor', 'operario', 'encargado'));
revoke insert, update, delete, truncate on piefirme.devoluciones_ticket from authenticated, anon;

-- ───────────────────────────── folio de la devolución ─────────────────────────────
-- Consecutivo por sucursal (no se reinicia, no consume números de ticket): DEV-{sedes.codigo_corto}-{NNNNNN}, p. ej. DEV-06-000012.
create or replace function piefirme_app.siguiente_folio_devolucion(p_sede uuid) returns text
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid; v_cod text; v_n bigint;
begin
  select organizacion_id, coalesce(codigo_corto, upper(clave)) into v_org, v_cod from piefirme.sedes where id = p_sede;
  if v_org is null then raise exception 'sede inexistente' using errcode = 'PF404'; end if;
  insert into piefirme.contadores_folio_comercial as c (organizacion_id, sede_id, tipo, ultimo) values (v_org, p_sede, 'DEV', 1)
  on conflict (organizacion_id, sede_id, tipo) do update set ultimo = c.ultimo + 1 returning ultimo into v_n;
  return format('DEV-%s-%s', v_cod, lpad(v_n::text, 6, '0'));
end $$;
revoke all on function piefirme_app.siguiente_folio_devolucion(uuid) from public, anon, authenticated;

-- ───────────────────────────── reembolso contable (ingreso negativo) ─────────────────────────────
-- Una devolución dentro de un ticket de la 361 reparte el reembolso entre formas de pago (monedero / efectivo / tarjeta); el disparador de 049
-- solo sabe de efectivo, así que ahí se omite (app.dev_ticket = on) y el reembolso lo escribe `devolucion_ingreso` por cada parte.
create or replace function piefirme_app.c_devolucion_a_finanzas() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare l piefirme.venta_lineas%rowtype; v piefirme.ventas%rowtype; o piefirme.ingresos%rowtype; v_iva numeric;
begin
  select * into l from piefirme.venta_lineas where id = new.venta_linea_id;
  select * into v from piefirme.ventas where id = new.venta_id;
  if new.reingresa_inventario and l.tipo = 'producto' and l.producto_id is not null then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (new.organizacion_id, v.sede_id, l.producto_id, 'devolucion_cliente', new.cantidad, 'devolucion_venta', new.id, v.folio, new.motivo);
  end if;
  if coalesce(current_setting('app.dev_ticket', true), '') = 'on' then return null; end if;
  select * into o from piefirme.ingresos where venta_id = v.id and not es_reembolso order by fecha_pago, created_at limit 1;
  if found then
    perform set_config('app.c_rpc', 'on', true);
    v_iva := case when l.importe > 0 then least(round(new.monto * l.iva_monto / l.importe, 2), new.monto) else 0 end;
    insert into piefirme.ingresos (organizacion_id, sede_id, fecha_pago, forma_pago, importe, iva, clasificacion, renglon_id, venta_id, cita_id, paciente_id, podologo_id,
                                 concepto, origen_registro, es_reembolso, ingreso_origen_id)
    values (new.organizacion_id, v.sede_id, piefirme_app.c_fecha_local(new.organizacion_id, new.created_at), 'efectivo', new.monto, v_iva, o.clasificacion,
            piefirme_app.c_renglon_id(new.organizacion_id, l.renglon_edr, l.tipo, l.servicio_id), v.id, v.cita_id, v.paciente_id, v.podologo_id,
            'Devolución · ' || new.motivo, 'automatico', true, o.id);
  end if;
  return null;
end $$;

create or replace function piefirme_app.devolucion_ingreso(p_dev uuid, p_forma text, p_monto numeric) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare d piefirme.devoluciones_venta%rowtype; l piefirme.venta_lineas%rowtype; v piefirme.ventas%rowtype; o piefirme.ingresos%rowtype; v_iva numeric;
begin
  if coalesce(p_monto, 0) <= 0 then return; end if;
  select * into d from piefirme.devoluciones_venta where id = p_dev;
  select * into l from piefirme.venta_lineas where id = d.venta_linea_id;
  select * into v from piefirme.ventas where id = d.venta_id;
  select * into o from piefirme.ingresos where venta_id = v.id and not es_reembolso order by fecha_pago, created_at limit 1;
  if not found then return; end if;
  perform set_config('app.c_rpc', 'on', true);
  v_iva := case when l.importe > 0 then least(round(p_monto * l.iva_monto / l.importe, 2), p_monto) else 0 end;
  insert into piefirme.ingresos (organizacion_id, sede_id, fecha_pago, forma_pago, importe, iva, clasificacion, renglon_id, venta_id, cita_id, paciente_id, podologo_id,
                               concepto, origen_registro, es_reembolso, ingreso_origen_id)
  values (d.organizacion_id, v.sede_id, piefirme_app.c_fecha_local(d.organizacion_id, d.created_at), p_forma, p_monto, v_iva, o.clasificacion,
          piefirme_app.c_renglon_id(d.organizacion_id, l.renglon_edr, l.tipo, l.servicio_id), v.id, v.cita_id, v.paciente_id, v.podologo_id,
          'Devolución · ' || d.motivo, 'automatico', true, o.id);
end $$;
revoke all on function piefirme_app.devolucion_ingreso(uuid, text, numeric) from public, anon, authenticated;

-- ───────────────────────────── líneas que se pueden devolver (para la pantalla) ─────────────────────────────
create or replace function piefirme.devolucion_lineas(p_venta uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v piefirme.ventas%rowtype;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor', 'operario', 'encargado') then raise exception 'sin permiso para devolver' using errcode = 'PF403'; end if;
  select * into v from piefirme.ventas where id = p_venta and organizacion_id = v_org;
  if not found or not piefirme_app.puede_sede(v.sede_id) then raise exception 'ticket no encontrado' using errcode = 'PF404'; end if;
  return jsonb_build_object(
    'venta', jsonb_build_object('id', v.id, 'folio', v.folio, 'estado', v.estado, 'sede_id', v.sede_id, 'paciente_id', v.paciente_id, 'total', v.total,
                                'pagado_monedero', coalesce((select sum(p.monto) from piefirme.pagos p where p.venta_id = v.id and p.metodo = 'monedero'), 0),
                                'devuelto_monedero', coalesce((select sum(d.monto_monedero) from piefirme.devoluciones_ticket d where d.venta_id = v.id), 0)),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('linea_id', l.id, 'descripcion', l.descripcion, 'tipo', l.tipo, 'cantidad', l.cantidad, 'importe', l.importe,
                   'devuelta', coalesce(dv.cant, 0), 'devuelto_monto', coalesce(dv.monto, 0), 'disponible', l.cantidad - coalesce(dv.cant, 0),
                   'es_producto', l.tipo = 'producto', 'devolvible', l.tipo in ('servicio', 'producto')) order by l.orden)
                  from piefirme.venta_lineas l
                  left join lateral (select sum(d.cantidad) as cant, sum(d.monto) as monto from piefirme.devoluciones_venta d where d.venta_linea_id = l.id) dv on true
                 where l.venta_id = v.id), '[]'::jsonb));
end $$;
revoke all on function piefirme.devolucion_lineas(uuid) from public, anon;
grant execute on function piefirme.devolucion_lineas(uuid) to authenticated;

-- ───────────────────────────── devolver desde el ticket ─────────────────────────────
-- p_lineas: [{"linea_id": uuid, "cantidad": n, "reingresa": bool}, …]. Devuelve {ok, …}; los fallos de clave NO lanzan error (el intento queda guardado).
create or replace function piefirme.devolver_ticket(p_venta uuid, p_lineas jsonb, p_destino text, p_motivo text, p_autorizador uuid default null, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v piefirme.ventas%rowtype; e jsonb; l piefirme.venta_lineas%rowtype;
  v_cant numeric; v_reing boolean; v_prev_c numeric; v_prev_m numeric; v_monto numeric; v_total numeric := 0; v_n integer := 0;
  v_items jsonb := '[]'::jsonb; v_tope numeric; v_k jsonb; v_aut uuid; v_pm numeric; v_pm_prev numeric; v_mon numeric; v_rest numeric; v_destino text;
  v_turno uuid; v_dt uuid := gen_random_uuid(); v_dv uuid; v_mov uuid; v_saldo numeric; v_it jsonb; v_asig_m numeric := 0; v_asig_r numeric := 0; v_part_m numeric; v_part_r numeric; v_i integer := 0;
  v_forma text;
begin
  if auth.uid() is null or v_org is null or not piefirme_app.org_activa() then raise exception 'sin sesión válida' using errcode = 'PF401'; end if;
  if v_rol not in ('administrador', 'supervisor', 'operario', 'encargado') then raise exception 'sin permiso para devolver' using errcode = 'PF403'; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'la devolución exige motivo' using errcode = 'PF400'; end if;
  if p_destino not in ('monedero', 'efectivo', 'tarjeta') then raise exception 'elige el destino de la devolución' using errcode = 'PF400'; end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'elige qué se devuelve' using errcode = 'PF400'; end if;

  select * into v from piefirme.ventas where id = p_venta and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(v.sede_id) then raise exception 'ticket no encontrado' using errcode = 'PF404'; end if;
  if v.estado = 'facturada' then return jsonb_build_object('ok', false, 'error', 'facturada', 'mensaje', 'El ticket tiene factura vigente: se corrige con una nota de crédito en Facturación.'); end if;
  if v.estado not in ('cobrada', 'por_facturar') then return jsonb_build_object('ok', false, 'error', 'estado', 'mensaje', 'Solo se devuelve sobre tickets cobrados.'); end if;

  -- 1 · renglones: validación y monto prorrateado (lo que queda de la línea si se devuelve lo último)
  for e in select * from jsonb_array_elements(p_lineas) loop
    select * into l from piefirme.venta_lineas where id = (e ->> 'linea_id')::uuid and venta_id = v.id;
    if not found then raise exception 'línea que no es de este ticket' using errcode = 'PF404'; end if;
    if l.tipo not in ('servicio', 'producto') then
      return jsonb_build_object('ok', false, 'error', 'no_devolvible', 'mensaje', format('«%s» no se devuelve desde aquí (planes, paquetes, membresías y gift cards se resuelven con Administración).', l.descripcion));
    end if;
    v_cant := nullif(e ->> 'cantidad', '')::numeric;
    if v_cant is null or v_cant <= 0 then raise exception 'indica cuántas piezas se devuelven de «%»', l.descripcion using errcode = 'PF400'; end if;
    select coalesce(sum(cantidad), 0), coalesce(sum(monto), 0) into v_prev_c, v_prev_m from piefirme.devoluciones_venta where venta_linea_id = l.id;
    if v_prev_c + v_cant > l.cantidad then return jsonb_build_object('ok', false, 'error', 'excede', 'mensaje', format('De «%s» solo quedan %s por devolver.', l.descripcion, l.cantidad - v_prev_c)); end if;
    v_monto := case when v_prev_c + v_cant = l.cantidad then l.importe - v_prev_m else round(l.importe * v_cant / l.cantidad, 2) end;
    if v_monto <= 0 then return jsonb_build_object('ok', false, 'error', 'sin_monto', 'mensaje', format('«%s» no tiene importe por devolver.', l.descripcion)); end if;
    v_reing := coalesce((e ->> 'reingresa')::boolean, false) and l.tipo = 'producto';
    v_items := v_items || jsonb_build_object('linea_id', l.id, 'cantidad', v_cant, 'monto', v_monto, 'reingresa', v_reing);
    v_total := v_total + v_monto; v_n := v_n + 1;
  end loop;
  if exists (select 1 from jsonb_array_elements(v_items) x group by x ->> 'linea_id' having count(*) > 1) then raise exception 'una línea se repite en la devolución' using errcode = 'PF400'; end if;

  -- 2 · la pieza que reingresa respeta el control de cancelaciones con bloqueo (290-292): con el bloqueo encendido pasa por escaneo, foto y clave
  if exists (select 1 from jsonb_array_elements(v_items) x where (x ->> 'reingresa')::boolean)
     and coalesce(piefirme_app.ctl_cfg_num(v_org, 'cancelacion_con_bloqueo', v.sede_id), 0) >= 1 then
    return jsonb_build_object('ok', false, 'error', 'bloqueo', 'mensaje', 'Esta sucursal valida el regreso de piezas con escaneo, foto en vivo y clave de supervisor: pídelo desde «Tickets del día», o devuelve sin reingresar la pieza.');
  end if;

  -- 3 · quién autoriza: administrador solo; supervisor hasta su tope; todos los demás (y el supervisor por encima del tope) con la clave de un administrador/supervisor
  v_tope := piefirme_app.param_num(v_org, 'supervisor_devolucion_max', 0);
  if v_rol = 'administrador' or (v_rol = 'supervisor' and v_total <= v_tope + 0.005) then
    v_aut := auth.uid();
  else
    if p_autorizador is null or coalesce(p_pin, '') = '' then
      return jsonb_build_object('ok', false, 'error', 'requiere_clave', 'mensaje', 'Una devolución la autoriza Administración: pide la clave (PIN) de un supervisor o del dueño.', 'total', v_total);
    end if;
    v_k := piefirme_app.ctl_verificar_clave(v_org, p_autorizador, p_pin);
    if not (v_k ->> 'ok')::boolean then return v_k; end if;     -- el intento (y el bloqueo de 3 fallos) quedan guardados
    if v_k ->> 'rol' = 'supervisor' and v_total > v_tope + 0.005 then
      return jsonb_build_object('ok', false, 'error', 'excede_tope_supervisor', 'mensaje', format('Un supervisor autoriza devoluciones hasta $%s; arriba requiere la clave del dueño.', to_char(v_tope, 'FM999,999,990.00')));
    end if;
    v_aut := (v_k ->> 'autorizador_id')::uuid;
  end if;

  -- 4 · reparto: lo que se pagó con monedero regresa al monedero en proporción; el resto va al destino elegido
  select coalesce(sum(monto), 0) into v_pm from piefirme.pagos where venta_id = v.id and metodo = 'monedero';
  select coalesce(sum(monto_monedero), 0) into v_pm_prev from piefirme.devoluciones_ticket where venta_id = v.id;
  if p_destino = 'monedero' then v_mon := v_total;
  elsif v_pm > 0 and v.total > 0 then v_mon := least(v_total, greatest(0, v_pm - v_pm_prev), round(v_total * v_pm / v.total, 2));
  else v_mon := 0; end if;
  v_rest := v_total - v_mon;
  if v_mon > 0 and v.paciente_id is null then
    return jsonb_build_object('ok', false, 'error', 'sin_cliente', 'mensaje', 'El ticket no tiene cliente: sin cliente no hay monedero. Elige efectivo o tarjeta.');
  end if;
  v_destino := case when v_rest = 0 then 'monedero' else p_destino end;
  if v_rest > 0 and p_destino = 'monedero' then raise exception 'inconsistencia de reparto' using errcode = 'PF500'; end if;
  if v_rest > 0 and v_destino = 'efectivo' then
    select id into v_turno from piefirme.turnos_caja where sede_id = v.sede_id and cajero_id = auth.uid() and estado = 'abierto';
    if v_turno is null then return jsonb_build_object('ok', false, 'error', 'sin_turno', 'mensaje', 'Para devolver en efectivo abre tu turno de caja en esta sucursal: el dinero sale de la caja.'); end if;
  end if;

  -- 5 · registro
  perform set_config('app.dev_ticket', 'on', true);
  insert into piefirme.devoluciones_ticket (id, organizacion_id, sede_id, venta_id, folio, destino, monto_total, monto_monedero, monto_reembolso, motivo, autorizado_por, estado_reembolso)
  values (v_dt, v_org, v.sede_id, v.id, piefirme_app.siguiente_folio_devolucion(v.sede_id), v_destino, v_total, v_mon, v_rest, btrim(p_motivo), v_aut, case when v_rest > 0 and v_destino = 'tarjeta' then 'pendiente' else 'no_aplica' end);
  v_forma := case v_destino when 'efectivo' then 'efectivo' else 'tarjeta' end;
  for v_it in select * from jsonb_array_elements(v_items) loop
    v_i := v_i + 1;
    v_monto := (v_it ->> 'monto')::numeric;
    insert into piefirme.devoluciones_venta (organizacion_id, sede_id, venta_id, venta_linea_id, cantidad, monto, motivo, reingresa_inventario, autorizado_por, devolucion_ticket_id, destino)
    values (v_org, v.sede_id, v.id, (v_it ->> 'linea_id')::uuid, (v_it ->> 'cantidad')::numeric, v_monto, btrim(p_motivo), (v_it ->> 'reingresa')::boolean, v_aut, v_dt, v_destino)
    returning id into v_dv;
    -- parte monedero y parte reembolso de cada renglón (el último absorbe el redondeo)
    v_part_m := case when v_i = v_n then v_mon - v_asig_m else round(v_monto * v_mon / v_total, 2) end;
    v_part_r := v_monto - v_part_m;
    v_asig_m := v_asig_m + v_part_m; v_asig_r := v_asig_r + v_part_r;
    perform piefirme_app.devolucion_ingreso(v_dv, 'monedero', v_part_m);
    perform piefirme_app.devolucion_ingreso(v_dv, v_forma, v_part_r);
  end loop;
  if v_mon > 0 then
    v_saldo := piefirme_app.monedero_mover(v_org, v.paciente_id, v.sede_id, 'abono_devolucion', v_mon, v.id, v_dt, null, v_aut, 'Devolución del ticket ' || coalesce(v.folio, '') || ' · ' || btrim(p_motivo));
  end if;
  if v_rest > 0 and v_destino = 'efectivo' then
    insert into piefirme.movimientos_caja (organizacion_id, sede_id, turno_id, tipo, monto, concepto, venta_id, autorizacion_id)
    values (v_org, v.sede_id, v_turno, 'devolucion', v_rest, 'Devolución del ticket ' || coalesce(v.folio, '') || ' · ' || btrim(p_motivo), v.id, null) returning id into v_mov;
    update piefirme.devoluciones_ticket set movimiento_caja_id = v_mov where id = v_dt;
  end if;
  perform set_config('app.dev_ticket', 'off', true);
  perform piefirme.registrar_bitacora('actualizar', 'ventas', v.id::text, jsonb_build_object('devolucion', v_dt, 'destino', v_destino, 'total', v_total, 'monedero', v_mon, 'reembolso', v_rest, 'motivo', btrim(p_motivo)), v.sede_id);
  return jsonb_build_object('ok', true, 'id', v_dt, 'folio', (select folio from piefirme.devoluciones_ticket where id = v_dt), 'destino', v_destino, 'monto_total', v_total, 'monto_monedero', v_mon, 'monto_reembolso', v_rest,
                            'saldo_monedero', v_saldo, 'pendiente_tarjeta', v_rest > 0 and v_destino = 'tarjeta', 'movimiento_caja_id', v_mov);
end $$;
revoke all on function piefirme.devolver_ticket(uuid, jsonb, text, text, uuid, text) from public, anon;
grant execute on function piefirme.devolver_ticket(uuid, jsonb, text, text, uuid, text) to authenticated;

-- Administración marca el reembolso a tarjeta como hecho (con la referencia de la terminal o del banco)
create or replace function piefirme.devolucion_marcar_reembolsada(p_devolucion uuid, p_referencia text default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare d piefirme.devoluciones_ticket%rowtype;
begin
  if not piefirme_app.es_admin() then raise exception 'el reembolso a tarjeta lo confirma Administración' using errcode = 'PF403'; end if;
  select * into d from piefirme.devoluciones_ticket where id = p_devolucion and organizacion_id = piefirme_app.org_id() for update;
  if not found then raise exception 'devolución no encontrada' using errcode = 'PF404'; end if;
  if d.estado_reembolso <> 'pendiente' then raise exception 'esta devolución no está pendiente de reembolso' using errcode = 'PF409'; end if;
  perform set_config('app.dev_ticket', 'on', true);
  update piefirme.devoluciones_ticket set estado_reembolso = 'reembolsado', reembolsado_en = now(), reembolsado_por = auth.uid(), referencia_reembolso = nullif(btrim(p_referencia), '') where id = d.id;
  perform set_config('app.dev_ticket', 'off', true);
  perform piefirme.registrar_bitacora('actualizar', 'ventas', d.venta_id::text, jsonb_build_object('reembolso_tarjeta', d.id, 'referencia', p_referencia), d.sede_id);
end $$;
revoke all on function piefirme.devolucion_marcar_reembolsada(uuid, text) from public, anon;
grant execute on function piefirme.devolucion_marcar_reembolsada(uuid, text) to authenticated;

-- ───────────────────────────── lectura ─────────────────────────────
create or replace view piefirme.prp_devoluciones_ticket with (security_invoker = true) as
select d.id, d.organizacion_id, d.sede_id, se.nombre as sede_nombre, d.venta_id, v.folio as venta_folio, v.paciente_id, d.destino, d.folio, d.monto_total, d.monto_monedero, d.monto_reembolso,
       d.motivo, d.autorizado_por, nullif(btrim(coalesce(au.nombre, '') || ' ' || coalesce(au.apellidos, '')), '') as autorizo_nombre,
       d.estado_reembolso, d.reembolsado_en, d.referencia_reembolso, d.movimiento_caja_id,
       d.created_by, nullif(btrim(coalesce(cr.nombre, '') || ' ' || coalesce(cr.apellidos, '')), '') as usuario_nombre, d.created_at,
       nullif(btrim(coalesce(pa.nombre, '') || ' ' || coalesce(pa.apellido_paterno, '') || ' ' || coalesce(pa.apellido_materno, '')), '') as cliente_nombre,
       mm.saldo_despues - mm.monto as saldo_monedero_antes, mm.saldo_despues as saldo_monedero_despues, se.direccion as sede_direccion, se.telefono as sede_telefono, v.cobrada_en as venta_cobrada_en,
       coalesce((select jsonb_agg(jsonb_build_object('descripcion', l.descripcion, 'cantidad', dv.cantidad, 'monto', dv.monto, 'reingresa', dv.reingresa_inventario) order by l.orden)
                   from piefirme.devoluciones_venta dv join piefirme.venta_lineas l on l.id = dv.venta_linea_id where dv.devolucion_ticket_id = d.id), '[]'::jsonb) as detalle
  from piefirme.devoluciones_ticket d
  join piefirme.sedes se on se.id = d.sede_id
  join piefirme.ventas v on v.id = d.venta_id
  left join piefirme.perfiles au on au.id = d.autorizado_por
  left join piefirme.perfiles cr on cr.id = d.created_by
  left join piefirme.pacientes pa on pa.id = v.paciente_id
  left join piefirme.monedero_movimientos mm on mm.devolucion_id = d.id and mm.tipo = 'abono_devolucion';
grant select on piefirme.prp_devoluciones_ticket to authenticated;

select piefirme_app.b_triggers('devoluciones_ticket', true);

-- El libro del monedero muestra el folio de la devolución que lo originó (la vista de 360 se amplía al final para no mover columnas)
create or replace view piefirme.prp_monedero_movimientos with (security_invoker = true) as
select m.id, m.organizacion_id, m.paciente_id, m.sede_id, se.nombre as sede_nombre, m.tipo, m.monto, m.saldo_despues, m.venta_id, v.folio as venta_folio,
       m.devolucion_id, m.pago_id, m.autorizado_por, nullif(btrim(coalesce(au.nombre, '') || ' ' || coalesce(au.apellidos, '')), '') as autorizo_nombre,
       m.nota, m.created_by, nullif(btrim(coalesce(cr.nombre, '') || ' ' || coalesce(cr.apellidos, '')), '') as usuario_nombre, m.created_at,
       dt.folio as devolucion_folio
  from piefirme.monedero_movimientos m
  join piefirme.sedes se on se.id = m.sede_id
  left join piefirme.ventas v on v.id = m.venta_id
  left join piefirme.devoluciones_ticket dt on dt.id = m.devolucion_id
  left join piefirme.perfiles au on au.id = m.autorizado_por
  left join piefirme.perfiles cr on cr.id = m.created_by;
grant select on piefirme.prp_monedero_movimientos to authenticated;
