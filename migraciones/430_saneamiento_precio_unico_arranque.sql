-- 430 · Saneamiento del catálogo, precio único, matriz por sucursal y fecha de arranque por sucursal (pedido del dueño, 2026-12-13).
-- TODO ES ADITIVO: columnas nuevas con valor por omisión, funciones nuevas y tres funciones existentes reemplazadas con la MISMA firma
-- (invm_producto_nuevo, cobrar_venta, c_venta_cobrada_kardex). No se borra ni se reescribe ningún dato capturado.
--
--  1) Productos: nombre_normalizado (sin acentos ni mayúsculas, columna generada), codigo_estado (EAN-13 / UPC-A con dígito de control,
--     interno, SKU de proveedor o «por confirmar»; columna generada) y nombre_original (el nombre en inglés de la caja, como referencia).
--  2) Precio pendiente: un producto sin precio de catálogo vigente está «pendiente de precio» (producto_precio_catalogo / producto_precio_pendiente).
--     Caja no lo vende: venta_lineas rechaza un producto de venta sin precio de catálogo (salvo en un ticket histórico, que ya se cobró en papel).
--  3) La captura móvil acepta un producto NUEVO sin precio: queda «pendiente de precio» (antes el precio era obligatorio y se adivinaba).
--  4) Matriz de productos por sucursal (inv_matriz_productos), precio único (inv_precio_unico: vista previa y aplicación a todas las
--     sucursales de un golpe) y fusión de duplicados (producto_fusionar). Todo deja bitácora con usuario y fecha.
--  5) Fecha de arranque de operación por sucursal (sedes.fecha_arranque) y tickets históricos (ventas.fecha_nota / ventas.historica):
--     un ticket con fecha de nota ANTERIOR al arranque de su sucursal se registra completo pero no mueve inventario ni entra al corte de caja.

-- ───────────────────────────── 1) normalización y validación de códigos (funciones puras) ─────────────────────────────
create or replace function piefirme_app.texto_normalizado(p text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑÀÈÌÒÙáéíóúüñàèìòù', 'AEIOUUNAEIOUaeiouunaeiou')), '[^a-z0-9]+', ' ', 'g')), '')
$$;

-- GTIN de 12 (UPC-A) o 13 dígitos (EAN-13) con dígito de control correcto. UPC-A = EAN-13 con un 0 a la izquierda.
create or replace function piefirme_app.gtin_valido(p text) returns boolean
language sql immutable parallel safe as $$
  select case when coalesce(p, '') ~ '^[0-9]{12,13}$' then
    (select (10 - (sum(substr(lpad(p, 13, '0'), i, 1)::int * case when i % 2 = 0 then 3 else 1 end) % 10)) % 10
       from generate_series(1, 12) i) = substr(lpad(p, 13, '0'), 13, 1)::int
  else false end
$$;

-- valido (EAN-13 / UPC-A) · interno (lo genera el sistema: INT-…, PROV-INT-… o EAN que empieza con 2) · sku (alfanumérico de proveedor)
-- · por_confirmar (numérico que no cumple EAN-13 ni UPC-A) · sin_codigo
create or replace function piefirme_app.codigo_barras_estado(p_codigo text, p_sku text) returns text
language sql immutable parallel safe as $$
  select case
    when coalesce(btrim(p_codigo), '') = '' then case when coalesce(p_sku, '') like 'PROV-INT-%' then 'interno' else 'sin_codigo' end
    when p_codigo like 'INT-%' or coalesce(p_sku, '') like 'PROV-INT-%' then 'interno'
    when p_codigo ~ '^[0-9]{13}$' and p_codigo like '2%' and piefirme_app.gtin_valido(p_codigo) then 'interno'
    when p_codigo ~ '^[0-9]{12,13}$' and piefirme_app.gtin_valido(p_codigo) then 'valido'
    when p_codigo ~ '^[0-9]+$' then 'por_confirmar'
    else 'sku' end
$$;
grant execute on function piefirme_app.texto_normalizado(text), piefirme_app.gtin_valido(text), piefirme_app.codigo_barras_estado(text, text) to authenticated;

alter table piefirme.productos add column if not exists nombre_normalizado text generated always as (piefirme_app.texto_normalizado(nombre)) stored;
alter table piefirme.productos add column if not exists codigo_estado text generated always as (piefirme_app.codigo_barras_estado(codigo_barras, sku)) stored;
alter table piefirme.productos add column if not exists nombre_original text;
create index if not exists productos_nombre_normalizado_idx on piefirme.productos (organizacion_id, nombre_normalizado);

-- ───────────────────────────── 2) precio de catálogo y «pendiente de precio» ─────────────────────────────
create or replace function piefirme_app.producto_precio_catalogo(p_producto uuid) returns numeric
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select pr.precio from piefirme.precios pr
   where pr.producto_id = p_producto and pr.item_tipo = 'producto' and pr.sede_id is null and pr.precio > 0
     and pr.vigente_desde <= piefirme_app.hoy_org(pr.organizacion_id) and (pr.vigente_hasta is null or pr.vigente_hasta >= piefirme_app.hoy_org(pr.organizacion_id))
   order by pr.vigente_desde desc limit 1
$$;
-- Pendiente de precio: sin precio de catálogo; un producto NUEVO (provisional) además no trae precio en ninguna captura.
create or replace function piefirme_app.producto_precio_pendiente(p_producto uuid) returns boolean
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select piefirme_app.producto_precio_catalogo(p.id) is null
     and (p.estado <> 'provisional' or not exists (select 1 from piefirme.conteo_capturas k where k.producto_id = p.id and k.precio_observado > 0))
    from piefirme.productos p where p.id = p_producto
$$;
revoke all on function piefirme_app.producto_precio_catalogo(uuid), piefirme_app.producto_precio_pendiente(uuid) from public, anon;
grant execute on function piefirme_app.producto_precio_catalogo(uuid), piefirme_app.producto_precio_pendiente(uuid) to authenticated;

-- ───────────────────────────── 5a) fecha de arranque por sucursal y tickets históricos ─────────────────────────────
alter table piefirme.sedes add column if not exists fecha_arranque date;
alter table piefirme.ventas add column if not exists fecha_nota date;
alter table piefirme.ventas add column if not exists historica boolean not null default false;
create index if not exists ventas_historica_idx on piefirme.ventas (sede_id, historica);

-- La fecha de arranque solo cambia por sede_fecha_arranque (advierte, pide confirmación y deja bitácora).
create or replace function piefirme_app.sede_fecha_arranque_bu() returns trigger
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if new.fecha_arranque is distinct from old.fecha_arranque and coalesce(current_setting('app.fecha_arranque', true), '') <> 'on' then
    raise exception 'la fecha de arranque se cambia desde Configuración › Sucursales (pide confirmación y queda en bitácora)' using errcode = 'PF409';
  end if;
  return new;
