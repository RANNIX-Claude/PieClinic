-- 337 · Inventario móvil por sucursal (docs/INVENTARIO_MOVIL_SUCURSALES.md). ADITIVA. Depende de 001, 056, 078, 160, 336.
--   · inv_ligas            una liga de invitación por sucursal (token con vigencia, revocable). El alta la hace la función servidor invm-registro.
--   · inventarista         rol sin políticas RLS sobre tablas: TODO su acceso son las funciones invm_* de abajo (sin costos, solo su sucursal).
--   · alta con aprobación  el perfil nace inactivo (activo = false) y Administración lo aprueba; mientras tanto no ve ni escribe nada.
--   · captura móvil        invm_guardar / invm_producto_nuevo reutilizan conteo_capturas (una zona «Móvil · nombre» por persona) con foto y modo a ciegas.
--   · precio observado     el empleado propone; Administración aprueba (usa conteo_precio_fijar, que deja el histórico de precios).
--   · invm_arrancar        abre el conteo inicial de TODAS las sucursales SIN corte (las ventas siguen). El inventario real entra al aprobar el conteo
--                          con el flujo que ya existe (conteo_inicial_aprobar).
--   · reporte de venta     foto de la nota a mano + ticket ligados al folio; si no cuadra queda «por revisar» (no descuenta existencia: eso lo hace Caja).
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── bucket de fotos ─────────────────────────────
insert into storage.buckets (id, name, public) values ('pf-inventario-movil', 'pf-inventario-movil', false) on conflict (id) do update set public = false;
drop policy if exists pf_stg_invm_sel on storage.objects;
drop policy if exists pf_stg_invm_ins on storage.objects;
create policy pf_stg_invm_sel on storage.objects for select to authenticated
  using (bucket_id = 'pf-inventario-movil' and (storage.foldername(name))[1] = piefirme_app.org_id()::text and piefirme_app.rol()::text in ('administrador', 'supervisor', 'recepcion', 'inventarista'));
create policy pf_stg_invm_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'pf-inventario-movil' and (storage.foldername(name))[1] = piefirme_app.org_id()::text and piefirme_app.org_activa() and piefirme_app.rol()::text in ('administrador', 'supervisor', 'recepcion', 'inventarista'));

-- ───────────────────────────── ligas por sucursal ─────────────────────────────
create table if not exists piefirme.inv_ligas (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id          uuid not null references piefirme.sedes(id) on delete cascade,
  token_hash       text not null unique,
  etiqueta         text,
  estado           text not null default 'activa' check (estado in ('activa', 'revocada')),
  expira_en        timestamptz not null default (now() + interval '7 days'),
  usos             int not null default 0,
  creado_por       uuid default auth.uid(),
  created_at       timestamptz not null default now()
);
create index if not exists inv_ligas_org_idx on piefirme.inv_ligas (organizacion_id, sede_id);
alter table piefirme.inv_ligas enable row level security;
drop policy if exists inv_ligas_sel on piefirme.inv_ligas;
create policy inv_ligas_sel on piefirme.inv_ligas for select to authenticated using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin());
-- escrituras solo por funciones

create or replace function piefirme.invm_liga_crear(p_sede uuid, p_dias int default 7) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id uuid; v_nom text;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración de una clínica activa' using errcode = '42501'; end if;
  select nombre into v_nom from piefirme.sedes where id = p_sede and organizacion_id = v_org;
  if not found then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
  update piefirme.inv_ligas set estado = 'revocada' where sede_id = p_sede and estado = 'activa';   -- una sola liga viva por sucursal
  insert into piefirme.inv_ligas (organizacion_id, sede_id, token_hash, etiqueta, expira_en)
  values (v_org, p_sede, encode(sha256(convert_to(v_tok, 'UTF8')), 'hex'), v_nom, now() + make_interval(days => greatest(1, least(coalesce(p_dias, 7), 30))))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_tok, 'sede', v_nom, 'expira_en', (select expira_en from piefirme.inv_ligas where id = v_id));
