-- 480 · Superadministrador: crear, editar y buscar registros desde el asistente operativo («cambia el teléfono del cliente X»,
-- «agrega el cliente Y», «ponle esta nota al ticket Z»). Solo el Superadministrador (perfil + fila en rannix_staff, es_rannix()).
-- Reglas de seguridad:
--   · lista blanca de entidades y de COLUMNAS editables/creables, dentro de la función: nada de SQL libre ni de columnas de dinero,
--     estado o llaves; los tickets (ventas inmutables) solo admiten la nota;
--   · se opera siempre dentro de la organización del Superadministrador (organizacion_id);
--   · cada operación deja renglón en sa_operaciones (frase, antes, después, quién) y en bitácora;
--   · los usuarios (auth) NO se tocan aquí: van por la función de servidor usuarios-admin (necesita service_role).
-- Para abrir el asistente a los administradores basta cambiar piefirme_app.sa_exigir() (y la capacidad asistente.operativo).

create table if not exists piefirme.sa_operaciones (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  usuario_id       uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  entidad          text not null,
  accion           text not null check (accion in ('crear', 'editar', 'usuario_crear', 'usuario_editar', 'usuario_eliminar')),
  registro_id      uuid,
  etiqueta         text,
  frase            text,
  antes            jsonb,
  despues          jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists sa_operaciones_org_idx on piefirme.sa_operaciones (organizacion_id, created_at desc);
alter table piefirme.sa_operaciones enable row level security;
drop policy if exists sa_operaciones_ver on piefirme.sa_operaciones;
create policy sa_operaciones_ver on piefirme.sa_operaciones for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and (select piefirme_app.es_rannix()));
revoke all on piefirme.sa_operaciones from anon;
grant select on piefirme.sa_operaciones to authenticated;

create or replace view piefirme.prp_sa_operaciones with (security_invoker = true) as
select o.id, o.organizacion_id, o.created_at, o.entidad, o.accion, o.registro_id, o.etiqueta, o.frase, o.antes, o.despues,
       o.usuario_id, trim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')) as usuario_nombre
  from piefirme.sa_operaciones o
  left join piefirme.perfiles pf on pf.id = o.usuario_id;
grant select on piefirme.prp_sa_operaciones to authenticated;

-- ───────────────────────────── guardia y catálogo (lista blanca) ─────────────────────────────
create or replace function piefirme_app.sa_exigir() returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if v_org is null or not piefirme_app.org_activa() then raise exception 'la clínica no está operativa' using errcode = '42501'; end if;
  if not piefirme_app.es_rannix() then raise exception 'solo el Superadministrador puede hacer esta operación' using errcode = '42501'; end if;
  return v_org;
end $$;
revoke all on function piefirme_app.sa_exigir() from public, anon;
grant execute on function piefirme_app.sa_exigir() to authenticated;

-- tabla, expresión de etiqueta, expresión de búsqueda, columnas editables y columnas que se pueden dar al crear
create or replace function piefirme_app.sa_catalogo(p_entidad text) returns jsonb
language sql immutable set search_path = piefirme, piefirme_app, pg_temp as $$
  select case p_entidad
    when 'producto' then jsonb_build_object('tabla', 'productos',
      'etiqueta', $q$nombre || coalesce(' (' || sku || ')', '')$q$,
      'busqueda', $q$coalesce(nombre,'') || ' ' || coalesce(sku,'') || ' ' || coalesce(codigo_barras,'') || ' ' || coalesce(clave_alterna,'')$q$,
      'editables', jsonb_build_array('nombre', 'categoria', 'marca', 'modelo', 'color', 'talla', 'presentacion', 'estado', 'codigo_barras', 'clave_alterna', 'descripcion_web'),
      'creables', jsonb_build_array())
    when 'paciente' then jsonb_build_object('tabla', 'pacientes',
      'etiqueta', $q$trim(nombre || ' ' || coalesce(apellido_paterno,'') || ' ' || coalesce(apellido_materno,'')) || coalesce(' · ' || numero_expediente, '')$q$,
      'busqueda', $q$coalesce(nombre,'') || ' ' || coalesce(apellido_paterno,'') || ' ' || coalesce(apellido_materno,'') || ' ' || coalesce(numero_expediente,'') || ' ' || coalesce(telefono_celular,'') || ' ' || coalesce(email,'')$q$,
      'editables', jsonb_build_array('nombre', 'apellido_paterno', 'apellido_materno', 'sexo', 'fecha_nacimiento', 'curp', 'ocupacion', 'telefono_celular', 'telefono_fijo', 'email',
        'calle', 'num_exterior', 'num_interior', 'colonia', 'municipio', 'codigo_postal', 'estado_domicilio', 'alergias_resumen', 'horario_preferido', 'como_nos_conocio'),
      'creables', jsonb_build_array('nombre', 'apellido_paterno', 'apellido_materno', 'sexo', 'fecha_nacimiento', 'telefono_celular', 'telefono_fijo', 'email', 'ocupacion', 'colonia', 'municipio', 'sede_registro_id'))
    when 'ticket' then jsonb_build_object('tabla', 'ventas',
      'etiqueta', $q$coalesce(folio, id::text) || ' · $' || total::text || ' · ' || estado$q$,
      'busqueda', $q$coalesce(folio,'') || ' ' || coalesce(nota,'')$q$,
      'editables', jsonb_build_array('nota'),
      'creables', jsonb_build_array())
    when 'proveedor' then jsonb_build_object('tabla', 'proveedores',
      'etiqueta', $q$clave || ' · ' || nombre$q$,
      'busqueda', $q$coalesce(clave,'') || ' ' || coalesce(nombre,'') || ' ' || coalesce(razon_social,'') || ' ' || coalesce(rfc,'')$q$,
      'editables', jsonb_build_array('nombre', 'razon_social', 'rfc', 'categoria', 'telefono', 'email', 'contacto', 'condiciones_pago', 'activo'),
      'creables', jsonb_build_array('clave', 'nombre', 'razon_social', 'rfc', 'categoria', 'telefono', 'email', 'contacto'))
    else null end