end $$;
drop trigger if exists t_fecha_arranque on piefirme.sedes;
create trigger t_fecha_arranque before update of fecha_arranque on piefirme.sedes for each row execute function piefirme_app.sede_fecha_arranque_bu();

create or replace function piefirme.sede_fecha_arranque(p_sede uuid, p_fecha date, p_confirmar boolean default false) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare s piefirme.sedes%rowtype; v_org uuid := piefirme_app.org_id(); v_normales int; v_antes int; v_hist int;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración fija la fecha de arranque' using errcode = '42501'; end if;
  select * into s from piefirme.sedes where id = p_sede and organizacion_id = v_org for update;
  if not found then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
  if s.fecha_arranque is not distinct from p_fecha then return jsonb_build_object('ok', true, 'sin_cambio', true); end if;
  select count(*) filter (where not v.historica), count(*) filter (where v.historica),
         count(*) filter (where not v.historica and p_fecha is not null and coalesce(v.fecha_nota, (v.cobrada_en at time zone piefirme_app.zona_org(v_org))::date, (v.created_at at time zone piefirme_app.zona_org(v_org))::date) < p_fecha)
    into v_normales, v_hist, v_antes
    from piefirme.ventas v where v.sede_id = p_sede and v.estado <> 'cancelada';
  if v_normales > 0 and not p_confirmar then
    return jsonb_build_object('ok', false, 'requiere_confirmacion', true, 'tickets_normales', v_normales, 'tickets_historicos', v_hist,
      'normales_antes_de_la_fecha', v_antes, 'fecha_anterior', s.fecha_arranque, 'fecha_nueva', p_fecha,
      'aviso', 'La sucursal ya tiene tickets normales. Cambiar la fecha NO los convierte: lo ya registrado conserva su tipo; solo los tickets que se registren de aquí en adelante se comparan contra la fecha nueva.');
  end if;
  perform set_config('app.fecha_arranque', 'on', true);
  update piefirme.sedes set fecha_arranque = p_fecha where id = p_sede;
  perform set_config('app.fecha_arranque', 'off', true);
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'actualizar', 'sede_fecha_arranque', p_sede::text,
          jsonb_build_object('antes', s.fecha_arranque, 'despues', p_fecha, 'tickets_normales', v_normales, 'tickets_historicos', v_hist, 'confirmado', p_confirmar));
  return jsonb_build_object('ok', true, 'fecha_arranque', p_fecha, 'tickets_normales', v_normales);
end $$;
revoke all on function piefirme.sede_fecha_arranque(uuid, date, boolean) from public, anon;
grant execute on function piefirme.sede_fecha_arranque(uuid, date, boolean) to authenticated;

-- El sistema decide por la fecha: la nota ANTERIOR al arranque de la sucursal es histórica. El capturista no marca nada.
create or replace function piefirme_app.venta_historica_biu() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_arranque date;
begin
  if tg_op = 'UPDATE' and new.fecha_nota is distinct from old.fecha_nota and old.estado not in ('por_cobrar', 'cuenta_abierta') then
    raise exception 'la fecha de la nota de un ticket cerrado no cambia' using errcode = 'PF409';
  end if;
  if tg_op = 'INSERT' or new.fecha_nota is distinct from old.fecha_nota then
    if new.fecha_nota is not null and new.fecha_nota > piefirme_app.hoy_org(new.organizacion_id) then
      raise exception 'la fecha de la nota no puede ser posterior a hoy' using errcode = 'PF400';
    end if;
    select fecha_arranque into v_arranque from piefirme.sedes where id = new.sede_id;
    -- sin fecha de nota = ticket de hoy; sin fecha de arranque = como siempre (todo descuenta existencias)
    new.historica := v_arranque is not null and coalesce(new.fecha_nota, piefirme_app.hoy_org(new.organizacion_id)) < v_arranque;
  else
    new.historica := old.historica;   -- nadie la cambia a mano
  end if;
  -- conserva su turno (la base exige turno en todo ticket cobrado), pero cerrar_turno y el corte la excluyen: ese dinero se cobró en papel
  if new.historica then new.cancelada_turno_id := null; end if;
  return new;
end $$;
drop trigger if exists t_venta_historica on piefirme.ventas;
create trigger t_venta_historica before insert or update on piefirme.ventas for each row execute function piefirme_app.venta_historica_biu();

