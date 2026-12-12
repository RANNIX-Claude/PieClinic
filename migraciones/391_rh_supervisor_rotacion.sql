-- 391 · RH: el SUPERVISOR maneja la rotación y la asignación de personal a sucursales; el ALTA de empleados sigue siendo solo de los propietarios.
-- Decisión del dueño (2026-12-12): el administrador (propietario) contrata, asigna la sucursal de contrato y la rotación; el supervisor
-- también puede mover personal entre sus sucursales por día (coberturas) y consultar la rotación, pero NO da de alta ni edita empleados.
--   · empleados / horarios_laborales: el supervisor LEE el personal de sus sedes (para rotación y asignación).
--   · prp_empleados: RFC, CURP, NSS, banco, CLABE, sueldo y bono solo los ven los propietarios (y la propia persona).
--     Limitación conocida (igual que costos, 270): la tabla base sigue legible por la API para esas filas.
--   · empleado_asignaciones + asignar_personal_dia + trigger de cobertura: propietarios O supervisor (dentro de sus sedes).
--   · asignar_responsable_sucursal no cambia: el responsable de cada sucursal lo fijan solo los propietarios.
set search_path = piefirme, piefirme_app, extensions;

drop policy if exists emp_sel_supervisor on piefirme.empleados;
create policy emp_sel_supervisor on piefirme.empleados for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor() and piefirme_app.puede_sede(sede_id));

drop policy if exists hor_sel_supervisor on piefirme.horarios_laborales;
create policy hor_sel_supervisor on piefirme.horarios_laborales for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor() and piefirme_app.puede_sede(sede_id));

drop policy if exists empleado_asignaciones_ins_supervisor on piefirme.empleado_asignaciones;
create policy empleado_asignaciones_ins_supervisor on piefirme.empleado_asignaciones for insert to authenticated
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.es_supervisor() and origen = 'cobertura' and piefirme_app.puede_sede(sede_id));
drop policy if exists empleado_asignaciones_upd_supervisor on piefirme.empleado_asignaciones;
create policy empleado_asignaciones_upd_supervisor on piefirme.empleado_asignaciones for update to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor() and piefirme_app.puede_sede(sede_id))
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.es_supervisor() and origen = 'cobertura' and piefirme_app.puede_sede(sede_id));
drop policy if exists empleado_asignaciones_del_supervisor on piefirme.empleado_asignaciones;
create policy empleado_asignaciones_del_supervisor on piefirme.empleado_asignaciones for delete to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.es_supervisor() and origen = 'cobertura' and piefirme_app.puede_sede(sede_id));

CREATE OR REPLACE FUNCTION piefirme_app.cobertura_biud()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'piefirme', 'piefirme_app', 'extensions', 'pg_temp'
AS $function$
declare v_hoy date; v_estado text; v_otra text;
begin
  if tg_op = 'DELETE' then
    -- una cobertura solo la quitan los propietarios, y no después de que la persona ya firmó ese día en esa sucursal
    if old.origen = 'cobertura' and auth.uid() is not null then
      if not (piefirme_app.es_admin() or piefirme_app.es_supervisor()) then raise exception 'la cobertura la fijan los propietarios o el supervisor' using errcode = 'PF403'; end if;
      if exists (select 1 from piefirme.checadas c where c.empleado_id = old.empleado_id and c.fecha = old.fecha) then
        raise exception 'ya hay checadas de ese día: la cobertura no se puede quitar' using errcode = 'PF409';
      end if;
    end if;
    return old;
  end if;
  -- quien tiene cobertura no puede cambiarla ni «volver a elegir» sede por su cuenta
  if tg_op = 'UPDATE' and old.origen = 'cobertura' and auth.uid() is not null and not (piefirme_app.es_admin() or piefirme_app.es_supervisor()) then
    raise exception 'tu sucursal de hoy la fijaron los propietarios o el supervisor' using errcode = 'PF403';
  end if;
  if new.origen = 'cobertura' then
    v_hoy := piefirme_app.hoy_org(new.organizacion_id);
    if tg_op = 'INSERT' or new.fecha is distinct from old.fecha or new.sede_id is distinct from old.sede_id or new.empleado_id is distinct from old.empleado_id then
      if new.fecha < v_hoy then raise exception 'no se asigna personal a una fecha pasada' using errcode = 'PF409'; end if;
      select estado into v_estado from piefirme.empleados where id = new.empleado_id;
      if v_estado is distinct from 'activo' then raise exception 'solo se asigna personal activo' using errcode = 'PF409'; end if;
      if not exists (select 1 from piefirme.sedes s where s.id = new.sede_id and s.activa) then raise exception 'la sucursal no está activa' using errcode = 'PF409'; end if;
      -- no puede estar en dos sucursales el mismo día: si ya firmó en otra, no se le reasigna
      select s.nombre into v_otra from piefirme.checadas c join piefirme.sedes s on s.id = c.sede_id
       where c.empleado_id = new.empleado_id and c.fecha = new.fecha and c.sede_id <> new.sede_id limit 1;
      if v_otra is not null then raise exception 'ese día ya firmó en % : no puede estar en dos sucursales', v_otra using errcode = 'PF409'; end if;
    end if;
  end if;
  return new;
