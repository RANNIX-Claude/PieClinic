-- 345 · Registro de jornada del personal (entrada y salida) desde la propia aplicación.
-- Para qué: el personal operativo (podólogo, recepción, encargado de sucursal, supervisor, inventarista) registra SU entrada y SU salida
-- con un botón; Administración (los dueños) no registra: consulta quién llegó, a qué hora, quién sigue en turno y las horas trabajadas.
-- Reutiliza piefirme.checadas (origen 'app'): el trigger de consolidación calcula retardo y horas, y el trigger de una sola sede por día
-- (310) sigue mandando. NO hay camino paralelo: lo que ven los dueños es lo mismo que importa el reloj.
-- Seguridad: solo escribe para el empleado ligado a su sesión (perfil_id = auth.uid()); la hora la pone el servidor, no el teléfono.

-- ── Estado de mi jornada de hoy ──
create or replace function piefirme.mi_jornada() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_emp piefirme.empleados%rowtype; v_tz text; v_hoy date; v_sede uuid;
  v_ent timestamptz; v_sal timestamptz; v_estado text;
begin
  select * into v_emp from piefirme.empleados where perfil_id = auth.uid() and organizacion_id = piefirme_app.org_id() limit 1;
  if not found then return jsonb_build_object('empleado', false); end if;
  select coalesce(zona_horaria, 'America/Mexico_City') into v_tz from piefirme.organizaciones where id = v_emp.organizacion_id;
  v_hoy := (now() at time zone v_tz)::date;
  v_sede := coalesce(piefirme_app.sede_cobertura_hoy(), v_emp.sede_id);
  select min(fecha_hora) filter (where operacion = 'entrada'), max(fecha_hora) filter (where operacion = 'salida')
    into v_ent, v_sal from piefirme.checadas where empleado_id = v_emp.id and fecha = v_hoy;
  v_estado := case when v_ent is null then 'sin_entrada'
                   when v_sal is null or v_sal < v_ent then 'en_turno' else 'cerrada' end;
  return jsonb_build_object(
    'empleado', true, 'nombre', trim(concat_ws(' ', v_emp.nombre, v_emp.apellido_pat)), 'numero_empleado', v_emp.numero_empleado,
    'sede_id', v_sede, 'sede', (select nombre from piefirme.sedes where id = v_sede),
    'fecha', v_hoy, 'estado', v_estado, 'entrada', v_ent, 'salida', case when v_sal >= v_ent then v_sal end,
    'marcajes', coalesce((select jsonb_agg(jsonb_build_object('operacion', c.operacion, 'fecha_hora', c.fecha_hora, 'origen', c.origen) order by c.fecha_hora)
                            from piefirme.checadas c where c.empleado_id = v_emp.id and c.fecha = v_hoy), '[]'::jsonb),
    'horario_entrada', (select h.entrada from piefirme.horarios_laborales h
                          where h.empleado_id = v_emp.id and h.activo and h.dia_semana = extract(isodow from v_hoy)::int
                            and h.vigente_desde <= v_hoy and (h.vigente_hasta is null or h.vigente_hasta >= v_hoy)
                          order by h.vigente_desde desc limit 1));
end $$;

-- ── Registrar mi entrada o mi salida ──
create or replace function piefirme.mi_jornada_registrar(p_operacion text, p_notas text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_emp piefirme.empleados%rowtype; v_est jsonb; v_sede uuid; v_ahora timestamptz := date_trunc('second', now());
begin
  if auth.uid() is null then raise exception 'sin sesión' using errcode = '42501'; end if;
  if p_operacion not in ('entrada', 'salida') then raise exception 'operación inválida' using errcode = 'PF400'; end if;
  if not piefirme_app.org_activa() then raise exception 'la clínica está suspendida: no se puede registrar' using errcode = '42501'; end if;
  select * into v_emp from piefirme.empleados where perfil_id = auth.uid() and organizacion_id = piefirme_app.org_id() and estado = 'activo' limit 1;
  if not found then raise exception 'tu usuario no está ligado a un empleado activo: pide a Administración que lo ligue en RH' using errcode = 'PF404'; end if;
  v_est := piefirme.mi_jornada();
  if p_operacion = 'entrada' and v_est->>'estado' = 'en_turno' then raise exception 'ya registraste tu entrada hoy' using errcode = 'PF409'; end if;
  if p_operacion = 'entrada' and v_est->>'estado' = 'cerrada' then raise exception 'ya cerraste tu jornada de hoy: si te equivocaste, pide a Administración que lo corrija' using errcode = 'PF409'; end if;
  if p_operacion = 'salida' and v_est->>'estado' <> 'en_turno' then raise exception 'primero registra tu entrada' using errcode = 'PF409'; end if;
  v_sede := (v_est->>'sede_id')::uuid;
  if v_sede is null then raise exception 'no tienes sucursal asignada: pide a Administración que la fije en RH' using errcode = 'PF404'; end if;
  insert into piefirme.checadas (organizacion_id, sede_id, empleado_id, operacion, fecha_hora, origen, notas)
  values (v_emp.organizacion_id, v_sede, v_emp.id, p_operacion, v_ahora, 'app', nullif(trim(coalesce(p_notas, '')), ''));
  perform piefirme.registrar_bitacora(p_operacion, 'checadas', v_emp.id::text, jsonb_build_object('origen', 'app'), v_sede);
  return piefirme.mi_jornada();
end $$;

revoke all on function piefirme.mi_jornada(), piefirme.mi_jornada_registrar(text, text) from public, anon;
grant execute on function piefirme.mi_jornada(), piefirme.mi_jornada_registrar(text, text) to authenticated;

-- ── Tablero de los dueños: la jornada de hoy por empleado (todos los activos, con o sin marcaje) ──
create or replace view piefirme.prp_jornada_hoy with (security_invoker = true) as
select e.id as empleado_id, e.organizacion_id, e.numero_empleado,
       trim(concat_ws(' ', e.nombre, e.apellido_pat, e.apellido_mat)) as nombre_completo, e.puesto,
       coalesce(a.sede_id, e.sede_id) as sede_id, s.nombre as sede_nombre,
       a.hora_entrada, a.hora_salida, a.minutos_retardo, a.minutos_trabajados,
       case when a.id is null then 'sin_entrada'
            when a.hora_salida is null or a.hora_salida < a.hora_entrada then 'en_turno'
            else 'cerrada' end as situacion,
       coalesce(a.estado, 'sin_entrada') as estado
  from piefirme.empleados e
  left join piefirme.asistencia a on a.empleado_id = e.id
       and a.fecha = (now() at time zone coalesce((select o.zona_horaria from piefirme.organizaciones o where o.id = e.organizacion_id), 'America/Mexico_City'))::date
  left join piefirme.sedes s on s.id = coalesce(a.sede_id, e.sede_id)
 where e.estado = 'activo';
revoke all on piefirme.prp_jornada_hoy from anon;
grant select on piefirme.prp_jornada_hoy to authenticated;

notify pgrst, 'reload schema';