-- Cobro: el ticket histórico toma la fecha de la nota (ingresos, planes, gift cards) y no entra al turno; el normal, igual que siempre.
create or replace function piefirme.cobrar_venta(p_venta uuid) returns void
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.ventas%rowtype; t piefirme.turnos_caja%rowtype; l piefirme.venta_lineas%rowtype; o piefirme.ofertas%rowtype; v_pagado numeric; v_hoy date; i integer; v_cobrada timestamptz;
begin
  if piefirme_app.rol() not in ('administrador', 'operario', 'encargado') then raise exception 'siempre cobra caja (P-078)' using errcode = 'PF403'; end if;
  select * into v from piefirme.ventas where id = p_venta for update;
  if not found then raise exception 'venta inexistente' using errcode = 'PF404'; end if;
  if v.estado not in ('por_cobrar', 'cuenta_abierta') then raise exception 'el ticket ya está %', v.estado using errcode = 'PF409'; end if;
  if not exists (select 1 from piefirme.venta_lineas where venta_id = p_venta) then raise exception 'el ticket no tiene líneas' using errcode = 'PF409'; end if;
  select * into t from piefirme.turnos_caja where sede_id = v.sede_id and cajero_id = auth.uid() and estado = 'abierto';
  if not found then raise exception 'abra su turno de caja en esta sede' using errcode = 'PF409'; end if;
  select coalesce(sum(monto), 0) into v_pagado from piefirme.pagos where venta_id = p_venta;
  if v_pagado <> v.total then raise exception 'los pagos (%) no cubren el total (%)', v_pagado, v.total using errcode = 'PF409'; end if;
  v_hoy := coalesce(v.fecha_nota, piefirme_app.hoy_org(v.organizacion_id));
  -- la nota de otro día se fecha a mediodía local de ese día; la de hoy, en este momento
  v_cobrada := case when v.fecha_nota is not null and v.fecha_nota < piefirme_app.hoy_org(v.organizacion_id)
                    then (v.fecha_nota + time '12:00') at time zone piefirme_app.zona_org(v.organizacion_id) else now() end;
  for l in select * from piefirme.venta_lineas where venta_id = p_venta order by orden loop
    if l.tipo in ('plan', 'membresia') and v.paciente_id is null then raise exception 'los planes y membresías se venden a un paciente' using errcode = 'PF409'; end if;
    if l.oferta_id is not null then select * into o from piefirme.ofertas where id = l.oferta_id; end if;
    for i in 1..greatest(floor(l.cantidad)::int, 1) loop
      if l.tipo = 'gift_card' then
        insert into piefirme.gift_cards (organizacion_id, oferta_id, sede_venta_id, venta_id, monto_inicial, saldo, fecha_venta, caduca_el)
        values (v.organizacion_id, o.id, v.sede_id, v.id, coalesce(o.monto_saldo, l.importe), coalesce(o.monto_saldo, l.importe), v_hoy,
                (v_hoy + make_interval(months => coalesce(o.caducidad_meses, piefirme_app.param_num(v.organizacion_id, 'vigencia_gift_card_meses', 12)::int)))::date);
      elsif l.tipo = 'plan' then
        insert into piefirme.planes_adquiridos (organizacion_id, sede_compra_id, paciente_id, oferta_id, venta_id, venta_linea_id, fecha_compra, caduca_el,
                                              sesiones_total, precio_total, usable_otra_sede)
        values (v.organizacion_id, v.sede_id, v.paciente_id, o.id, v.id, l.id, v_hoy,
                (v_hoy + make_interval(months => coalesce(o.caducidad_meses, piefirme_app.param_num(v.organizacion_id, 'vigencia_plan_meses', 12)::int)))::date,
                o.sesiones_total, round(l.importe / greatest(floor(l.cantidad), 1), 2), o.usable_otra_sede);
      elsif l.tipo = 'membresia' then
        insert into piefirme.membresias_paciente (organizacion_id, paciente_id, oferta_id, sede_venta_id, venta_id, inicio, vencimiento)
        values (v.organizacion_id, v.paciente_id, o.id, v.sede_id, v.id, v_hoy, (v_hoy + make_interval(months => o.caducidad_meses))::date);
      end if;
    end loop;
    if l.plan_adquirido_id is not null then perform piefirme_app.consumir_plan_en_venta(l.id); end if;   -- sesión pagada con el saldo del plan (130+)
    if l.promocion_id is not null then
      insert into piefirme.usos_promocion (organizacion_id, oferta_id, venta_id, venta_linea_id, paciente_id, sede_id, monto_descuento, motivo, autorizo_id)
      values (v.organizacion_id, l.promocion_id, v.id, l.id, v.paciente_id, v.sede_id, l.descuento, l.descuento_motivo,
              (select autorizador_id from piefirme.autorizaciones_admin where id = l.autorizacion_descuento_id));
    end if;
  end loop;
  -- el ticket histórico conserva el turno en que se capturó, pero cerrar_turno no lo cuenta
  update piefirme.ventas set estado = case when requiere_factura then 'por_facturar' else 'cobrada' end,
         turno_id = t.id, cajero_id = auth.uid(), cobrada_en = v_cobrada where id = p_venta;
end $$;

-- Kardex: el ticket histórico NO mueve existencias (se cuadran con el conteo físico del arranque). Lo demás, igual.
create or replace function piefirme_app.c_venta_cobrada_kardex() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare l record; v_lote uuid;
begin
  if not new.historica then
    for l in select vl.*, p.tipo as ptipo from piefirme.venta_lineas vl join piefirme.productos p on p.id = vl.producto_id
              where vl.venta_id = new.id and vl.tipo = 'producto' and p.tipo = 'venta' loop      -- por encargo: sin inventario (P-087)
      v_lote := (select lp.id from piefirme.lotes_producto lp where lp.id = l.lote_id and lp.sede_id = new.sede_id and lp.producto_id = l.producto_id);
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, usuario_id, fecha)
      values (new.organizacion_id, new.sede_id, l.producto_id, v_lote, 'venta', -l.cantidad, 'venta', new.id, new.folio, coalesce(new.cajero_id, auth.uid()), coalesce(new.cobrada_en, now()));
    end loop;
  end if;
  -- el cobro se registra al registrar el pago; la fecha contable del ingreso es la del cobro del ticket (P-046) — en el histórico, la de la nota
  if new.cobrada_en is not null then
    update piefirme.ingresos set fecha_pago = piefirme_app.c_fecha_local(new.organizacion_id, new.cobrada_en)
     where venta_id = new.id and not es_reembolso and anticipo_id is null and fecha_pago is distinct from piefirme_app.c_fecha_local(new.organizacion_id, new.cobrada_en);
  end if;
  return null;
end $$;

-- Caja no vende un producto de venta pendiente de precio (salvo en un ticket histórico: la nota en papel ya trae su precio).
create or replace function piefirme_app.venta_linea_precio_bi() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if new.tipo = 'producto' and new.producto_id is not null and auth.uid() is not null
     and exists (select 1 from piefirme.productos p where p.id = new.producto_id and p.tipo = 'venta')
     and piefirme_app.producto_precio_catalogo(new.producto_id) is null
     and not coalesce((select v.historica from piefirme.ventas v where v.id = new.venta_id), false) then
    raise exception 'precio_pendiente: «%» tiene el precio pendiente de revisión; no se puede vender hasta que Administración fije su precio', (select nombre from piefirme.productos where id = new.producto_id) using errcode = 'PF409';
  end if;
  return new;
end $$;
-- se llama «a_…» para correr ANTES que t_venta_linea_bi (los BEFORE corren por orden alfabético) y dar este aviso, no el de precio no editable
drop trigger if exists t_venta_linea_precio on piefirme.venta_lineas;
drop trigger if exists t_venta_linea_a_precio on piefirme.venta_lineas;
create trigger t_venta_linea_a_precio before insert on piefirme.venta_lineas for each row execute function piefirme_app.venta_linea_precio_bi();

