-- 603 · KIT TRACE (4/4) · TABLERO DEL DUEÑO, CUATRO ALERTAS, COSTO REAL DEL SERVICIO Y VISTAS DE LECTURA.
--   · Alertas en el catálogo de Auditoría (ctl_alerta_catalogo → regla, destinatarios, techo diario y envíos SIMULADOS de la Etapa 6):
--       kit_usado_sin_cobro (cada hora) · kit_folio_repetido (al momento, desde kit_usar y kit_para_caja) · kit_cobro_sin_kit (cada día) · kit_diferencia_arqueo (cada semana).
--   · Parámetro con tope: kit_sin_cobro_min (minutos de un kit usado sin cobrar antes de avisar; 60 por omisión, decidido por defecto, revisable).
--   · kit_alertas_programadas (solo service_role, la llama la función programada de Netlify) y kit_alertas_evaluar_ahora (botón del dueño). HOY NO HAY PLANIFICADOR.
--   · kit_tablero: por sucursal y periodo, kits enviados, recibidos, usados, cobrados, usados sin cobro, sin localizar, en anaquel, cobros sin kit y pesos en riesgo.
--   · kit_costo_servicio: costo real por tipo de kit a partir de la receta congelada de cada lote, contra lo cobrado.
--   · Vistas prp_kit_* (security_invoker): ninguna trae el token ni costos.
-- Depende de: 240/245 (alertas), 241 (ctl_log_consulta, ctl_zona), 600–602.
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── parámetro y catálogo de alertas ─────────────────────────────
insert into piefirme.ctl_config_def (clave, descripcion, tipo, omision, minimo, tope, opciones, unidad, confirma_dueno, explicacion_tope, orden) values
 ('kit_sin_cobro_min', 'Kit Trace: minutos de un kit usado sin cobrar antes de avisar', 'num', '60', 15, 1440, null, 'min', false,
    'Más de 24 horas sin cobrar deja de ser un cobro en proceso: es un servicio que no pasó por caja, y esperar más solo retrasa la revisión.', 300)
on conflict (clave) do nothing;

insert into piefirme.ctl_alerta_catalogo (tipo, nombre, descripcion, canales, destinatarios, inmediata, severidad, fuente, emite, orden) values
 ('kit_usado_sin_cobro', 'Kit usado sin cobro', 'Un kit se escaneó en el cubículo y no ha entrado a un ticket cobrado después del tiempo configurado (Kit Trace). Indicador para investigar: no acusa a nadie.',
    array['push'], array['dueno', 'supervisor'], true, 'alta', 'especificacion', 'Kit Trace (kit_alertas_programadas, cada hora)', 300),
 ('kit_folio_repetido', 'Folio de kit repetido', 'Se intentó usar o cobrar un kit que ya se había usado o cobrado. La lectura queda rechazada y registrada con usuario y hora (Kit Trace).',
    array['push', 'whatsapp'], array['dueno'], true, 'critica', 'especificacion', 'Kit Trace (kit_usar y kit_para_caja, al momento)', 301),
 ('kit_cobro_sin_kit', 'Cobro de servicio sin kit', 'Se cobró un servicio que lleva kit sin escanear ninguno: puede ser un servicio cambiado por otro o un kit que no se registró (Kit Trace).',
    array['correo'], array['dueno', 'supervisor'], false, 'media', 'especificacion', 'Kit Trace (kit_alertas_programadas, cada día)', 302),
 ('kit_diferencia_arqueo', 'Diferencia en arqueo de kits', 'Un arqueo por folio de la supervisora encontró kits sin localizar, valuados a precio de servicio; ya hay un caso diferencia_kits (Kit Trace).',
    array['correo'], array['dueno'], false, 'alta', 'especificacion', 'Kit Trace (kit_alertas_programadas, cada semana)', 303)
on conflict (tipo) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, canales = excluded.canales, destinatarios = excluded.destinatarios,
  inmediata = excluded.inmediata, severidad = excluded.severidad, fuente = excluded.fuente, emite = excluded.emite, orden = excluded.orden;

