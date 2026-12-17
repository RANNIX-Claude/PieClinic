-- 491 · KIT TRACE (2/4) · FLUJO: tipos y receta, armado de lote con descuento de insumos, etiquetas, envío con remisión automática,
-- recepción por escaneo con firma, uso en el cubículo (una sola vez) y arqueo por folio de la supervisora.
--   · Toda lectura del QR queda en kit_lectura con usuario y hora del servidor, aceptada o RECHAZADA. Por eso las RPC de escaneo NO lanzan error ante
--     un kit inválido: devuelven {ok:false, motivo, mensaje} y dejan el registro (un error desharía la lectura rechazada).
--   · Un segundo intento de usar un kit se rechaza, se registra y dispara la alerta «folio repetido» al momento.
--   · Faltantes (arqueo o remisión incompleta) se valúan a precio de servicio y abren un caso ctl_caso «diferencia_kits» (Auditoría, Etapa 3).
-- Quién (la base manda; src/lib/plataforma/kitTrace.js es solo espejo):
--   configurar tipos ........ administrador          armar / enviar ..... administrador, supervisor, encargado, operario (de la sede)
--   recibir ................. todos los de la sucursal (también podólogo)   usar en cubículo ... administrador, encargado, podólogo
--   llevar a caja ........... administrador, encargado, operario           arqueo ............. administrador, supervisor
-- Depende de: 490, 200 (ctl_*), 212 (ctl_abrir_caso), 230 (ctl_consumo_esperado), 245 (ctl_alerta_nueva), 471 (patrón del personal que recibe).
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── utilerías internas ─────────────────────────────
create or replace function piefirme_app.kit_rpc_on() returns void language plpgsql as $$ begin perform set_config('app.kit_rpc', 'on', true); end $$;

-- Guardia común: sesión válida, clínica operativa, rol permitido para la acción y (si se da) acceso a la sucursal. Devuelve la organización.
create or replace function piefirme_app.kit_exigir(p_accion text, p_sede uuid default null) returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_ok boolean;
begin
  if auth.uid() is null or v_org is null or not piefirme_app.org_activa() then raise exception 'sin sesión válida' using errcode = 'PF401'; end if;
  v_ok := case p_accion
    when 'configurar' then v_rol = 'administrador'
    when 'armar'      then v_rol in ('administrador', 'supervisor', 'encargado', 'operario')
    when 'recibir'    then v_rol in ('administrador', 'supervisor', 'encargado', 'operario', 'podologo')
    when 'usar'       then v_rol in ('administrador', 'encargado', 'podologo')
    when 'cobrar'     then v_rol in ('administrador', 'encargado', 'operario')
    when 'arqueo'     then v_rol in ('administrador', 'supervisor')
    when 'revisar'    then v_rol in ('administrador', 'supervisor')
    when 'ver'        then v_rol in ('administrador', 'supervisor', 'encargado', 'operario', 'podologo')
    else false end;
  if not coalesce(v_ok, false) then raise exception 'su rol no puede realizar esta operación de Kit Trace (%)', p_accion using errcode = 'PF403'; end if;
  if p_sede is not null then
    if not exists (select 1 from piefirme.sedes s where s.id = p_sede and s.organizacion_id = v_org) or not piefirme_app.puede_sede(p_sede) then
      raise exception 'sucursal no permitida' using errcode = 'PF403';
    end if;
  end if;
  return v_org;
end $$;

-- Consecutivo sin huecos por organización, serie y año (bloquea la fila hasta el fin de la transacción).
create or replace function piefirme_app.kit_siguiente(p_org uuid, p_serie text, out v_anio integer, out v_n integer)
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  v_anio := extract(year from piefirme_app.hoy_org(p_org))::integer;
  insert into piefirme.kit_folio_seq as f (organizacion_id, serie, anio, ultimo) values (p_org, p_serie, v_anio, 1)
  on conflict (organizacion_id, serie, anio) do update set ultimo = f.ultimo + 1
  returning f.ultimo into v_n;
end $$;

-- Lo leído del QR → token (32 hexadecimales). Acepta «KT-<token>», el token solo o una URL que lo contenga. El folio impreso NO sirve para operar.
create or replace function piefirme_app.kit_token_de(p_codigo text) returns text
language sql immutable as $$
  select substring(lower(coalesce(p_codigo, '')) from '([0-9a-f]{32})')
$$;

-- Precio de servicio del kit en una sucursal: el de catálogo vigente; si no hay, el de referencia del tipo de kit.
create or replace function piefirme_app.kit_precio(p_tipo uuid, p_sede uuid) returns numeric
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(nullif(piefirme_app.precio_item(t.organizacion_id, 'servicio', t.servicio_id, p_sede), 0), t.precio_referencia, 0)
    from piefirme.kit_tipo t where t.id = p_tipo
$$;

create or replace function piefirme_app.kit_nombre_sede(p_sede uuid) returns text
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$ select s.nombre from piefirme.sedes s where s.id = p_sede $$;

-- Registro de una lectura (aceptada o rechazada). Nunca guarda el token completo.
create or replace function piefirme_app.kit_lectura_reg(p_org uuid, p_kit uuid, p_accion text, p_resultado text, p_motivo text, p_sede uuid,
    p_antes text default null, p_despues text default null, p_ref_tipo text default null, p_ref_id uuid default null, p_codigo text default null,
    p_detalle jsonb default '{}'::jsonb, p_hora_cliente timestamptz default null) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_id uuid; v_folio text;
begin
  if p_kit is not null then select folio into v_folio from piefirme.kit where id = p_kit; end if;
  insert into piefirme.kit_lectura (organizacion_id, kit_id, folio, token_parcial, accion, resultado, motivo, estado_antes, estado_despues, sede_id, usuario_id,
                                    referencia_tipo, referencia_id, detalle, hora_cliente)
  values (p_org, p_kit, v_folio, nullif(left(coalesce(piefirme_app.kit_token_de(p_codigo), btrim(coalesce(p_codigo, ''))), 6), ''), p_accion, p_resultado, p_motivo,
          p_antes, p_despues, p_sede, auth.uid(), p_ref_tipo, p_ref_id, coalesce(p_detalle, '{}'::jsonb), p_hora_cliente)
  returning id into v_id;
  return v_id;
end $$;

-- Busca el kit por lo leído (bloqueado para la transacción). Null si el código no es de un kit de esta clínica.
create or replace function piefirme_app.kit_por_codigo(p_org uuid, p_codigo text) returns piefirme.kit
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare k piefirme.kit%rowtype; v_tok text := piefirme_app.kit_token_de(p_codigo);
begin
  if v_tok is null then return null; end if;
  select x.* into k from piefirme.kit_token t join piefirme.kit x on x.id = t.kit_id where t.token = v_tok and t.organizacion_id = p_org for update of x;
  if not found then return null; end if;
  return k;