$$;
revoke all on function piefirme_app.sa_catalogo(text) from public, anon;
grant execute on function piefirme_app.sa_catalogo(text) to authenticated;

create or replace function piefirme_app.sa_sin_acentos(p text) returns text
language sql immutable as $$ select translate(lower(coalesce(p, '')), 'áéíóúüñ', 'aeiouun') $$;
revoke all on function piefirme_app.sa_sin_acentos(text) from public, anon;
grant execute on function piefirme_app.sa_sin_acentos(text) to authenticated;

-- ───────────────────────────── buscar ─────────────────────────────
-- Devuelve hasta p_limite registros { id, etiqueta, datos } cuyas palabras (todas) aparecen en la búsqueda de la entidad.
create or replace function piefirme.sa_registro_buscar(p_entidad text, p_texto text, p_limite integer default 12)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.sa_exigir(); c jsonb := piefirme_app.sa_catalogo(p_entidad); v_where text := 'true'; w text; v_res jsonb;
begin
  if c is null then raise exception 'entidad no reconocida: %', p_entidad using errcode = '22023'; end if;
  foreach w in array regexp_split_to_array(piefirme_app.sa_sin_acentos(btrim(coalesce(p_texto, ''))), '\s+') loop
    continue when w = '';
    v_where := v_where || format(' and piefirme_app.sa_sin_acentos(%s) like %L', c ->> 'busqueda', '%' || replace(replace(w, '%', ''), '_', '') || '%');
  end loop;
  execute format($f$select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select t.id, %s as etiqueta, (select jsonb_object_agg(e.kk, to_jsonb(t) -> e.kk) from jsonb_array_elements_text(%L::jsonb) as e(kk)) as datos
        from piefirme.%I t where t.organizacion_id = %L and %s order by 2 limit %s) x$f$,
    c ->> 'etiqueta', c -> 'editables', c ->> 'tabla', v_org, v_where, greatest(1, least(coalesce(p_limite, 12), 50)))
  into v_res;
  return v_res;
end $$;