-- ───────────────────────────── evaluación de alertas ─────────────────────────────
-- p_que: 'hora' (usado sin cobro) · 'dia' (cobro sin kit en las últimas 24 h) · 'semana' (diferencias de arqueo de los últimos 7 días) · 'todas'.
-- Cada hecho genera UNA alerta (ctl_alerta_nueva deduplica por referencia). Devuelve cuántas alertas nuevas salieron por tipo.
create or replace function piefirme_app.kit_evaluar(p_org uuid, p_ahora timestamptz, p_que text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r record; v_min numeric; v_tz text := piefirme_app.ctl_zona(p_org); n1 integer := 0; n2 integer := 0; n3 integer := 0; v_ahora timestamptz := coalesce(p_ahora, now());
begin
  if p_que in ('hora', 'todas') then
    for r in select k.id, k.folio, k.sede_id, k.usado_en, k.usado_por, s.nombre as servicio
               from piefirme.kit k join piefirme.kit_tipo t on t.id = k.kit_tipo_id join piefirme.servicios s on s.id = t.servicio_id
              where k.organizacion_id = p_org and k.estado = 'usado' and k.venta_linea_id is null and k.usado_en < v_ahora - interval '15 minutes' loop
      v_min := coalesce(piefirme_app.ctl_cfg_num(p_org, 'kit_sin_cobro_min', r.sede_id), 60);
      continue when r.usado_en > v_ahora - make_interval(mins => v_min::integer);
      continue when exists (select 1 from piefirme.ctl_alerta a where a.organizacion_id = p_org and a.tipo = 'kit_usado_sin_cobro' and a.referencia_id = r.id);
      perform piefirme_app.ctl_alerta_nueva(p_org, r.sede_id, 'kit_usado_sin_cobro',
                format('Kit %s (%s) usado el %s en %s por %s y sin cobrar después de %s minutos.', r.folio, r.servicio,
                       to_char(r.usado_en at time zone v_tz, 'DD/MM/YYYY HH24:MI'), piefirme_app.kit_nombre_sede(r.sede_id),
                       coalesce(piefirme_app.ctl_nombre_usuario(r.usado_por), 'alguien'), v_min::integer), 'kit', r.id);
      n1 := n1 + 1;
    end loop;
  end if;
  if p_que in ('dia', 'todas') then
    for r in select l.id, v.folio, v.sede_id, v.cobrada_en, l.descripcion
               from piefirme.venta_lineas l join piefirme.ventas v on v.id = l.venta_id
               join piefirme.kit_tipo t on t.organizacion_id = v.organizacion_id and t.servicio_id = l.servicio_id and t.activo
              where v.organizacion_id = p_org and l.tipo = 'servicio' and l.kit_id is null and l.plan_adquirido_id is null
                and v.estado in ('cobrada', 'por_facturar', 'facturada') and v.cobrada_en >= v_ahora - interval '1 day' and v.cobrada_en <= v_ahora loop
      continue when exists (select 1 from piefirme.ctl_alerta a where a.organizacion_id = p_org and a.tipo = 'kit_cobro_sin_kit' and a.referencia_id = r.id);
      perform piefirme_app.ctl_alerta_nueva(p_org, r.sede_id, 'kit_cobro_sin_kit',
                format('Cobro sin kit: el ticket %s de %s cobró «%s» el %s sin escanear el kit del servicio.', r.folio, piefirme_app.kit_nombre_sede(r.sede_id), r.descripcion,
                       to_char(r.cobrada_en at time zone v_tz, 'DD/MM/YYYY HH24:MI')), 'venta_linea', r.id);
      n2 := n2 + 1;
    end loop;
  end if;
  if p_que in ('semana', 'todas') then
    for r in select a.id, a.folio, a.sede_id, a.faltantes, a.valor_faltante, a.cerrado_en from piefirme.kit_arqueo a
              where a.organizacion_id = p_org and a.estado = 'cerrado' and a.faltantes > 0 and a.cerrado_en >= v_ahora - interval '7 days' and a.cerrado_en <= v_ahora loop
      continue when exists (select 1 from piefirme.ctl_alerta x where x.organizacion_id = p_org and x.tipo = 'kit_diferencia_arqueo' and x.referencia_id = r.id);
      perform piefirme_app.ctl_alerta_nueva(p_org, r.sede_id, 'kit_diferencia_arqueo',
                format('Arqueo %s en %s (%s): %s kit(s) sin localizar por %s a precio de servicio.', r.folio, piefirme_app.kit_nombre_sede(r.sede_id),
                       to_char(r.cerrado_en at time zone v_tz, 'DD/MM/YYYY'), r.faltantes, to_char(r.valor_faltante, 'FM$999,999,990.00')), 'kit_arqueo', r.id);
      n3 := n3 + 1;
    end loop;
  end if;
  return jsonb_build_object('kit_usado_sin_cobro', n1, 'kit_cobro_sin_kit', n2, 'kit_diferencia_arqueo', n3);
end $$;

-- Botón del dueño / supervisor.
create or replace function piefirme.kit_alertas_evaluar_ahora(p_que text default 'todas') returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('revisar');
begin
  if p_que not in ('hora', 'dia', 'semana', 'todas') then raise exception 'evaluación no válida' using errcode = 'PF400'; end if;
  return piefirme_app.kit_evaluar(v_org, now(), p_que);
end $$;

-- Planificador (función de Netlify con service_role). p_org null = todas las clínicas que usan Kit Trace.
create or replace function piefirme.kit_alertas_programadas(p_org uuid default null, p_ahora timestamptz default null, p_que text default 'hora') returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare o record; v_out jsonb := '{}'::jsonb;
begin
  if p_que not in ('hora', 'dia', 'semana', 'todas') then raise exception 'evaluación no válida' using errcode = 'PF400'; end if;
  for o in select distinct t.organizacion_id from piefirme.kit_tipo t where p_org is null or t.organizacion_id = p_org loop
    v_out := v_out || jsonb_build_object(o.organizacion_id::text, piefirme_app.kit_evaluar(o.organizacion_id, coalesce(p_ahora, now()), p_que));
  end loop;
  return v_out;
end $$;

-- ───────────────────────────── tablero semanal del dueño ─────────────────────────────
create or replace function piefirme.kit_tablero(p_desde date default null, p_hasta date default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('revisar'); v_tz text; v_hasta date; v_desde date; v_ini timestamptz; v_fin timestamptz; v_corte timestamptz;
        v_suc jsonb := '[]'::jsonb; s record; x jsonb; v_serie jsonb := '[]'::jsonb; i integer; v_alertas jsonb;
begin
  v_tz := piefirme_app.ctl_zona(v_org);
  v_hasta := coalesce(p_hasta, piefirme_app.hoy_org(v_org));
  v_desde := coalesce(p_desde, v_hasta - 6);
  if v_desde > v_hasta or v_hasta - v_desde > 400 then raise exception 'periodo no válido (máximo 400 días)' using errcode = 'PF400'; end if;
  v_ini := v_desde::timestamp at time zone v_tz; v_fin := (v_hasta + 1)::timestamp at time zone v_tz; v_corte := least(v_fin, now());
  perform piefirme_app.ctl_log_consulta(v_org, 'kit_tablero', jsonb_build_object('desde', v_desde, 'hasta', v_hasta));
  for s in select se.id, se.nombre from piefirme.sedes se where se.organizacion_id = v_org and se.activa and piefirme_app.puede_sede(se.id) order by se.nombre loop
    with k as (
      select kk.*, case when kk.estado = 'enviado' then r.sede_destino_id else kk.sede_id end as sede_resp, r.sede_destino_id, r.enviada_en,
             piefirme_app.kit_precio(kk.kit_tipo_id, s.id) as precio,
             coalesce(piefirme_app.ctl_cfg_num(v_org, 'kit_sin_cobro_min', s.id), 60) as min_cobro
        from piefirme.kit kk left join piefirme.kit_remision r on r.id = kk.remision_id
       where kk.organizacion_id = v_org and (kk.sede_id = s.id or r.sede_destino_id = s.id)
    ), m as (
      select count(*) filter (where sede_destino_id = s.id and enviada_en >= v_ini and enviada_en < v_fin) as enviados,
             count(*) filter (where sede_id = s.id and recibido_en >= v_ini and recibido_en < v_fin) as recibidos,
             count(*) filter (where sede_id = s.id and usado_en >= v_ini and usado_en < v_fin) as usados,
             count(*) filter (where sede_id = s.id and estado = 'cobrado' and cobrado_en >= v_ini and cobrado_en < v_fin) as cobrados,
             count(*) filter (where sede_id = s.id and estado = 'usado' and usado_en < v_corte - make_interval(mins => min_cobro::integer)) as sin_cobro,
             count(*) filter (where sede_resp = s.id and no_localizado_desde is not null and estado in ('enviado', 'recibido')) as sin_localizar,
             count(*) filter (where sede_id = s.id and estado = 'recibido' and no_localizado_desde is null) as en_anaquel,
             coalesce(sum(precio) filter (where sede_id = s.id and estado = 'usado' and usado_en < v_corte - make_interval(mins => min_cobro::integer)), 0) as pesos_sin_cobro,
             coalesce(sum(precio) filter (where sede_resp = s.id and no_localizado_desde is not null and estado in ('enviado', 'recibido')), 0) as pesos_sin_localizar
        from k
    )
    select to_jsonb(m) into x from m;
    x := x || jsonb_build_object('sede_id', s.id, 'sucursal', s.nombre,
      'cobros_sin_kit', (select count(*) from piefirme.venta_lineas l join piefirme.ventas v on v.id = l.venta_id
                           join piefirme.kit_tipo t on t.organizacion_id = v.organizacion_id and t.servicio_id = l.servicio_id and t.activo
                          where v.organizacion_id = v_org and v.sede_id = s.id and l.tipo = 'servicio' and l.kit_id is null and l.plan_adquirido_id is null
                            and v.estado in ('cobrada', 'por_facturar', 'facturada') and v.cobrada_en >= v_ini and v.cobrada_en < v_fin),
      'arqueos', (select count(*) from piefirme.kit_arqueo a where a.sede_id = s.id and a.estado = 'cerrado' and a.cerrado_en >= v_ini and a.cerrado_en < v_fin),
      'ultimo_arqueo', (select max(a.cerrado_en) from piefirme.kit_arqueo a where a.sede_id = s.id and a.estado = 'cerrado'));
    x := x || jsonb_build_object('pesos_en_riesgo', (x ->> 'pesos_sin_cobro')::numeric + (x ->> 'pesos_sin_localizar')::numeric);
    v_suc := v_suc || x;
  end loop;
  -- serie de 8 semanas (terminando en p_hasta) de toda la clínica: usados contra cobrados
  for i in reverse 7..0 loop
    v_serie := v_serie || jsonb_build_object('desde', v_hasta - (i * 7 + 6), 'hasta', v_hasta - i * 7,
      'usados', (select count(*) from piefirme.kit k where k.organizacion_id = v_org and piefirme_app.puede_sede(k.sede_id)
                   and k.usado_en >= (v_hasta - (i * 7 + 6))::timestamp at time zone v_tz and k.usado_en < (v_hasta - i * 7 + 1)::timestamp at time zone v_tz),
      'cobrados', (select count(*) from piefirme.kit k where k.organizacion_id = v_org and piefirme_app.puede_sede(k.sede_id) and k.estado = 'cobrado'
                   and k.cobrado_en >= (v_hasta - (i * 7 + 6))::timestamp at time zone v_tz and k.cobrado_en < (v_hasta - i * 7 + 1)::timestamp at time zone v_tz));
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'severidad', a.severidad, 'mensaje', a.mensaje, 'estado', a.estado, 'en', a.creado_en,
                                               'sucursal', piefirme_app.kit_nombre_sede(a.sucursal_id)) order by a.creado_en desc), '[]'::jsonb)
    into v_alertas
    from (select * from piefirme.ctl_alerta a where a.organizacion_id = v_org and a.tipo like 'kit\_%' and a.creado_en >= v_ini and a.creado_en < v_fin
             and (a.sucursal_id is null or piefirme_app.puede_sede(a.sucursal_id)) order by a.creado_en desc limit 30) a;
  return jsonb_build_object('desde', v_desde, 'hasta', v_hasta, 'sucursales', v_suc, 'serie', v_serie, 'alertas', v_alertas,
    'totales', (select jsonb_object_agg(key, total) from (select e.key, sum((e.value)::numeric) as total from jsonb_array_elements(v_suc) j, jsonb_each_text(j) e
                                                          where e.key not in ('sede_id', 'sucursal', 'ultimo_arqueo') group by e.key) t));
