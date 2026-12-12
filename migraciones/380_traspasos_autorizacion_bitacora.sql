-- 380 · Traspasos: la SOLICITUD se autoriza antes de surtirse, cualquiera de la sucursal puede pedir, y cada traspaso lleva su bitácora de movimientos.
-- Decisiones del dueño (dic-2026):
--   · El podólogo, el operario o la encargada consultan un producto, ven en qué sucursal está y lo SOLICITAN para su sucursal.
--   · La solicitud NO va directo a la sucursal que surte: primero la AUTORIZA la supervisora o un propietario (o la rechaza con motivo).
--     Si la pide un propietario o la supervisora, nace autorizada.
--   · Autorizada, la encargada de la sucursal que tiene el producto lo EMPACA (pasa a «borrador»: imprime la nota de traspaso para la firma) y lo ENVÍA;
--     al enviar se registra QUIÉN LO LLEVA (un propietario o la supervisora, columna existente responsable_envio_id).
--   · La sucursal que lo pidió acepta haberlo RECIBIDO (partida por partida, 364).
--   · Cada paso queda en la bitácora del traspaso (traspaso_eventos: quién, cuándo, de qué estado a cuál, nota).
--   · Quien pidió (podólogo u operario, que no ven los traspasos de la sucursal) sí ve SUS solicitudes y su bitácora.
-- Estados: solicitado → autorizado → borrador (empacado) → enviado → recibido_completo | recibido_con_diferencias;  cancelado (rechazada) desde solicitado/autorizado/borrador/enviado.
-- Lo ya existente (041, 329, 330, 364) se conserva salvo lo indicado.

-- 1) Estado «autorizado» y columnas de la autorización y del empaque
alter table piefirme.traspasos add column if not exists autorizado_por uuid references piefirme.perfiles(id) on delete set null;
alter table piefirme.traspasos add column if not exists autorizado_en timestamptz;
alter table piefirme.traspasos add column if not exists nota_autorizacion text;
alter table piefirme.traspasos add column if not exists empacado_por uuid references piefirme.perfiles(id) on delete set null;
alter table piefirme.traspasos add column if not exists empacado_en timestamptz;
alter table piefirme.traspasos drop constraint if exists traspasos_estado_check;
alter table piefirme.traspasos add constraint traspasos_estado_check
  check (estado in ('solicitado', 'autorizado', 'borrador', 'enviado', 'recibido_completo', 'recibido_con_diferencias', 'cancelado'));
drop trigger if exists t_rpc on piefirme.traspasos;
create trigger t_rpc before insert or update on piefirme.traspasos for each row
  execute function piefirme_app.c_exigir_rpc('solicitado,autorizado,enviado,recibido_completo,recibido_con_diferencias,cancelado');
create index if not exists traspasos_por_autorizar_idx on piefirme.traspasos (organizacion_id, solicitado_en) where estado = 'solicitado';
create index if not exists traspasos_solicitado_por_idx on piefirme.traspasos (solicitado_por);

-- 2) Bitácora de movimientos del traspaso (solo se agrega; la escriben los disparadores)
create table if not exists piefirme.traspaso_eventos (
  id              uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references piefirme.organizaciones(id) on delete cascade,
  traspaso_id     uuid not null references piefirme.traspasos(id) on delete cascade,
  evento          text not null,          -- solicitado | autorizado | creado | empacado | enviado | recibido_completo | recibido_con_diferencias | cancelado | rechazado | diferencia_resuelta | vale_envio | vale_recepcion
  de_estado       text,
  a_estado        text,
  nota            text,
  por             uuid references piefirme.perfiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists traspaso_eventos_idx on piefirme.traspaso_eventos (traspaso_id, created_at);
alter table piefirme.traspaso_eventos enable row level security;
drop policy if exists traspaso_eventos_sel on piefirme.traspaso_eventos;
-- La ve quien ve el traspaso (el RLS de traspasos se aplica dentro del exists).
create policy traspaso_eventos_sel on piefirme.traspaso_eventos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and exists (select 1 from piefirme.traspasos t where t.id = traspaso_id));
grant select on piefirme.traspaso_eventos to authenticated;
drop trigger if exists t_inm on piefirme.traspaso_eventos;
create trigger t_inm before update on piefirme.traspaso_eventos for each row execute function piefirme_app.c_inmutable();