-- Corte de caja: el ticket histórico NO entra (ese dinero ya se cobró en papel). Misma lógica que antes + «and not v.historica».
CREATE OR REPLACE FUNCTION piefirme.cerrar_turno(p_turno uuid, p_efectivo_contado numeric, p_justificacion text DEFAULT NULL::text, p_autorizacion uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'piefirme', 'piefirme_app', 'extensions', 'pg_temp'
AS $function$
declare
  t piefirme.turnos_caja%rowtype; c piefirme.cortes_caja%rowtype; v_tol numeric; v_id uuid;
  v_ef numeric; v_tar numeric; v_tra numeric; v_clip numeric; v_gc numeric; v_ant numeric; v_cor numeric; v_ret numeric; v_cancel_ef numeric;
  v_cancel_tot numeric; v_cancel_n integer; v_vtot numeric; v_esp numeric; v_dif numeric; a piefirme.autorizaciones_admin%rowtype;
begin
  if piefirme_app.rol() not in ('administrador', 'operario', 'encargado') then raise exception 'sin permiso para cerrar caja' using errcode = 'PF403'; end if;
  select * into t from piefirme.turnos_caja where id = p_turno for update;
  if not found then raise exception 'turno inexistente' using errcode = 'PF404'; end if;
  if t.estado <> 'abierto' then raise exception 'el turno ya está cerrado' using errcode = 'PF409'; end if;
  if t.cajero_id <> auth.uid() and not piefirme_app.es_admin() then raise exception 'solo el cajero del turno o un administrador lo cierra' using errcode = 'PF403'; end if;
  if p_efectivo_contado is null or p_efectivo_contado < 0 then raise exception 'indica el efectivo contado' using errcode = 'PF400'; end if;
  v_tol := piefirme_app.param_num(t.organizacion_id, 'tolerancia_corte_mxn', 50);

  select coalesce(sum(vp.monto) filter (where vp.metodo = 'efectivo'), 0), coalesce(sum(vp.monto) filter (where vp.metodo = 'tarjeta'), 0),
         coalesce(sum(vp.monto) filter (where vp.metodo = 'transferencia'), 0), coalesce(sum(vp.monto) filter (where vp.metodo = 'clip'), 0),
         coalesce(sum(vp.monto) filter (where vp.metodo = 'gift_card'), 0), coalesce(sum(vp.monto) filter (where vp.metodo = 'anticipo'), 0),
         coalesce(sum(vp.monto) filter (where vp.metodo = 'cortesia'), 0)
    into v_ef, v_tar, v_tra, v_clip, v_gc, v_ant, v_cor
    from piefirme.pagos vp join piefirme.ventas v on v.id = vp.venta_id
   where v.turno_id = t.id and not v.historica;      -- incluye cancelados: su reverso entra en cancelaciones
  select coalesce(sum(vp.monto) filter (where vp.metodo = 'efectivo'), 0), coalesce(sum(distinct 0), 0)
    into v_cancel_ef, v_cancel_tot
    from piefirme.pagos vp join piefirme.ventas v on v.id = vp.venta_id where v.cancelada_turno_id = t.id and not v.historica;
  select coalesce(sum(v.total), 0), count(*) into v_cancel_tot, v_cancel_n from piefirme.ventas v where v.cancelada_turno_id = t.id and not v.historica;
  select coalesce(sum(m.monto), 0) into v_ret from piefirme.movimientos_caja m where m.turno_id = t.id and m.tipo in ('retiro', 'gasto', 'devolucion');
  v_ret := v_ret - coalesce((select sum(m.monto) from piefirme.movimientos_caja m where m.turno_id = t.id and m.tipo = 'deposito'), 0);
  select coalesce(sum(v.total), 0) into v_vtot from piefirme.ventas v where v.turno_id = t.id and v.estado <> 'cancelada' and not v.historica;

  v_esp := t.fondo_inicial + v_ef - v_ret - v_cancel_ef;
  v_dif := round(p_efectivo_contado - v_esp, 2);
  if v_dif <> 0 and coalesce(btrim(p_justificacion), '') = '' then raise exception 'justifica la diferencia de caja' using errcode = 'PF400'; end if;
  if abs(v_dif) > v_tol and not piefirme_app.es_admin() then
    select * into a from piefirme.autorizaciones_admin where id = p_autorizacion;
    if not found or a.organizacion_id <> t.organizacion_id or a.tipo <> 'diferencia_corte' or a.vigente_hasta < now() or a.solicitante_id <> auth.uid() then
      raise exception 'diferencia_requiere_administrador: la diferencia (%) supera la tolerancia de %', v_dif, v_tol using errcode = 'PF403';
    end if;
  end if;

  perform set_config('app.cerrando', 'on', true);
  update piefirme.turnos_caja set estado = 'cerrado', cierre_en = now(), efectivo_esperado = v_esp, efectivo_contado = p_efectivo_contado,
         diferencia = v_dif, justificacion = p_justificacion, autorizacion_id = p_autorizacion, cerrado_por = auth.uid() where id = t.id;
  perform set_config('app.cerrando', 'off', true);

  insert into piefirme.cortes_caja (organizacion_id, sede_id, turno_id, ventas_total, cobros_total, ventas_efectivo, ventas_tarjeta, ventas_transferencia,
         ventas_clip, ventas_gift_card, anticipos_aplicados, cortesias, retiros, cancelaciones_efectivo, cancelaciones_total, numero_cancelaciones,
         fondo_inicial, efectivo_esperado, efectivo_contado, diferencia, justificacion, autorizacion_id, cerrado_por)
  values (t.organizacion_id, t.sede_id, t.id, v_vtot, v_ef + v_tar + v_tra + v_clip, v_ef, v_tar, v_tra, v_clip, v_gc, v_ant, v_cor, v_ret,
          v_cancel_ef, v_cancel_tot, v_cancel_n, t.fondo_inicial, v_esp, p_efectivo_contado, v_dif, p_justificacion, p_autorizacion, auth.uid())
  returning id into v_id;
  return v_id;
end $function$;

-- Líneas: en el ticket histórico vale el precio escrito en la nota (como en el ticket sin conexión). Solo cambia la línea marcada «430».
CREATE OR REPLACE FUNCTION piefirme_app.venta_linea_bi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'piefirme', 'piefirme_app', 'extensions', 'pg_temp'
AS $function$
declare
  v piefirme.ventas%rowtype; sv piefirme.servicios%rowtype; pd piefirme.productos%rowtype;
  v_pct_ef numeric; v_max numeric; a piefirme.autorizaciones_admin%rowtype;
  v_cat numeric; v_item uuid; v_tipo_cat text; v_sesion boolean := auth.uid() is not null; v_off boolean; v_abierto boolean := false; v_cita numeric;
  v_cerrado boolean := false; m piefirme.ctl_motivo%rowtype; a_pre piefirme.autorizaciones_admin%rowtype; v_a_ok boolean := false;
begin
  select * into v from piefirme.ventas where id = new.venta_id;
  if not found or v.organizacion_id <> new.organizacion_id then raise exception 'venta inexistente' using errcode = 'PF404'; end if;
  if v.estado not in ('por_cobrar', 'cuenta_abierta') then
    raise exception 'el ticket % ya no admite cambios', v.estado using errcode = 'PF409';
  end if;
  v_off := v.folio_offline is not null or v.historica;   -- 430: el ticket histórico (offline o nota en papel) respeta el precio que se cobró
  new.sede_id := v.sede_id;
  -- ítem, precio congelado e IVA por concepto (P-056)
  if new.tipo = 'servicio' then
    select * into sv from piefirme.servicios where id = new.servicio_id and organizacion_id = new.organizacion_id;
    if not found then raise exception 'servicio inexistente' using errcode = 'PF404'; end if;
    new.descripcion := coalesce(new.descripcion, sv.nombre);
    new.iva_tipo := coalesce(new.iva_tipo, sv.iva_tipo);
    new.clave_sat := coalesce(new.clave_sat, sv.clave_sat); new.unidad_sat := coalesce(new.unidad_sat, sv.unidad_sat); new.renglon_edr := coalesce(new.renglon_edr, sv.renglon_edr);
    if tg_op = 'INSERT' and new.precio_unitario = 0 and new.tipo_precio = 'fijo' then
      if v.cita_id is not null then select precio_servicio into new.precio_unitario from piefirme.citas where id = v.cita_id and servicio_id = new.servicio_id;
      end if;
      if coalesce(new.precio_unitario, 0) = 0 and new.plan_adquirido_id is null then new.precio_unitario := coalesce(piefirme_app.precio_item(new.organizacion_id, 'servicio', sv.id, v.sede_id), 0); end if;
    end if;
    v_abierto := sv.tipo_precio <> 'fijo' or coalesce(sv.admite_caracteristicas, false);
  elsif new.tipo = 'producto' then
    select * into pd from piefirme.productos where id = new.producto_id and organizacion_id = new.organizacion_id;
    if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
    new.descripcion := coalesce(new.descripcion, pd.nombre);
    new.iva_tipo := coalesce(new.iva_tipo, pd.iva_tipo);
    new.clave_sat := coalesce(new.clave_sat, pd.clave_sat); new.unidad_sat := coalesce(new.unidad_sat, pd.unidad_sat); new.renglon_edr := coalesce(new.renglon_edr, pd.renglon_edr);
    if tg_op = 'INSERT' and new.precio_unitario = 0 and new.tipo_precio = 'fijo' then
      new.precio_unitario := coalesce(piefirme_app.precio_item(new.organizacion_id, 'producto', pd.id, v.sede_id), 0);
    end if;
  else
    new.descripcion := coalesce(new.descripcion, (select nombre from piefirme.ofertas where id = new.oferta_id));
    new.iva_tipo := coalesce(new.iva_tipo, 'exento');
    if tg_op = 'INSERT' and new.precio_unitario = 0 and new.tipo_precio = 'fijo' then
      new.precio_unitario := coalesce(piefirme_app.precio_item(new.organizacion_id, 'oferta', new.oferta_id, v.sede_id), 0);
    end if;
  end if;
  if new.plan_adquirido_id is not null then new.tipo_precio := 'saldo_plan'; new.precio_unitario := 0; end if;   -- las curaciones/sesiones de plan van a $0 (P-027)
  new.atendio_id := coalesce(new.atendio_id, v.podologo_id);

  -- ── F1.1 / F1.2 · precio de catálogo congelado y precio no editable ──
  if tg_op = 'INSERT' then
    v_item := coalesce(new.servicio_id, new.producto_id, new.oferta_id);
    v_tipo_cat := case new.tipo when 'servicio' then 'servicio' when 'producto' then 'producto' else 'oferta' end;
    v_cat := piefirme_app.ctl_precio_catalogo(new.organizacion_id, v_tipo_cat, v_item, v.sede_id, piefirme_app.ctl_fecha_venta(v.organizacion_id, v.offline_creada_en));
    new.precio_abierto := v_abierto;
    -- solo hay referencia de catálogo cuando el precio ES de catálogo (no saldo de plan, cortesía ni precio cotizado)
    new.precio_catalogo := case when new.tipo_precio = 'fijo' and new.plan_adquirido_id is null and not v_abierto then v_cat end;
    if v_sesion and not v_off and new.tipo_precio = 'fijo' and new.plan_adquirido_id is null then
      if v_abierto then
        if new.precio_unitario > 0 and not piefirme_app.es_admin() and coalesce(piefirme_app.ctl_cfg_num(new.organizacion_id, 'precio_abierto_con_clave', v.sede_id), 0) >= 1 then
          select * into a_pre from piefirme.autorizaciones_admin where id = new.autorizacion_precio_id;
          if not found or a_pre.organizacion_id <> new.organizacion_id or coalesce(a_pre.detalle ->> 'tipo_real', '') <> 'precio'
             or a_pre.vigente_hasta < now() or a_pre.solicitante_id <> auth.uid() then
            raise exception 'precio_abierto_requiere_clave: el precio cotizado de «%» necesita la clave de un supervisor o del dueño', coalesce(new.descripcion, 'este concepto') using errcode = 'PF403';
          end if;
        end if;
      elsif new.precio_unitario is distinct from coalesce(v_cat, 0) then
        select c.precio_servicio into v_cita from piefirme.citas c where c.id = v.cita_id and c.servicio_id = new.servicio_id;   -- el precio pactado al agendar vale como catálogo
        if v_cita is null or new.precio_unitario <> v_cita then
          raise exception 'precio_no_editable: el precio de «%» es el del catálogo vigente (%); el cajero no lo cambia', coalesce(new.descripcion, 'este concepto'), coalesce(v_cat, 0) using errcode = 'PF403';
        end if;
      end if;
    end if;
  end if;

  -- importes a 2 decimales, redondeo comercial (round de numeric); IVA sobre la base neta de la línea (P-057)
  new.importe_bruto := round(new.cantidad * new.precio_unitario, 2);
  new.descuento := least(new.importe_bruto, round(new.importe_bruto * new.descuento_pct / 100, 2) + new.descuento_monto);
  new.importe := new.importe_bruto - new.descuento;
  if new.iva_tipo = '16' then new.base_neta := round(new.importe / 1.16, 2); new.iva_monto := new.importe - new.base_neta;
  else new.base_neta := new.importe; new.iva_monto := 0; end if;

  -- descuentos (P-055 + F1.1): motivo obligatorio; sin clave hasta el tope (10 % libre, o el de ctl_config si el catálogo cerrado está activo); arriba, clave
  if new.descuento > 0 then
    if coalesce(btrim(new.descuento_motivo), '') = '' and new.descuento_motivo_id is null then raise exception 'todo descuento exige motivo' using errcode = 'PF400'; end if;
    if piefirme_app.rol() = 'podologo' then raise exception 'el podólogo no aplica descuentos' using errcode = 'PF403'; end if;
    v_pct_ef := case when new.importe_bruto > 0 then new.descuento / new.importe_bruto * 100 else 0 end;
    v_cerrado := v_sesion and not v_off and coalesce(piefirme_app.ctl_cfg_num(new.organizacion_id, 'descuento_motivo_cerrado', v.sede_id), 0) >= 1;
    if new.descuento_motivo_id is not null then
      select * into m from piefirme.ctl_motivo where id = new.descuento_motivo_id and organizacion_id = new.organizacion_id and tipo = 'descuento' and activo;
      if not found then raise exception 'el motivo de descuento no está en el catálogo vigente' using errcode = 'PF400'; end if;
      new.descuento_motivo := m.nombre;
    elsif v_cerrado then
      raise exception 'descuento_motivo_cerrado: elija el motivo del descuento de la lista (el texto libre ya no se acepta)' using errcode = 'PF400';
    end if;
    v_max := case when v_cerrado then piefirme_app.ctl_cfg_num(new.organizacion_id, 'descuento_sin_clave_pct', v.sede_id)
                  else piefirme_app.param_num(new.organizacion_id, 'descuento_recepcion_max_pct', 10) end;
    if new.autorizacion_descuento_id is not null then select * into a from piefirme.autorizaciones_admin where id = new.autorizacion_descuento_id; v_a_ok := found; end if;
    if v_sesion and not piefirme_app.es_admin() and v_pct_ef > v_max + 0.005 then
      if not v_a_ok or a.organizacion_id <> new.organizacion_id or a.tipo <> 'descuento' or a.vigente_hasta < now()
         or a.solicitante_id <> auth.uid() or coalesce(a.pct_max, 0) + 0.005 < v_pct_ef then
        raise exception 'descuento_requiere_pin: más de % %% exige autorización del administrador', v_max using errcode = 'PF403';
      end if;
    end if;
    -- quién aplicó el descuento y quién lo autorizó (null = quedó dentro del tope sin clave)
    new.descuento_usuario_id := coalesce(new.descuento_usuario_id, auth.uid(), v.cajero_id, v.created_by);
    new.descuento_autorizado_por := coalesce(new.descuento_autorizado_por, case when v_a_ok then a.autorizador_id end,
                                             case when v_sesion and piefirme_app.es_admin() then auth.uid() end);
  end if;
  -- P-073: la gift card no se combina con promociones
  if new.promocion_id is not null and exists (select 1 from piefirme.pagos p where p.venta_id = new.venta_id and p.metodo = 'gift_card') then
    raise exception 'las gift cards no se combinan con promociones' using errcode = 'PF409';
  end if;
  return new;
end $function$;

-- prp_ventas: se agregan al FINAL las columnas historica y fecha_nota (se reconstruye sobre su definición vigente para no perder nada).
do $$
declare d text;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'piefirme' and table_name = 'prp_ventas' and column_name = 'historica') then
    d := pg_get_viewdef('piefirme.prp_ventas'::regclass, false);
    if position(E'\n   FROM ' in d) = 0 then raise exception 'prp_ventas: no se reconoce la definición'; end if;
    d := regexp_replace(d, E'\n   FROM ', E',\n    v.historica,\n    v.fecha_nota\n   FROM ');
    execute 'create or replace view piefirme.prp_ventas with (security_invoker = true) as ' || rtrim(d, '; ');
  end if;
