-- 602 · KIT TRACE (3/4) · CAJA: el renglón del servicio entra por el QR del kit, con servicio y precio amarrados.
--   · venta_lineas gana kit_id. Un renglón con kit lo arma el SERVIDOR: servicio = el del tipo de kit, cantidad 1, precio de catálogo (o el pactado en la cita),
--     sin descuento. Después no se edita ni se cambia por otro servicio (trigger t_0_kit, corre antes que t_venta_linea_bi).
--   · Solo entra un kit «usado» en el cubículo de la misma sucursal y que no esté ya en otro ticket. Quitar el renglón antes de cobrar lo libera (queda registrado).
--   · Al cobrar el ticket los kits pasan a «cobrado»; si el ticket se cancela vuelven a «usado» y la alerta «usado sin cobro» los vuelve a vigilar.
--   · El descuento global del ticket ya no se reparte sobre el renglón del kit (decidido por defecto, revisable).
--   · Caja escanea con kit_para_caja: valida, registra la lectura y devuelve folio, servicio y precio. Un kit ya cobrado = «folio repetido».
-- Caja sin conexión: un kit no entra en modo offline (la validación es del servidor).
-- Depende de: 026, 290–291 (precio no editable, descuento global), 600, 601.
set search_path = piefirme, piefirme_app, extensions;

alter table piefirme.venta_lineas add column if not exists kit_id uuid references piefirme.kit(id);
create index if not exists venta_lineas_kit_idx on piefirme.venta_lineas (kit_id) where kit_id is not null;

create or replace function piefirme_app.kit_rpc_off() returns void language plpgsql as $$ begin perform set_config('app.kit_rpc', 'off', true); end $$;

-- Precio amarrado del renglón: el pactado en la cita (si la cita del ticket es de ese servicio) o el de catálogo vigente en la sucursal.
create or replace function piefirme_app.kit_precio_caja(p_org uuid, p_servicio uuid, p_sede uuid, p_cita uuid) returns numeric
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce((select c.precio_servicio from piefirme.citas c where c.id = p_cita and c.servicio_id = p_servicio and c.precio_servicio > 0),
                  piefirme_app.precio_item(p_org, 'servicio', p_servicio, p_sede), 0)
$$;