create or replace function piefirme_app.traspaso_evento_estado() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_ev text; v_nota text;
begin
  if tg_op = 'INSERT' then
    v_ev := case new.estado when 'solicitado' then 'solicitado' when 'autorizado' then 'solicitado' else 'creado' end;
    insert into piefirme.traspaso_eventos (organizacion_id, traspaso_id, evento, de_estado, a_estado, nota, por)
    values (new.organizacion_id, new.id, v_ev, null, case when new.estado = 'autorizado' then 'solicitado' else new.estado end, new.nota_solicitud, auth.uid());
    if new.estado = 'autorizado' then   -- la pidió un propietario o la supervisora: nace autorizada
      insert into piefirme.traspaso_eventos (organizacion_id, traspaso_id, evento, de_estado, a_estado, nota, por)
      values (new.organizacion_id, new.id, 'autorizado', 'solicitado', 'autorizado', coalesce(new.nota_autorizacion, 'Autorizada al solicitarla'), auth.uid());
    end if;
    return new;
  end if;
  if new.estado is not distinct from old.estado then return new; end if;
  v_ev := case
    when new.estado = 'autorizado' then 'autorizado'
    when new.estado = 'borrador' and old.estado in ('solicitado', 'autorizado') then 'empacado'
    when new.estado = 'cancelado' and old.estado in ('solicitado', 'autorizado') then 'rechazado'
    else new.estado end;
  v_nota := case
    when new.estado = 'autorizado' then new.nota_autorizacion
    when new.estado = 'cancelado' then new.cancelado_motivo
    when new.estado = 'enviado' then nullif(concat_ws(' · ',
           (select 'Lo lleva: ' || btrim(p.nombre || ' ' || coalesce(p.apellidos, '')) from piefirme.perfiles p where p.id = new.responsable_envio_id),
           nullif(btrim(coalesce(new.transporte, '')), '')), '')
    else null end;
  insert into piefirme.traspaso_eventos (organizacion_id, traspaso_id, evento, de_estado, a_estado, nota, por)
  values (new.organizacion_id, new.id, v_ev, old.estado, new.estado, v_nota, auth.uid());
  return new;
end $$;
drop trigger if exists t_evento on piefirme.traspasos;
create trigger t_evento after insert or update of estado on piefirme.traspasos for each row execute function piefirme_app.traspaso_evento_estado();

create or replace function piefirme_app.traspaso_evento_resolucion() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  insert into piefirme.traspaso_eventos (organizacion_id, traspaso_id, evento, nota, por)
  values (new.organizacion_id, new.traspaso_id, 'diferencia_resuelta',
          (case new.resolucion when 'llego_despues' then 'Llegó después' when 'regresa_origen' then 'Regresa al origen' else 'Pérdida' end)
            || ' · ' || new.cantidad::numeric(14,3)::float8 || ' pza(s) · ' || new.nota, auth.uid());
  return new;
end $$;
drop trigger if exists t_evento on piefirme.traspaso_resoluciones;
create trigger t_evento after insert on piefirme.traspaso_resoluciones for each row execute function piefirme_app.traspaso_evento_resolucion();

create or replace function piefirme_app.traspaso_evento_respaldo() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  insert into piefirme.traspaso_eventos (organizacion_id, traspaso_id, evento, nota, por)
  values (new.organizacion_id, new.traspaso_id, case when new.momento = 'recepcion' then 'vale_recepcion' else 'vale_envio' end, 'Foto del vale firmado', auth.uid());
  return new;
end $$;
drop trigger if exists t_evento on piefirme.traspaso_respaldos;
create trigger t_evento after insert on piefirme.traspaso_respaldos for each row execute function piefirme_app.traspaso_evento_respaldo();

-- Historia de los traspasos que ya existían (un evento por cada paso que se conoce)
insert into piefirme.traspaso_eventos (organizacion_id, traspaso_id, evento, de_estado, a_estado, nota, por, created_at)
select t.organizacion_id, t.id, x.evento, null, x.a_estado, x.nota, x.por, x.cuando
  from piefirme.traspasos t
 cross join lateral (values
   (case when t.solicitado_en is not null then 'solicitado' else 'creado' end, case when t.solicitado_en is not null then 'solicitado' else 'borrador' end, t.nota_solicitud, coalesce(t.solicitado_por, t.solicito_id), coalesce(t.solicitado_en, t.created_at)),
   ('enviado', 'enviado', null, t.enviado_por, t.enviado_en),
   (case when t.estado = 'recibido_con_diferencias' then 'recibido_con_diferencias' else 'recibido_completo' end, case when t.estado = 'recibido_con_diferencias' then 'recibido_con_diferencias' else 'recibido_completo' end, null, t.recibio_por, t.recibido_en),
   ('cancelado', 'cancelado', t.cancelado_motivo, null::uuid, case when t.estado = 'cancelado' then t.updated_at end)
 ) as x(evento, a_estado, nota, por, cuando)
 where x.cuando is not null
   and not exists (select 1 from piefirme.traspaso_eventos e where e.traspaso_id = t.id);