end $$;

-- ───────────────────────────── 3) captura móvil: producto NUEVO sin precio = «pendiente de precio» ─────────────────────────────
-- Misma firma que la 411. Cambia: el precio ya no es obligatorio (sin precio legible se guarda sin precio y queda pendiente),
-- y el nombre original en inglés llega como marca de revisión { campo: 'nombre_original', capturado: … } y se guarda en nombre_original.
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb, p_fabricante text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias); v_prov uuid; v_clave text;
        v_original text;
begin
  v_org := (c->>'org')::uuid;
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_talla is null or length(btrim(p_talla)) = 0 then raise exception 'elige la talla (o «Sin talla» si el producto no la tiene)' using errcode = '22023'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'la cantidad debe ser cero o más' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero (o déjalo vacío: queda pendiente de precio)' using errcode = '22023'; end if;
  if p_ancho is not null and p_ancho <= 0 then raise exception 'el ancho debe ser mayor que cero' using errcode = '22023'; end if;
  if p_alto is not null and p_alto <= 0 then raise exception 'el alto debe ser mayor que cero' using errcode = '22023'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if p_foto_atras_path is not null and split_part(p_foto_atras_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or sku = 'PROV-' || v_cod)) then
    raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
  end if;
  v_original := nullif(left(btrim(coalesce((select e->>'capturado' from jsonb_array_elements(v_inc) e where e->>'campo' = 'nombre_original' limit 1), '')), 200), '');
  -- la sin precio queda marcada para revisión (se ve en rojo en los listados)
  if p_precio is null and not exists (select 1 from jsonb_array_elements(v_inc) e where e->>'campo' = 'precio_pendiente') then
    v_inc := v_inc || jsonb_build_array(jsonb_build_object('campo', 'precio_pendiente', 'mensaje', 'Precio pendiente de revisión: no se capturó precio de la etiqueta.'));
  end if;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path, talla, color, provisional_foto_atras_path, modelo, descripcion_web, medida_ancho, medida_alto, provisional_proveedor, marca, nombre_original)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), btrim(p_talla), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''), p_ancho, p_alto, nullif(left(btrim(coalesce(p_proveedor, '')), 200), ''), nullif(btrim(coalesce(p_fabricante, '')), ''), v_original)
  returning id into v_id;
  -- Proveedor: si ya existe se liga; si es nuevo se DA DE ALTA como proveedor (Administración completa sus datos después).
  if nullif(btrim(coalesce(p_proveedor, '')), '') is not null then
    v_clave := upper(left(piefirme.proveedor_norm(p_proveedor), 12));
    select id into v_prov from piefirme.proveedores where organizacion_id = v_org and (lower(btrim(nombre)) = lower(btrim(p_proveedor)) or (v_clave is not null and clave = v_clave)) order by activo desc, created_at limit 1;
    if v_prov is null and v_clave is not null then
      insert into piefirme.proveedores (organizacion_id, clave, nombre, categoria) values (v_org, v_clave, left(btrim(p_proveedor), 200), 'insumos')
      on conflict (organizacion_id, clave) do nothing returning id into v_prov;
      if v_prov is null then select id into v_prov from piefirme.proveedores where organizacion_id = v_org and clave = v_clave; end if;
    end if;
    if v_prov is not null then
      insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values (v_org, v_prov, v_id) on conflict (proveedor_id, producto_id) do nothing;
    end if;
  end if;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado, inconsistencias)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, p_precio, v_inc);
  if p_precio is not null then
    insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
    values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  end if;
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional', 'con_inconsistencia', jsonb_array_length(v_inc) > 0, 'precio_pendiente', p_precio is null);
end $$;