-- ───────────────────────────── renglón amarrado al kit ─────────────────────────────
create or replace function piefirme_app.kit_trg_venta_linea() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.ventas%rowtype; k piefirme.kit%rowtype; t piefirme.kit_tipo%rowtype; v_precio numeric; v_serv text; v_otro text;
begin
  if tg_op = 'INSERT' then
    if new.kit_id is null then return new; end if;
    select * into v from piefirme.ventas where id = new.venta_id;
    if not found or v.organizacion_id <> new.organizacion_id then raise exception 'venta inexistente' using errcode = 'PF404'; end if;
    select * into k from piefirme.kit where id = new.kit_id and organizacion_id = new.organizacion_id for update;
    if not found then raise exception 'kit no encontrado' using errcode = 'PF404'; end if;
    if k.estado <> 'usado' then
      raise exception 'kit_no_usado: el kit % está %; a la cuenta solo entra un kit escaneado en el cubículo', k.folio, piefirme_app.kit_estado_texto(k.estado) using errcode = 'PF409';
    end if;
    if k.venta_linea_id is not null and k.venta_linea_id <> new.id then
      select folio into v_otro from piefirme.ventas where id = k.venta_id;
      raise exception 'kit_en_otro_ticket: el kit % ya está en el ticket %', k.folio, coalesce(v_otro, '(sin folio)') using errcode = 'PF409';
    end if;
    if k.sede_id <> v.sede_id then raise exception 'el kit % es de otra sucursal', k.folio using errcode = 'PF409'; end if;
    select * into t from piefirme.kit_tipo where id = k.kit_tipo_id;
    select nombre into v_serv from piefirme.servicios where id = t.servicio_id;
    v_precio := piefirme_app.kit_precio_caja(v.organizacion_id, t.servicio_id, v.sede_id, v.cita_id);
    if coalesce(v_precio, 0) <= 0 then
      raise exception 'el servicio «%» del kit no tiene precio de catálogo vigente en esta sucursal', v_serv using errcode = 'PF422';
    end if;
    new.tipo := 'servicio'; new.servicio_id := t.servicio_id; new.producto_id := null; new.oferta_id := null;
    new.plan_adquirido_id := null; new.promocion_id := null; new.cantidad := 1; new.tipo_precio := 'fijo'; new.precio_unitario := v_precio;
    new.descuento_pct := 0; new.descuento_monto := 0; new.descuento_motivo := null; new.descuento_motivo_id := null; new.autorizacion_descuento_id := null;
    new.descripcion := v_serv || ' · kit ' || k.folio;
    perform piefirme_app.kit_rpc_on();
    update piefirme.kit set venta_id = v.id, venta_linea_id = new.id where id = k.id;
    perform piefirme_app.kit_rpc_off();
    perform piefirme_app.kit_lectura_reg(new.organizacion_id, k.id, 'caja', 'aceptada', 'entró al ticket', v.sede_id, 'usado', 'usado', 'venta', v.id);
    return new;
  elsif tg_op = 'UPDATE' then
    if old.kit_id is null and new.kit_id is null then return new; end if;
    if new.kit_id is distinct from old.kit_id then
      raise exception 'kit_amarrado: el kit de un renglón no se cambia; quite el renglón y escanee el kit correcto' using errcode = 'PF403';
    end if;
    if (new.tipo, new.servicio_id, new.cantidad, new.precio_unitario, new.tipo_precio, new.descuento_pct, new.descuento_monto, new.plan_adquirido_id, new.promocion_id)
       is distinct from (old.tipo, old.servicio_id, old.cantidad, old.precio_unitario, old.tipo_precio, old.descuento_pct, old.descuento_monto, old.plan_adquirido_id, old.promocion_id) then
      raise exception 'kit_amarrado: el renglón del kit entra por QR con su servicio y su precio; no se edita ni se cambia por otro servicio' using errcode = 'PF403';
    end if;
    return new;
  else  -- DELETE: liberar el kit si el ticket aún no se cobra (si ya se cobró, t_venta_linea_inm lo impide y todo se deshace)
    if old.kit_id is null then return old; end if;
    select * into k from piefirme.kit where id = old.kit_id for update;
    if found and k.venta_linea_id = old.id and k.estado = 'usado' then
      perform piefirme_app.kit_rpc_on();
      update piefirme.kit set venta_id = null, venta_linea_id = null where id = k.id;
      perform piefirme_app.kit_rpc_off();
      perform piefirme_app.kit_lectura_reg(old.organizacion_id, k.id, 'retiro_caja', 'aceptada', 'se quitó el renglón del ticket', old.sede_id, 'usado', 'usado', 'venta', old.venta_id);
    end if;
    return old;
  end if;
end $$;
drop trigger if exists t_0_kit on piefirme.venta_lineas;
create trigger t_0_kit before insert or update or delete on piefirme.venta_lineas for each row execute function piefirme_app.kit_trg_venta_linea();

-- ───────────────────────────── cobro y cancelación del ticket ─────────────────────────────
create or replace function piefirme_app.kit_trg_venta_cobro() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare k record;
begin
  if new.estado is not distinct from old.estado then return null; end if;
  if old.estado in ('por_cobrar', 'cuenta_abierta') and new.estado in ('cobrada', 'por_facturar', 'facturada') then
    perform piefirme_app.kit_rpc_on();
    for k in select x.id from piefirme.kit x where x.venta_id = new.id and x.estado = 'usado'
               and exists (select 1 from piefirme.venta_lineas l where l.id = x.venta_linea_id and l.venta_id = new.id) for update loop
      update piefirme.kit set estado = 'cobrado', cobrado_en = coalesce(new.cobrada_en, now()) where id = k.id;
      perform piefirme_app.kit_lectura_reg(new.organizacion_id, k.id, 'cobro', 'aceptada', null, new.sede_id, 'usado', 'cobrado', 'venta', new.id);
    end loop;
    perform piefirme_app.kit_rpc_off();
  elsif new.estado = 'cancelada' then
    perform piefirme_app.kit_rpc_on();
    for k in select x.id, x.estado from piefirme.kit x where x.venta_id = new.id for update loop
      update piefirme.kit set estado = 'usado', venta_id = null, venta_linea_id = null, cobrado_en = null where id = k.id;
      perform piefirme_app.kit_lectura_reg(new.organizacion_id, k.id, 'cobro_cancelado', 'aceptada', 'ticket cancelado', new.sede_id, k.estado, 'usado', 'venta', new.id);
    end loop;
    perform piefirme_app.kit_rpc_off();
  end if;
  return null;