end $function$;

create or replace function piefirme.asignar_personal_dia(p_empleado uuid, p_sede uuid, p_fecha date, p_motivo text default null, p_cubre_a uuid default null)
returns piefirme.empleado_asignaciones
language plpgsql security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r piefirme.empleado_asignaciones;
begin
  if not (piefirme_app.es_admin() or piefirme_app.es_supervisor()) then raise exception 'solo los propietarios o el supervisor asignan personal' using errcode = 'PF403'; end if;
  if piefirme_app.es_supervisor() and not exists (select 1 from piefirme.empleados e where e.id = p_empleado and piefirme_app.puede_sede(e.sede_id)) then
    raise exception 'esa persona no pertenece a tus sucursales' using errcode = 'PF403';
  end if;
  insert into piefirme.empleado_asignaciones (organizacion_id, empleado_id, sede_id, fecha, origen, motivo, cubre_a, registrado_por)
  values (piefirme_app.org_id(), p_empleado, p_sede, p_fecha, 'cobertura', nullif(btrim(p_motivo), ''), p_cubre_a, auth.uid())
  on conflict (empleado_id, fecha) do update
    set sede_id = excluded.sede_id, origen = 'cobertura', motivo = excluded.motivo, cubre_a = excluded.cubre_a, registrado_por = auth.uid()
  returning * into r;
  return r;
end $$;
revoke all on function piefirme.asignar_personal_dia(uuid, uuid, date, text, uuid) from public, anon;
grant execute on function piefirme.asignar_personal_dia(uuid, uuid, date, text, uuid) to authenticated;

create or replace view piefirme.prp_empleados with (security_invoker = true) as
SELECT e.id,
    e.organizacion_id,
    e.sede_id,
    s.nombre AS sede_nombre,
    e.sedes,
    e.perfil_id,
    e.numero_empleado,
    TRIM(BOTH FROM concat_ws(' '::text, e.nombre, e.apellido_pat, e.apellido_mat)) AS nombre_completo,
    e.nombre,
    e.apellido_pat,
    e.apellido_mat,
    e.puesto,
    e.esquema_contratacion,
    e.estado,
    e.fecha_ingreso,
    e.fecha_baja,
    e.motivo_baja,
    CASE WHEN piefirme_app.es_admin() OR e.perfil_id = auth.uid() THEN e.rfc END AS rfc,
    CASE WHEN piefirme_app.es_admin() OR e.perfil_id = auth.uid() THEN e.curp END AS curp,
    CASE WHEN piefirme_app.es_admin() OR e.perfil_id = auth.uid() THEN e.nss END AS nss,
    e.fecha_nacimiento,
    e.email,
    e.telefono,
    e.telefono_fijo,
    e.domicilio,
    e.contacto_emergencia,
    e.estado_civil,
    e.escolaridad,
    e.nacionalidad,
    e.lugar_nacimiento,
    CASE WHEN piefirme_app.es_admin() OR e.perfil_id = auth.uid() THEN e.banco END AS banco,
    CASE WHEN piefirme_app.es_admin() OR e.perfil_id = auth.uid() THEN e.clabe END AS clabe,
    e.periodicidad_pago,
    CASE WHEN piefirme_app.es_admin() OR e.perfil_id = auth.uid() THEN e.salario_periodo END::numeric(14,2) AS salario_periodo,
    CASE WHEN piefirme_app.es_admin() OR e.perfil_id = auth.uid() THEN e.bono_periodo END::numeric(14,2) AS bono_periodo,
    e.tipo_jornada,
    e.supervisor,
    e.centro_trabajo,
    e.cedula,
    e.notas,
    (e.perfil_id IS NOT NULL) AS tiene_sesion,
        CASE
            WHEN (e.fecha_ingreso IS NULL) THEN NULL::integer
            ELSE (date_part('year'::text, age((CURRENT_DATE)::timestamp with time zone, (e.fecha_ingreso)::timestamp with time zone)))::integer
        END AS antiguedad_anios,
    e.created_at,
    e.updated_at,
    e.foto_path,
    e.cargo,
    ( SELECT sr.id
           FROM piefirme.sedes sr
          WHERE ((sr.responsable_id = e.perfil_id) AND (e.perfil_id IS NOT NULL))
         LIMIT 1) AS responsable_de_sede_id
   FROM (piefirme.empleados e
     JOIN piefirme.sedes s ON ((s.id = e.sede_id)));

notify pgrst, 'reload schema';
