-- 364 · Traspasos entre tiendas: quién opera, recepción partida por partida, diferencias formales y monitoreo.
-- Decisiones del dueño (dic-2026): una sucursal (p. ej. Centenario) puede actuar como almacén; la ENCARGADA de cada tienda solicita, atiende, envía y recibe
-- (solo ella y Administración ven los traspasos de su sucursal; el supervisor y los propietarios los monitorean en solo lectura); la recepción «palomea» cada
-- partida; si llega menos de lo enviado la diferencia se FORMALIZA y se resuelve con efecto en el inventario:
--   · llegó después  → entra al destino lo que faltaba;
--   · regresa al origen → vuelve a la sucursal que lo envió;
--   · pérdida  → se asume la pérdida (solo Administración).
-- Lo ya existente (041, 329, 330) no se toca salvo lo indicado.

-- 1) Resoluciones de diferencia (solo se agregan; una partida puede resolverse en varias veces: «llegaron 2 de los 3 que faltaban»).
create table if not exists piefirme.traspaso_resoluciones (
  id              uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references piefirme.organizaciones(id) on delete cascade,
  traspaso_id     uuid not null references piefirme.traspasos(id) on delete cascade,
  linea_id        uuid not null references piefirme.traspaso_lineas(id) on delete cascade,
  resolucion      text not null check (resolucion in ('llego_despues', 'regresa_origen', 'perdida')),
  cantidad        numeric(14,3) not null check (cantidad > 0),
  nota            text not null,
  resuelto_por    uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists traspaso_resoluciones_idx on piefirme.traspaso_resoluciones (organizacion_id, traspaso_id, linea_id);
alter table piefirme.traspasos add column if not exists diferencias_cerradas_en timestamptz;

-- 2) Políticas: Administración y Encargado operan en las sedes de origen o destino; el supervisor solo lee las de sus sedes. El operario ya no ve traspasos.
do $$ declare p text; begin
  foreach p in array array['traspasos_sel', 'traspasos_ins', 'traspasos_upd', 'traspasos_del', 'traspaso_lineas_ins', 'traspaso_lineas_upd', 'traspaso_lineas_del'] loop
    execute format('drop policy if exists %I on piefirme.%I', p, case when p like 'traspaso_lineas%' then 'traspaso_lineas' else 'traspasos' end);
  end loop;
end $$;
create policy traspasos_sel on piefirme.traspasos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'encargado') and (piefirme_app.puede_sede(sede_origen_id) or piefirme_app.puede_sede(sede_destino_id)));
create policy traspasos_sel_supervisor on piefirme.traspasos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor() and (piefirme_app.puede_sede(sede_origen_id) or piefirme_app.puede_sede(sede_destino_id)));
create policy traspasos_ins on piefirme.traspasos for insert to authenticated
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.rol()::text in ('administrador', 'encargado') and (piefirme_app.puede_sede(sede_origen_id) or piefirme_app.puede_sede(sede_destino_id)));
create policy traspasos_upd on piefirme.traspasos for update to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'encargado') and (piefirme_app.puede_sede(sede_origen_id) or piefirme_app.puede_sede(sede_destino_id)))
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.rol()::text in ('administrador', 'encargado') and (piefirme_app.puede_sede(sede_origen_id) or piefirme_app.puede_sede(sede_destino_id)));
create policy traspasos_del on piefirme.traspasos for delete to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and estado = 'borrador' and piefirme_app.rol()::text in ('administrador', 'encargado') and piefirme_app.puede_sede(sede_origen_id));
create policy traspaso_lineas_ins on piefirme.traspaso_lineas for insert to authenticated
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.rol()::text in ('administrador', 'encargado') and exists (select 1 from piefirme.traspasos t where t.id = traspaso_id));
create policy traspaso_lineas_upd on piefirme.traspaso_lineas for update to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'encargado') and exists (select 1 from piefirme.traspasos t where t.id = traspaso_id))
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and exists (select 1 from piefirme.traspasos t where t.id = traspaso_id));
create policy traspaso_lineas_del on piefirme.traspaso_lineas for delete to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.rol()::text in ('administrador', 'encargado') and exists (select 1 from piefirme.traspasos t where t.id = traspaso_id and t.estado = 'borrador'));

-- Respaldos (330) y resoluciones: los ve quien ve el traspaso; los sube el que opera.
select piefirme_app.c_politicas('traspaso_respaldos',
  p_ver => array['administrador', 'encargado'], p_ins => array['administrador', 'encargado'], p_upd => array[]::text[], p_del => array[]::text[], p_sede => 'no',
  p_cond_ver => 'exists (select 1 from piefirme.traspasos t where t.id = traspaso_id)',
  p_cond_ins => 'exists (select 1 from piefirme.traspasos t where t.id = traspaso_id and t.estado in (''enviado'', ''recibido_completo'', ''recibido_con_diferencias''))');
