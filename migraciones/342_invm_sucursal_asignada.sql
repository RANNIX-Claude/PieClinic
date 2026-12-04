-- 338 · Inventario móvil · SUCURSAL ASIGNADA POR USUARIO para el inventario inicial. ADITIVA. Depende de 337.
-- Antes la sucursal salía de perfiles.sedes: una cuenta con acceso a todas las sucursales (sedes vacío, p. ej. recepción) no podía contar ("sin sucursal").
-- Ahora Administración asigna la sucursal al HABILITAR al usuario (perfiles.inv_sede_id) y sin esa asignación nadie cuenta ni reporta ventas:
--   · liga de sucursal → el perfil nace con inv_sede_id = la sucursal de la liga (sigue inactivo hasta que Administración lo aprueba).
--   · aprobar exige sucursal (la de la liga o la que elija Administración; puede cambiarla al aprobar).
--   · invm_asignar_sede: habilita a un usuario YA existente (recepción, supervisor, administrador) para contar en una sucursal, o le quita la asignación.
--   · invm_ctx usa SOLO inv_sede_id: lo que captura queda siempre en la sucursal asignada.
set search_path = piefirme, piefirme_app, extensions;

alter table piefirme.perfiles add column if not exists inv_sede_id uuid references piefirme.sedes(id) on delete set null;
update piefirme.perfiles set inv_sede_id = sedes[1] where rol::text = 'inventarista' and inv_sede_id is null and cardinality(sedes) >= 1;

-- Contexto: la sucursal es la ASIGNADA para el inventario inicial.
create or replace function piefirme_app.invm_ctx(p_crear_zona boolean default true) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles; v_sede uuid; v_conteo uuid; v_zona uuid; v_nom text;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('inventarista', 'administrador', 'supervisor', 'recepcion') then raise exception 'tu cuenta no puede capturar inventario' using errcode = '42501'; end if;
  v_sede := p.inv_sede_id;
  if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  select id into v_conteo from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado in ('borrador', 'capturado') order by created_at limit 1;
  if v_conteo is null then raise exception 'Administración todavía no abre el conteo de tu sucursal' using errcode = 'PF409'; end if;
  v_nom := 'Móvil · ' || p.nombre;
  select id into v_zona from piefirme.conteo_zonas where conteo_id = v_conteo and lower(btrim(nombre)) = lower(btrim(v_nom));
  if v_zona is null and p_crear_zona then
    insert into piefirme.conteo_zonas (organizacion_id, sede_id, conteo_id, nombre) values (p.organizacion_id, v_sede, v_conteo, v_nom) returning id into v_zona;
  end if;
  return jsonb_build_object('org', p.organizacion_id, 'sede', v_sede, 'conteo', v_conteo, 'zona', v_zona, 'persona', p.nombre,
    'ciego', coalesce((select (parametros->>'invm_ciego')::boolean from piefirme.organizaciones where id = p.organizacion_id), false));
end $$;

-- El alta por liga fija la sucursal asignada.
create or replace function piefirme.invm_liga_consumir(p_token text, p_user_id uuid, p_nombre text, p_telefono text, p_email text)
returns uuid language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare l piefirme.inv_ligas; v_id uuid;
begin
  select * into l from piefirme.inv_ligas where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') for update;
  if not found or l.estado <> 'activa' or l.expira_en < now() then raise exception 'La liga no es válida o venció. Pide otra a Administración.'; end if;
  if p_nombre is null or length(btrim(p_nombre)) < 2 then raise exception 'Escribe tu nombre'; end if;
  if exists (select 1 from piefirme.perfiles where id = p_user_id) then raise exception 'El usuario ya tiene perfil'; end if;
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, email, telefono, sedes, inv_sede_id, activo)
  values (p_user_id, l.organizacion_id, 'inventarista', btrim(p_nombre), lower(btrim(p_email)), nullif(btrim(coalesce(p_telefono, '')), ''), array[l.sede_id], l.sede_id, false)
  returning id into v_id;
  update piefirme.inv_ligas set usos = usos + 1 where id = l.id;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (l.organizacion_id, p_user_id, 'insertar', 'perfiles', v_id::text, jsonb_build_object('via', 'liga_sucursal', 'rol', 'inventarista', 'sede', l.sede_id, 'pendiente_aprobacion', true));
  return v_id;
end $$;

-- Solicitudes de inventaristas (con su sucursal asignada).
create or replace function piefirme.invm_pendientes() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'telefono', p.telefono, 'email', p.email,
           'sede_id', p.inv_sede_id, 'sede', s.nombre, 'activo', p.activo, 'creado', p.created_at) order by p.activo, p.created_at desc)
    from piefirme.perfiles p left join piefirme.sedes s on s.id = p.inv_sede_id
   where p.organizacion_id = piefirme_app.org_id() and p.rol::text = 'inventarista'), '[]'::jsonb);
end $$;