end $$;

-- ───────────────────────────── costo real del servicio ─────────────────────────────
create or replace function piefirme.kit_costo_servicio(p_desde date default null, p_hasta date default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.kit_exigir('revisar'); v_tz text; v_hasta date; v_desde date; v_ini timestamptz; v_fin timestamptz; v_tipos jsonb; v_lotes jsonb;
begin
  v_tz := piefirme_app.ctl_zona(v_org);
  v_hasta := coalesce(p_hasta, piefirme_app.hoy_org(v_org));
  v_desde := coalesce(p_desde, v_hasta - 29);
  if v_desde > v_hasta or v_hasta - v_desde > 400 then raise exception 'periodo no válido (máximo 400 días)' using errcode = 'PF400'; end if;
  v_ini := v_desde::timestamp at time zone v_tz; v_fin := (v_hasta + 1)::timestamp at time zone v_tz;
  perform piefirme_app.ctl_log_consulta(v_org, 'kit_costo_servicio', jsonb_build_object('desde', v_desde, 'hasta', v_hasta));
  select coalesce(jsonb_agg(x order by x ->> 'codigo'), '[]'::jsonb) into v_tipos from (
    select jsonb_build_object('kit_tipo_id', t.id, 'codigo', t.codigo, 'tipo', t.nombre, 'servicio', s.nombre,
      'precio_catalogo', piefirme_app.precio_item(v_org, 'servicio', t.servicio_id, null),
      'costo_receta_hoy', (select round(coalesce(sum(r.por_kit * r.costo_unitario), 0), 2) from piefirme_app.kit_receta(t.id) r),
      'kits_armados', (select coalesce(sum(l.cantidad), 0) from piefirme.kit_lote l where l.kit_tipo_id = t.id and l.creado_en >= v_ini and l.creado_en < v_fin),
      'kits_cobrados', count(k.id),
      'ingreso', coalesce(sum(vl.importe), 0),
      'costo', round(coalesce(sum(c.costo_kit), 0), 2),
      'costo_promedio', case when count(k.id) > 0 then round(sum(c.costo_kit) / count(k.id), 2) end,
      'margen', round(coalesce(sum(vl.importe), 0) - coalesce(sum(c.costo_kit), 0), 2),
      'margen_pct', case when coalesce(sum(vl.importe), 0) > 0 then round((sum(vl.importe) - coalesce(sum(c.costo_kit), 0)) / sum(vl.importe) * 100, 1) end,
      'usados_sin_cobro', (select count(*) from piefirme.kit u where u.kit_tipo_id = t.id and u.estado = 'usado' and u.usado_en >= v_ini and u.usado_en < v_fin and piefirme_app.puede_sede(u.sede_id)),
      'costo_usados_sin_cobro', (select round(coalesce(sum(cc.costo_kit), 0), 2) from piefirme.kit u join piefirme.kit_lote_costo cc on cc.lote_id = u.lote_id
                                  where u.kit_tipo_id = t.id and u.estado = 'usado' and u.usado_en >= v_ini and u.usado_en < v_fin and piefirme_app.puede_sede(u.sede_id))) as x
      from piefirme.kit_tipo t
      join piefirme.servicios s on s.id = t.servicio_id
      left join piefirme.kit k on k.kit_tipo_id = t.id and k.estado = 'cobrado' and k.cobrado_en >= v_ini and k.cobrado_en < v_fin and piefirme_app.puede_sede(k.sede_id)
      left join piefirme.kit_lote_costo c on c.lote_id = k.lote_id
      left join piefirme.venta_lineas vl on vl.id = k.venta_linea_id
     where t.organizacion_id = v_org
     group by t.id, t.codigo, t.nombre, s.nombre, t.servicio_id) q;
  select coalesce(jsonb_agg(jsonb_build_object('lote_id', l.id, 'folio', l.folio, 'fecha', l.creado_en, 'sucursal', piefirme_app.kit_nombre_sede(l.sede_id), 'cantidad', l.cantidad,
                                               'costo_kit', c.costo_kit, 'costo_total', c.costo_total, 'insumo_insuficiente', l.insumo_insuficiente,
                                               'receta', (select coalesce(jsonb_agg(d || jsonb_build_object('nombre', p.nombre)), '[]'::jsonb)
                                                            from jsonb_array_elements(c.detalle) d left join piefirme.productos p on p.id = (d ->> 'producto_id')::uuid))
                            order by l.creado_en desc), '[]'::jsonb)
    into v_lotes
    from piefirme.kit_lote l join piefirme.kit_lote_costo c on c.lote_id = l.id
   where l.organizacion_id = v_org and l.creado_en >= v_ini and l.creado_en < v_fin and piefirme_app.puede_sede(l.sede_id);
  return jsonb_build_object('desde', v_desde, 'hasta', v_hasta, 'tipos', v_tipos, 'lotes', v_lotes);
end $$;

-- ───────────────────────────── vistas de lectura (sin token ni costos; el RLS de las tablas filtra) ─────────────────────────────
create or replace view piefirme.prp_kit_tipos with (security_invoker = true) as
  select t.id, t.organizacion_id, t.codigo, t.nombre, t.servicio_id, s.nombre as servicio, s.codigo as servicio_codigo, t.precio_referencia, t.activo, t.nota,
         piefirme_app.precio_item(t.organizacion_id, 'servicio', t.servicio_id, null) as precio_catalogo, t.creado_en, t.actualizado_en
    from piefirme.kit_tipo t join piefirme.servicios s on s.id = t.servicio_id;

create or replace view piefirme.prp_kits with (security_invoker = true) as
  select k.id, k.organizacion_id, k.folio, k.estado, k.pieza, k.lote_id, l.folio as lote, k.kit_tipo_id, t.codigo as tipo_codigo, t.nombre as tipo, s.nombre as servicio,
         k.sede_id, se.nombre as sucursal, k.remision_id, r.folio as remision, r.sede_destino_id, sd.nombre as destino,
         k.enviado_en, k.recibido_en, k.usado_en, k.usado_por, nullif(btrim(concat_ws(' ', pu.nombre, pu.apellidos)), '') as usado_por_nombre,
         k.paciente_id, nullif(btrim(concat_ws(' ', pa.nombre, pa.apellido_paterno, pa.apellido_materno)), '') as paciente, k.cita_id,
         k.venta_id, v.folio as ticket, k.cobrado_en, k.no_localizado_desde, k.creado_en, k.actualizado_en
    from piefirme.kit k
    join piefirme.kit_lote l on l.id = k.lote_id
    join piefirme.kit_tipo t on t.id = k.kit_tipo_id
    join piefirme.servicios s on s.id = t.servicio_id
    join piefirme.sedes se on se.id = k.sede_id
    left join piefirme.kit_remision r on r.id = k.remision_id
    left join piefirme.sedes sd on sd.id = r.sede_destino_id
    left join piefirme.perfiles pu on pu.id = k.usado_por
    left join piefirme.pacientes pa on pa.id = k.paciente_id
    left join piefirme.ventas v on v.id = k.venta_id;

create or replace view piefirme.prp_kit_lotes with (security_invoker = true) as
  select l.id, l.organizacion_id, l.folio, l.kit_tipo_id, t.codigo as tipo_codigo, t.nombre as tipo, l.sede_id, se.nombre as sucursal, l.cantidad, l.receta,
         l.insumo_insuficiente, l.nota, l.creado_en, l.creado_por, nullif(btrim(concat_ws(' ', p.nombre, p.apellidos)), '') as armado_por,
         (select count(*) from piefirme.kit k where k.lote_id = l.id and k.estado = 'armado') as armados,
         (select count(*) from piefirme.kit k where k.lote_id = l.id and k.estado = 'enviado') as enviados,
         (select count(*) from piefirme.kit k where k.lote_id = l.id and k.estado = 'recibido') as recibidos,
         (select count(*) from piefirme.kit k where k.lote_id = l.id and k.estado = 'usado') as usados,
         (select count(*) from piefirme.kit k where k.lote_id = l.id and k.estado = 'cobrado') as cobrados
    from piefirme.kit_lote l join piefirme.kit_tipo t on t.id = l.kit_tipo_id join piefirme.sedes se on se.id = l.sede_id
    left join piefirme.perfiles p on p.id = l.creado_por;

create or replace view piefirme.prp_kit_remisiones with (security_invoker = true) as
  select r.id, r.organizacion_id, r.folio, r.estado, r.sede_origen_id, so.nombre as origen, r.sede_destino_id, sd.nombre as destino, r.kits_enviados, r.kits_recibidos,
         r.nota, r.enviada_en, r.entrego_nombre, r.recibida_en, r.recibio_nombre, r.recibio_firma_path, r.recibio_nota, r.caso_id, c.folio as caso,
         r.creado_en, nullif(btrim(concat_ws(' ', p.nombre, p.apellidos)), '') as creado_por_nombre
    from piefirme.kit_remision r join piefirme.sedes so on so.id = r.sede_origen_id join piefirme.sedes sd on sd.id = r.sede_destino_id
    left join piefirme.perfiles p on p.id = r.creado_por
    left join piefirme.ctl_caso c on c.id = r.caso_id;

create or replace view piefirme.prp_kit_lecturas with (security_invoker = true) as
  select l.id, l.organizacion_id, l.kit_id, l.folio, l.token_parcial, l.accion, l.resultado, l.motivo, coalesce(l.detalle ->> 'mensaje', l.motivo) as mensaje,
         l.estado_antes, l.estado_despues, l.sede_id, se.nombre as sucursal, l.usuario_id, nullif(btrim(concat_ws(' ', p.nombre, p.apellidos)), '') as usuario,
         l.referencia_tipo, l.referencia_id, l.hora_cliente, l.creado_en
    from piefirme.kit_lectura l left join piefirme.sedes se on se.id = l.sede_id left join piefirme.perfiles p on p.id = l.usuario_id;

create or replace view piefirme.prp_kit_arqueos with (security_invoker = true) as
  select a.id, a.organizacion_id, a.folio, a.sede_id, se.nombre as sucursal, a.estado, a.esperados, a.encontrados, a.faltantes, a.ajenos, a.usados_durante, a.valor_faltante,
         a.firma_path, a.nota, a.abierto_en, a.abierto_por, nullif(btrim(concat_ws(' ', pa.nombre, pa.apellidos)), '') as abierto_por_nombre,
         a.cerrado_en, nullif(btrim(concat_ws(' ', pc.nombre, pc.apellidos)), '') as cerrado_por_nombre, a.caso_id, c.folio as caso
    from piefirme.kit_arqueo a join piefirme.sedes se on se.id = a.sede_id
    left join piefirme.perfiles pa on pa.id = a.abierto_por left join piefirme.perfiles pc on pc.id = a.cerrado_por
    left join piefirme.ctl_caso c on c.id = a.caso_id;

do $$
declare v text;
begin
  foreach v in array array['prp_kit_tipos', 'prp_kits', 'prp_kit_lotes', 'prp_kit_remisiones', 'prp_kit_lecturas', 'prp_kit_arqueos'] loop
    execute format('revoke all on piefirme.%I from anon', v);
    execute format('grant select on piefirme.%I to authenticated', v);
  end loop;
end $$;

-- ───────────────────────────── privilegios de ejecución ─────────────────────────────
revoke all on function piefirme_app.kit_evaluar(uuid, timestamptz, text) from public, anon, authenticated;
revoke all on function piefirme.kit_alertas_evaluar_ahora(text) from public, anon;
grant execute on function piefirme.kit_alertas_evaluar_ahora(text) to authenticated;
revoke all on function piefirme.kit_alertas_programadas(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function piefirme.kit_alertas_programadas(uuid, timestamptz, text) to service_role;
revoke all on function piefirme.kit_tablero(date, date) from public, anon;
grant execute on function piefirme.kit_tablero(date, date) to authenticated;
revoke all on function piefirme.kit_costo_servicio(date, date) from public, anon;
grant execute on function piefirme.kit_costo_servicio(date, date) to authenticated;

notify pgrst, 'reload schema';