-- ───────────────────────────── 4a) matriz de productos por sucursal ─────────────────────────────
-- Un renglón por producto (el catálogo es uno solo: un código = un producto). Por sucursal: precio capturado, piezas contadas,
-- existencia del sistema, quién lo capturó y cuándo. p_todo = también los productos del catálogo que ninguna sucursal ha capturado.
create or replace function piefirme.inv_matriz_productos(p_todo boolean default false) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'nombre') from (
    select jsonb_build_object(
      'id', p.id, 'folio', p.folio, 'sku', p.sku, 'codigo', p.codigo_barras, 'codigo_estado', p.codigo_estado, 'marca', p.marca, 'modelo', p.modelo,
      'nombre', p.nombre, 'nombre_original', p.nombre_original, 'nombre_normalizado', p.nombre_normalizado, 'categoria', p.categoria,
      'tipo_producto', (select t.nombre from piefirme.tipos_producto t where t.id = p.tipo_producto_id), 'talla', p.talla, 'color', p.color,
      'estado', p.estado, 'precio_catalogo', piefirme_app.producto_precio_catalogo(p.id), 'precio_pendiente', piefirme_app.producto_precio_pendiente(p.id),
      'imagen_catalogo', p.imagen_path is not null or exists (select 1 from piefirme.producto_imagenes i where i.producto_id = p.id),
      'creado_en', coalesce(pc.creado_en, p.provisional_en, p.created_at), 'creado_por', coalesce(pc.persona, pf0.nombre),
      'sede_origen_id', pc.sede_id, 'sede_origen', pc.sede,
      'sedes', coalesce((select jsonb_agg(jsonb_build_object('sede_id', k.sede_id, 'precio', k.precio_observado, 'piezas', k.cantidad,
                  'existencia', (select i.existencia from piefirme.inventario_sede i where i.producto_id = p.id and i.sede_id = k.sede_id),
                  'capturo', pf.nombre, 'fecha', k.actualizado_en, 'foto', k.foto_path, 'foto_atras', k.foto_atras_path,
                  'inconsistencias', k.inconsistencias) order by k.sede_id)
                  from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
                  left join piefirme.perfiles pf on pf.id = coalesce(k.actualizado_por, k.creado_por)
                 where k.producto_id = p.id and c.tipo = 'inicial' and c.estado <> 'cancelado'), '[]'::jsonb),
      'existencias', coalesce((select jsonb_agg(jsonb_build_object('sede_id', i.sede_id, 'existencia', i.existencia)) from piefirme.inventario_sede i where i.producto_id = p.id and i.existencia <> 0), '[]'::jsonb)
    ) as x
      from piefirme.productos p
      left join piefirme.perfiles pf0 on pf0.id = p.provisional_por
      left join lateral (select k.sede_id, s.nombre as sede, k.creado_en, pf.nombre as persona
                           from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id join piefirme.sedes s on s.id = k.sede_id
                           left join piefirme.perfiles pf on pf.id = k.creado_por
                          where k.producto_id = p.id and c.tipo = 'inicial' and c.estado <> 'cancelado' order by k.creado_en limit 1) pc on true
     where p.organizacion_id = v_org and p.estado <> 'pausado'
       and (p_todo or exists (select 1 from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
                               where k.producto_id = p.id and c.tipo = 'inicial' and c.estado <> 'cancelado'))
  ) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.inv_matriz_productos(boolean) from public, anon;