end $$;

create or replace function piefirme.invm_liga_revocar(p_liga uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración' using errcode = '42501'; end if;
  update piefirme.inv_ligas set estado = 'revocada' where id = p_liga and organizacion_id = piefirme_app.org_id();
end $$;

-- Datos públicos mínimos de la liga (nombre de la sucursal) para la pantalla de registro. Solo función servidor (service_role).
create or replace function piefirme.invm_liga_ver(p_token text) returns jsonb
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select jsonb_build_object('sede', s.nombre) from piefirme.inv_ligas l join piefirme.sedes s on s.id = l.sede_id
   where l.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and l.estado = 'activa' and l.expira_en > now()
$$;

-- ALTA (solo función servidor con service_role): crea el perfil INACTIVO con rol inventarista y la sede de la liga.
create or replace function piefirme.invm_liga_consumir(p_token text, p_user_id uuid, p_nombre text, p_telefono text, p_email text)
returns uuid language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare l piefirme.inv_ligas; v_id uuid;
begin
  select * into l from piefirme.inv_ligas where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') for update;
  if not found or l.estado <> 'activa' or l.expira_en < now() then raise exception 'La liga no es válida o venció. Pide otra a Administración.'; end if;
  if p_nombre is null or length(btrim(p_nombre)) < 2 then raise exception 'Escribe tu nombre'; end if;
  if exists (select 1 from piefirme.perfiles where id = p_user_id) then raise exception 'El usuario ya tiene perfil'; end if;
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, email, telefono, sedes, activo)
  values (p_user_id, l.organizacion_id, 'inventarista', btrim(p_nombre), lower(btrim(p_email)), nullif(btrim(coalesce(p_telefono, '')), ''), array[l.sede_id], false)
  returning id into v_id;
  update piefirme.inv_ligas set usos = usos + 1 where id = l.id;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (l.organizacion_id, p_user_id, 'insertar', 'perfiles', v_id::text, jsonb_build_object('via', 'liga_sucursal', 'rol', 'inventarista', 'sede', l.sede_id, 'pendiente_aprobacion', true));
  return v_id;
end $$;

-- Solicitudes y aprobación (solo Administración).
create or replace function piefirme.invm_pendientes() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'telefono', p.telefono, 'email', p.email,
           'sede_id', p.sedes[1], 'sede', s.nombre, 'activo', p.activo, 'creado', p.created_at) order by p.activo, p.created_at desc)
    from piefirme.perfiles p left join piefirme.sedes s on s.id = p.sedes[1]
   where p.organizacion_id = piefirme_app.org_id() and p.rol::text = 'inventarista'), '[]'::jsonb);
end $$;

create or replace function piefirme.invm_usuario_resolver(p_perfil uuid, p_aprobar boolean) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.perfiles where id = p_perfil and organizacion_id = piefirme_app.org_id() and rol::text = 'inventarista') then raise exception 'solicitud inexistente' using errcode = 'PF404'; end if;
  update piefirme.perfiles set activo = coalesce(p_aprobar, false) where id = p_perfil;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (piefirme_app.org_id(), auth.uid(), 'actualizar', 'perfiles', p_perfil::text, jsonb_build_object('inventarista', case when p_aprobar then 'aprobado' else 'desactivado' end));
end $$;

-- ───────────────────────────── conteo: abrir en las sucursales, sin corte ─────────────────────────────
create or replace function piefirme.invm_arrancar(p_ciego boolean default false) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); s record; v_n int := 0; v_ya int := 0;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración de una clínica activa' using errcode = '42501'; end if;
  update piefirme.organizaciones set parametros = coalesce(parametros, '{}'::jsonb) || jsonb_build_object('invm_ciego', coalesce(p_ciego, false)) where id = v_org;
  for s in select id from piefirme.sedes where organizacion_id = v_org loop
    if exists (select 1 from piefirme.conteos_fisicos where sede_id = s.id and tipo = 'inicial' and estado in ('borrador', 'capturado')) then v_ya := v_ya + 1; continue; end if;
    if exists (select 1 from piefirme.conteos_fisicos where sede_id = s.id and tipo = 'inicial' and estado = 'autorizado') then continue; end if;
    insert into piefirme.conteos_fisicos (organizacion_id, sede_id, tipo, estado, nota) values (v_org, s.id, 'inicial', 'borrador', 'Conteo inicial móvil (sin corte de ventas)');
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('abiertos', v_n, 'ya_abiertos', v_ya, 'ciego', coalesce(p_ciego, false));
end $$;