end $$;
drop trigger if exists t_kit_cobro on piefirme.ventas;
create trigger t_kit_cobro after update of estado on piefirme.ventas for each row execute function piefirme_app.kit_trg_venta_cobro();

-- ───────────────────────────── escaneo en caja ─────────────────────────────
create or replace function piefirme.kit_para_caja(p_sede uuid, p_codigo text, p_cita uuid default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('cobrar', p_sede); k piefirme.kit%rowtype; t piefirme.kit_tipo%rowtype; v_serv text; v_precio numeric;
        v_tk text; v_est text; v_res jsonb; v_pac text;
begin
  k := piefirme_app.kit_por_codigo(v_org, p_codigo);
  if k.id is null then return piefirme_app.kit_rechazo(v_org, null, 'caja', 'desconocido', 'El código no es de un kit de esta clínica.', p_sede, p_codigo); end if;
  if k.estado = 'cobrado' then
    select folio into v_tk from piefirme.ventas where id = k.venta_id;
    v_res := piefirme_app.kit_rechazo(v_org, k.id, 'caja', 'ya_cobrado', format('El kit %s ya se cobró en el ticket %s. Un kit se cobra una sola vez.', k.folio, coalesce(v_tk, '(sin folio)')), p_sede, p_codigo, 'venta', k.venta_id);
    perform piefirme_app.ctl_alerta_nueva(v_org, p_sede, 'kit_folio_repetido',
              format('Folio repetido: el kit %s, ya cobrado en el ticket %s, se volvió a escanear en Caja de %s por %s.', k.folio, coalesce(v_tk, '?'), piefirme_app.kit_nombre_sede(p_sede),
                     coalesce(piefirme_app.ctl_nombre_usuario(auth.uid()), 'un usuario')),
              'kit_lectura', (v_res ->> 'lectura_id')::uuid, null, false);
    return v_res;
  end if;
  if k.estado <> 'usado' then
    return piefirme_app.kit_rechazo(v_org, k.id, 'caja', 'sin_usar', format('El kit %s está %s: a la cuenta solo entra un kit escaneado en el cubículo.', k.folio, piefirme_app.kit_estado_texto(k.estado)), p_sede, p_codigo);
  end if;
  if k.sede_id <> p_sede then
    return piefirme_app.kit_rechazo(v_org, k.id, 'caja', 'otra_sucursal', format('El kit %s se usó en %s.', k.folio, piefirme_app.kit_nombre_sede(k.sede_id)), p_sede, p_codigo);
  end if;
  if k.venta_linea_id is not null then
    select folio, estado into v_tk, v_est from piefirme.ventas where id = k.venta_id;
    return piefirme_app.kit_rechazo(v_org, k.id, 'caja', 'en_ticket', format('El kit %s ya está en el ticket %s (%s).', k.folio, coalesce(v_tk, '(sin folio)'), replace(coalesce(v_est, ''), '_', ' ')),
                                    p_sede, p_codigo, 'venta', k.venta_id, jsonb_build_object('venta_id', k.venta_id));
  end if;
  select * into t from piefirme.kit_tipo where id = k.kit_tipo_id;
  select nombre into v_serv from piefirme.servicios where id = t.servicio_id;
  v_precio := piefirme_app.kit_precio_caja(v_org, t.servicio_id, p_sede, p_cita);
  if coalesce(v_precio, 0) <= 0 then
    return piefirme_app.kit_rechazo(v_org, k.id, 'caja', 'sin_precio', format('El servicio «%s» del kit no tiene precio de catálogo vigente en esta sucursal.', v_serv), p_sede, p_codigo);
  end if;
  select btrim(concat_ws(' ', p.nombre, p.apellido_paterno, p.apellido_materno)) into v_pac from piefirme.pacientes p where p.id = k.paciente_id;
  perform piefirme_app.kit_lectura_reg(v_org, k.id, 'caja', 'aceptada', 'consulta en caja', p_sede, 'usado', 'usado');
  return jsonb_build_object('ok', true, 'kit_id', k.id, 'folio', k.folio, 'tipo', t.nombre, 'codigo', t.codigo, 'servicio_id', t.servicio_id, 'servicio', v_serv, 'precio', v_precio,
                            'paciente_id', k.paciente_id, 'paciente', v_pac, 'cita_id', k.cita_id, 'usado_en', k.usado_en);
end $$;

-- ───────────────────────────── descuento global: no toca el renglón del kit ─────────────────────────────
create or replace function piefirme.aplicar_descuento_global(p_venta uuid, p_tipo text, p_valor numeric, p_motivo text, p_autorizacion uuid default null, p_motivo_id uuid default null)
returns void language plpgsql security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.ventas%rowtype; l record; v_resto numeric; v_asig numeric; v_bruto numeric; v_n integer; v_i integer := 0; v_motivo text := p_motivo;
begin
  if piefirme_app.rol() not in ('administrador', 'operario', 'encargado') then raise exception 'sin permiso' using errcode = 'PF403'; end if;
  if p_tipo not in ('pct', 'monto') or p_valor is null or p_valor < 0 then raise exception 'descuento inválido' using errcode = 'PF400'; end if;
  select * into v from piefirme.ventas where id = p_venta for update;
  if not found or v.estado not in ('por_cobrar', 'cuenta_abierta') then raise exception 'el ticket no admite descuentos' using errcode = 'PF409'; end if;
  if p_motivo_id is not null then
    select nombre into v_motivo from piefirme.ctl_motivo where id = p_motivo_id and organizacion_id = v.organizacion_id and tipo = 'descuento' and activo;
    if not found then raise exception 'el motivo de descuento no está en el catálogo vigente' using errcode = 'PF400'; end if;
  end if;
  -- Kit Trace (602): el renglón que entró por el QR de un kit no lleva descuento; el global se reparte entre los demás renglones
  select coalesce(sum(importe_bruto), 0), count(*) into v_bruto, v_n from piefirme.venta_lineas where venta_id = p_venta and kit_id is null;
  if v_n = 0 or v_bruto = 0 then raise exception 'no hay importe sobre el cual descontar (el renglón de un kit no lleva descuento)' using errcode = 'PF409'; end if;
  v_resto := case when p_tipo = 'monto' then least(p_valor, v_bruto) else 0 end;
  for l in select * from piefirme.venta_lineas where venta_id = p_venta and kit_id is null order by orden, created_at loop
    v_i := v_i + 1;
    if p_tipo = 'pct' then
      update piefirme.venta_lineas set descuento_pct = p_valor, descuento_monto = 0, descuento_motivo = v_motivo, descuento_motivo_id = p_motivo_id, autorizacion_descuento_id = p_autorizacion where id = l.id;
    else
      v_asig := case when v_i = v_n then v_resto else least(v_resto, round(p_valor * l.importe_bruto / v_bruto, 2)) end;
      v_resto := v_resto - v_asig;
      update piefirme.venta_lineas set descuento_pct = 0, descuento_monto = v_asig, descuento_motivo = v_motivo, descuento_motivo_id = p_motivo_id, autorizacion_descuento_id = p_autorizacion where id = l.id;
    end if;
  end loop;
  update piefirme.ventas set descuento_global_tipo = p_tipo, descuento_global_valor = p_valor, descuento_motivo = v_motivo, autorizacion_descuento_id = p_autorizacion where id = p_venta;
end $$;
revoke all on function piefirme.aplicar_descuento_global(uuid, text, numeric, text, uuid, uuid) from public, anon;
grant execute on function piefirme.aplicar_descuento_global(uuid, text, numeric, text, uuid, uuid) to authenticated, service_role;

-- ───────────────────────────── privilegios ─────────────────────────────
revoke all on function piefirme.kit_para_caja(uuid, text, uuid) from public, anon;
grant execute on function piefirme.kit_para_caja(uuid, text, uuid) to authenticated;
revoke all on function piefirme_app.kit_precio_caja(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function piefirme_app.kit_trg_venta_linea() from public, anon, authenticated;
revoke all on function piefirme_app.kit_trg_venta_cobro() from public, anon, authenticated;
revoke all on function piefirme_app.kit_rpc_off() from public, anon, authenticated;

notify pgrst, 'reload schema';