drop policy if exists traspaso_respaldos_sel_supervisor on piefirme.traspaso_respaldos;
create policy traspaso_respaldos_sel_supervisor on piefirme.traspaso_respaldos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor() and exists (select 1 from piefirme.traspasos t where t.id = traspaso_id));
select piefirme_app.c_politicas('traspaso_resoluciones', p_ver => array['administrador', 'encargado'], p_ins => array[]::text[], p_upd => array[]::text[], p_del => array[]::text[], p_sede => 'no',
  p_cond_ver => 'exists (select 1 from piefirme.traspasos t where t.id = traspaso_id)');
drop policy if exists traspaso_resoluciones_sel_supervisor on piefirme.traspaso_resoluciones;
create policy traspaso_resoluciones_sel_supervisor on piefirme.traspaso_resoluciones for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor() and exists (select 1 from piefirme.traspasos t where t.id = traspaso_id));
drop trigger if exists t_inm on piefirme.traspaso_resoluciones;
create trigger t_inm before update or delete on piefirme.traspaso_resoluciones for each row execute function piefirme_app.c_inmutable();

-- 3) Solicitar, atender, enviar y cancelar: solo Administración y Encargado (antes también el operario). Se reescribe el rol en el catálogo para no duplicar los cuerpos.
do $$
declare r record; v_def text; v_new text; v_n int := 0;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'piefirme' and p.proname in ('traspaso_solicitar', 'traspaso_atender', 'traspaso_enviar', 'traspaso_cancelar') loop
    v_def := pg_get_functiondef(r.oid);
    v_new := replace(v_def, '''operario'', ''encargado''', '''encargado''');
    if v_new <> v_def then execute v_new; v_n := v_n + 1; end if;
  end loop;
  if v_n <> 4 then raise exception '364: se esperaba reescribir 4 funciones de traspaso y se reescribieron %', v_n; end if;
end $$;

-- 4) Recibir: la encargada de la sucursal que recibe «palomea» TODAS las partidas (indica lo que llegó de cada una); lo que llega de menos exige motivo.
create or replace function piefirme.traspaso_recibir(p_traspaso uuid, p_lineas jsonb default null) returns text
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; x record; l record; v_lote uuid; v_lo piefirme.lotes_producto%rowtype; v_dif boolean := false; v_estado text; v_n int; v_c int; v_env numeric;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado <> 'enviado' then raise exception 'el traspaso está %, no se puede recibir', t.estado using errcode = 'PF409'; end if;
  if piefirme_app.rol()::text not in ('administrador', 'encargado') or not piefirme_app.puede_sede(t.sede_destino_id) then
    raise exception 'solo la encargada de la sucursal que recibe confirma la recepción' using errcode = '42501';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then raise exception 'palomea cada partida: indica lo que llegó de cada una' using errcode = '22023'; end if;
  select count(*) into v_n from piefirme.traspaso_lineas where traspaso_id = t.id;
  select count(distinct r.linea_id) into v_c
    from jsonb_to_recordset(p_lineas) as r(linea_id uuid, cantidad_recibida numeric, motivo text)
    join piefirme.traspaso_lineas tl on tl.id = r.linea_id and tl.traspaso_id = t.id where r.cantidad_recibida is not null;
  if v_c <> v_n then raise exception 'faltan partidas por palomear (% de %)', v_c, v_n using errcode = '22023'; end if;
  for x in select * from jsonb_to_recordset(p_lineas) as r(linea_id uuid, cantidad_recibida numeric, motivo text) loop
    select cantidad_enviada into v_env from piefirme.traspaso_lineas where id = x.linea_id and traspaso_id = t.id;
    if x.cantidad_recibida < 0 or x.cantidad_recibida > v_env then raise exception 'lo recibido debe estar entre 0 y lo enviado (%)', v_env using errcode = '22023'; end if;
    if x.cantidad_recibida < v_env and coalesce(btrim(x.motivo), '') = '' then raise exception 'indica el motivo de lo que no llegó' using errcode = '22023'; end if;
    update piefirme.traspaso_lineas set cantidad_recibida = x.cantidad_recibida, motivo_diferencia = nullif(btrim(coalesce(x.motivo, '')), '') where id = x.linea_id and traspaso_id = t.id;
  end loop;
  for l in select * from piefirme.traspaso_lineas where traspaso_id = t.id loop
    v_lote := null;
    if l.cantidad_recibida > 0 then
      if l.lote_id is not null then
        select * into v_lo from piefirme.lotes_producto where id = l.lote_id;
        select id into v_lote from piefirme.lotes_producto
         where sede_id = t.sede_destino_id and producto_id = l.producto_id
           and coalesce(numero_lote, '') = coalesce(v_lo.numero_lote, '') and coalesce(caducidad, date '1900-01-01') = coalesce(v_lo.caducidad, date '1900-01-01');
        if v_lote is null then
          v_lote := gen_random_uuid();
          insert into piefirme.lotes_producto (id, organizacion_id, sede_id, producto_id, numero_lote, caducidad, proveedor_id, estado)
          values (v_lote, t.organizacion_id, t.sede_destino_id, l.producto_id, v_lo.numero_lote, v_lo.caducidad, v_lo.proveedor_id,
                  case when v_lo.estado = 'bloqueado' then 'bloqueado' else 'vigente' end);
        end if;
      end if;
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio)
      values (t.organizacion_id, t.sede_destino_id, l.producto_id, v_lote, 'traspaso_entrada', l.cantidad_recibida, l.costo_unitario, 'traspaso', t.id, t.folio);
    end if;
    if l.cantidad_recibida < l.cantidad_enviada then
      v_dif := true;
      insert into piefirme.mermas (organizacion_id, sede_id, producto_id, lote_id, cantidad, motivo, tipo, es_reclamacion, traspaso_id)
      values (t.organizacion_id, t.sede_destino_id, l.producto_id, coalesce(v_lote, l.lote_id), l.cantidad_enviada - l.cantidad_recibida,
              coalesce(l.motivo_diferencia, 'Diferencia en recepción del traspaso ' || t.folio), 'reclamacion_traspaso', true, t.id);
    end if;
  end loop;
  v_estado := case when v_dif then 'recibido_con_diferencias' else 'recibido_completo' end;
  update piefirme.traspasos set estado = v_estado, recibio_por = auth.uid(), recibido_en = now() where id = t.id;
  return v_estado;