-- ───────────────────────────── captura del inventarista ─────────────────────────────
alter table piefirme.conteo_capturas add column if not exists foto_path text;
alter table piefirme.conteo_capturas add column if not exists precio_observado numeric(14,2);

create table if not exists piefirme.inv_precios_observados (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id          uuid not null references piefirme.sedes(id) on delete cascade,
  conteo_id        uuid not null references piefirme.conteos_fisicos(id) on delete cascade,
  producto_id      uuid not null references piefirme.productos(id),
  precio           numeric(14,2) not null check (precio > 0),
  precio_vigente   numeric(14,2),
  estado           text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado')),
  propuesto_por    uuid default auth.uid(),
  propuesto_en     timestamptz not null default now(),
  resuelto_por     uuid,
  resuelto_en      timestamptz,
  unique (conteo_id, producto_id, propuesto_por)
);
create index if not exists inv_po_org_idx on piefirme.inv_precios_observados (organizacion_id, estado);
alter table piefirme.inv_precios_observados enable row level security;
drop policy if exists inv_po_sel on piefirme.inv_precios_observados;
create policy inv_po_sel on piefirme.inv_precios_observados for select to authenticated using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'supervisor'));

-- contexto del que captura: su sucursal, el conteo abierto, su zona y si cuenta a ciegas
create or replace function piefirme_app.invm_ctx(p_crear_zona boolean default true) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles; v_sede uuid; v_conteo uuid; v_zona uuid; v_nom text;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('inventarista', 'administrador', 'supervisor', 'recepcion') then raise exception 'tu cuenta no puede capturar inventario' using errcode = '42501'; end if;
  v_sede := p.sedes[1];
  if v_sede is null then raise exception 'tu cuenta no tiene sucursal asignada' using errcode = '42501'; end if;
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

create or replace function piefirme.invm_contexto() returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true);
begin
  return c || jsonb_build_object('sede_nombre', (select nombre from piefirme.sedes where id = (c->>'sede')::uuid),
    'contados', (select count(*) from piefirme.conteo_capturas where zona_id = (c->>'zona')::uuid),
    'con_foto', (select count(*) from piefirme.conteo_capturas where zona_id = (c->>'zona')::uuid and foto_path is not null));
end $$;

