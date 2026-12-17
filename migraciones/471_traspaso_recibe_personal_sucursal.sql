-- 471 · Quién recibe un traspaso = alguien del personal de la sucursal que recibe (decisión del dueño, 2026-12-17: «el campo es un combo»).
-- Muchas veces no está la encargada; quien firma debe ser personal asignado a esa sucursal, no un nombre libre.
-- Lista = empleados activos de la sucursal (sede de contrato, sedes adicionales o asignados HOY por RH) + usuarios activos con acceso a ella.
-- Los datos de RH no se exponen: la función devuelve solo nombre y puesto (rol), y solo a quien opera el traspaso.
-- Si la sucursal aún no tiene personal registrado, se admite el nombre escrito (para no bloquear la recepción).

alter table piefirme.traspasos add column if not exists recibio_empleado_id uuid references piefirme.empleados(id) on delete set null;
alter table piefirme.traspasos add column if not exists recibio_perfil_id   uuid references piefirme.perfiles(id) on delete set null;

create or replace function piefirme.traspaso_personal_destino(p_traspaso uuid)
returns table (tipo text, id uuid, nombre text, puesto text)
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype;
begin
  select * into t from piefirme.traspasos x where x.id = p_traspaso and x.organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if piefirme_app.rol()::text not in ('administrador', 'encargado', 'supervisor')
     or not (piefirme_app.puede_sede(t.sede_destino_id) or piefirme_app.puede_sede(t.sede_origen_id)) then
    raise exception 'sin permiso para ver el personal de esta sucursal' using errcode = '42501';
  end if;
  return query
  with emp as (
    select 'empleado'::text as tipo, e.id, btrim(concat_ws(' ', e.nombre, e.apellido_pat, e.apellido_mat)) as nombre, null::text as puesto, e.perfil_id
      from piefirme.empleados e
     where e.organizacion_id = t.organizacion_id and e.estado = 'activo'
       and (e.sede_id = t.sede_destino_id or t.sede_destino_id = any (coalesce(e.sedes, '{}'))
            or exists (select 1 from piefirme.empleado_asignaciones a where a.empleado_id = e.id and a.sede_id = t.sede_destino_id and a.fecha = current_date))
  ), per as (
    select 'perfil'::text, p.id, btrim(concat_ws(' ', p.nombre, p.apellidos)), p.rol::text, p.id
      from piefirme.perfiles p
     where p.organizacion_id = t.organizacion_id and p.activo and t.sede_destino_id = any (coalesce(p.sedes, '{}'))
       and not exists (select 1 from emp where emp.perfil_id = p.id)
  )
  select x.tipo, x.id, x.nombre, x.puesto from (select * from emp union all select * from per) x
   where coalesce(x.nombre, '') <> '' order by x.nombre;
end $$;
revoke all on function piefirme.traspaso_personal_destino(uuid) from public, anon;
grant execute on function piefirme.traspaso_personal_destino(uuid) to authenticated;