-- 3) Quién ve: quien pidió ve SUS solicitudes (y por la política de traspaso_lineas, sus partidas)
drop policy if exists traspasos_sel_solicitante on piefirme.traspasos;
create policy traspasos_sel_solicitante on piefirme.traspasos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and solicitado_por = auth.uid());

-- 4) Solicitar: administrador, supervisor, encargado, operario y podólogo, para SU sucursal. Propietario y supervisora → nace autorizada.
create or replace function piefirme.traspaso_solicitar(p_origen uuid, p_destino uuid, p_fecha_requerida date, p_lineas jsonb, p_nota text default null) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_id uuid := gen_random_uuid(); l jsonb; v_cant numeric; v_prod uuid;
        v_rol text := piefirme_app.rol()::text; v_aut boolean;
begin
  perform set_config('app.c_rpc', 'on', true);
  if v_rol not in ('administrador', 'supervisor', 'encargado', 'operario', 'podologo') then raise exception 'sin permiso para solicitar traspasos' using errcode = '42501'; end if;
  if p_origen is null or p_destino is null or p_origen = p_destino then raise exception 'elige una sucursal de origen distinta a la que recibe' using errcode = '22023'; end if;
  if (select count(*) from piefirme.sedes s where s.id in (p_origen, p_destino) and s.organizacion_id = v_org and s.activa) <> 2 then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
  if not piefirme_app.puede_sede(p_destino) then raise exception 'solo puedes solicitar para tu sucursal' using errcode = '42501'; end if;
  if p_fecha_requerida is null or p_fecha_requerida < current_date then raise exception 'indica para cuándo lo necesitas (hoy o una fecha posterior)' using errcode = '22023'; end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'la solicitud no trae productos' using errcode = '22023'; end if;
  v_aut := v_rol in ('administrador', 'supervisor');
  insert into piefirme.traspasos (id, organizacion_id, sede_origen_id, sede_destino_id, estado, solicito_id, solicitado_por, solicitado_en, fecha_requerida, nota_solicitud,
                                  autorizado_por, autorizado_en, nota_autorizacion)
  values (v_id, v_org, p_origen, p_destino, case when v_aut then 'autorizado' else 'solicitado' end, auth.uid(), auth.uid(), now(), p_fecha_requerida, nullif(btrim(coalesce(p_nota, '')), ''),
          case when v_aut then auth.uid() end, case when v_aut then now() end, case when v_aut then 'Autorizada al solicitarla' end);
  for l in select * from jsonb_array_elements(p_lineas) loop
    v_prod := (l ->> 'producto_id')::uuid; v_cant := (l ->> 'cantidad')::numeric;
    if v_cant is null or v_cant <= 0 then raise exception 'la cantidad debe ser mayor que cero' using errcode = '22023'; end if;
    if not exists (select 1 from piefirme.productos p where p.id = v_prod and p.organizacion_id = v_org) then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
    insert into piefirme.traspaso_lineas (organizacion_id, traspaso_id, producto_id, cantidad_enviada) values (v_org, v_id, v_prod, v_cant);
  end loop;
  return v_id;
end $$;
revoke all on function piefirme.traspaso_solicitar(uuid, uuid, date, jsonb, text) from public, anon;
grant execute on function piefirme.traspaso_solicitar(uuid, uuid, date, jsonb, text) to authenticated;