-- Busca por código de barras/SKU/clave alterna. NUNCA devuelve costos. A ciegas no devuelve la existencia registrada.
create or replace function piefirme.invm_buscar(p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v text := btrim(coalesce(p_codigo, '')); pr piefirme.productos%rowtype; v_prod uuid; v_precio numeric; v_cap record; v_exist numeric; v_hoy date;
begin
  if v = '' then return null; end if;
  -- misma regla de búsqueda que producto_por_codigo (que solo acepta administrador/recepción/supervisor): código de barras, SKU o clave alterna; luego sin ceros a la izquierda
  select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and (p.codigo_barras = v or p.sku = v or p.clave_alterna = v)
   order by (p.codigo_barras = v) desc, (p.estado = 'activo') desc, p.created_at limit 1;
  if not found then
    select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and p.codigo_barras is not null
       and ltrim(p.codigo_barras, '0') = ltrim(v, '0') and ltrim(v, '0') <> '' order by (p.estado = 'activo') desc, p.created_at limit 1;
    if not found then return null; end if;
  end if;
  v_prod := pr.id; v_hoy := piefirme_app.hoy_org((c->>'org')::uuid);
  select precio into v_precio from piefirme.precios where producto_id = v_prod and item_tipo = 'producto' and sede_id is null
     and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
  select cantidad, foto_path, precio_observado into v_cap from piefirme.conteo_capturas where zona_id = (c->>'zona')::uuid and producto_id = v_prod;
  if not (c->>'ciego')::boolean then
    select coalesce(sum(existencia), 0) into v_exist from piefirme.inventario_sede where producto_id = v_prod and sede_id = (c->>'sede')::uuid;
  end if;
  return jsonb_build_object('id', v_prod, 'nombre', pr.nombre, 'precio_lista', v_precio,
    'existencia_sistema', case when (c->>'ciego')::boolean then null else v_exist end,
    'ya_contado', v_cap.cantidad, 'foto_path', v_cap.foto_path, 'precio_observado', v_cap.precio_observado, 'ciego', (c->>'ciego')::boolean);
end $$;

create or replace function piefirme.invm_guardar(p_producto uuid, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_vig numeric; v_org uuid; v_hoy date;
begin
  v_org := (c->>'org')::uuid; v_hoy := piefirme_app.hoy_org(v_org);
  if p_cantidad is null or p_cantidad < 0 then raise exception 'escribe cuántas piezas hay (cero o más)' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  if not exists (select 1 from piefirme.productos where id = p_producto and organizacion_id = v_org) then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, p_producto, p_cantidad, 'camara', p_foto_path, p_precio)
  on conflict (zona_id, producto_id) do update set cantidad = excluded.cantidad, foto_path = coalesce(excluded.foto_path, piefirme.conteo_capturas.foto_path),
     precio_observado = excluded.precio_observado, actualizado_por = auth.uid(), actualizado_en = now();
  if p_precio is not null then
    select precio into v_vig from piefirme.precios where producto_id = p_producto and item_tipo = 'producto' and sede_id is null
       and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
    if v_vig is distinct from p_precio then
      insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
      values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, p_producto, p_precio, v_vig)
      on conflict (conteo_id, producto_id, propuesto_por) do update set precio = excluded.precio, precio_vigente = excluded.precio_vigente, estado = 'pendiente', propuesto_en = now();
    end if;
  end if;
  return jsonb_build_object('ok', true, 'cantidad', p_cantidad, 'precio_en_revision', p_precio is not null and v_vig is distinct from p_precio);
end $$;

-- Producto que no existe: queda PROVISIONAL (sin precio vigente; el precio va como propuesta). Nunca duplica un código existente.
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid;
begin
  v_org := (c->>'org')::uuid;
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'la cantidad debe ser cero o más' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or sku = 'PROV-' || v_cod)) then
    raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
  end if;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''))
  returning id into v_id;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, p_precio);
  if p_precio is not null then
    insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
    values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  end if;
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional');
end $$;

create or replace function piefirme.invm_mis_capturas(p_limite int default 30) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false);
begin
  if (c->>'zona') is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', k.id, 'producto', pr.nombre, 'cantidad', k.cantidad, 'precio_observado', k.precio_observado,
      'foto_path', k.foto_path, 'hora', k.actualizado_en, 'provisional', pr.estado = 'provisional') x
    from piefirme.conteo_capturas k join piefirme.productos pr on pr.id = k.producto_id
   where k.zona_id = (c->>'zona')::uuid order by k.actualizado_en desc limit least(coalesce(p_limite, 30), 100)) t), '[]'::jsonb);
end $$;

-- ───────────────────────────── revisión de Administración ─────────────────────────────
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
      'personas_activas', (select count(*) from piefirme.perfiles pf where pf.rol::text = 'inventarista' and pf.activo and s.id = any(pf.sedes) and pf.organizacion_id = v_org),
      'personas_pendientes', (select count(*) from piefirme.perfiles pf where pf.rol::text = 'inventarista' and not pf.activo and s.id = any(pf.sedes) and pf.organizacion_id = v_org),
      'ultima_captura', (select max(k.actualizado_en) from piefirme.conteo_capturas k where k.conteo_id = c.id)
    ) order by s.nombre)
    from piefirme.sedes s left join lateral (select * from piefirme.conteos_fisicos x where x.sede_id = s.id and x.tipo = 'inicial' order by (x.estado in ('borrador', 'capturado')) desc, x.created_at desc limit 1) c on true
   where s.organizacion_id = v_org), '[]'::jsonb);
