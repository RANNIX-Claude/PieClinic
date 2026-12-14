-- 339 · PEDIDOS ESPECIALES · nuevo orden: PRIMERO el pedido y la aprobación del propietario (que fija el monto); DESPUÉS los abonos en Caja.
-- Decisión del dueño (dic-2026): la sucursal solicita el pedido describiendo el producto por sus parámetros (tarifario 338), el propietario lo
-- aprueba y fija el monto (en los casos abiertos, el importe lo pone él), y solo entonces el cliente paga. Antes de entregar puede haber VARIOS abonos.
--
--   solicitado ──aprobar (monto)──▶ aprobado ──abonos ≥ mínimo──▶ autorizado ──▶ enviado_proveedor ▶ aceptado ▶ en_transito ▶ recibido ▶ entregado
--        └──▶ en_espera / cancelado (desde cualquier etapa previa a «recibido»)
--
--   · «aprobado»: el propietario fijó el total, capturó costos y se generó la orden de compra; el cliente todavía no ha cubierto el anticipo mínimo.
--   · «autorizado»: los abonos ya cubren el anticipo mínimo (% del proveedor o del parámetro `pedido_anticipo_pct`, o el total si el producto «liquida al 100 %»):
--     ya se puede pedir al proveedor. Los abonos siguen permitidos hasta la entrega; `anticipo_monto` es lo abonado y `saldo` lo que falta.
--   · Cada abono es una fila de `anticipos` ligada al pedido (comprobante con folio); en la entrega todos se aplican al ticket como pago «anticipo».
-- Se eliminan `pedido_cobrar_anticipo` y `pedido_autorizar` y el estado «anticipo_cobrado» (los pedidos de prueba del orden anterior se borran antes de aplicar).
set search_path = piefirme, piefirme_app, extensions;

do $$ begin
  if exists (select 1 from piefirme.pedidos_especiales where estado = 'anticipo_cobrado') then
    raise exception 'hay pedidos en «anticipo cobrado» del orden anterior: bórralos (son de prueba) antes de aplicar la 339';
  end if;
end $$;

-- ───────────── columnas y reglas de integridad ─────────────
alter table piefirme.pedidos_especiales
  add column if not exists anticipo_minimo numeric(14,2) not null default 0 check (anticipo_minimo >= 0),
  add column if not exists liquida_100     boolean not null default false;

do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'piefirme.pedidos_especiales'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) ilike '%anticipo_cobrado%' or pg_get_constraintdef(oid) ilike '%autorizado_por is not null%') loop
    execute format('alter table piefirme.pedidos_especiales drop constraint %I', c.conname);
  end loop;
end $$;
alter table piefirme.pedidos_especiales add constraint pedidos_especiales_estado_chk
  check (estado in ('solicitado','aprobado','autorizado','enviado_proveedor','aceptado','en_transito','recibido','entregado','en_espera','cancelado'));
alter table piefirme.pedidos_especiales add constraint pedidos_especiales_autoriz_chk
  check (estado not in ('aprobado','autorizado','enviado_proveedor','aceptado','en_transito','recibido','entregado') or autorizado_por is not null);

-- ───────────── transiciones válidas ─────────────
create or replace function piefirme_app.pedido_bi() returns trigger language plpgsql security definer
  set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_ok boolean;
begin
  if tg_op = 'INSERT' then
    if new.estado <> 'solicitado' then raise exception 'un pedido nace solicitado' using errcode = 'PF409'; end if;
    if not exists (select 1 from piefirme.sedes s where s.id = new.sede_id and s.organizacion_id = new.organizacion_id)
       or not exists (select 1 from piefirme.pacientes p where p.id = new.paciente_id and p.organizacion_id = new.organizacion_id)
       or not exists (select 1 from piefirme.proveedores v where v.id = new.proveedor_id and v.organizacion_id = new.organizacion_id) then
      raise exception 'el pedido mezcla datos de otra clínica' using errcode = 'PF403';
    end if;
    return new;
  end if;
  if new.estado is distinct from old.estado then
    v_ok := (old.estado = 'solicitado'         and new.estado in ('aprobado','en_espera','cancelado'))
         or (old.estado = 'aprobado'           and new.estado in ('autorizado','en_espera','cancelado'))
         or (old.estado = 'autorizado'         and new.estado in ('enviado_proveedor','en_espera','cancelado'))
         or (old.estado = 'enviado_proveedor'  and new.estado in ('aceptado','en_espera','cancelado'))
         or (old.estado = 'aceptado'           and new.estado in ('en_transito','recibido','en_espera','cancelado'))
         or (old.estado = 'en_transito'        and new.estado in ('recibido','en_espera','cancelado'))
         or (old.estado = 'recibido'           and new.estado = 'entregado')
         or (old.estado = 'en_espera'          and new.estado in ('solicitado','cancelado'));
    if not v_ok then raise exception 'transición de pedido no permitida: % → %', old.estado, new.estado using errcode = 'PF409'; end if;
    if new.estado = 'cancelado' then new.cancelado_en := coalesce(new.cancelado_en, now()); new.cancelado_por := coalesce(new.cancelado_por, auth.uid()); end if;
    if new.estado = 'en_espera' then new.espera_en := now(); end if;
    if new.estado = 'recibido' and (new.recepcion_id is null or new.recibido_por is null) then
      raise exception 'recibido exige la recepción de mercancía y quién la hizo' using errcode = 'PF409';
    end if;
  elsif old.estado in ('entregado','cancelado') then
    raise exception 'el pedido ya está %: no se modifica', old.estado using errcode = 'PF409';
  end if;
  if new.total is distinct from old.total or new.anticipo_monto is distinct from old.anticipo_monto or new.anticipo_minimo is distinct from old.anticipo_minimo then
    if coalesce(current_setting('app.pedido_rpc', true), '') <> 'on' then
      raise exception 'el dinero del pedido solo cambia por las funciones de pedidos (aprobar, abonar, cancelar)' using errcode = 'PF409';
    end if;
  end if;
  return new;
end $$;