-- 5) Autorizar: propietario (administrador) o supervisora de alguna de las dos sucursales
create or replace function piefirme.traspaso_autorizar(p_traspaso uuid, p_nota text default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found or t.organizacion_id <> piefirme_app.org_id() then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado <> 'solicitado' then raise exception 'la solicitud ya está %', t.estado using errcode = 'PF409'; end if;
  if not (piefirme_app.es_admin() or (piefirme_app.es_supervisor() and (piefirme_app.puede_sede(t.sede_origen_id) or piefirme_app.puede_sede(t.sede_destino_id)))) then
    raise exception 'solo la supervisora o un propietario autorizan la solicitud' using errcode = '42501';
  end if;
  update piefirme.traspasos set estado = 'autorizado', autorizado_por = auth.uid(), autorizado_en = now(), nota_autorizacion = nullif(btrim(coalesce(p_nota, '')), '') where id = t.id;
end $$;
revoke all on function piefirme.traspaso_autorizar(uuid, text) from public, anon;
grant execute on function piefirme.traspaso_autorizar(uuid, text) to authenticated;

-- 6) Atender (empacar): solo una solicitud AUTORIZADA; la encargada de la sucursal que surte (o un propietario)
create or replace function piefirme.traspaso_atender(p_traspaso uuid, p_cantidades jsonb default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; c jsonb; v_l piefirme.traspaso_lineas%rowtype; v_cant numeric;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found or t.organizacion_id <> piefirme_app.org_id() then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado = 'solicitado' then raise exception 'la solicitud aún no está autorizada: la autoriza la supervisora o un propietario' using errcode = 'PF409'; end if;
  if t.estado <> 'autorizado' then raise exception 'la solicitud ya está %', t.estado using errcode = 'PF409'; end if;
  if piefirme_app.rol()::text not in ('administrador', 'encargado') or not piefirme_app.puede_sede(t.sede_origen_id) then raise exception 'solo la sucursal que surte atiende la solicitud' using errcode = '42501'; end if;
  if p_cantidades is not null and jsonb_typeof(p_cantidades) = 'array' then
    for c in select * from jsonb_array_elements(p_cantidades) loop
      select * into v_l from piefirme.traspaso_lineas where id = (c ->> 'linea_id')::uuid and traspaso_id = t.id;
      if not found then raise exception 'renglón inexistente' using errcode = 'PF404'; end if;
      v_cant := (c ->> 'cantidad')::numeric;
      if v_cant is null or v_cant < 0 or v_cant > v_l.cantidad_enviada then raise exception 'solo puedes surtir hasta lo solicitado (%)', v_l.cantidad_enviada using errcode = '22023'; end if;
      if v_cant = 0 then delete from piefirme.traspaso_lineas where id = v_l.id; else update piefirme.traspaso_lineas set cantidad_enviada = v_cant where id = v_l.id; end if;
    end loop;
  end if;
  if not exists (select 1 from piefirme.traspaso_lineas where traspaso_id = t.id) then raise exception 'no queda nada por surtir: rechaza la solicitud' using errcode = 'PF409'; end if;
  update piefirme.traspasos set estado = 'borrador', empacado_por = auth.uid(), empacado_en = now() where id = t.id;
end $$;
revoke all on function piefirme.traspaso_atender(uuid, jsonb) from public, anon;
grant execute on function piefirme.traspaso_atender(uuid, jsonb) to authenticated;

-- 7) Enviar: igual que antes, más QUIÉN LO LLEVA (opcional; un propietario o la supervisora). Se agrega una versión con p_lleva.
create or replace function piefirme.traspaso_enviar_con(p_traspaso uuid, p_lleva uuid default null, p_transporte text default null) returns void
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype;
begin
  select * into t from piefirme.traspasos where id = p_traspaso;
  if not found or t.organizacion_id <> piefirme_app.org_id() then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado <> 'borrador' then raise exception 'el traspaso ya está %', t.estado using errcode = 'PF409'; end if;
  if p_lleva is not null and not exists (select 1 from piefirme.perfiles p where p.id = p_lleva and p.organizacion_id = t.organizacion_id and p.activo) then
    raise exception 'la persona que lo lleva no existe' using errcode = 'PF404';
  end if;
  if p_lleva is not null or nullif(btrim(coalesce(p_transporte, '')), '') is not null then
    update piefirme.traspasos set responsable_envio_id = coalesce(p_lleva, responsable_envio_id), transporte = coalesce(nullif(btrim(coalesce(p_transporte, '')), ''), transporte) where id = t.id;
  end if;
  perform piefirme.traspaso_enviar(p_traspaso);
end $$;
revoke all on function piefirme.traspaso_enviar_con(uuid, uuid, text) from public, anon;
grant execute on function piefirme.traspaso_enviar_con(uuid, uuid, text) to authenticated;