-- La recepción firmada pide a la persona de la lista (tipo + id); el nombre se toma de la lista, no de lo que escriba el equipo.
drop function if exists piefirme.traspaso_recibir_firmado(uuid, jsonb, text, text, text, text, text, text);
create or replace function piefirme.traspaso_recibir_firmado(
  p_traspaso uuid, p_lineas jsonb, p_recibio_nombre text, p_firma_path text, p_foto_path text,
  p_entrego_nombre text default null, p_entrego_firma_path text default null, p_nota text default null,
  p_recibio_tipo text default null, p_recibio_id uuid default null) returns text
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; x record; v_env numeric; v_estado text; v_pref text; v_lin jsonb := '[]'::jsonb; v_mot text;
        v_hay_lista boolean; v_nombre text;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso;
  if not found then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  select exists (select 1 from piefirme.traspaso_personal_destino(p_traspaso)) into v_hay_lista;
  if v_hay_lista then
    select l.nombre into v_nombre from piefirme.traspaso_personal_destino(p_traspaso) l where l.tipo = p_recibio_tipo and l.id = p_recibio_id;
    if v_nombre is null then raise exception 'elige de la lista a la persona de la sucursal que recibe' using errcode = '22023'; end if;
  else
    v_nombre := nullif(btrim(coalesce(p_recibio_nombre, '')), '');
    if v_nombre is null then raise exception 'escribe el nombre de quien recibe' using errcode = '22023'; end if;
  end if;
  if coalesce(btrim(p_firma_path), '') = '' then raise exception 'falta la firma de quien recibe' using errcode = '22023'; end if;
  if coalesce(btrim(p_foto_path), '') = '' then raise exception 'falta la foto de evidencia de la entrega' using errcode = '22023'; end if;
  v_pref := t.organizacion_id::text || '/traspasos/' || t.id::text || '/';
  if left(p_firma_path, length(v_pref)) <> v_pref or left(p_foto_path, length(v_pref)) <> v_pref
     or (p_entrego_firma_path is not null and left(p_entrego_firma_path, length(v_pref)) <> v_pref) then
    raise exception 'los archivos de evidencia no corresponden a este traspaso' using errcode = '22023';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then raise exception 'revisa cada partida' using errcode = '22023'; end if;

  for x in select * from jsonb_to_recordset(p_lineas) as r(linea_id uuid, cantidad_recibida numeric, condicion text, motivo text, evidencia_path text) loop
    select cantidad_enviada into v_env from piefirme.traspaso_lineas where id = x.linea_id and traspaso_id = t.id;
    if not found then raise exception 'partida ajena al traspaso' using errcode = '22023'; end if;
    if coalesce(x.condicion, '') not in ('completo', 'faltante', 'vacio', 'danado') then raise exception 'indica cómo llegó cada partida' using errcode = '22023'; end if;
    if x.condicion = 'completo' and x.cantidad_recibida <> v_env then raise exception 'una partida «completa» debe recibirse completa' using errcode = '22023'; end if;
    if x.condicion <> 'completo' and x.cantidad_recibida >= v_env then raise exception 'si llegó faltante, vacía o dañada, lo recibido en buen estado debe ser menor a lo enviado' using errcode = '22023'; end if;
    if x.condicion = 'vacio' and x.cantidad_recibida <> 0 then raise exception 'una partida vacía se recibe en cero' using errcode = '22023'; end if;
    if x.condicion in ('vacio', 'danado') and coalesce(btrim(x.evidencia_path), '') = '' then raise exception 'toma foto de la partida vacía o dañada' using errcode = '22023'; end if;
    if x.evidencia_path is not null and left(x.evidencia_path, length(v_pref)) <> v_pref then raise exception 'los archivos de evidencia no corresponden a este traspaso' using errcode = '22023'; end if;
    v_mot := case x.condicion when 'faltante' then 'Faltante' when 'vacio' then 'Caja vacía' when 'danado' then 'Dañado' else null end
             || case when coalesce(btrim(x.motivo), '') <> '' then ': ' || btrim(x.motivo) else '' end;
    v_lin := v_lin || jsonb_build_object('linea_id', x.linea_id, 'cantidad_recibida', x.cantidad_recibida, 'motivo', v_mot);
    update piefirme.traspaso_lineas set condicion = x.condicion, evidencia_path = nullif(btrim(coalesce(x.evidencia_path, '')), '') where id = x.linea_id and traspaso_id = t.id;
  end loop;

  v_estado := piefirme.traspaso_recibir(p_traspaso, v_lin);
  update piefirme.traspasos
     set recibio_nombre = v_nombre,
         recibio_empleado_id = case when v_hay_lista and p_recibio_tipo = 'empleado' then p_recibio_id end,
         recibio_perfil_id   = case when v_hay_lista and p_recibio_tipo = 'perfil' then p_recibio_id end,
         recibio_firma_path = p_firma_path, recibio_foto_path = p_foto_path,
         entrego_nombre = nullif(btrim(coalesce(p_entrego_nombre, '')), ''), entrego_firma_path = p_entrego_firma_path,
         recibio_nota = nullif(btrim(coalesce(p_nota, '')), '')
   where id = t.id;
  return v_estado;
end $$;
revoke all on function piefirme.traspaso_recibir_firmado(uuid, jsonb, text, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function piefirme.traspaso_recibir_firmado(uuid, jsonb, text, text, text, text, text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
