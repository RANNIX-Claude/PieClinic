-- 392 · Rendimiento de RLS en personal (rotación de personal se cortaba por tiempo: 3 s propietarios, 11 s supervisor > límite de 8 s de la API).
-- Las MISMAS reglas, evaluadas una vez por consulta y no fila por fila:
--   · org_id(), es_admin(), es_supervisor(), empleado_id(), rol(), hoy(), auth.uid() van envueltas en (select …) → initplan.
--   · puede_sede(sede_id) → sede_id contra sedes_permitidas() (misma regla que puede_sede, calculada una vez: null = todas).
--   · es_responsable(sede_id) se evalúa solo si la persona es responsable de alguna sucursal.
-- Se reescriben las políticas SELECT de empleados, horarios_laborales, empleado_asignaciones y checadas (050, 051, 310, 391).
-- Medido en QA (diciembre, Pie Clinic Centenario): 3,059 → 153 ms propietario; 11,190 → 124 ms supervisor; mismas 108 filas.
set search_path = piefirme, piefirme_app, extensions;

create or replace function piefirme_app.sedes_permitidas() returns uuid[]
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
-- Misma regla que puede_sede(), calculada UNA vez por consulta: null = todas las sedes; '{}' = ninguna.
declare v_rol text; v_sedes uuid[]; v_cob uuid;
begin
  select p.rol::text, p.sedes into v_rol, v_sedes from piefirme.perfiles p where p.id = auth.uid() and p.activo;
  if not found then return '{}'::uuid[]; end if;
  v_cob := piefirme_app.sede_cobertura_hoy();
  if v_rol <> 'administrador' and v_cob is not null then return array[v_cob]; end if;
  if v_sedes is null then return '{}'::uuid[]; end if;
  if cardinality(v_sedes) = 0 then return null; end if;
  return v_sedes;
end $$;
revoke all on function piefirme_app.sedes_permitidas() from public, anon;
grant execute on function piefirme_app.sedes_permitidas() to authenticated;
drop policy "checadas_sel_responsable" on piefirme.checadas;
create policy "checadas_sel_responsable" on piefirme.checadas for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND ((select piefirme_app.es_responsable()) and piefirme_app.es_responsable(sede_id)) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))));
drop policy "checadas_sel_supervisor" on piefirme.checadas;
create policy "checadas_sel_supervisor" on piefirme.checadas for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (select piefirme_app.es_supervisor()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))));
drop policy "chk_sel" on piefirme.checadas;
create policy "chk_sel" on piefirme.checadas for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (((select piefirme_app.es_admin()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))) OR (empleado_id = (select piefirme_app.empleado_id())))));
drop policy "empleado_asignaciones_sel" on piefirme.empleado_asignaciones;
create policy "empleado_asignaciones_sel" on piefirme.empleado_asignaciones for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (((select piefirme_app.rol()))::text = ANY ('{administrador,podologo,operario,encargado}'::text[])) AND (((select piefirme_app.es_admin()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))) OR (empleado_id = (select piefirme_app.empleado_id())))));
drop policy "empleado_asignaciones_sel_responsable" on piefirme.empleado_asignaciones;
create policy "empleado_asignaciones_sel_responsable" on piefirme.empleado_asignaciones for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND ((select piefirme_app.es_responsable()) and piefirme_app.es_responsable(sede_id)) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))));
drop policy "empleado_asignaciones_sel_supervisor" on piefirme.empleado_asignaciones;
create policy "empleado_asignaciones_sel_supervisor" on piefirme.empleado_asignaciones for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (select piefirme_app.es_supervisor()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))));
drop policy "emp_sel" on piefirme.empleados;
create policy "emp_sel" on piefirme.empleados for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (((select piefirme_app.es_admin()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))) OR (perfil_id = (select auth.uid())))));
drop policy "emp_sel_supervisor" on piefirme.empleados;
create policy "emp_sel_supervisor" on piefirme.empleados for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (select piefirme_app.es_supervisor()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))));
drop policy "hor_sel" on piefirme.horarios_laborales;
create policy "hor_sel" on piefirme.horarios_laborales for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (((select piefirme_app.es_admin()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))) OR (empleado_id = (select piefirme_app.empleado_id())))));
drop policy "hor_sel_supervisor" on piefirme.horarios_laborales;
create policy "hor_sel_supervisor" on piefirme.horarios_laborales for select to authenticated using (((organizacion_id = (select piefirme_app.org_id())) AND (select piefirme_app.es_supervisor()) AND ((select piefirme_app.sedes_permitidas()) is null or sede_id = any ((select piefirme_app.sedes_permitidas())::uuid[]))));

notify pgrst, 'reload schema';
