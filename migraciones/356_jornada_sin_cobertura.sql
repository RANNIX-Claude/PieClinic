-- 356 · «Mi jornada» no exige que exista la cobertura de personal (310): si la función no está en la base usa la sucursal de contrato.
-- Corrige 345 (ya aplicada en QA, no se edita). Cuando 310 esté, la cobertura del día manda como antes.
create or replace function piefirme.mi_jornada() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_emp piefirme.empleados%rowtype; v_tz text; v_hoy date; v_sede uuid; v_cob uuid;
  v_ent timestamptz; v_sal timestamptz; v_estado text;
begin
  select * into v_emp from piefirme.empleados where perfil_id = auth.uid() and organizacion_id = piefirme_app.org_id() limit 1;
  if not found then return jsonb_build_object('empleado', false); end if;
  select coalesce(zona_horaria, 'America/Mexico_City') into v_tz from piefirme.organizaciones where id = v_emp.organizacion_id;
  v_hoy := (now() at time zone v_tz)::date;
  if to_regprocedure('piefirme_app.sede_cobertura_hoy()') is not null then execute 'select piefirme_app.sede_cobertura_hoy()' into v_cob; end if;
  v_sede := coalesce(v_cob, v_emp.sede_id);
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
revoke all on function piefirme.mi_jornada() from public, anon;
grant execute on function piefirme.mi_jornada() to authenticated;
notify pgrst, 'reload schema';