grant execute on function piefirme.inv_matriz_productos(boolean) to authenticated;

-- ───────────────────────────── 4b) precio único: vista previa y aplicación a todas las sucursales ─────────────────────────────
-- p_aplicar = false: solo cuenta cuántos registros cambiarían. p_aplicar = true: catálogo + hojas de todas las sucursales (invm_precio_decidir)
-- y cierra los precios por sucursal que hubiera (el precio es del producto, no de la sucursal). Bitácora con antes y después.
create or replace function piefirme.inv_precio_unico(p_producto uuid, p_precio numeric, p_aplicar boolean default false) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); p piefirme.productos%rowtype; v_hoy date; v_hojas int; v_sedes int; v_cat boolean; v_antes jsonb; v_r jsonb; v_cerr int := 0;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración fija el precio' using errcode = '42501'; end if;
  if p_precio is null or p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  select count(*) into v_hojas from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
   where k.producto_id = p_producto and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado') and k.precio_observado is distinct from p_precio;
  select count(*) into v_sedes from piefirme.precios pr where pr.producto_id = p_producto and pr.item_tipo = 'producto' and pr.sede_id is not null
     and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy);
  v_cat := p.estado <> 'provisional' and piefirme_app.producto_precio_catalogo(p_producto) is distinct from p_precio;
  select jsonb_build_object('catalogo', piefirme_app.producto_precio_catalogo(p_producto),
         'sedes', coalesce(jsonb_agg(jsonb_build_object('sede_id', k.sede_id, 'precio', k.precio_observado)), '[]'::jsonb))
    into v_antes from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
   where k.producto_id = p_producto and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado');
  if not p_aplicar then
    return jsonb_build_object('hojas', v_hojas, 'precios_sucursal', v_sedes, 'catalogo', v_cat, 'total', v_hojas + v_sedes + case when v_cat then 1 else 0 end, 'antes', v_antes);
  end if;
  v_r := piefirme.invm_precio_decidir(p_producto, p_precio, null);
  update piefirme.precios set vigente_hasta = v_hoy - 1
   where producto_id = p_producto and item_tipo = 'producto' and sede_id is not null and vigente_desde < v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy);
  get diagnostics v_cerr = row_count;
  update piefirme.precios set precio = p_precio, motivo = 'Precio único (todas las sucursales)'
   where producto_id = p_producto and item_tipo = 'producto' and sede_id is not null and vigente_desde >= v_hoy and precio is distinct from p_precio;
  if p.precio_por_sede then update piefirme.productos set precio_por_sede = false where id = p_producto; end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'precio_unico', p_producto::text,
          jsonb_build_object('producto', p.nombre, 'precio', p_precio, 'antes', v_antes, 'hojas', v_hojas, 'precios_sucursal_cerrados', v_cerr, 'catalogo', v_cat));
  return jsonb_build_object('ok', true, 'hojas', v_hojas, 'precios_sucursal', v_cerr, 'catalogo', v_cat, 'decidir', v_r);