-- 8) Cancelar / rechazar: la supervisora y los propietarios también rechazan una solicitud (solicitada o autorizada); quien la pidió puede retirarla mientras no se autorice.
-- SECURITY DEFINER: la supervisora y quien pidió no tienen política de UPDATE (el «for update» no les vería la fila); los permisos se revisan aquí.
create or replace function piefirme.traspaso_cancelar(p_traspaso uuid, p_motivo text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; l record; v_rol text := piefirme_app.rol()::text; v_ok boolean;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found or t.organizacion_id <> piefirme_app.org_id() then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado not in ('solicitado', 'autorizado', 'borrador', 'enviado') then raise exception 'el traspaso está %, no se cancela', t.estado using errcode = 'PF409'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'el motivo es obligatorio' using errcode = '22023'; end if;
  v_ok := (v_rol in ('administrador', 'encargado') and (piefirme_app.puede_sede(t.sede_origen_id) or piefirme_app.puede_sede(t.sede_destino_id)))
       or (t.estado in ('solicitado', 'autorizado') and piefirme_app.es_supervisor() and (piefirme_app.puede_sede(t.sede_origen_id) or piefirme_app.puede_sede(t.sede_destino_id)))
       or (t.estado = 'solicitado' and t.solicitado_por = auth.uid());
  if not v_ok then raise exception 'sin permiso' using errcode = '42501'; end if;
  if t.estado = 'enviado' then
    if not piefirme_app.es_admin() then raise exception 'solo Administración cancela un traspaso ya enviado' using errcode = '42501'; end if;
    for l in select * from piefirme.traspaso_lineas where traspaso_id = t.id loop
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio, nota)
      values (t.organizacion_id, t.sede_origen_id, l.producto_id, l.lote_id, 'traspaso_entrada', l.cantidad_enviada, l.costo_unitario, 'traspaso', t.id, t.folio, 'cancelación: ' || p_motivo);
    end loop;
  end if;
  update piefirme.traspasos set estado = 'cancelado', cancelado_motivo = p_motivo where id = t.id;
end $$;
revoke all on function piefirme.traspaso_cancelar(uuid, text) from public, anon;
grant execute on function piefirme.traspaso_cancelar(uuid, text) to authenticated;

-- 9) La supervisora también consulta la red (antes inventario_red la rechazaba)
do $$
declare v_def text; v_new text;
begin
  select pg_get_functiondef('piefirme.inventario_red(text, text, integer)'::regprocedure) into v_def;
  v_new := replace(v_def, 'not in (''administrador'', ''operario'', ''encargado'', ''podologo'')', 'not in (''administrador'', ''supervisor'', ''operario'', ''encargado'', ''podologo'')');
  if v_new = v_def then
    v_new := replace(v_def, 'not in (''administrador'', ''recepcion'', ''podologo'')', 'not in (''administrador'', ''supervisor'', ''recepcion'', ''podologo'')');
  end if;
  if v_new <> v_def then execute v_new; end if;
end $$;

-- 10) Vista: columnas nuevas AL FINAL (sin mover las existentes)
create or replace view piefirme.prp_traspasos with (security_invoker = true) as
SELECT t.id,
    t.organizacion_id,
    t.folio,
    t.estado,
    t.sede_origen_id,
    so.nombre AS sede_origen,
    t.sede_destino_id,
    sd.nombre AS sede_destino,
    t.fecha_envio,
    t.fecha_estimada,
    t.solicito_id,
    t.responsable_envio_id,
    t.transporte,
    t.comentarios,
    t.partidas,
    t.unidades,
    (CASE WHEN piefirme_app.ve_costos() THEN t.valor_total END)::numeric(14,2) AS valor_total,
    t.enviado_en,
    t.recibido_en,
    t.recibio_por,
    t.cancelado_motivo,
    t.created_at,
    ( SELECT count(*) AS count FROM piefirme.traspaso_lineas l
          WHERE ((l.traspaso_id = t.id) AND (COALESCE(l.cantidad_recibida, l.cantidad_enviada) < l.cantidad_enviada))) AS partidas_con_diferencia,
    t.fecha_requerida,
    t.solicitado_en,
    t.solicitado_por,
    t.nota_solicitud,
    ( SELECT count(*) FROM piefirme.traspaso_lineas l
          WHERE l.traspaso_id = t.id AND l.diferencia > COALESCE(( SELECT sum(r.cantidad) FROM piefirme.traspaso_resoluciones r WHERE r.linea_id = l.id), 0)) AS diferencias_abiertas,
    t.diferencias_cerradas_en,
    ( SELECT count(*) FROM piefirme.traspaso_respaldos b WHERE b.traspaso_id = t.id AND b.momento = 'envio') AS vales_envio,
    ( SELECT count(*) FROM piefirme.traspaso_respaldos b WHERE b.traspaso_id = t.id AND b.momento = 'recepcion') AS vales_recepcion,
    t.enviado_por,
    t.autorizado_por,
    t.autorizado_en,
    t.nota_autorizacion,
    t.empacado_por,
    t.empacado_en,
    (t.solicitado_por = auth.uid()) AS es_mia
   FROM ((piefirme.traspasos t
     JOIN piefirme.sedes so ON ((so.id = t.sede_origen_id)))
     JOIN piefirme.sedes sd ON ((sd.id = t.sede_destino_id)));

notify pgrst, 'reload schema';