-- ───────────── piezas internas ─────────────
-- Recalcula lo abonado a partir de los abonos pagados y mantiene la cuenta por cobrar del saldo (una por pedido).
create or replace function piefirme_app.pedido_abrir_cxc(p_pedido uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype; v_id uuid;
begin
  select * into p from piefirme.pedidos_especiales where id = p_pedido;
  if p.cuenta_cobrar_id is null then
    if p.saldo <= 0 then return; end if;
    v_id := gen_random_uuid();
    insert into piefirme.cuentas_por_cobrar (id, organizacion_id, sede_id, paciente_id, origen_tipo, concepto, clasificacion, importe, fecha_emision, fecha_limite, creado_por)
    values (v_id, p.organizacion_id, p.sede_id, p.paciente_id, 'otro', 'Saldo del pedido ' || p.folio, 'producto', p.saldo, piefirme_app.hoy_org(p.organizacion_id), p.plazo_saldo, auth.uid());
    update piefirme.pedidos_especiales set cuenta_cobrar_id = v_id where id = p.id;
  elsif p.saldo > 0 then
    update piefirme.cuentas_por_cobrar set importe = p.saldo where id = p.cuenta_cobrar_id and cobrado = 0 and estado <> 'cancelada';
  else
    update piefirme.cuentas_por_cobrar set estado = 'cancelada', cancelada_motivo = 'Pedido ' || p.folio || ' liquidado con abonos' where id = p.cuenta_cobrar_id and cobrado = 0 and estado <> 'cancelada';
  end if;
end $$;

create or replace function piefirme_app.pedido_recalcular_abonos(p_pedido uuid) returns numeric
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v numeric; v_primero uuid;
begin
  select coalesce(sum(monto), 0), (array_agg(id order by created_at))[1] into v, v_primero from piefirme.anticipos where pedido_especial_id = p_pedido and estado = 'pagado';
  perform set_config('app.pedido_rpc', 'on', true);
  update piefirme.pedidos_especiales set anticipo_monto = v, anticipo_id = v_primero where id = p_pedido;
  return v;
end $$;

create or replace function piefirme_app.pedido_resolver_anticipo(p_pedido uuid, p_destino text, p_motivo text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype;
begin
  select * into p from piefirme.pedidos_especiales where id = p_pedido;
  if p.anticipo_monto > 0 and p_destino = 'devolucion' then
    update piefirme.anticipos set estado = 'reembolsado', reembolso_monto = monto, nota = coalesce(nota || ' · ', '') || 'Devolución por pedido detenido: ' || p_motivo
     where pedido_especial_id = p.id and estado = 'pagado';
    update piefirme.pedidos_especiales set anticipo_monto = 0, anticipo_id = null where id = p.id;
  end if;   -- saldo_favor: los abonos siguen «pagados» y el cliente puede aplicarlos en Caja
  if p.cuenta_cobrar_id is not null then
    update piefirme.cuentas_por_cobrar set estado = 'cancelada', cancelada_motivo = 'Pedido ' || p.folio || ' detenido: ' || p_motivo where id = p.cuenta_cobrar_id and cobrado = 0 and estado <> 'cancelada';
    update piefirme.pedidos_especiales set cuenta_cobrar_id = null where id = p.id;
  end if;
end $$;

create or replace function piefirme_app.pedido_poner_espera(p_pedido uuid, p_origen text, p_motivo text, p_destino text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype;
begin
  p := piefirme_app.pedido_cargar(p_pedido);
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'indica el motivo' using errcode = '22023'; end if;
  if p.anticipo_monto > 0 and coalesce(p_destino, '') not in ('devolucion', 'saldo_favor') then
    raise exception 'elige qué pasa con lo abonado: devolverlo al cliente o dejarlo como saldo a favor' using errcode = '22023';
  end if;
  perform piefirme_app.pedido_cancelar_oc(p.id, 'Pedido ' || p.folio || ' en espera: ' || p_motivo);
  perform piefirme_app.pedido_resolver_anticipo(p.id, p_destino, p_motivo);
  perform set_config('app.pedido_motivo', p_motivo, true);
  update piefirme.pedidos_especiales set estado = 'en_espera', espera_origen = p_origen, espera_motivo = btrim(p_motivo), destino_anticipo = p_destino,
         autorizado_por = null, autorizado_en = null, anticipo_cobrado_en = null, mensaje_enviado_en = null, aceptado_en = null, aceptado_por = null, fecha_acordada = null, guia_envio = null, fecha_estimada_llegada = null, transito_en = null
   where id = p.id;
  perform set_config('app.pedido_motivo', '', true);
end $$;

create or replace function piefirme.pedido_rechazar(p_pedido uuid, p_motivo text, p_destino text default null)
returns void language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype;
begin
  if not piefirme_app.es_admin() then raise exception 'solo el propietario (administración) rechaza pedidos' using errcode = '42501'; end if;
  select * into p from piefirme.pedidos_especiales where id = p_pedido;
  if p.estado not in ('solicitado', 'aprobado') then raise exception 'solo se rechaza un pedido por aprobar o aprobado sin enviar (está %)', p.estado using errcode = 'PF409'; end if;
  perform piefirme_app.pedido_poner_espera(p_pedido, 'propietario', p_motivo, p_destino);
end $$;

create or replace function piefirme.pedido_reanudar(p_pedido uuid, p_proveedor uuid default null)
returns void language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype;
begin
  if piefirme_app.rol()::text not in ('administrador', 'recepcion') then raise exception 'sin permiso' using errcode = '42501'; end if;
  p := piefirme_app.pedido_cargar(p_pedido);
  if p.estado <> 'en_espera' then raise exception 'solo se reanuda un pedido en espera' using errcode = 'PF409'; end if;
  if p_proveedor is not null then
    if not exists (select 1 from piefirme.proveedores where id = p_proveedor and organizacion_id = p.organizacion_id and activo) then raise exception 'proveedor inexistente o dado de baja' using errcode = 'PF404'; end if;
  end if;
  perform set_config('app.pedido_motivo', 'Reanudado tras «' || coalesce(p.espera_motivo, '') || '»', true);
  update piefirme.pedidos_especiales set estado = 'solicitado', proveedor_id = coalesce(p_proveedor, proveedor_id), espera_origen = null, espera_motivo = null, destino_anticipo = null, espera_en = null, anticipo_minimo = 0
   where id = p.id;
  perform set_config('app.pedido_motivo', '', true);
  perform piefirme_app.pedido_recalcular_abonos(p.id);   -- si dejó saldo a favor, esos abonos siguen contando; el propietario vuelve a aprobar
end $$;

create or replace function piefirme.pedido_cancelar(p_pedido uuid, p_motivo text, p_destino text default null)
returns void language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype; v_admin boolean := piefirme_app.es_admin();
begin
  if piefirme_app.rol()::text not in ('administrador', 'recepcion', 'podologo') then raise exception 'sin permiso' using errcode = '42501'; end if;
  p := piefirme_app.pedido_cargar(p_pedido);
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'indica el motivo de la cancelación' using errcode = '22023'; end if;
  if p.estado in ('recibido', 'entregado', 'cancelado') then raise exception 'un pedido % no se cancela desde aquí', p.estado using errcode = 'PF409'; end if;
  if not v_admin and not (p.estado = 'solicitado' and p.solicitado_por = auth.uid()) then
    raise exception 'solo el propietario cancela un pedido ya aprobado o en proceso' using errcode = '42501';
  end if;
  if p.anticipo_monto > 0 and p.destino_anticipo is null and coalesce(p_destino, '') not in ('devolucion', 'saldo_favor') then
    raise exception 'elige qué pasa con lo abonado: devolverlo al cliente o dejarlo como saldo a favor' using errcode = '22023';
  end if;
  perform piefirme_app.pedido_cancelar_oc(p.id, 'Pedido ' || p.folio || ' cancelado: ' || p_motivo);
  if p.destino_anticipo is null then perform piefirme_app.pedido_resolver_anticipo(p.id, p_destino, p_motivo); end if;
  perform set_config('app.pedido_motivo', p_motivo, true);
  update piefirme.pedidos_especiales set estado = 'cancelado', cancelado_motivo = btrim(p_motivo), destino_anticipo = coalesce(destino_anticipo, p_destino) where id = p.id;
  perform set_config('app.pedido_motivo', '', true);
end $$;

-- ───────────── 1 · solicitar el pedido (sin dinero) ─────────────
-- p_lineas: [{proveedor_id, tarifa_id?, tipo_item?, descripcion, cantidad, precio_unitario?, parametros?:{talla,variante,…}, caracteristicas?:[…], costo_estimado?}]
--   · con tarifa_id: el precio sale del tarifario (no lo cambia quien solicita); si la tarifa no tiene precio (caso abierto) el propietario lo fija al aprobar;
--   · sin tarifa_id: caso abierto (descripción libre); el precio que se escriba es solo una propuesta.
drop function if exists piefirme.pedido_crear(uuid, uuid, jsonb, date, date, text, numeric);
create or replace function piefirme.pedido_crear(p_sede uuid, p_paciente uuid, p_lineas jsonb, p_fecha_prometida date, p_plazo_saldo date, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_hoy date; v_nota uuid := gen_random_uuid(); v_folio text;
  g record; l jsonb; v_prov piefirme.proveedores%rowtype; tf piefirme.pedido_tarifas%rowtype; v_ped uuid; v_tot numeric; v_ord int; v_it record; v_lin uuid; v_costo numeric;
  v_res jsonb := '[]'::jsonb; v_tn numeric := 0; v_tipo text; v_cars jsonb; v_fp text; v_precio numeric; v_cant numeric; v_talla numeric; v_par jsonb; v_cot boolean; v_abiertas int;
begin
  if v_org is null or v_rol not in ('administrador', 'recepcion', 'podologo') then raise exception 'sin permiso para solicitar pedidos' using errcode = '42501'; end if;
  if not piefirme_app.org_activa() then raise exception 'la clínica está en solo lectura' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) or not piefirme_app.puede_sede(p_sede) then raise exception 'sucursal no permitida' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.pacientes where id = p_paciente and organizacion_id = v_org) then raise exception 'cliente inexistente' using errcode = 'PF404'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  if p_fecha_prometida is null or p_fecha_prometida < v_hoy then raise exception 'la fecha prometida de entrega no puede estar en el pasado' using errcode = '22023'; end if;
  if p_plazo_saldo is null or p_plazo_saldo < v_hoy then raise exception 'el plazo para pagar el saldo no puede estar en el pasado' using errcode = '22023'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'el pedido no tiene partidas' using errcode = '22023'; end if;
  perform set_config('app.pedido_rpc', 'on', true);
  insert into piefirme.pedido_notas (id, organizacion_id, sede_id, paciente_id, fecha_prometida, plazo_saldo, nota, creado_por)
  values (v_nota, v_org, p_sede, p_paciente, p_fecha_prometida, p_plazo_saldo, nullif(btrim(p_nota), ''), auth.uid()) returning folio into v_folio;
  for g in select distinct (x ->> 'proveedor_id')::uuid as pid from jsonb_array_elements(p_lineas) x loop
    select * into v_prov from piefirme.proveedores where id = g.pid and organizacion_id = v_org and activo;
    if not found then raise exception 'proveedor inexistente o dado de baja' using errcode = 'PF404'; end if;
    v_ped := gen_random_uuid();
    insert into piefirme.pedidos_especiales (id, organizacion_id, sede_id, nota_id, paciente_id, proveedor_id, anticipo_pct, fecha_prometida, plazo_saldo, solicitado_por)
    values (v_ped, v_org, p_sede, v_nota, p_paciente, g.pid, coalesce(v_prov.anticipo_pct, piefirme_app.param_num(v_org, 'pedido_anticipo_pct', 50)), p_fecha_prometida, p_plazo_saldo, auth.uid());
    v_ord := 0; v_tot := 0; v_abiertas := 0;
    for l in select x from jsonb_array_elements(p_lineas) x where (x ->> 'proveedor_id')::uuid = g.pid loop
      v_tipo := coalesce(l ->> 'tipo_item', 'otro');
      v_cant := coalesce((l ->> 'cantidad')::numeric, 0);
      if v_cant <= 0 then raise exception 'la cantidad debe ser mayor a cero' using errcode = '22023'; end if;
      v_par := case when jsonb_typeof(l -> 'parametros') = 'object' then l -> 'parametros' else '{}'::jsonb end;
      if nullif(l ->> 'tarifa_id', '') is not null then
        select * into tf from piefirme.pedido_tarifas where id = (l ->> 'tarifa_id')::uuid and organizacion_id = v_org and activa;
        if not found then raise exception 'la tarifa elegida no existe o está desactivada' using errcode = 'PF404'; end if;
        v_tipo := piefirme_app.tipo_de_familia(tf.familia);
        if tf.talla_desde is not null then
          v_talla := nullif(v_par ->> 'talla', '')::numeric;
          if v_talla is null or v_talla < tf.talla_desde or v_talla > tf.talla_hasta then raise exception 'la talla % no corresponde al rango % a % de la tarifa', v_talla, tf.talla_desde, tf.talla_hasta using errcode = '22023'; end if;
        end if;
        v_cot := tf.precio is null;
        v_precio := case when v_cot then coalesce((l ->> 'precio_unitario')::numeric, 0) else tf.precio end;   -- el precio de tarifa no lo cambia quien solicita
        v_par := v_par || jsonb_strip_nulls(jsonb_build_object('familia', tf.familia, 'concepto', tf.concepto, 'variante', tf.variante, 'talla_desde', tf.talla_desde, 'talla_hasta', tf.talla_hasta, 'unidad', tf.unidad, 'liquida_100', tf.liquida_100));
      else
        tf := null;
        v_cot := true;
        v_precio := coalesce((l ->> 'precio_unitario')::numeric, 0);
      end if;
      if v_precio < 0 then raise exception 'el precio no puede ser negativo' using errcode = '22023'; end if;
      if v_tipo not in ('zapato', 'plantilla', 'aditamento', 'otro') then raise exception 'tipo de producto inválido (%)', v_tipo using errcode = '22023'; end if;
      if coalesce(btrim(l ->> 'descripcion'), '') = '' then raise exception 'cada partida lleva descripción' using errcode = '22023'; end if;
      -- las características describen el producto; el precio ya lo da la tarifa o el propietario, así que no suman importe
      v_cars := case when jsonb_typeof(l -> 'caracteristicas') = 'array'
                     then coalesce((select jsonb_agg(c || '{"efecto_precio":"ninguno","monto_unitario":0,"importe":0}'::jsonb) from jsonb_array_elements(l -> 'caracteristicas') c), '[]'::jsonb)
                     else '[]'::jsonb end;
      select * into v_it from piefirme_app.pedido_item_base(v_org, v_tipo);
      v_ord := v_ord + 1; v_lin := gen_random_uuid();
      insert into piefirme.pedido_especial_lineas (id, organizacion_id, sede_id, pedido_id, orden, tipo_item, producto_id, servicio_id, descripcion, caracteristicas, cantidad, precio_unitario, tarifa_id, parametros, por_cotizar)
      values (v_lin, v_org, p_sede, v_ped, v_ord, v_tipo, v_it.o_producto, v_it.o_servicio, btrim(l ->> 'descripcion'), v_cars, v_cant, v_precio, tf.id, v_par, v_cot);
      v_costo := coalesce((l ->> 'costo_estimado')::numeric, 0);
      if v_costo > 0 and v_rol = 'administrador' then
        insert into piefirme.pedido_especial_costos (linea_id, organizacion_id, sede_id, pedido_id, costo_unitario, capturado_por) values (v_lin, v_org, p_sede, v_ped, v_costo, auth.uid());
      end if;
      v_tot := v_tot + round(v_cant * v_precio, 2);
      if v_cot then v_abiertas := v_abiertas + 1; end if;
    end loop;
    update piefirme.pedidos_especiales set total = v_tot where id = v_ped;
    select folio into v_fp from piefirme.pedidos_especiales where id = v_ped;
    v_res := v_res || jsonb_build_object('id', v_ped, 'folio', v_fp, 'proveedor_id', g.pid, 'total', v_tot, 'partidas_abiertas', v_abiertas);
    v_tn := v_tn + v_tot;
  end loop;
  update piefirme.pedido_notas set total = v_tn, anticipo_total = 0 where id = v_nota;
  return jsonb_build_object('nota_id', v_nota, 'folio', v_folio, 'total', v_tn, 'pedidos', v_res);
end $$;

-- ───────────── 2 · aprobación del propietario: fija el monto, captura costos y genera la orden de compra ─────────────
-- p_partidas: [{linea_id, precio_unitario}] solo para partidas abiertas (por cotizar). p_anticipo_minimo: opcional; por omisión el % del proveedor o del parámetro
-- (o el total si algún producto «liquida al 100 %»).
drop function if exists piefirme.pedido_autorizar(uuid, jsonb);
create or replace function piefirme.pedido_aprobar(p_pedido uuid, p_partidas jsonb default null, p_costos jsonb default null, p_anticipo_minimo numeric default null)
returns uuid language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype; pv piefirme.proveedores%rowtype; c jsonb; lr record; v_oc uuid := gen_random_uuid(); v_ol uuid; v_falta int; v_sin_monto int;
  v_total numeric; v_min numeric; v_pct numeric; v_liq boolean; v_pagado numeric;
begin
  if not piefirme_app.es_admin() then raise exception 'solo el propietario (administración) aprueba pedidos' using errcode = '42501'; end if;
  p := piefirme_app.pedido_cargar(p_pedido);
  if p.estado <> 'solicitado' then raise exception 'solo se aprueba un pedido solicitado (está %)', p.estado using errcode = 'PF409'; end if;
  if p_partidas is not null then
    for c in select x from jsonb_array_elements(p_partidas) x loop
      if coalesce((c ->> 'precio_unitario')::numeric, 0) <= 0 then raise exception 'el monto de cada partida debe ser mayor a cero' using errcode = '22023'; end if;
      update piefirme.pedido_especial_lineas set precio_unitario = (c ->> 'precio_unitario')::numeric
       where id = (c ->> 'linea_id')::uuid and pedido_id = p.id and por_cotizar;
      if not found then raise exception 'solo se fija el monto de las partidas abiertas del pedido' using errcode = 'PF409'; end if;
    end loop;
  end if;
  select count(*) into v_sin_monto from piefirme.pedido_especial_lineas where pedido_id = p.id and precio_unitario <= 0;
  if v_sin_monto > 0 then raise exception 'fija el monto de las % partida(s) abiertas antes de aprobar', v_sin_monto using errcode = 'PF409'; end if;
  if p_costos is not null then
    for c in select x from jsonb_array_elements(p_costos) x loop
      if coalesce((c ->> 'costo')::numeric, 0) <= 0 then raise exception 'el costo estimado debe ser mayor a cero' using errcode = '22023'; end if;
      insert into piefirme.pedido_especial_costos (linea_id, organizacion_id, sede_id, pedido_id, costo_unitario, capturado_por)
      select l2.id, l2.organizacion_id, l2.sede_id, l2.pedido_id, (c ->> 'costo')::numeric, auth.uid() from piefirme.pedido_especial_lineas l2 where l2.id = (c ->> 'linea_id')::uuid and l2.pedido_id = p.id
      on conflict (linea_id) do update set costo_unitario = excluded.costo_unitario, capturado_por = excluded.capturado_por, updated_at = now();
    end loop;
  end if;
  select count(*) into v_falta from piefirme.pedido_especial_lineas l left join piefirme.pedido_especial_costos k on k.linea_id = l.id where l.pedido_id = p.id and k.linea_id is null;
  if v_falta > 0 then raise exception 'captura el costo estimado de las % partida(s) sin costo antes de aprobar', v_falta using errcode = 'PF409'; end if;
  select coalesce(sum(round(cantidad * precio_unitario, 2)), 0) into v_total from piefirme.pedido_especial_lineas where pedido_id = p.id;
  select * into pv from piefirme.proveedores where id = p.proveedor_id;
  v_pct := coalesce(pv.anticipo_pct, piefirme_app.param_num(p.organizacion_id, 'pedido_anticipo_pct', 50));
  v_liq := exists (select 1 from piefirme.pedido_especial_lineas l join piefirme.pedido_tarifas t on t.id = l.tarifa_id where l.pedido_id = p.id and t.liquida_100);
  v_min := case when v_liq then v_total
                when p_anticipo_minimo is not null then least(greatest(round(p_anticipo_minimo, 2), 0), v_total)
                else round(v_total * v_pct / 100, 2) end;
  insert into piefirme.ordenes_compra (id, organizacion_id, sede_id, proveedor_id, fecha, entrega_esperada, condiciones_pago, dias_credito, solicita_id, notas)
  values (v_oc, p.organizacion_id, p.sede_id, p.proveedor_id, piefirme_app.hoy_org(p.organizacion_id), p.fecha_prometida, pv.condiciones_pago, pv.dias_credito, p.solicitado_por, 'Pedido especial ' || p.folio);
  for lr in select l2.*, k.costo_unitario as costo from piefirme.pedido_especial_lineas l2 join piefirme.pedido_especial_costos k on k.linea_id = l2.id where l2.pedido_id = p.id order by l2.orden loop
    v_ol := gen_random_uuid();
    insert into piefirme.oc_lineas (id, organizacion_id, sede_id, oc_id, producto_id, descripcion, cantidad, costo_unitario)
    values (v_ol, lr.organizacion_id, lr.sede_id, v_oc, lr.producto_id, lr.descripcion, lr.cantidad, lr.costo);
    update piefirme.pedido_especial_lineas set oc_linea_id = v_ol where id = lr.id;
  end loop;
  update piefirme.ordenes_compra set autorizada_por = auth.uid() where id = v_oc;
  update piefirme.pedidos_especiales set total = v_total, anticipo_pct = v_pct, anticipo_minimo = v_min, liquida_100 = v_liq where id = p.id;
  update piefirme.pedido_notas set total = (select coalesce(sum(total), 0) from piefirme.pedidos_especiales where nota_id = p.nota_id) where id = p.nota_id;
  perform set_config('app.pedido_motivo', 'Aprobado por el propietario · total ' || v_total, true);
  update piefirme.pedidos_especiales set estado = 'aprobado', autorizado_por = auth.uid(), autorizado_en = now(), oc_id = v_oc where id = p.id;
  perform set_config('app.pedido_motivo', '', true);
  -- si trae saldo a favor de un pedido anterior (reanudado), ya cuenta como abono
  v_pagado := piefirme_app.pedido_recalcular_abonos(p.id);
  if v_pagado >= v_min - 0.004 then
    perform set_config('app.pedido_motivo', 'Abonos previos cubren el anticipo mínimo', true);
    update piefirme.pedidos_especiales set estado = 'autorizado', anticipo_cobrado_en = now() where id = p.id;
    perform set_config('app.pedido_motivo', '', true);
  end if;
  if v_pagado > 0 then perform piefirme_app.pedido_abrir_cxc(p.id); end if;
  return v_oc;
end $$;

create or replace function piefirme.pedido_actualizar_costos(p_pedido uuid, p_costos jsonb)
returns void language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype; c jsonb;
begin
  if not piefirme_app.es_admin() then raise exception 'los costos solo los captura administración' using errcode = '42501'; end if;
  p := piefirme_app.pedido_cargar(p_pedido);
  if p.estado <> 'solicitado' then raise exception 'el costo ya no se cambia aquí: el pedido está %', p.estado using errcode = 'PF409'; end if;
  for c in select x from jsonb_array_elements(p_costos) x loop
    if coalesce((c ->> 'costo')::numeric, 0) <= 0 then raise exception 'el costo estimado debe ser mayor a cero' using errcode = '22023'; end if;
    insert into piefirme.pedido_especial_costos (linea_id, organizacion_id, sede_id, pedido_id, costo_unitario, capturado_por)
    select l.id, l.organizacion_id, l.sede_id, l.pedido_id, (c ->> 'costo')::numeric, auth.uid() from piefirme.pedido_especial_lineas l where l.id = (c ->> 'linea_id')::uuid and l.pedido_id = p.id
    on conflict (linea_id) do update set costo_unitario = excluded.costo_unitario, capturado_por = excluded.capturado_por, updated_at = now();
  end loop;
  insert into piefirme.pedido_especial_bitacora (organizacion_id, sede_id, pedido_id, accion, detalle) values (p.organizacion_id, p.sede_id, p.id, 'costos', jsonb_build_object('partidas', jsonb_array_length(p_costos)));
end $$;

-- ───────────── 3 · abono en Caja (puede haber varios antes de entregar) ─────────────
drop function if exists piefirme.pedido_cobrar_anticipo(uuid, text, text, numeric);
create or replace function piefirme.pedido_cobrar_abono(p_pedido uuid, p_monto numeric, p_metodo text, p_referencia text default null, p_efectivo_recibido numeric default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype; t piefirme.turnos_caja%rowtype; v_ant uuid := gen_random_uuid(); v_folio text; v_lib boolean := false; v_monto numeric;
begin
  if piefirme_app.rol()::text not in ('administrador', 'recepcion') then raise exception 'siempre cobra caja (P-078)' using errcode = 'PF403'; end if;
  if p_metodo not in ('efectivo', 'tarjeta', 'transferencia', 'clip') then raise exception 'método de pago inválido' using errcode = '22023'; end if;
  v_monto := round(coalesce(p_monto, 0), 2);
  if v_monto <= 0 then raise exception 'el abono debe ser mayor a cero' using errcode = '22023'; end if;
  p := piefirme_app.pedido_cargar(p_pedido);
  if p.estado not in ('aprobado', 'autorizado', 'enviado_proveedor', 'aceptado', 'en_transito', 'recibido') then
    raise exception 'el pedido está % y no recibe abonos (primero lo aprueba el propietario)', p.estado using errcode = 'PF409';
  end if;
  if v_monto > p.saldo + 0.004 then raise exception 'el abono ($%) supera lo que falta por pagar ($%)', v_monto, p.saldo using errcode = 'PF409'; end if;
  select * into t from piefirme.turnos_caja where sede_id = p.sede_id and cajero_id = auth.uid() and estado = 'abierto';
  if not found then raise exception 'abra su turno de caja en esta sede' using errcode = 'PF409'; end if;
  if p_metodo = 'efectivo' and p_efectivo_recibido is not null and p_efectivo_recibido < v_monto then raise exception 'el efectivo recibido no cubre el abono' using errcode = 'PF409'; end if;
  insert into piefirme.anticipos (id, organizacion_id, sede_id, paciente_id, origen, monto, metodo, estado, pagado_en, referencia, pedido_especial_id, turno_id, created_by, nota)
  values (v_ant, p.organizacion_id, p.sede_id, p.paciente_id, 'mostrador', v_monto, p_metodo, 'pagado', now(), nullif(btrim(p_referencia), ''), p.id, t.id, auth.uid(),
          'Abono del pedido ' || p.folio) returning folio into v_folio;
  if p_metodo = 'efectivo' then   -- el efectivo entra al cajón del turno: queda en el corte como depósito
    insert into piefirme.movimientos_caja (organizacion_id, sede_id, turno_id, tipo, monto, concepto, created_by)
    values (p.organizacion_id, p.sede_id, t.id, 'deposito', v_monto, 'Abono del pedido ' || p.folio, auth.uid());
  end if;
  perform piefirme_app.pedido_recalcular_abonos(p.id);
  select * into p from piefirme.pedidos_especiales where id = p.id;
  if p.estado = 'aprobado' and p.anticipo_monto >= p.anticipo_minimo - 0.004 then
    perform set_config('app.pedido_motivo', 'Anticipo mínimo cubierto con el abono ' || coalesce(v_folio, ''), true);
    update piefirme.pedidos_especiales set estado = 'autorizado', anticipo_cobrado_en = now() where id = p.id;
    perform set_config('app.pedido_motivo', '', true);
    v_lib := true;
  end if;
  perform piefirme_app.pedido_abrir_cxc(p.id);
  select * into p from piefirme.pedidos_especiales where id = p.id;
  return jsonb_build_object('anticipo_id', v_ant, 'folio', v_folio, 'pedido_id', p.id, 'pedido', p.folio, 'monto', v_monto, 'metodo', p_metodo, 'total', p.total, 'abonado', p.anticipo_monto,
                            'pendiente', p.saldo, 'anticipo_minimo', p.anticipo_minimo, 'liberado', v_lib or p.estado <> 'aprobado',
                            'cambio', case when p_metodo = 'efectivo' and p_efectivo_recibido is not null then p_efectivo_recibido - v_monto end);
end $$;

-- ───────────── 4 · entrega: todos los abonos se aplican al ticket como pago «anticipo» ─────────────
create or replace function piefirme.pedido_entregar(p_pedido uuid, p_pagos jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.pedidos_especiales%rowtype; t piefirme.turnos_caja%rowtype; v uuid := gen_random_uuid(); l record; c jsonb; x jsonb; v_vl uuid; v_aut uuid := gen_random_uuid();
  v_suma numeric := 0; v_saldo numeric; v_i int := 0; v_j int; v_folio text; a record; v_abonos numeric;
begin
  if piefirme_app.rol()::text not in ('administrador', 'recepcion') then raise exception 'siempre cobra caja (P-078)' using errcode = 'PF403'; end if;
  p := piefirme_app.pedido_cargar(p_pedido);
  if p.estado <> 'recibido' then raise exception 'solo se entrega un pedido recibido en la sucursal (está %)', p.estado using errcode = 'PF409'; end if;
  select * into t from piefirme.turnos_caja where sede_id = p.sede_id and cajero_id = auth.uid() and estado = 'abierto';
  if not found then raise exception 'abra su turno de caja en esta sucursal' using errcode = 'PF409'; end if;
  v_saldo := p.total - p.anticipo_monto;
  if jsonb_typeof(coalesce(p_pagos, '[]'::jsonb)) <> 'array' then raise exception 'pagos inválidos' using errcode = '22023'; end if;
  for x in select e from jsonb_array_elements(coalesce(p_pagos, '[]'::jsonb)) e loop
    if coalesce(x ->> 'metodo', '') not in ('efectivo', 'tarjeta', 'transferencia', 'clip') then raise exception 'método de pago inválido' using errcode = '22023'; end if;
    if coalesce((x ->> 'monto')::numeric, 0) <= 0 then raise exception 'cada pago lleva un monto mayor a cero' using errcode = '22023'; end if;
    v_suma := v_suma + (x ->> 'monto')::numeric;
  end loop;
  if abs(v_suma - v_saldo) > 0.005 then raise exception 'el saldo del pedido es $% y los pagos suman $%', v_saldo, v_suma using errcode = 'PF409'; end if;
  select coalesce(sum(monto), 0) into v_abonos from piefirme.anticipos where pedido_especial_id = p.id and estado = 'pagado';
  if abs(v_abonos - p.anticipo_monto) > 0.005 then raise exception 'los abonos del pedido no están disponibles (suman $% y el pedido lleva $%)', v_abonos, p.anticipo_monto using errcode = 'PF409'; end if;
  perform set_config('app.pedido_cobro', 'on', true);
  insert into piefirme.autorizaciones_admin (id, organizacion_id, tipo, solicitante_id, autorizador_id, motivo, detalle, vigente_hasta)
  values (v_aut, p.organizacion_id, 'otro', auth.uid(), p.autorizado_por, 'Precio del pedido especial ' || p.folio,
          jsonb_build_object('tipo_real', 'precio', 'pedido_id', p.id, 'folio', p.folio), now() + interval '10 minutes');
  insert into piefirme.ventas (id, organizacion_id, sede_id, origen, paciente_id, estado, created_by, nota)
  values (v, p.organizacion_id, p.sede_id, 'mostrador', p.paciente_id, 'por_cobrar', auth.uid(), 'Entrega del pedido especial ' || p.folio) returning folio into v_folio;
  for l in select * from piefirme.pedido_especial_lineas where pedido_id = p.id order by orden loop
    v_vl := gen_random_uuid();
    insert into piefirme.venta_lineas (id, organizacion_id, sede_id, venta_id, orden, tipo, servicio_id, descripcion, cantidad, precio_unitario, tipo_precio, autorizacion_precio_id)
    values (v_vl, p.organizacion_id, p.sede_id, v, v_i, 'servicio', l.servicio_id, l.descripcion, l.cantidad, l.precio_unitario, 'fijo', v_aut);
    v_j := 0;
    for c in select e from jsonb_array_elements(l.caracteristicas) e loop
      insert into piefirme.venta_linea_caracteristicas (organizacion_id, sede_id, venta_linea_id, caracteristica_id, grupo, nombre, frase, valor, unidad, efecto_precio, monto_unitario, importe, orden)
      values (p.organizacion_id, p.sede_id, v_vl, nullif(c ->> 'id', '')::uuid, coalesce(c ->> 'grupo', 'General'), coalesce(c ->> 'nombre', c ->> 'frase'), coalesce(c ->> 'frase', c ->> 'nombre'),
              nullif(c ->> 'valor', '')::numeric, nullif(c ->> 'unidad', ''), coalesce(nullif(c ->> 'efecto_precio', ''), 'ninguno'), coalesce((c ->> 'monto_unitario')::numeric, 0), coalesce((c ->> 'importe')::numeric, 0), v_j);
      v_j := v_j + 1;
    end loop;
    v_i := v_i + 1;
  end loop;
  for a in select id, monto from piefirme.anticipos where pedido_especial_id = p.id and estado = 'pagado' order by created_at loop
    insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto, anticipo_id, created_by) values (p.organizacion_id, p.sede_id, v, 'anticipo', a.monto, a.id, auth.uid());
  end loop;
  for x in select e from jsonb_array_elements(coalesce(p_pagos, '[]'::jsonb)) e loop
    insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto, referencia, ultimos4, efectivo_recibido, created_by)
    values (p.organizacion_id, p.sede_id, v, x ->> 'metodo', (x ->> 'monto')::numeric, nullif(btrim(x ->> 'referencia'), ''), nullif(x ->> 'ultimos4', ''), nullif(x ->> 'efectivo_recibido', '')::numeric, auth.uid());
  end loop;
  perform piefirme.cobrar_venta(v);
  for l in select producto_id, sum(cantidad) as cant from piefirme.pedido_especial_lineas where pedido_id = p.id group by producto_id loop
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, usuario_id, fecha)
    values (p.organizacion_id, p.sede_id, l.producto_id, 'venta', -l.cant, 'pedido_especial', p.id, p.folio, auth.uid(), now());
  end loop;
  if p.cuenta_cobrar_id is not null then
    update piefirme.cuentas_por_cobrar set cobrado = importe, estado = 'cobrada', venta_id = v where id = p.cuenta_cobrar_id and estado <> 'cancelada';
  end if;
  perform set_config('app.pedido_motivo', 'Entregado al cliente · ticket ' || coalesce(v_folio, ''), true);
  update piefirme.pedidos_especiales set estado = 'entregado', venta_id = v, entregado_en = now(), entregado_por = auth.uid(), saldo_cobrado = v_saldo where id = p.id;
  perform set_config('app.pedido_motivo', '', true);
  return jsonb_build_object('venta_id', v, 'folio', v_folio, 'saldo_cobrado', v_saldo, 'anticipo_aplicado', p.anticipo_monto);
end $$;

-- ───────────── vistas de lectura ─────────────
create or replace view piefirme.prp_pedidos_especiales with (security_invoker = true) as
select p.id, p.organizacion_id, p.sede_id, se.nombre as sede_nombre, p.folio, p.nota_id, n.folio as nota_folio,
       p.paciente_id, btrim(pa.nombre || ' ' || coalesce(pa.apellido_paterno, '') || ' ' || coalesce(pa.apellido_materno, '')) as paciente_nombre,
       p.proveedor_id, piefirme_app.nombre_proveedor_pedido(p.proveedor_id) as proveedor_nombre,
       p.estado,
       case p.estado when 'solicitado' then 1 when 'aprobado' then 2 when 'autorizado' then 3 when 'enviado_proveedor' then 4 when 'aceptado' then 5
                     when 'en_transito' then 6 when 'recibido' then 7 when 'entregado' then 8 when 'en_espera' then 9 else 10 end as etapa_orden,
       p.total, p.anticipo_pct, p.anticipo_monto, p.saldo,
       p.fecha_prometida, p.plazo_saldo, p.fecha_acordada, p.fecha_estimada_llegada,
       (select string_agg(l.cantidad::numeric(10,2)::float8::text || ' × ' || l.descripcion, ' · ' order by l.orden) from piefirme.pedido_especial_lineas l where l.pedido_id = p.id) as producto,
       (select count(*) from piefirme.pedido_especial_lineas l where l.pedido_id = p.id) as partidas,
       (select min(l.tipo_item) from piefirme.pedido_especial_lineas l where l.pedido_id = p.id) as tipo_item,
       p.solicitado_por, piefirme_app.nombre_usuario_pedido(p.solicitado_por) as solicitado_por_nombre, p.created_at,
       p.anticipo_id, a.folio as anticipo_folio, a.estado as anticipo_estado, a.reembolso_estado as anticipo_reembolso_estado, p.anticipo_cobrado_en, p.cuenta_cobrar_id,
       p.autorizado_por, piefirme_app.nombre_usuario_pedido(p.autorizado_por) as autorizado_por_nombre, p.autorizado_en,
       p.espera_origen, p.espera_motivo, p.destino_anticipo, p.espera_en, p.cancelado_motivo, p.cancelado_en,
       p.mensaje_enviado_en, p.aceptado_en, p.respuesta_proveedor, p.guia_envio, p.transito_en,
       p.oc_id, oc.folio as oc_folio, p.recepcion_id, p.cuenta_pagar_id, p.recibido_en, p.recibido_por, piefirme_app.nombre_usuario_pedido(p.recibido_por) as recibido_por_nombre,
       p.venta_id, p.entregado_en, p.saldo_cobrado,
       case when p.estado in ('entregado', 'cancelado', 'en_espera') then null
            when p.estado = 'recibido' and p.plazo_saldo < piefirme_app.hoy_org(p.organizacion_id) then 'rojo'
            when p.estado <> 'recibido' and coalesce(p.fecha_acordada, p.fecha_prometida) < piefirme_app.hoy_org(p.organizacion_id) then 'rojo'
            when coalesce(case when p.estado = 'recibido' then p.plazo_saldo else coalesce(p.fecha_acordada, p.fecha_prometida) end, p.fecha_prometida) <= piefirme_app.hoy_org(p.organizacion_id) + 2 then 'ambar'
            else 'verde' end as semaforo,
       case when p.estado in ('entregado', 'cancelado', 'en_espera') then 0
            when p.estado = 'recibido' then greatest(piefirme_app.hoy_org(p.organizacion_id) - p.plazo_saldo, 0)
            else greatest(piefirme_app.hoy_org(p.organizacion_id) - coalesce(p.fecha_acordada, p.fecha_prometida), 0) end as dias_retraso,
       (p.estado = 'recibido' and p.plazo_saldo < piefirme_app.hoy_org(p.organizacion_id)) as saldo_vencido,
       (case when piefirme_app.ve_costos() then (select sum(round(l.cantidad * k.costo_unitario, 2)) from piefirme.pedido_especial_lineas l join piefirme.pedido_especial_costos k on k.linea_id = l.id where l.pedido_id = p.id) end)::numeric(14,2) as costo_estimado,
       (select count(*) from piefirme.pedido_especial_lineas l left join piefirme.pedido_especial_costos k on k.linea_id = l.id where l.pedido_id = p.id and k.linea_id is null and piefirme_app.ve_costos()) as partidas_sin_costo,
       p.anticipo_minimo, p.liquida_100,
       (select count(*) from piefirme.anticipos ab where ab.pedido_especial_id = p.id and ab.estado = 'pagado') as abonos,
       (select count(*) from piefirme.pedido_especial_lineas l where l.pedido_id = p.id and l.por_cotizar) as partidas_abiertas
  from piefirme.pedidos_especiales p
  join piefirme.pedido_notas n on n.id = p.nota_id
  join piefirme.sedes se on se.id = p.sede_id
  join piefirme.pacientes pa on pa.id = p.paciente_id
  left join piefirme.anticipos a on a.id = p.anticipo_id
  left join piefirme.ordenes_compra oc on oc.id = p.oc_id;

create or replace view piefirme.prp_pedido_lineas with (security_invoker = true) as
select l.id, l.organizacion_id, l.sede_id, l.pedido_id, l.orden, l.tipo_item, l.producto_id, l.servicio_id, l.descripcion, l.caracteristicas, l.cantidad, l.precio_unitario, l.importe, l.oc_linea_id,
       (case when piefirme_app.ve_costos() then k.costo_unitario end)::numeric(14,4) as costo_unitario,
       (case when piefirme_app.ve_costos() then round(l.cantidad * k.costo_unitario, 2) end)::numeric(14,2) as costo_total,
       l.tarifa_id, l.parametros, l.por_cotizar
  from piefirme.pedido_especial_lineas l
  left join piefirme.pedido_especial_costos k on k.linea_id = l.id;

create or replace view piefirme.prp_pedido_abonos with (security_invoker = true) as
select a.id, a.organizacion_id, a.sede_id, a.pedido_especial_id as pedido_id, a.folio, a.monto, a.metodo, a.estado, a.pagado_en, a.reembolso_estado,
       a.created_by, piefirme_app.nombre_usuario_pedido(a.created_by) as cobrado_por_nombre, a.venta_id
  from piefirme.anticipos a
 where a.pedido_especial_id is not null;

grant select on piefirme.prp_pedidos_especiales, piefirme.prp_pedido_lineas, piefirme.prp_pedido_abonos to authenticated, service_role;
revoke all on piefirme.prp_pedidos_especiales, piefirme.prp_pedido_lineas, piefirme.prp_pedido_abonos from anon;

-- ───────────── permisos de ejecución ─────────────
do $$
declare f text;
begin
  foreach f in array array['piefirme.pedido_crear(uuid,uuid,jsonb,date,date,text)', 'piefirme.pedido_aprobar(uuid,jsonb,jsonb,numeric)', 'piefirme.pedido_cobrar_abono(uuid,numeric,text,text,numeric)',
                           'piefirme.pedido_actualizar_costos(uuid,jsonb)', 'piefirme.pedido_rechazar(uuid,text,text)', 'piefirme.pedido_reanudar(uuid,uuid)', 'piefirme.pedido_cancelar(uuid,text,text)',
                           'piefirme.pedido_entregar(uuid,jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['piefirme_app.pedido_abrir_cxc(uuid)', 'piefirme_app.pedido_recalcular_abonos(uuid)', 'piefirme_app.pedido_resolver_anticipo(uuid,text,text)', 'piefirme_app.pedido_poner_espera(uuid,text,text,text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