end $$;
revoke all on function piefirme.traspaso_recibir(uuid, jsonb) from public, anon;
grant execute on function piefirme.traspaso_recibir(uuid, jsonb) to authenticated;

-- 5) Resolver una diferencia (formalizarla). p_resolucion: 'llego_despues' | 'regresa_origen' | 'perdida'; p_cantidad ≤ lo que sigue pendiente de esa partida.
-- Administración resuelve todo; la Encargada del origen o del destino resuelve «llegó después» y «regresa al origen»; la pérdida la asume solo Administración.
create or replace function piefirme.traspaso_resolver_diferencia(p_linea uuid, p_resolucion text, p_cantidad numeric, p_nota text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare l piefirme.traspaso_lineas%rowtype; t piefirme.traspasos%rowtype; v_org uuid := piefirme_app.org_id(); v_res numeric; v_lote uuid; v_lo piefirme.lotes_producto%rowtype; v_abiertas int;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into l from piefirme.traspaso_lineas where id = p_linea for update;
  if not found or l.organizacion_id <> v_org then raise exception 'partida inexistente' using errcode = 'PF404'; end if;
  select * into t from piefirme.traspasos where id = l.traspaso_id for update;
  if t.estado <> 'recibido_con_diferencias' then raise exception 'el traspaso está %, no tiene diferencias por resolver', t.estado using errcode = 'PF409'; end if;
  if p_resolucion not in ('llego_despues', 'regresa_origen', 'perdida') then raise exception 'resolución inválida' using errcode = '22023'; end if;
  if coalesce(btrim(p_nota), '') = '' then raise exception 'la nota es obligatoria: explica qué pasó' using errcode = '22023'; end if;
  if p_resolucion = 'perdida' then
    if not piefirme_app.es_admin() then raise exception 'solo Administración asume una pérdida' using errcode = '42501'; end if;
  elsif not (piefirme_app.es_admin() or (piefirme_app.rol()::text = 'encargado' and (piefirme_app.puede_sede(t.sede_origen_id) or piefirme_app.puede_sede(t.sede_destino_id)))) then
    raise exception 'sin permiso para resolver esta diferencia' using errcode = '42501';
  end if;
  select coalesce(sum(cantidad), 0) into v_res from piefirme.traspaso_resoluciones where linea_id = l.id;
  if p_cantidad is null or p_cantidad <= 0 or p_cantidad > l.diferencia - v_res then
    raise exception 'la cantidad debe ser mayor que cero y no pasar de lo pendiente (%)', l.diferencia - v_res using errcode = '22023';
  end if;
  insert into piefirme.traspaso_resoluciones (organizacion_id, traspaso_id, linea_id, resolucion, cantidad, nota)
  values (v_org, t.id, l.id, p_resolucion, p_cantidad, btrim(p_nota));
  if p_resolucion = 'llego_despues' then
    v_lote := null;
    if l.lote_id is not null then
      select * into v_lo from piefirme.lotes_producto where id = l.lote_id;
      select id into v_lote from piefirme.lotes_producto
       where sede_id = t.sede_destino_id and producto_id = l.producto_id
         and coalesce(numero_lote, '') = coalesce(v_lo.numero_lote, '') and coalesce(caducidad, date '1900-01-01') = coalesce(v_lo.caducidad, date '1900-01-01');
      if v_lote is null then
        v_lote := gen_random_uuid();
        insert into piefirme.lotes_producto (id, organizacion_id, sede_id, producto_id, numero_lote, caducidad, proveedor_id, estado)
        values (v_lote, t.organizacion_id, t.sede_destino_id, l.producto_id, v_lo.numero_lote, v_lo.caducidad, v_lo.proveedor_id, case when v_lo.estado = 'bloqueado' then 'bloqueado' else 'vigente' end);
      end if;
    end if;
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio, nota)
    values (t.organizacion_id, t.sede_destino_id, l.producto_id, v_lote, 'traspaso_entrada', p_cantidad, l.costo_unitario, 'traspaso', t.id, t.folio, 'llegó después: ' || btrim(p_nota));
  elsif p_resolucion = 'regresa_origen' then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio, nota)
    values (t.organizacion_id, t.sede_origen_id, l.producto_id, l.lote_id, 'traspaso_entrada', p_cantidad, l.costo_unitario, 'traspaso', t.id, t.folio, 'regresa al origen: ' || btrim(p_nota));
  end if;
  -- la reclamación de esa partida se da por atendida cuando ya no queda nada pendiente
  if p_cantidad = l.diferencia - v_res then
    update piefirme.mermas set estado = 'autorizada', autorizado_por = auth.uid(), autorizado_en = now()
     where traspaso_id = t.id and producto_id = l.producto_id and es_reclamacion and estado = 'pendiente';
  end if;
  select count(*) into v_abiertas from piefirme.traspaso_lineas tl
   where tl.traspaso_id = t.id and tl.diferencia > coalesce((select sum(r.cantidad) from piefirme.traspaso_resoluciones r where r.linea_id = tl.id), 0);
  if v_abiertas = 0 then update piefirme.traspasos set diferencias_cerradas_en = now() where id = t.id; end if;