end $$;

create or replace function piefirme_app.kit_estado_texto(p_estado text) returns text language sql immutable as $$
  select case p_estado when 'armado' then 'armado (sigue en el almacén)' when 'enviado' then 'enviado (en camino)' when 'recibido' then 'recibido en sucursal'
                       when 'usado' then 'usado' when 'cobrado' then 'cobrado' else p_estado end
$$;

-- Respuesta uniforme de un escaneo rechazado: registra la lectura y devuelve el motivo.
create or replace function piefirme_app.kit_rechazo(p_org uuid, p_kit uuid, p_accion text, p_motivo text, p_mensaje text, p_sede uuid, p_codigo text,
    p_ref_tipo text default null, p_ref_id uuid default null, p_detalle jsonb default '{}'::jsonb, p_hora_cliente timestamptz default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_estado text; v_folio text; v_lec uuid;
begin
  if p_kit is not null then select estado, folio into v_estado, v_folio from piefirme.kit where id = p_kit; end if;
  v_lec := piefirme_app.kit_lectura_reg(p_org, p_kit, p_accion, 'rechazada', p_motivo, p_sede, v_estado, v_estado, p_ref_tipo, p_ref_id, p_codigo,
                                        coalesce(p_detalle, '{}'::jsonb) || jsonb_build_object('mensaje', p_mensaje), p_hora_cliente);
  return jsonb_build_object('ok', false, 'motivo', p_motivo, 'mensaje', p_mensaje, 'folio', v_folio, 'estado', v_estado, 'lectura_id', v_lec);
end $$;

-- ═════════════════════════════ CONFIGURACIÓN: tipos de kit ═════════════════════════════
create or replace function piefirme.kit_tipo_guardar(p_id uuid, p_codigo text, p_nombre text, p_servicio uuid, p_precio_referencia numeric default 0,
                                                      p_activo boolean default true, p_nota text default null) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('configurar'); v_id uuid; v_cod text := upper(btrim(coalesce(p_codigo, ''))); t piefirme.kit_tipo%rowtype;
begin
  if v_cod !~ '^[A-Z]{2,5}$' then raise exception 'el código del kit son de 2 a 5 letras (va en el folio, p. ej. EXT)' using errcode = 'PF422'; end if;
  if length(btrim(coalesce(p_nombre, ''))) < 2 then raise exception 'escriba el nombre del tipo de kit' using errcode = 'PF422'; end if;
  if coalesce(p_precio_referencia, 0) < 0 then raise exception 'el precio de referencia no puede ser negativo' using errcode = 'PF422'; end if;
  if not exists (select 1 from piefirme.servicios s where s.id = p_servicio and s.organizacion_id = v_org) then raise exception 'elija el servicio que consume el kit' using errcode = 'PF422'; end if;
  if exists (select 1 from piefirme.kit_tipo x where x.organizacion_id = v_org and x.servicio_id = p_servicio and x.id is distinct from p_id) then
    raise exception 'ese servicio ya tiene un tipo de kit: un servicio = un kit' using errcode = 'PF409';
  end if;
  perform piefirme_app.kit_rpc_on();
  if p_id is null then
    insert into piefirme.kit_tipo (organizacion_id, codigo, nombre, servicio_id, precio_referencia, activo, nota)
    values (v_org, v_cod, btrim(p_nombre), p_servicio, coalesce(p_precio_referencia, 0), coalesce(p_activo, true), nullif(btrim(coalesce(p_nota, '')), ''))
    returning id into v_id;
  else
    select * into t from piefirme.kit_tipo where id = p_id and organizacion_id = v_org for update;
    if not found then raise exception 'tipo de kit no encontrado' using errcode = 'PF404'; end if;
    if exists (select 1 from piefirme.kit_lote l where l.kit_tipo_id = t.id) and (t.codigo <> v_cod or t.servicio_id <> p_servicio) then
      raise exception 'el tipo ya tiene lotes armados: su código y su servicio ya no cambian (están en los folios impresos); cree un tipo nuevo' using errcode = 'PF409';
    end if;
    update piefirme.kit_tipo set codigo = v_cod, nombre = btrim(p_nombre), servicio_id = p_servicio, precio_referencia = coalesce(p_precio_referencia, 0),
           activo = coalesce(p_activo, true), nota = nullif(btrim(coalesce(p_nota, '')), '')
     where id = t.id returning id into v_id;
  end if;
  return v_id;
end $$;

-- Receta del tipo de kit = consumo esperado de su servicio (ctl_consumo_esperado, activo). Cantidades por kit.
create or replace function piefirme_app.kit_receta(p_tipo uuid) returns table (producto_id uuid, nombre text, por_kit numeric, costo_unitario numeric)
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select c.insumo_producto_id, p.nombre, c.cantidad, coalesce(p.costo_promedio, 0)
    from piefirme.kit_tipo t
    join piefirme.ctl_consumo_esperado c on c.organizacion_id = t.organizacion_id and c.servicio_id = t.servicio_id and c.activo
    join piefirme.productos p on p.id = c.insumo_producto_id
   where t.id = p_tipo
   order by p.nombre
$$;

-- ═════════════════════════════ LOTE: revisar y generar ═════════════════════════════
-- Vista previa: insumos que pide la receta para N kits contra la existencia de la sede. El costo solo lo ve administrador o supervisor.
create or replace function piefirme.kit_lote_revisar(p_tipo uuid, p_sede uuid, p_cantidad integer) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar', p_sede); t piefirme.kit_tipo%rowtype; r record; v_lin jsonb := '[]'::jsonb;
        v_falta boolean := false; v_costo numeric := 0; v_ex numeric; v_rev boolean := piefirme_app.kit_es_revisor();
begin
  select * into t from piefirme.kit_tipo where id = p_tipo and organizacion_id = v_org;
  if not found or not t.activo then raise exception 'tipo de kit no válido o inactivo' using errcode = 'PF422'; end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad > 500 then raise exception 'la cantidad del lote va de 1 a 500 kits' using errcode = 'PF422'; end if;
  for r in select * from piefirme_app.kit_receta(p_tipo) loop
    select coalesce(i.existencia, 0) into v_ex from piefirme.inventario_sede i where i.sede_id = p_sede and i.producto_id = r.producto_id;
    v_ex := coalesce(v_ex, 0);
    v_lin := v_lin || jsonb_build_array(jsonb_build_object('producto_id', r.producto_id, 'nombre', r.nombre, 'por_kit', r.por_kit, 'total', r.por_kit * p_cantidad,
                                         'existencia', v_ex, 'falta', greatest(r.por_kit * p_cantidad - v_ex, 0))
                    || case when v_rev then jsonb_build_object('costo_unitario', r.costo_unitario) else '{}'::jsonb end);
    if v_ex < r.por_kit * p_cantidad then v_falta := true; end if;
    v_costo := v_costo + r.por_kit * r.costo_unitario;
  end loop;
  return jsonb_build_object('ok', jsonb_array_length(v_lin) > 0, 'tipo', t.nombre, 'codigo', t.codigo, 'cantidad', p_cantidad, 'insumos', v_lin,
                            'sin_receta', jsonb_array_length(v_lin) = 0, 'insuficiente', v_falta)
         || case when v_rev then jsonb_build_object('costo_kit', round(v_costo, 4), 'costo_total', round(v_costo * p_cantidad, 2)) else '{}'::jsonb end;
end $$;

-- Arma el lote: descuenta los insumos de la receta (kardex 'armado_kit'), congela receta y costo, y crea los N kits con folio y token aleatorio.
-- Con insumo insuficiente NO arma y devuelve el aviso; solo el administrador puede forzarlo (queda marcado en el lote).
create or replace function piefirme.kit_lote_generar(p_tipo uuid, p_sede uuid, p_cantidad integer, p_forzar boolean default false, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar', p_sede); t piefirme.kit_tipo%rowtype; v_prev jsonb; x jsonb; v_anio integer; v_n integer;
        v_folio text; v_lote uuid; v_kit uuid; v_rec jsonb := '[]'::jsonb; v_det jsonb := '[]'::jsonb; v_costo numeric := 0; i integer; v_kf text;
begin
  select * into t from piefirme.kit_tipo where id = p_tipo and organizacion_id = v_org for share;
  if not found or not t.activo then raise exception 'tipo de kit no válido o inactivo' using errcode = 'PF422'; end if;
  v_prev := piefirme.kit_lote_revisar(p_tipo, p_sede, p_cantidad);
  if (v_prev ->> 'sin_receta')::boolean then
    raise exception 'el tipo de kit % no tiene receta: defina los insumos de su servicio (consumo esperado)', t.codigo using errcode = 'PF422';
  end if;
  if (v_prev ->> 'insuficiente')::boolean then
    if not coalesce(p_forzar, false) then
      return jsonb_build_object('ok', false, 'motivo', 'insumo_insuficiente', 'mensaje', 'No alcanza el insumo para armar el lote completo.', 'insumos', v_prev -> 'insumos');
    end if;
    if piefirme_app.rol()::text <> 'administrador' then
      raise exception 'solo el administrador arma un lote con insumo insuficiente' using errcode = 'PF403';
    end if;
  end if;
  select * into v_anio, v_n from piefirme_app.kit_siguiente(v_org, 'LOTE');
  v_folio := t.codigo || '-' || lpad((v_anio % 100)::text, 2, '0') || '-L' || lpad(v_n::text, 3, '0');
  for x in select * from jsonb_array_elements(v_prev -> 'insumos') loop
    v_rec := v_rec || jsonb_build_object('producto_id', x ->> 'producto_id', 'nombre', x ->> 'nombre', 'por_kit', (x ->> 'por_kit')::numeric, 'total', (x ->> 'total')::numeric);
  end loop;
  perform piefirme_app.kit_rpc_on();
  insert into piefirme.kit_lote (organizacion_id, folio, anio, numero, kit_tipo_id, sede_id, cantidad, receta, insumo_insuficiente, nota)
  values (v_org, v_folio, v_anio, v_n, t.id, p_sede, p_cantidad, v_rec, (v_prev ->> 'insuficiente')::boolean, nullif(btrim(coalesce(p_nota, '')), ''))
  returning id into v_lote;
  -- salida de insumos (el costo de cada movimiento es el promedio vigente: P-083)
  for x in select * from jsonb_array_elements(v_rec) loop
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (v_org, p_sede, (x ->> 'producto_id')::uuid, 'armado_kit', -((x ->> 'total')::numeric), 'kit_lote', v_lote, v_folio, 'Armado del lote de kits ' || v_folio);
  end loop;
  for x in select jsonb_build_object('producto_id', r.producto_id, 'por_kit', r.por_kit, 'costo_unitario', r.costo_unitario, 'costo_por_kit', round(r.por_kit * r.costo_unitario, 4)) as j
             from piefirme_app.kit_receta(p_tipo) r loop
    v_det := v_det || x; v_costo := v_costo + (x ->> 'costo_por_kit')::numeric;
  end loop;
  insert into piefirme.kit_lote_costo (lote_id, organizacion_id, sede_id, detalle, costo_kit, costo_total)
  values (v_lote, v_org, p_sede, v_det, round(v_costo, 4), round(v_costo * p_cantidad, 2));
  for i in 1..p_cantidad loop
    v_kf := v_folio || '-' || lpad(i::text, 4, '0');
    insert into piefirme.kit (organizacion_id, lote_id, kit_tipo_id, pieza, folio, sede_id) values (v_org, v_lote, t.id, i, v_kf, p_sede) returning id into v_kit;
    insert into piefirme.kit_token (kit_id, organizacion_id, token) values (v_kit, v_org, encode(extensions.gen_random_bytes(16), 'hex'));
    perform piefirme_app.kit_lectura_reg(v_org, v_kit, 'armado', 'aceptada', null, p_sede, null, 'armado', 'kit_lote', v_lote);
  end loop;
  return jsonb_build_object('ok', true, 'lote_id', v_lote, 'folio', v_folio, 'cantidad', p_cantidad, 'insumo_insuficiente', (v_prev ->> 'insuficiente')::boolean);
end $$;

-- Etiquetas: folio y contenido del QR de los kits del lote QUE SIGAN ARMADOS (un kit que ya salió no se reimprime: evita clonar su QR). Queda en la bitácora.
create or replace function piefirme.kit_etiquetas(p_lote uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar'); l piefirme.kit_lote%rowtype; v_out jsonb; v_tipo piefirme.kit_tipo%rowtype; v_serv text;
begin
  select * into l from piefirme.kit_lote where id = p_lote and organizacion_id = v_org;
  if not found or not piefirme_app.puede_sede(l.sede_id) then raise exception 'lote no encontrado' using errcode = 'PF404'; end if;
  select * into v_tipo from piefirme.kit_tipo where id = l.kit_tipo_id;
  select nombre into v_serv from piefirme.servicios where id = v_tipo.servicio_id;
  select coalesce(jsonb_agg(jsonb_build_object('kit_id', k.id, 'folio', k.folio, 'pieza', k.pieza, 'qr', 'KT-' || tk.token) order by k.pieza), '[]'::jsonb)
    into v_out from piefirme.kit k join piefirme.kit_token tk on tk.kit_id = k.id where k.lote_id = l.id and k.estado = 'armado';
  perform piefirme_app.kit_lectura_reg(v_org, null, 'etiquetas', 'aceptada', null, l.sede_id, null, null, 'kit_lote', l.id, null, jsonb_build_object('etiquetas', jsonb_array_length(v_out)));
  return jsonb_build_object('lote', l.folio, 'tipo', v_tipo.nombre, 'codigo', v_tipo.codigo, 'servicio', v_serv, 'armado_en', l.creado_en,
                            'sede', piefirme_app.kit_nombre_sede(l.sede_id), 'kits', v_out);
end $$;

-- ═════════════════════════════ ENVÍO: remisión automática por escaneo ═════════════════════════════
create or replace function piefirme.kit_remision_abrir(p_origen uuid, p_destino uuid, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar', p_origen); v_anio integer; v_n integer; v_id uuid; v_folio text;
begin
  if p_destino is null or p_destino = p_origen or not exists (select 1 from piefirme.sedes s where s.id = p_destino and s.organizacion_id = v_org and s.activa) then
    raise exception 'elija la sucursal destino (distinta de la de origen)' using errcode = 'PF422';
  end if;
  select * into v_anio, v_n from piefirme_app.kit_siguiente(v_org, 'REM');
  v_folio := 'KR-' || lpad((v_anio % 100)::text, 2, '0') || '-' || lpad(v_n::text, 4, '0');
  insert into piefirme.kit_remision (organizacion_id, folio, sede_origen_id, sede_destino_id, nota)
  values (v_org, v_folio, p_origen, p_destino, nullif(btrim(coalesce(p_nota, '')), '')) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'folio', v_folio);
end $$;

-- Escanear un kit al meterlo a la caja: queda «enviado» dentro de la remisión (la remisión se arma sola).
create or replace function piefirme.kit_remision_escanear(p_remision uuid, p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar'); r piefirme.kit_remision%rowtype; k piefirme.kit%rowtype; v_n integer;
begin
  select * into r from piefirme.kit_remision where id = p_remision and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(r.sede_origen_id) then raise exception 'remisión no encontrada' using errcode = 'PF404'; end if;
  if r.estado <> 'armando' then raise exception 'la remisión % ya está %: no admite más kits', r.folio, r.estado using errcode = 'PF409'; end if;
  k := piefirme_app.kit_por_codigo(v_org, p_codigo);
  if k.id is null then return piefirme_app.kit_rechazo(v_org, null, 'envio', 'desconocido', 'El código no es de un kit de esta clínica.', r.sede_origen_id, p_codigo, 'kit_remision', r.id); end if;
  if k.remision_id = r.id and k.estado = 'enviado' then
    return jsonb_build_object('ok', true, 'idempotente', true, 'folio', k.folio, 'kits', r.kits_enviados);
  end if;
  if k.estado <> 'armado' then
    return piefirme_app.kit_rechazo(v_org, k.id, 'envio', 'estado', format('El kit %s ya está %s: no se puede enviar.', k.folio, piefirme_app.kit_estado_texto(k.estado)), r.sede_origen_id, p_codigo, 'kit_remision', r.id);
  end if;
  if k.sede_id <> r.sede_origen_id then
    return piefirme_app.kit_rechazo(v_org, k.id, 'envio', 'otra_sucursal', format('El kit %s está en %s, no en la sucursal que envía.', k.folio, piefirme_app.kit_nombre_sede(k.sede_id)), r.sede_origen_id, p_codigo, 'kit_remision', r.id);
  end if;
  perform piefirme_app.kit_rpc_on();
  update piefirme.kit set estado = 'enviado', remision_id = r.id, enviado_en = now() where id = k.id;
  update piefirme.kit_remision set kits_enviados = kits_enviados + 1 where id = r.id returning kits_enviados into v_n;
  perform piefirme_app.kit_lectura_reg(v_org, k.id, 'envio', 'aceptada', null, r.sede_origen_id, 'armado', 'enviado', 'kit_remision', r.id);
  return jsonb_build_object('ok', true, 'idempotente', false, 'folio', k.folio, 'kits', v_n);
end $$;

create or replace function piefirme.kit_remision_quitar(p_remision uuid, p_kit uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar'); r piefirme.kit_remision%rowtype; k piefirme.kit%rowtype; v_n integer;
begin
  select * into r from piefirme.kit_remision where id = p_remision and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(r.sede_origen_id) then raise exception 'remisión no encontrada' using errcode = 'PF404'; end if;
  if r.estado <> 'armando' then raise exception 'la remisión ya salió: ya no se le quitan kits' using errcode = 'PF409'; end if;
  select * into k from piefirme.kit where id = p_kit and remision_id = r.id and estado = 'enviado' for update;
  if not found then raise exception 'el kit no está en esta remisión' using errcode = 'PF404'; end if;
  perform piefirme_app.kit_rpc_on();
  update piefirme.kit set estado = 'armado', remision_id = null, enviado_en = null where id = k.id;
  update piefirme.kit_remision set kits_enviados = kits_enviados - 1 where id = r.id returning kits_enviados into v_n;
  perform piefirme_app.kit_lectura_reg(v_org, k.id, 'retiro_envio', 'aceptada', null, r.sede_origen_id, 'enviado', 'armado', 'kit_remision', r.id);
  return jsonb_build_object('ok', true, 'kits', v_n);
end $$;

create or replace function piefirme.kit_remision_enviar(p_remision uuid, p_entrego_nombre text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar'); r piefirme.kit_remision%rowtype;
begin
  select * into r from piefirme.kit_remision where id = p_remision and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(r.sede_origen_id) then raise exception 'remisión no encontrada' using errcode = 'PF404'; end if;
  if r.estado <> 'armando' then raise exception 'la remisión % ya está %', r.folio, r.estado using errcode = 'PF409'; end if;
  if r.kits_enviados < 1 then raise exception 'escanee al menos un kit antes de despachar' using errcode = 'PF422'; end if;
  perform piefirme_app.kit_rpc_on();
  update piefirme.kit_remision set estado = 'enviada', enviada_en = now(), enviada_por = auth.uid(), entrego_nombre = nullif(btrim(coalesce(p_entrego_nombre, '')), '') where id = r.id;
  return jsonb_build_object('ok', true, 'folio', r.folio, 'kits', r.kits_enviados);
end $$;

create or replace function piefirme.kit_remision_cancelar(p_remision uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('armar'); r piefirme.kit_remision%rowtype; k record;
begin
  select * into r from piefirme.kit_remision where id = p_remision and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(r.sede_origen_id) then raise exception 'remisión no encontrada' using errcode = 'PF404'; end if;
  if r.estado <> 'armando' then raise exception 'solo se cancela una remisión que no ha salido' using errcode = 'PF409'; end if;
  if length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'escriba el motivo' using errcode = 'PF422'; end if;
  perform piefirme_app.kit_rpc_on();
  for k in select id from piefirme.kit where remision_id = r.id and estado = 'enviado' for update loop
    update piefirme.kit set estado = 'armado', remision_id = null, enviado_en = null where id = k.id;
    perform piefirme_app.kit_lectura_reg(v_org, k.id, 'retiro_envio', 'aceptada', 'remisión cancelada', r.sede_origen_id, 'enviado', 'armado', 'kit_remision', r.id);
  end loop;
  update piefirme.kit_remision set estado = 'cancelada', kits_enviados = 0, nota = concat_ws(' · ', nota, 'Cancelada: ' || btrim(p_motivo)) where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

-- ═════════════════════════════ RECEPCIÓN en la sucursal ═════════════════════════════
-- Escaneo de entrada: un kit en camino a ESTA sucursal pasa a «recibido». Un kit armado en la misma sucursal (Centenario usa sus propios kits) entra directo.
create or replace function piefirme.kit_recibir(p_sede uuid, p_codigo text, p_hora_cliente timestamptz default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('recibir', p_sede); k piefirme.kit%rowtype; r piefirme.kit_remision%rowtype; v_antes text;
begin
  k := piefirme_app.kit_por_codigo(v_org, p_codigo);
  if k.id is null then return piefirme_app.kit_rechazo(v_org, null, 'recepcion', 'desconocido', 'El código no es de un kit de esta clínica.', p_sede, p_codigo, null, null, '{}', p_hora_cliente); end if;
  v_antes := k.estado;
  if k.estado = 'recibido' and k.sede_id = p_sede then
    return jsonb_build_object('ok', true, 'idempotente', true, 'folio', k.folio, 'estado', k.estado);
  end if;
  if k.estado = 'enviado' then
    select * into r from piefirme.kit_remision where id = k.remision_id for update;
    if r.sede_destino_id <> p_sede then
      return piefirme_app.kit_rechazo(v_org, k.id, 'recepcion', 'otra_sucursal', format('El kit %s va a %s, no a esta sucursal.', k.folio, piefirme_app.kit_nombre_sede(r.sede_destino_id)), p_sede, p_codigo, 'kit_remision', r.id, '{}', p_hora_cliente);
    end if;
    if r.estado = 'armando' then
      return piefirme_app.kit_rechazo(v_org, k.id, 'recepcion', 'sin_despachar', format('La remisión %s todavía no se despacha en el almacén.', r.folio), p_sede, p_codigo, 'kit_remision', r.id, '{}', p_hora_cliente);
    end if;
    perform piefirme_app.kit_rpc_on();
    update piefirme.kit set estado = 'recibido', sede_id = p_sede, recibido_en = now(), recibido_por = auth.uid(), no_localizado_desde = null where id = k.id;
    update piefirme.kit_remision set kits_recibidos = kits_recibidos + 1 where id = r.id;
    perform piefirme_app.kit_lectura_reg(v_org, k.id, 'recepcion', 'aceptada', case when r.estado <> 'enviada' then 'llegó después de cerrar la recepción' end, p_sede,
                                         v_antes, 'recibido', 'kit_remision', r.id, null, '{}', p_hora_cliente);
    return jsonb_build_object('ok', true, 'idempotente', false, 'folio', k.folio, 'estado', 'recibido', 'remision', r.folio, 'remision_id', r.id);
  end if;
  if k.estado = 'armado' and k.sede_id = p_sede then
    perform piefirme_app.kit_rpc_on();
    update piefirme.kit set estado = 'recibido', recibido_en = now(), recibido_por = auth.uid(), no_localizado_desde = null where id = k.id;
    perform piefirme_app.kit_lectura_reg(v_org, k.id, 'recepcion', 'aceptada', 'entrada en la sucursal que lo armó', p_sede, 'armado', 'recibido', null, null, null, '{}', p_hora_cliente);
    return jsonb_build_object('ok', true, 'idempotente', false, 'folio', k.folio, 'estado', 'recibido');
  end if;
  return piefirme_app.kit_rechazo(v_org, k.id, 'recepcion', 'estado', format('El kit %s está %s en %s: no se le da entrada aquí.', k.folio, piefirme_app.kit_estado_texto(k.estado), piefirme_app.kit_nombre_sede(k.sede_id)),
                                  p_sede, p_codigo, null, null, '{}', p_hora_cliente);
end $$;

-- Personal de la sucursal que puede firmar de recibido (mismo criterio que traspasos, 471): empleados activos de la sede (contrato, adicionales o asignados hoy)
-- y usuarios con acceso a ella. Solo nombre y puesto.
create or replace function piefirme.kit_personal_sucursal(p_sede uuid) returns table (tipo text, id uuid, nombre text, puesto text)
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('recibir', p_sede);
begin
  return query
  with emp as (
    select 'empleado'::text as tipo, e.id, btrim(concat_ws(' ', e.nombre, e.apellido_pat, e.apellido_mat)) as nombre, e.puesto::text as puesto, e.perfil_id
      from piefirme.empleados e
     where e.organizacion_id = v_org and e.estado = 'activo'
       and (e.sede_id = p_sede or p_sede = any (coalesce(e.sedes, '{}'))
            or exists (select 1 from piefirme.empleado_asignaciones a where a.empleado_id = e.id and a.sede_id = p_sede and a.fecha = piefirme_app.hoy_org(v_org)))
  ), per as (
    select 'perfil'::text, p.id, btrim(concat_ws(' ', p.nombre, p.apellidos)), p.rol::text, p.id
      from piefirme.perfiles p
     where p.organizacion_id = v_org and p.activo and p_sede = any (coalesce(p.sedes, '{}'))
       and not exists (select 1 from emp where emp.perfil_id = p.id)
  )
  select x.tipo, x.id, x.nombre, x.puesto from (select * from emp union all select * from per) x
   where coalesce(x.nombre, '') <> '' order by x.nombre;
end $$;

-- Cierra la recepción de una remisión con firma. Lo que no se escaneó queda «no localizado» y abre un caso diferencia_kits en la sucursal destino.
-- p_recibio_tipo/p_recibio_id = persona de kit_personal_sucursal; si la sucursal no tiene personal registrado se admite el nombre escrito.
create or replace function piefirme.kit_remision_cerrar_recepcion(p_remision uuid, p_recibio_tipo text, p_recibio_id uuid, p_recibio_nombre text, p_firma_path text, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('recibir'); r piefirme.kit_remision%rowtype; v_nombre text; v_pref text; v_falt integer; v_val numeric; v_folios jsonb;
        v_caso uuid; v_estado text; v_hay boolean;
begin
  select * into r from piefirme.kit_remision where id = p_remision and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(r.sede_destino_id) then raise exception 'remisión no encontrada' using errcode = 'PF404'; end if;
  if r.estado <> 'enviada' then raise exception 'la remisión % está %: no hay recepción que cerrar', r.folio, r.estado using errcode = 'PF409'; end if;
  v_pref := v_org::text || '/kits/' || r.id::text || '/';
  if coalesce(btrim(p_firma_path), '') = '' then raise exception 'falta la firma de quien recibe' using errcode = 'PF422'; end if;
  if left(p_firma_path, length(v_pref)) <> v_pref then raise exception 'la firma no corresponde a esta remisión' using errcode = 'PF422'; end if;
  select exists (select 1 from piefirme.kit_personal_sucursal(r.sede_destino_id)) into v_hay;
  if v_hay then
    select x.nombre into v_nombre from piefirme.kit_personal_sucursal(r.sede_destino_id) x where x.tipo = p_recibio_tipo and x.id = p_recibio_id;
    if v_nombre is null then raise exception 'quien recibe debe ser personal de la sucursal destino' using errcode = 'PF422'; end if;
  else
    v_nombre := nullif(btrim(coalesce(p_recibio_nombre, '')), '');
    if v_nombre is null then raise exception 'escriba el nombre de quien recibe' using errcode = 'PF422'; end if;
  end if;
  select count(*), coalesce(sum(piefirme_app.kit_precio(k.kit_tipo_id, r.sede_destino_id)), 0), coalesce(jsonb_agg(k.folio order by k.folio), '[]'::jsonb)
    into v_falt, v_val, v_folios from piefirme.kit k where k.remision_id = r.id and k.estado = 'enviado';
  perform piefirme_app.kit_rpc_on();
  update piefirme.kit set no_localizado_desde = now() where remision_id = r.id and estado = 'enviado';
  if v_falt > 0 then
    v_caso := piefirme_app.ctl_abrir_caso(v_org, r.sede_destino_id, 'diferencia_kits', 'kit_remision', r.id, null, -v_falt, v_val, auth.uid(),
                jsonb_build_object('kit_trace', true, 'remision', r.folio, 'folios_faltantes', v_folios, 'origen', piefirme_app.kit_nombre_sede(r.sede_origen_id)),
                null, null, format('Kit Trace: la remisión %s llegó con %s kit(s) sin escanear, valuados a precio de servicio', r.folio, v_falt));
  end if;
  v_estado := case when v_falt > 0 then 'recibida_con_faltantes' else 'recibida' end;
  update piefirme.kit_remision set estado = v_estado, recibida_en = now(), recibida_por = auth.uid(), recibio_nombre = v_nombre,
         recibio_perfil_id = case when p_recibio_tipo = 'perfil' then p_recibio_id end, recibio_empleado_id = case when p_recibio_tipo = 'empleado' then p_recibio_id end,
         recibio_firma_path = p_firma_path, recibio_nota = nullif(btrim(coalesce(p_nota, '')), ''), caso_id = v_caso
   where id = r.id;
  return jsonb_build_object('ok', true, 'estado', v_estado, 'recibidos', r.kits_recibidos, 'faltantes', v_falt, 'valor_faltante', v_val, 'caso_id', v_caso);
end $$;

-- ═════════════════════════════ USO en el cubículo ═════════════════════════════
-- El podólogo escanea el kit: queda ligado al paciente (o a la cita, de la que se toma el paciente). Una sola vez: el segundo intento se rechaza, se registra
-- con usuario y hora, y avisa al dueño (alerta «folio repetido»).
create or replace function piefirme.kit_usar(p_sede uuid, p_codigo text, p_paciente uuid default null, p_cita uuid default null, p_hora_cliente timestamptz default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('usar', p_sede); k piefirme.kit%rowtype; c record; v_pac uuid := p_paciente; v_res jsonb; v_quien text;
begin
  if p_cita is not null then
    select ct.id, ct.paciente_id, ct.sede_id into c from piefirme.citas ct where ct.id = p_cita and ct.organizacion_id = v_org;
    if not found or c.sede_id <> p_sede then raise exception 'la cita no es de esta sucursal' using errcode = 'PF422'; end if;
    if v_pac is not null and c.paciente_id is distinct from v_pac then raise exception 'la cita es de otro paciente' using errcode = 'PF422'; end if;
    v_pac := coalesce(v_pac, c.paciente_id);
  end if;
  if v_pac is null and p_cita is null then raise exception 'elija el paciente o la cita a la que se liga el kit' using errcode = 'PF422'; end if;
  if v_pac is not null and not exists (select 1 from piefirme.pacientes p where p.id = v_pac and p.organizacion_id = v_org) then
    raise exception 'paciente no encontrado' using errcode = 'PF404';
  end if;
  k := piefirme_app.kit_por_codigo(v_org, p_codigo);
  if k.id is null then return piefirme_app.kit_rechazo(v_org, null, 'uso', 'desconocido', 'El código no es de un kit de esta clínica.', p_sede, p_codigo, null, null, '{}', p_hora_cliente); end if;
  if k.estado in ('usado', 'cobrado') then
    v_quien := coalesce(piefirme_app.ctl_nombre_usuario(k.usado_por), 'otra persona');
    v_res := piefirme_app.kit_rechazo(v_org, k.id, 'uso', 'ya_usado',
               format('El kit %s ya se usó el %s por %s. No se puede usar dos veces.', k.folio, to_char(k.usado_en at time zone piefirme_app.ctl_zona(v_org), 'DD/MM/YYYY HH24:MI'), v_quien),
               p_sede, p_codigo, 'paciente', v_pac, jsonb_build_object('primer_uso_en', k.usado_en, 'primer_uso_por', k.usado_por, 'paciente_intento', v_pac, 'cita_intento', p_cita), p_hora_cliente);
    perform piefirme_app.ctl_alerta_nueva(v_org, p_sede, 'kit_folio_repetido',
              format('Folio repetido: el kit %s (ya %s) se volvió a escanear para uso en %s por %s.', k.folio, k.estado, piefirme_app.kit_nombre_sede(p_sede),
                     coalesce(piefirme_app.ctl_nombre_usuario(auth.uid()), 'un usuario')),
              'kit_lectura', (v_res ->> 'lectura_id')::uuid, null, false);
    return v_res;
  end if;
  if k.estado <> 'recibido' then
    return piefirme_app.kit_rechazo(v_org, k.id, 'uso', 'sin_recibir', format('El kit %s está %s: primero se le da entrada en la sucursal.', k.folio, piefirme_app.kit_estado_texto(k.estado)), p_sede, p_codigo, null, null, '{}', p_hora_cliente);
  end if;
  if k.sede_id <> p_sede then
    return piefirme_app.kit_rechazo(v_org, k.id, 'uso', 'otra_sucursal', format('El kit %s pertenece a %s.', k.folio, piefirme_app.kit_nombre_sede(k.sede_id)), p_sede, p_codigo, null, null, '{}', p_hora_cliente);
  end if;
  perform piefirme_app.kit_rpc_on();
  update piefirme.kit set estado = 'usado', paciente_id = v_pac, cita_id = p_cita, usado_por = auth.uid(), usado_en = now(), no_localizado_desde = null where id = k.id;
  perform piefirme_app.kit_lectura_reg(v_org, k.id, 'uso', 'aceptada', null, p_sede, 'recibido', 'usado', case when p_cita is not null then 'cita' else 'paciente' end,
                                       coalesce(p_cita, v_pac), null, jsonb_build_object('paciente_id', v_pac), p_hora_cliente);
  return jsonb_build_object('ok', true, 'folio', k.folio, 'estado', 'usado', 'servicio', (select s.nombre from piefirme.kit_tipo t join piefirme.servicios s on s.id = t.servicio_id where t.id = k.kit_tipo_id));
end $$;

-- ═════════════════════════════ ARQUEO por folio (supervisora) ═════════════════════════════
create or replace function piefirme.kit_arqueo_abrir(p_sede uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('arqueo', p_sede); v_anio integer; v_n integer; v_id uuid; v_folio text; v_esp integer; a piefirme.kit_arqueo%rowtype;
begin
  select * into a from piefirme.kit_arqueo where sede_id = p_sede and estado = 'abierto';
  if found then return jsonb_build_object('ok', true, 'idempotente', true, 'id', a.id, 'folio', a.folio, 'esperados', a.esperados); end if;
  select * into v_anio, v_n from piefirme_app.kit_siguiente(v_org, 'ARQ');
  v_folio := 'KA-' || lpad((v_anio % 100)::text, 2, '0') || '-' || lpad(v_n::text, 4, '0');
  -- lo que el sistema espera en el anaquel: los kits recibidos en la sucursal y aún sin usar (congelado al abrir; se bloquean mientras se toma la foto)
  perform 1 from piefirme.kit k where k.organizacion_id = v_org and k.sede_id = p_sede and k.estado = 'recibido' for update;
  select count(*) into v_esp from piefirme.kit k where k.organizacion_id = v_org and k.sede_id = p_sede and k.estado = 'recibido';
  insert into piefirme.kit_arqueo (organizacion_id, folio, sede_id, abierto_por, esperados) values (v_org, v_folio, p_sede, auth.uid(), v_esp) returning id into v_id;
  insert into piefirme.kit_arqueo_kit (arqueo_id, kit_id, organizacion_id, esperado, precio)
  select v_id, k.id, v_org, true, piefirme_app.kit_precio(k.kit_tipo_id, p_sede) from piefirme.kit k where k.organizacion_id = v_org and k.sede_id = p_sede and k.estado = 'recibido';
  return jsonb_build_object('ok', true, 'idempotente', false, 'id', v_id, 'folio', v_folio, 'esperados', v_esp);
end $$;

create or replace function piefirme.kit_arqueo_escanear(p_arqueo uuid, p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('arqueo'); a piefirme.kit_arqueo%rowtype; k piefirme.kit%rowtype; p piefirme.kit_arqueo_kit%rowtype; v_res text; v_enc integer;
begin
  select * into a from piefirme.kit_arqueo where id = p_arqueo and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(a.sede_id) then raise exception 'arqueo no encontrado' using errcode = 'PF404'; end if;
  if a.estado <> 'abierto' then raise exception 'el arqueo % ya está %', a.folio, a.estado using errcode = 'PF409'; end if;
  k := piefirme_app.kit_por_codigo(v_org, p_codigo);
  if k.id is null then return piefirme_app.kit_rechazo(v_org, null, 'arqueo', 'desconocido', 'El código no es de un kit de esta clínica.', a.sede_id, p_codigo, 'kit_arqueo', a.id); end if;
  select * into p from piefirme.kit_arqueo_kit where arqueo_id = a.id and kit_id = k.id;
  perform piefirme_app.kit_rpc_on();
  if found and p.esperado then
    if not p.encontrado then
      update piefirme.kit_arqueo_kit set encontrado = true, leido_en = now(), resultado = 'encontrado' where arqueo_id = a.id and kit_id = k.id;
      update piefirme.kit set no_localizado_desde = null where id = k.id and no_localizado_desde is not null;
      perform piefirme_app.kit_lectura_reg(v_org, k.id, 'arqueo', 'aceptada', null, a.sede_id, k.estado, k.estado, 'kit_arqueo', a.id);
    end if;
    select count(*) into v_enc from piefirme.kit_arqueo_kit where arqueo_id = a.id and esperado and encontrado;
    return jsonb_build_object('ok', true, 'folio', k.folio, 'resultado', 'encontrado', 'encontrados', v_enc, 'esperados', a.esperados);
  end if;
  -- no estaba en la lista: es de otra sucursal, ya se usó o no se le dio entrada. Se anota para la revisión.
  v_res := case when k.estado in ('usado', 'cobrado') then 'ya_usado' when k.estado = 'enviado' then 'en_transito'
                when k.estado = 'armado' then 'sin_recibir' else 'otra_sucursal' end;
  if not found then
    insert into piefirme.kit_arqueo_kit (arqueo_id, kit_id, organizacion_id, esperado, encontrado, leido_en, resultado, precio)
    values (a.id, k.id, v_org, false, true, now(), v_res, piefirme_app.kit_precio(k.kit_tipo_id, a.sede_id));
    update piefirme.kit_arqueo set ajenos = ajenos + 1 where id = a.id;
    perform piefirme_app.kit_lectura_reg(v_org, k.id, 'arqueo', 'aceptada', 'fuera de lista: ' || v_res, a.sede_id, k.estado, k.estado, 'kit_arqueo', a.id);
  end if;
  return jsonb_build_object('ok', true, 'folio', k.folio, 'resultado', v_res, 'estado', k.estado, 'sede', piefirme_app.kit_nombre_sede(k.sede_id),
                            'mensaje', format('El kit %s no estaba en la lista de esta sucursal (%s).', k.folio, piefirme_app.kit_estado_texto(k.estado)));
end $$;

-- Cierra con firma: lo esperado que no se escaneó (y sigue sin usarse) es FALTANTE, se valúa a precio de servicio y abre un caso diferencia_kits.
create or replace function piefirme.kit_arqueo_cerrar(p_arqueo uuid, p_firma_path text, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('arqueo'); a piefirme.kit_arqueo%rowtype; v_pref text; v_falt integer; v_usd integer; v_enc integer; v_val numeric;
        v_folios jsonb; v_caso uuid;
begin
  select * into a from piefirme.kit_arqueo where id = p_arqueo and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(a.sede_id) then raise exception 'arqueo no encontrado' using errcode = 'PF404'; end if;
  if a.estado <> 'abierto' then raise exception 'el arqueo % ya está %', a.folio, a.estado using errcode = 'PF409'; end if;
  v_pref := v_org::text || '/kits/arqueos/' || a.id::text || '/';
  if coalesce(btrim(p_firma_path), '') = '' or left(p_firma_path, length(v_pref)) <> v_pref then raise exception 'falta la firma de quien hizo el arqueo' using errcode = 'PF422'; end if;
  perform piefirme_app.kit_rpc_on();
  -- usados mientras se contaba: no son faltantes
  update piefirme.kit_arqueo_kit p set resultado = 'usado_durante'
    from piefirme.kit k where p.arqueo_id = a.id and p.kit_id = k.id and p.esperado and not p.encontrado and not (k.estado = 'recibido' and k.sede_id = a.sede_id);
  update piefirme.kit_arqueo_kit set resultado = 'faltante' where arqueo_id = a.id and esperado and not encontrado and resultado is null;
  select count(*) filter (where resultado = 'faltante'), count(*) filter (where resultado = 'usado_durante'), count(*) filter (where esperado and encontrado),
         coalesce(sum(precio) filter (where resultado = 'faltante'), 0)
    into v_falt, v_usd, v_enc, v_val from piefirme.kit_arqueo_kit where arqueo_id = a.id;
  select coalesce(jsonb_agg(k.folio order by k.folio), '[]'::jsonb) into v_folios
    from piefirme.kit_arqueo_kit p join piefirme.kit k on k.id = p.kit_id where p.arqueo_id = a.id and p.resultado = 'faltante';
  update piefirme.kit set no_localizado_desde = coalesce(no_localizado_desde, now())
   where id in (select kit_id from piefirme.kit_arqueo_kit where arqueo_id = a.id and resultado = 'faltante');
  if v_falt > 0 then
    v_caso := piefirme_app.ctl_abrir_caso(v_org, a.sede_id, 'diferencia_kits', 'kit_arqueo', a.id, null, -v_falt, v_val, auth.uid(),
                jsonb_build_object('kit_trace', true, 'arqueo', a.folio, 'folios_faltantes', v_folios, 'esperados', a.esperados, 'encontrados', v_enc),
                null, null, format('Kit Trace: arqueo %s con %s kit(s) sin localizar, valuados a precio de servicio', a.folio, v_falt));
  end if;
  update piefirme.kit_arqueo set estado = 'cerrado', encontrados = v_enc, faltantes = v_falt, usados_durante = v_usd, valor_faltante = v_val,
         firma_path = p_firma_path, nota = nullif(btrim(coalesce(p_nota, '')), ''), cerrado_por = auth.uid(), cerrado_en = now(), caso_id = v_caso
   where id = a.id;
  return jsonb_build_object('ok', true, 'folio', a.folio, 'esperados', a.esperados, 'encontrados', v_enc, 'faltantes', v_falt, 'usados_durante', v_usd,
                            'ajenos', a.ajenos, 'valor_faltante', v_val, 'folios_faltantes', v_folios, 'caso_id', v_caso);
end $$;

create or replace function piefirme.kit_arqueo_cancelar(p_arqueo uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('arqueo'); a piefirme.kit_arqueo%rowtype;
begin
  select * into a from piefirme.kit_arqueo where id = p_arqueo and organizacion_id = v_org for update;
  if not found or not piefirme_app.puede_sede(a.sede_id) then raise exception 'arqueo no encontrado' using errcode = 'PF404'; end if;
  if a.estado <> 'abierto' then raise exception 'el arqueo ya está %', a.estado using errcode = 'PF409'; end if;
  if length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'escriba el motivo de la cancelación' using errcode = 'PF422'; end if;
  perform piefirme_app.kit_rpc_on();
  update piefirme.kit_arqueo set estado = 'cancelado', nota = btrim(p_motivo), cerrado_por = auth.uid(), cerrado_en = now() where id = a.id;
  return jsonb_build_object('ok', true);
end $$;

-- Historial de un kit (para la búsqueda por folio): estado y todas sus lecturas. La sucursal ve solo sus kits.
create or replace function piefirme.kit_historial(p_kit uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('ver'); k piefirme.kit%rowtype; v_ok boolean;
begin
  select * into k from piefirme.kit where id = p_kit and organizacion_id = v_org;
  if not found then raise exception 'kit no encontrado' using errcode = 'PF404'; end if;
  v_ok := piefirme_app.puede_sede(k.sede_id) or exists (select 1 from piefirme.kit_remision r where r.id = k.remision_id and piefirme_app.puede_sede(r.sede_destino_id));
  if not v_ok then raise exception 'kit no encontrado' using errcode = 'PF404'; end if;
  return jsonb_build_object('folio', k.folio, 'estado', k.estado, 'sede', piefirme_app.kit_nombre_sede(k.sede_id),
    'lecturas', coalesce((select jsonb_agg(jsonb_build_object('en', l.creado_en, 'accion', l.accion, 'resultado', l.resultado, 'motivo', coalesce(l.detalle ->> 'mensaje', l.motivo),
                                                             'antes', l.estado_antes, 'despues', l.estado_despues, 'sede', piefirme_app.kit_nombre_sede(l.sede_id),
                                                             'usuario', piefirme_app.ctl_nombre_usuario(l.usuario_id)) order by l.creado_en)
                            from piefirme.kit_lectura l where l.kit_id = k.id), '[]'::jsonb));
end $$;

-- ───────────────────────────── privilegios ─────────────────────────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('piefirme', 'piefirme_app') and p.proname like 'kit\_%' and p.proname not in ('kit_es_revisor', 'kit_trg_estado', 'kit_trg_inmutable') loop
    execute format('revoke all on function %s from public, anon', f.firma);
    if f.nspname = 'piefirme' then execute format('grant execute on function %s to authenticated', f.firma);
    else execute format('revoke all on function %s from authenticated', f.firma); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