-- Aprobar exige sucursal (la ya asignada o la que se elija aquí). Rechazar/desactivar no la pide.
drop function if exists piefirme.invm_usuario_resolver(uuid, boolean);
create or replace function piefirme.invm_usuario_resolver(p_perfil uuid, p_aprobar boolean, p_sede uuid default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_sede uuid;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración' using errcode = '42501'; end if;
  select coalesce(p_sede, inv_sede_id) into v_sede from piefirme.perfiles where id = p_perfil and organizacion_id = v_org and rol::text = 'inventarista';
  if not found then raise exception 'solicitud inexistente' using errcode = 'PF404'; end if;
  if coalesce(p_aprobar, false) then
    if v_sede is null then raise exception 'elige la sucursal del inventario inicial antes de aprobar' using errcode = '22023'; end if;
    if not exists (select 1 from piefirme.sedes where id = v_sede and organizacion_id = v_org) then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
    update piefirme.perfiles set activo = true, inv_sede_id = v_sede, sedes = array[v_sede] where id = p_perfil;
  else
    update piefirme.perfiles set activo = false where id = p_perfil;
  end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'perfiles', p_perfil::text, jsonb_build_object('inventarista', case when p_aprobar then 'aprobado' else 'desactivado' end, 'sede', v_sede));
end $$;

-- Habilita a un usuario YA existente para contar (o le quita la asignación con p_sede = null). No cambia su rol ni sus accesos normales.
create or replace function piefirme.invm_asignar_sede(p_perfil uuid, p_sede uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.perfiles where id = p_perfil and organizacion_id = v_org and rol::text in ('inventarista', 'administrador', 'supervisor', 'recepcion')) then
    raise exception 'ese usuario no puede capturar inventario (rol)' using errcode = 'PF404';
  end if;
  if p_sede is not null and not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
  update piefirme.perfiles set inv_sede_id = p_sede where id = p_perfil;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'perfiles', p_perfil::text, jsonb_build_object('inv_sede_id', p_sede));
end $$;

-- Usuarios que pueden ser habilitados (no inventaristas) con la sucursal que tienen asignada.
create or replace function piefirme.invm_personal() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', trim(p.nombre || ' ' || coalesce(p.apellidos, '')), 'rol', p.rol::text, 'email', p.email,
           'sede_id', p.inv_sede_id, 'sede', s.nombre) order by p.nombre)
    from piefirme.perfiles p left join piefirme.sedes s on s.id = p.inv_sede_id
   where p.organizacion_id = piefirme_app.org_id() and p.activo and p.rol::text in ('administrador', 'supervisor', 'recepcion')), '[]'::jsonb);
end $$;

-- Avance: las personas se cuentan por la sucursal ASIGNADA.
create or replace function piefirme.invm_avance() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'sede_id', s.id, 'sede', s.nombre,
      'conteo_id', c.id, 'estado', c.estado,
      'catalogo', (select count(*) from piefirme.productos p where p.organizacion_id = v_org and p.estado <> 'provisional'),
      'contados', (select count(distinct k.producto_id) from piefirme.conteo_capturas k where k.conteo_id = c.id),
      'con_foto', (select count(distinct k.producto_id) from piefirme.conteo_capturas k where k.conteo_id = c.id and k.foto_path is not null),
      'nuevos', (select count(*) from piefirme.productos p where p.provisional_conteo_id = c.id),
      'precios_pendientes', (select count(*) from piefirme.inv_precios_observados o where o.conteo_id = c.id and o.estado = 'pendiente'),
      'personas_activas', (select count(*) from piefirme.perfiles pf where pf.organizacion_id = v_org and pf.activo and pf.inv_sede_id = s.id),
      'personas_pendientes', (select count(*) from piefirme.perfiles pf where pf.organizacion_id = v_org and pf.rol::text = 'inventarista' and not pf.activo and pf.inv_sede_id = s.id),
      'ultima_captura', (select max(k.actualizado_en) from piefirme.conteo_capturas k where k.conteo_id = c.id)
    ) order by s.nombre)
    from piefirme.sedes s left join lateral (select * from piefirme.conteos_fisicos x where x.sede_id = s.id and x.tipo = 'inicial' order by (x.estado in ('borrador','capturado')) desc, x.created_at desc limit 1) c on true
   where s.organizacion_id = v_org), '[]'::jsonb);
end $$;

revoke all on function piefirme.invm_liga_consumir(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function piefirme.invm_liga_consumir(text, uuid, text, text, text) to service_role;
revoke all on function piefirme.invm_usuario_resolver(uuid, boolean, uuid), piefirme.invm_asignar_sede(uuid, uuid), piefirme.invm_personal() from public, anon;
grant execute on function piefirme.invm_usuario_resolver(uuid, boolean, uuid), piefirme.invm_asignar_sede(uuid, uuid), piefirme.invm_personal() to authenticated;

notify pgrst, 'reload schema';
