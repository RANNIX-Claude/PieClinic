-- 498 · Validación de asistencia por el propietario (administrador).
-- El propietario revisa, por sucursal y día, la asistencia que generó el reloj (migración 496) y decide:
--   validar   → la jornada del día queda validada.
--   rechazar  → la jornada queda rechazada (con motivo); la asistencia no cambia.
--   falta     → se registra la falta: asistencia «falta» (fuente manual) y una incidencia «inasistencia» en RH.
-- Las decisiones se guardan en piefirme.asistencia_validaciones (una por empleado y día) y cada cambio queda en bitácora
-- (trigger de auditoría). El propietario SÍ puede validar sus propias marcas: decisión por defecto, revisable.
-- Solo administrador (piefirme_app.es_admin()). Las checadas selladas no se tocan.

create table piefirme.asistencia_validaciones (
  id              uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id         uuid not null references piefirme.sedes(id),
  empleado_id     uuid not null references piefirme.empleados(id) on delete cascade,
  fecha           date not null,
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'validada', 'rechazada')),
  motivo          text,
  validado_por    uuid default auth.uid(),
  validado_en     timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (empleado_id, fecha)
);
create index on piefirme.asistencia_validaciones (organizacion_id, sede_id, fecha);
create trigger t_upd before update on piefirme.asistencia_validaciones for each row execute function piefirme_app.tocar_updated_at();
create trigger t_aud after insert or update or delete on piefirme.asistencia_validaciones for each row execute function piefirme_app.auditar();

alter table piefirme.asistencia_validaciones enable row level security;
create policy av_sel on piefirme.asistencia_validaciones for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin() and piefirme_app.org_activa());
-- Sin políticas de escritura: solo la función asistencia_validar escribe.
revoke all on piefirme.asistencia_validaciones from public, anon;
grant select on piefirme.asistencia_validaciones to authenticated;

-- Vista para la pantalla: la asistencia del día con su validación y las marcas que necesitan atención.
create or replace view piefirme.prp_asistencia_validacion with (security_invoker = true) as
select a.id, a.organizacion_id, a.sede_id, a.empleado_id, a.fecha, a.hora_entrada, a.hora_salida,
       a.minutos_trabajados, a.minutos_retardo, a.estado as estado_asistencia, a.fuente,
       coalesce(v.estado, 'pendiente') as estado_validacion, v.motivo as motivo_validacion, v.validado_en,
       (select count(*) from piefirme.checadas c where c.empleado_id = a.empleado_id and c.fecha = a.fecha) as marcas,
       (select count(*) from piefirme.checadas c where c.empleado_id = a.empleado_id and c.fecha = a.fecha and c.fuera_de_zona) as marcas_fuera_zona,
       (select count(*) from piefirme.checadas c where c.empleado_id = a.empleado_id and c.fecha = a.fecha and c.sin_ubicacion) as marcas_sin_ubicacion,
       (select count(*) from piefirme.checadas c where c.empleado_id = a.empleado_id and c.fecha = a.fecha and c.diferida) as marcas_diferidas,
       e.numero_empleado, trim(concat_ws(' ', e.nombre, e.apellido_pat, e.apellido_mat)) as nombre_completo, e.puesto
  from piefirme.asistencia a
  join piefirme.empleados e on e.id = a.empleado_id
  left join piefirme.asistencia_validaciones v on v.empleado_id = a.empleado_id and v.fecha = a.fecha;

-- Decisión del propietario sobre la asistencia de un empleado en un día.
create or replace function piefirme.asistencia_validar(p_empleado uuid, p_fecha date, p_accion text, p_motivo text default null)
returns piefirme.asistencia_validaciones
language plpgsql security definer set search_path = piefirme, piefirme_app, pg_temp as $$
declare v_emp piefirme.empleados%rowtype; v_val piefirme.asistencia_validaciones%rowtype; v_inc uuid;
begin
  if auth.uid() is null or not piefirme_app.es_admin() or not piefirme_app.org_activa() then
    raise exception 'Solo el administrador puede validar la asistencia' using errcode = '42501';
  end if;
  if p_accion not in ('validar', 'rechazar', 'falta') then
    raise exception 'Acción no válida' using errcode = '22023';
  end if;
  if p_accion in ('rechazar', 'falta') and nullif(trim(coalesce(p_motivo, '')), '') is null then
    raise exception 'Escribe el motivo' using errcode = '22023';
  end if;
  select * into v_emp from piefirme.empleados where id = p_empleado and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'Empleado no encontrado' using errcode = 'P0002'; end if;

  if p_accion = 'falta' then
    -- la asistencia del día pasa a falta (manual) y se registra la incidencia de inasistencia en RH, una sola vez
    insert into piefirme.asistencia (organizacion_id, sede_id, empleado_id, fecha, estado, fuente, notas)
      values (v_emp.organizacion_id, v_emp.sede_id, v_emp.id, p_fecha, 'falta', 'manual', p_motivo)
      on conflict (empleado_id, fecha) do update set estado = 'falta', fuente = 'manual', notas = excluded.notas,
        hora_entrada = null, hora_salida = null, minutos_trabajados = 0, minutos_retardo = 0;
    if not exists (select 1 from piefirme.incidencias_rh i join piefirme.tipos_incidencia_rh t on t.id = i.tipo_id
                    where i.empleado_id = v_emp.id and i.fecha = p_fecha and t.clave = 'inasistencia' and i.estado <> 'anulada') then
      select id into v_inc from piefirme.tipos_incidencia_rh where organizacion_id = v_emp.organizacion_id and clave = 'inasistencia';
      if v_inc is not null then
        insert into piefirme.incidencias_rh (organizacion_id, sede_id, empleado_id, tipo_id, fecha, motivo, estado)
          values (v_emp.organizacion_id, v_emp.sede_id, v_emp.id, v_inc, p_fecha, p_motivo, 'registrada');
      end if;
    end if;
  end if;

  insert into piefirme.asistencia_validaciones (organizacion_id, sede_id, empleado_id, fecha, estado, motivo, validado_por, validado_en)
    values (v_emp.organizacion_id, v_emp.sede_id, v_emp.id, p_fecha,
            case p_accion when 'validar' then 'validada' when 'rechazar' then 'rechazada' else 'validada' end,
            nullif(trim(coalesce(p_motivo, '')), ''), auth.uid(), now())
    on conflict (empleado_id, fecha) do update set estado = excluded.estado, motivo = excluded.motivo,
      validado_por = excluded.validado_por, validado_en = excluded.validado_en
    returning * into v_val;
  return v_val;
end $$;

revoke all on function piefirme.asistencia_validar(uuid, date, text, text) from public, anon;
grant execute on function piefirme.asistencia_validar(uuid, date, text, text) to authenticated;

notify pgrst, 'reload schema';