end $$;
revoke all on function piefirme.inv_precio_unico(uuid, numeric, boolean) from public, anon;
grant execute on function piefirme.inv_precio_unico(uuid, numeric, boolean) to authenticated;

-- ───────────────────────────── 4c) fusión de duplicados (la confirma una persona) ─────────────────────────────
-- Conserva p_conservar; p_absorber queda en pausa con su ficha intacta (y apuntando al que se conservó). Se mueven a p_conservar las capturas
-- de cada sucursal (si las dos fichas se contaron en la misma zona se suman las piezas), las fotos, la existencia por sucursal y todo lo
-- que haga referencia al producto. Si algo no se puede mover sin chocar, NO se fusiona nada y se dice qué. Bitácora con las dos fichas.
create or replace function piefirme.producto_fusionar(p_conservar uuid, p_absorber uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); a piefirme.productos%rowtype; b piefirme.productos%rowtype; k record; d record; v_n int; v_mov jsonb := '{}'::jsonb; v_cap jsonb;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración fusiona productos' using errcode = '42501'; end if;
  if p_conservar = p_absorber then raise exception 'elige dos productos distintos' using errcode = '22023'; end if;
  select * into a from piefirme.productos where id = p_conservar and organizacion_id = v_org for update;
  select * into b from piefirme.productos where id = p_absorber and organizacion_id = v_org for update;
  if a.id is null or b.id is null then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if b.estado = 'pausado' then raise exception 'ese producto ya está en pausa (¿ya se fusionó?)' using errcode = 'PF409'; end if;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_cap from piefirme.conteo_capturas x where x.producto_id = p_absorber;

  -- capturas: misma zona → se suman piezas y se completan foto y precio; si no, la captura pasa al producto que se conserva
  for k in select * from piefirme.conteo_capturas where producto_id = p_absorber loop
    if exists (select 1 from piefirme.conteo_capturas where producto_id = p_conservar and zona_id is not distinct from k.zona_id) then
      update piefirme.conteo_capturas set cantidad = cantidad + k.cantidad, foto_path = coalesce(foto_path, k.foto_path), foto_atras_path = coalesce(foto_atras_path, k.foto_atras_path),
             precio_observado = coalesce(precio_observado, k.precio_observado),
             inconsistencias = coalesce(inconsistencias, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('campo', 'fusion', 'mensaje', 'Se sumaron ' || k.cantidad || ' pzas de un duplicado fusionado.'))
       where producto_id = p_conservar and zona_id is not distinct from k.zona_id;
      delete from piefirme.conteo_capturas where id = k.id;   -- su copia íntegra queda en la bitácora (capturas_absorbidas)
    else
      update piefirme.conteo_capturas set producto_id = p_conservar where id = k.id;
    end if;
  end loop;
  -- existencia por sucursal: misma sucursal → se suma
  for k in select * from piefirme.inventario_sede where producto_id = p_absorber loop
    if exists (select 1 from piefirme.inventario_sede where producto_id = p_conservar and sede_id = k.sede_id) then
      update piefirme.inventario_sede set existencia = existencia + k.existencia where producto_id = p_conservar and sede_id = k.sede_id;
      update piefirme.inventario_sede set existencia = 0 where id = k.id;
    else
      update piefirme.inventario_sede set producto_id = p_conservar where id = k.id;
    end if;
  end loop;
  insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id)
  select organizacion_id, proveedor_id, p_conservar from piefirme.proveedor_productos where producto_id = p_absorber on conflict (proveedor_id, producto_id) do nothing;
  update piefirme.producto_imagenes set producto_id = p_conservar, principal = false where producto_id = p_absorber;
  -- todo lo demás que haga referencia al producto (menos precios: el absorbido conserva su historial y el precio único se decide aparte)
  for d in select c.conrelid::regclass::text as tabla, a2.attname as col
             from pg_constraint c join pg_attribute a2 on a2.attrelid = c.conrelid and a2.attnum = any(c.conkey)
            where c.contype = 'f' and c.confrelid = 'piefirme.productos'::regclass
              and c.conrelid::regclass::text not in ('piefirme.precios', 'piefirme.conteo_capturas', 'piefirme.inventario_sede', 'piefirme.proveedor_productos', 'piefirme.producto_imagenes') loop
    begin
      execute format('update %s set %I = $1 where %I = $2', d.tabla, d.col, d.col) using p_conservar, p_absorber;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_mov := v_mov || jsonb_build_object(d.tabla, v_n); end if;
    exception when others then
      raise exception 'No se puede fusionar automáticamente: % (%). No se cambió nada.', d.tabla, sqlerrm using errcode = 'PF409';
    end;
  end loop;
  -- fichas: el que se conserva recibe el código del absorbido si no tenía, o como clave alterna; el absorbido queda en pausa
  update piefirme.productos set
         codigo_barras = coalesce(a.codigo_barras, b.codigo_barras),
         clave_alterna = case when a.codigo_barras is not null and b.codigo_barras is not null and b.codigo_barras <> a.codigo_barras and a.clave_alterna is null then b.codigo_barras else a.clave_alterna end,
         marca = coalesce(a.marca, b.marca), modelo = coalesce(a.modelo, b.modelo), talla = coalesce(a.talla, b.talla), color = coalesce(a.color, b.color),
         nombre_original = coalesce(a.nombre_original, b.nombre_original), provisional_foto_path = coalesce(a.provisional_foto_path, b.provisional_foto_path),
         provisional_foto_atras_path = coalesce(a.provisional_foto_atras_path, b.provisional_foto_atras_path), imagen_path = coalesce(a.imagen_path, b.imagen_path)
   where id = p_conservar;
  update piefirme.productos set estado = 'pausado', codigo_barras = null, sku = left(b.sku, 60) || '-FUS-' || left(replace(b.id::text, '-', ''), 6),
         provisional_nota = left(concat_ws(' · ', b.provisional_nota, 'Fusionado en ' || coalesce(a.folio, a.sku, a.nombre) || ' (' || p_conservar || ')'), 500)
   where id = p_absorber;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'fusionar', 'producto', p_conservar::text,
          jsonb_build_object('conservado', to_jsonb(a), 'absorbido', to_jsonb(b), 'capturas_absorbidas', v_cap, 'referencias_movidas', v_mov));
  return jsonb_build_object('ok', true, 'conservado', p_conservar, 'absorbido', p_absorber, 'referencias_movidas', v_mov);
end $$;
revoke all on function piefirme.producto_fusionar(uuid, uuid) from public, anon;
grant execute on function piefirme.producto_fusionar(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