end $$;

create or replace function piefirme.invm_precios_lista(p_estado text default 'pendiente') returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'sede', s.nombre, 'sede_id', o.sede_id, 'producto', pr.nombre, 'sku', pr.sku, 'precio', o.precio,
      'precio_vigente', o.precio_vigente, 'por', pf.nombre, 'cuando', o.propuesto_en, 'estado', o.estado, 'provisional', pr.estado = 'provisional') order by o.propuesto_en desc)
    from piefirme.inv_precios_observados o join piefirme.productos pr on pr.id = o.producto_id join piefirme.sedes s on s.id = o.sede_id
    left join piefirme.perfiles pf on pf.id = o.propuesto_por
   where o.organizacion_id = piefirme_app.org_id() and o.estado = coalesce(p_estado, 'pendiente')), '[]'::jsonb);
end $$;

-- Aprueba o rechaza precios observados (uno o varios). Aprobar usa conteo_precio_fijar(confirmar) → versión nueva en el histórico de precios.
create or replace function piefirme.invm_precio_resolver(p_ids uuid[], p_aprobar boolean) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare o piefirme.inv_precios_observados; v_ok int := 0; v_err int := 0;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración fija precios' using errcode = '42501'; end if;
  for o in select * from piefirme.inv_precios_observados where id = any(p_ids) and organizacion_id = piefirme_app.org_id() and estado = 'pendiente' loop
    begin
      if p_aprobar then perform piefirme.conteo_precio_fijar(o.conteo_id, o.producto_id, o.precio, true); end if;
      update piefirme.inv_precios_observados set estado = case when p_aprobar then 'aprobado' else 'rechazado' end, resuelto_por = auth.uid(), resuelto_en = now() where id = o.id;
      v_ok := v_ok + 1;
    exception when others then v_err := v_err + 1;   -- p. ej. el precio vigente se fijó hoy: queda pendiente para resolverlo en Catálogo y precios
    end;
  end loop;
  return jsonb_build_object('resueltos', v_ok, 'con_error', v_err);
end $$;

-- ───────────────────────────── reporte de ventas: nota a mano + ticket ─────────────────────────────
create table if not exists piefirme.inv_reportes_venta (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id          uuid not null references piefirme.sedes(id) on delete cascade,
  folio_ticket     text,
  monto_nota       numeric(14,2),
  monto_ticket     numeric(14,2),
  nota_foto_path   text,
  ticket_foto_path text,
  estado           text not null default 'reportado' check (estado in ('reportado', 'por_revisar', 'conciliado')),
  comentario       text,
  creado_por       uuid default auth.uid(),
  creado_en        timestamptz not null default now(),
  revisado_por     uuid,
  revisado_en      timestamptz
);
create index if not exists inv_rv_org_idx on piefirme.inv_reportes_venta (organizacion_id, sede_id, creado_en desc);
alter table piefirme.inv_reportes_venta enable row level security;
drop policy if exists inv_rv_sel on piefirme.inv_reportes_venta;
create policy inv_rv_sel on piefirme.inv_reportes_venta for select to authenticated using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'supervisor'));