end $$;
revoke all on function piefirme.traspaso_resolver_diferencia(uuid, text, numeric, text) from public, anon;
grant execute on function piefirme.traspaso_resolver_diferencia(uuid, text, numeric, text) to authenticated;

-- 6) Vistas: partida con lo ya resuelto y lo pendiente; traspaso con diferencias abiertas, vales firmados y quién lo envió (AL FINAL, sin mover columnas).
create or replace view piefirme.prp_traspaso_lineas with (security_invoker = true) as
SELECT l.id,
    l.organizacion_id,
    l.traspaso_id,
    l.producto_id,
    l.lote_id,
    l.cantidad_enviada,
    l.cantidad_recibida,
    l.diferencia,
    l.motivo_diferencia,
    CASE WHEN piefirme_app.ve_costos() THEN COALESCE(l.costo_unitario, pr.costo_promedio) END AS costo_unitario,
    CASE WHEN piefirme_app.ve_costos() THEN round((l.cantidad_enviada * COALESCE(l.costo_unitario, pr.costo_promedio)), 2) END AS valor,
    ( SELECT i.existencia FROM (piefirme.inventario_sede i JOIN piefirme.traspasos t ON ((t.id = l.traspaso_id)))
          WHERE ((i.sede_id = t.sede_origen_id) AND (i.producto_id = l.producto_id))) AS existencia_origen,
    ( SELECT i.existencia FROM (piefirme.inventario_sede i JOIN piefirme.traspasos t ON ((t.id = l.traspaso_id)))
          WHERE ((i.sede_id = t.sede_destino_id) AND (i.producto_id = l.producto_id))) AS existencia_destino,
    ( SELECT i.minimo FROM (piefirme.inventario_sede i JOIN piefirme.traspasos t ON ((t.id = l.traspaso_id)))
          WHERE ((i.sede_id = t.sede_destino_id) AND (i.producto_id = l.producto_id))) AS minimo_destino,
    COALESCE(( SELECT sum(r.cantidad) FROM piefirme.traspaso_resoluciones r WHERE r.linea_id = l.id), 0)::numeric(14,3) AS cantidad_resuelta,
    (l.diferencia - COALESCE(( SELECT sum(r.cantidad) FROM piefirme.traspaso_resoluciones r WHERE r.linea_id = l.id), 0))::numeric(14,3) AS pendiente_diferencia
   FROM (piefirme.traspaso_lineas l
     JOIN piefirme.productos pr ON ((pr.id = l.producto_id)));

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
    t.enviado_por
   FROM ((piefirme.traspasos t
     JOIN piefirme.sedes so ON ((so.id = t.sede_origen_id)))
     JOIN piefirme.sedes sd ON ((sd.id = t.sede_destino_id)));

notify pgrst, 'reload schema';