-- ───────────────────────────── editar ─────────────────────────────
create or replace function piefirme.sa_registro_editar(p_entidad text, p_id uuid, p_cambios jsonb, p_frase text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.sa_exigir(); c jsonb := piefirme_app.sa_catalogo(p_entidad); k text; v text;
        v_set text := ''; v_norm jsonb := '{}'::jsonb; v_antes jsonb; v_despues jsonb; v_etq text; v_op uuid := gen_random_uuid(); v_tabla text;
begin
  if c is null then raise exception 'entidad no reconocida: %', p_entidad using errcode = '22023'; end if;
  v_tabla := c ->> 'tabla';
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' or p_cambios = '{}'::jsonb then raise exception 'no hay cambios' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if not (c -> 'editables') ? k then raise exception 'el asistente no puede cambiar «%» de %', k, p_entidad using errcode = '22023'; end if;
    v := nullif(btrim(p_cambios ->> k), '');
    v_norm := v_norm || jsonb_build_object(k, v);
    v_set := v_set || format('%I = (jsonb_populate_record(null::piefirme.%I, %L::jsonb)).%I, ', k, v_tabla, jsonb_build_object(k, v)::text, k);
  end loop;
  execute format('select %s from piefirme.%I t where t.id = $1 and t.organizacion_id = $2', c ->> 'etiqueta', v_tabla) using p_id, v_org into v_etq;
  if v_etq is null then raise exception 'registro no encontrado' using errcode = '22023'; end if;
  execute format('select jsonb_object_agg(e.kk, to_jsonb(t) -> e.kk) from piefirme.%I t, jsonb_array_elements_text(%L::jsonb) as e(kk) where t.id = $1', v_tabla, to_jsonb(array(select jsonb_object_keys(v_norm)))::text) using p_id into v_antes;
  if exists (select 1 from information_schema.columns where table_schema = 'piefirme' and table_name = v_tabla and column_name = 'updated_at') then v_set := v_set || 'updated_at = now(), '; end if;
  execute format('update piefirme.%I set %s where id = $1 and organizacion_id = $2', v_tabla, left(v_set, length(v_set) - 2)) using p_id, v_org;
  execute format('select jsonb_object_agg(e.kk, to_jsonb(t) -> e.kk) from piefirme.%I t, jsonb_array_elements_text(%L::jsonb) as e(kk) where t.id = $1', v_tabla, to_jsonb(array(select jsonb_object_keys(v_norm)))::text) using p_id into v_despues;
  insert into piefirme.sa_operaciones (id, organizacion_id, entidad, accion, registro_id, etiqueta, frase, antes, despues)
  values (v_op, v_org, p_entidad, 'editar', p_id, v_etq, left(p_frase, 500), v_antes, v_despues);
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', v_tabla, p_id::text, jsonb_build_object('origen', 'asistente_superadmin', 'operacion', v_op, 'antes', v_antes, 'despues', v_despues));
  return jsonb_build_object('operacion_id', v_op, 'entidad', p_entidad, 'etiqueta', v_etq, 'antes', v_antes, 'despues', v_despues);
end $$;

-- ───────────────────────────── crear ─────────────────────────────
create or replace function piefirme.sa_registro_crear(p_entidad text, p_valores jsonb, p_frase text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.sa_exigir(); c jsonb := piefirme_app.sa_catalogo(p_entidad); k text; v text; v_tabla text;
        v_vals jsonb := '{}'::jsonb; v_id uuid; v_etq text; v_op uuid := gen_random_uuid();
begin
  if c is null or jsonb_array_length(c -> 'creables') = 0 then raise exception 'el asistente no crea registros de tipo «%»', p_entidad using errcode = '22023'; end if;
  v_tabla := c ->> 'tabla';
  if p_valores is null or jsonb_typeof(p_valores) <> 'object' or p_valores = '{}'::jsonb then raise exception 'no hay datos para crear' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_valores) loop
    if not (c -> 'creables') ? k then raise exception 'no se puede dar «%» al crear %', k, p_entidad using errcode = '22023'; end if;
    v := nullif(btrim(p_valores ->> k), '');
    continue when v is null;
    v_vals := v_vals || jsonb_build_object(k, v);
  end loop;
  if p_entidad = 'paciente' then
    if v_vals ->> 'nombre' is null then raise exception 'falta el nombre del cliente' using errcode = '22023'; end if;
    -- sin apellido, nacimiento y celular se da de alta como «alta rápida» (P-003): el resto se exige antes de la 1.ª consulta
    v_vals := v_vals || jsonb_build_object('alta_rapida', not (v_vals ? 'apellido_paterno' and v_vals ? 'fecha_nacimiento' and v_vals ? 'telefono_celular'));
    if v_vals ->> 'sede_registro_id' is null then
      select s.id::text into v from piefirme.sedes s where s.organizacion_id = v_org and s.activa and piefirme_app.puede_sede(s.id) order by s.nombre limit 1;
      v_vals := v_vals || jsonb_build_object('sede_registro_id', v);
    end if;
  elsif p_entidad = 'proveedor' then
    if v_vals ->> 'nombre' is null then raise exception 'falta el nombre del proveedor' using errcode = '22023'; end if;
    if v_vals ->> 'clave' is null then v_vals := v_vals || jsonb_build_object('clave', upper(left(regexp_replace(v_vals ->> 'nombre', '[^A-Za-z0-9]', '', 'g'), 4)) || to_char(now(), 'MMDDHH24MISS')); end if;
  end if;
  execute format('insert into piefirme.%I (organizacion_id, %s) select %L::uuid, %s from jsonb_populate_record(null::piefirme.%I, %L::jsonb) returning id',
    v_tabla,
    (select string_agg(format('%I', e.kk), ', ') from jsonb_object_keys(v_vals) as e(kk)),
    v_org::text,
    (select string_agg(format('%I', e.kk), ', ') from jsonb_object_keys(v_vals) as e(kk)),
    v_tabla, v_vals::text) into v_id;
  execute format('select %s from piefirme.%I t where t.id = $1', c ->> 'etiqueta', v_tabla) using v_id into v_etq;
  insert into piefirme.sa_operaciones (id, organizacion_id, entidad, accion, registro_id, etiqueta, frase, antes, despues)
  values (v_op, v_org, p_entidad, 'crear', v_id, v_etq, left(p_frase, 500), null, v_vals);
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'crear', v_tabla, v_id::text, jsonb_build_object('origen', 'asistente_superadmin', 'operacion', v_op, 'datos', v_vals));
  return jsonb_build_object('operacion_id', v_op, 'entidad', p_entidad, 'id', v_id, 'etiqueta', v_etq, 'valores', v_vals);
end $$;

revoke all on function piefirme.sa_registro_buscar(text, text, integer) from public, anon;
revoke all on function piefirme.sa_registro_editar(text, uuid, jsonb, text) from public, anon;
revoke all on function piefirme.sa_registro_crear(text, jsonb, text) from public, anon;
grant execute on function piefirme.sa_registro_buscar(text, text, integer) to authenticated;
grant execute on function piefirme.sa_registro_editar(text, uuid, jsonb, text) to authenticated;
grant execute on function piefirme.sa_registro_crear(text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