create or replace function piefirme.invm_venta_reportar(p_folio text, p_monto_nota numeric, p_monto_ticket numeric, p_nota_foto text, p_ticket_foto text, p_comentario text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid; v_est text := 'reportado'; v_id uuid;
begin
  if p_nota_foto is null and p_ticket_foto is null then raise exception 'manda al menos la foto de la nota o del ticket' using errcode = '22023'; end if;
  if (p_nota_foto is not null and split_part(p_nota_foto, '/', 1) <> v_org::text) or (p_ticket_foto is not null and split_part(p_ticket_foto, '/', 1) <> v_org::text) then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if p_nota_foto is null or p_ticket_foto is null or p_monto_nota is distinct from p_monto_ticket then v_est := 'por_revisar'; end if;
  insert into piefirme.inv_reportes_venta (organizacion_id, sede_id, folio_ticket, monto_nota, monto_ticket, nota_foto_path, ticket_foto_path, estado, comentario)
  values (v_org, (c->>'sede')::uuid, nullif(btrim(coalesce(p_folio, '')), ''), p_monto_nota, p_monto_ticket, p_nota_foto, p_ticket_foto, v_est, nullif(btrim(coalesce(p_comentario, '')), ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'estado', v_est);
end $$;

create or replace function piefirme.invm_ventas_lista(p_estado text default null) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'sede', s.nombre, 'folio', r.folio_ticket, 'monto_nota', r.monto_nota, 'monto_ticket', r.monto_ticket,
      'nota_foto_path', r.nota_foto_path, 'ticket_foto_path', r.ticket_foto_path, 'estado', r.estado, 'comentario', r.comentario, 'por', pf.nombre, 'cuando', r.creado_en) order by r.creado_en desc)
    from (select * from piefirme.inv_reportes_venta where organizacion_id = piefirme_app.org_id() and (p_estado is null or estado = p_estado) order by creado_en desc limit 200) r
    join piefirme.sedes s on s.id = r.sede_id left join piefirme.perfiles pf on pf.id = r.creado_por), '[]'::jsonb);
end $$;

create or replace function piefirme.invm_venta_resolver(p_id uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  update piefirme.inv_reportes_venta set estado = 'conciliado', revisado_por = auth.uid(), revisado_en = now() where id = p_id and organizacion_id = piefirme_app.org_id();
end $$;

-- ───────────────────────────── permisos de ejecución ─────────────────────────────
revoke all on function piefirme.invm_liga_ver(text), piefirme.invm_liga_consumir(text, uuid, text, text, text) from public, anon, authenticated;   -- solo service_role
revoke all on function piefirme.invm_liga_crear(uuid, int), piefirme.invm_liga_revocar(uuid), piefirme.invm_pendientes(), piefirme.invm_usuario_resolver(uuid, boolean),
  piefirme.invm_arrancar(boolean), piefirme.invm_contexto(), piefirme.invm_buscar(text), piefirme.invm_guardar(uuid, numeric, numeric, text),
  piefirme.invm_producto_nuevo(text, text, numeric, numeric, text), piefirme.invm_mis_capturas(int), piefirme.invm_avance(), piefirme.invm_precios_lista(text),
  piefirme.invm_precio_resolver(uuid[], boolean), piefirme.invm_venta_reportar(text, numeric, numeric, text, text, text), piefirme.invm_ventas_lista(text), piefirme.invm_venta_resolver(uuid)
  from public, anon;
grant execute on function piefirme.invm_liga_crear(uuid, int), piefirme.invm_liga_revocar(uuid), piefirme.invm_pendientes(), piefirme.invm_usuario_resolver(uuid, boolean),
  piefirme.invm_arrancar(boolean), piefirme.invm_contexto(), piefirme.invm_buscar(text), piefirme.invm_guardar(uuid, numeric, numeric, text),
  piefirme.invm_producto_nuevo(text, text, numeric, numeric, text), piefirme.invm_mis_capturas(int), piefirme.invm_avance(), piefirme.invm_precios_lista(text),
  piefirme.invm_precio_resolver(uuid[], boolean), piefirme.invm_venta_reportar(text, numeric, numeric, text, text, text), piefirme.invm_ventas_lista(text), piefirme.invm_venta_resolver(uuid)
  to authenticated;
revoke all on function piefirme_app.invm_ctx(boolean) from public, anon, authenticated;
grant execute on function piefirme.invm_liga_ver(text), piefirme.invm_liga_consumir(text, uuid, text, text, text) to service_role;
notify pgrst, 'reload schema';
