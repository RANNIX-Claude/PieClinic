-- 395 · Inventario inicial móvil: captura validada, inconsistencias, productividad y cierre de la captura (decisiones del dueño, 2026-12-12).
--   · Producto EXISTENTE: invm_buscar devuelve todos sus atributos (SKU, código, línea, tipo, fabricante, modelo, talla, color, medida,
--     proveedor actual) para compararlos con lo que se tiene en la mano. Nunca costos; a ciegas sigue sin devolver la existencia.
--   · Producto NUEVO: talla obligatoria («Sin talla» es un valor válido), precio de venta obligatorio y proveedor (texto; Administración
--     lo liga al catálogo de proveedores al dar el alta). La medida (dato complementario) sigue opcional.
--   · Inconsistencias: si quien captura sigue adelante con una advertencia (precio distinto, talla distinta a la leída, etc.) el registro
--     queda marcado (conteo_capturas.inconsistencias) para que supervisión lo revise y lo pueda filtrar.
--   · Varias personas por sucursal: cada quien tiene su zona «Móvil · nombre»; la productividad es por persona y por hora.
--   · Cierre: Administración cierra la captura de una sucursal (ya validado el inventario inicial) o de una persona; invm_ctx lo impone.

-- ───────────── columnas ─────────────
alter table piefirme.conteo_capturas add column if not exists inconsistencias jsonb not null default '[]'::jsonb
  check (jsonb_typeof(inconsistencias) = 'array' and jsonb_array_length(inconsistencias) <= 20);
alter table piefirme.conteo_capturas add column if not exists con_inconsistencia boolean generated always as (jsonb_array_length(inconsistencias) > 0) stored;
create index if not exists conteo_capturas_inconsistencia_idx on piefirme.conteo_capturas (conteo_id) where con_inconsistencia;
create index if not exists conteo_capturas_creado_idx on piefirme.conteo_capturas (conteo_id, creado_en);

alter table piefirme.productos add column if not exists provisional_proveedor text check (provisional_proveedor is null or length(provisional_proveedor) <= 200);
comment on column piefirme.productos.provisional_proveedor is 'Proveedor escrito por quien dio de alta el producto en el inventario móvil (texto); Administración lo liga al catálogo';

alter table piefirme.conteos_fisicos add column if not exists captura_cerrada_en timestamptz;
alter table piefirme.conteos_fisicos add column if not exists captura_cerrada_por uuid references piefirme.perfiles(id) on delete set null;
alter table piefirme.perfiles add column if not exists inv_captura_cerrada boolean not null default false;

-- Valida y limpia la lista de inconsistencias que manda el celular: [{campo, mensaje, esperado?, capturado?}]
create or replace function piefirme_app.invm_limpiar_inconsistencias(p jsonb) returns jsonb
language sql immutable set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'campo', left(coalesce(e->>'campo', 'otro'), 40),
            'mensaje', left(coalesce(e->>'mensaje', ''), 300),
            'esperado', left(e->>'esperado', 120),
            'capturado', left(e->>'capturado', 120))))
     from (select e from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) e
            where jsonb_typeof(e) = 'object' and coalesce(e->>'mensaje', '') <> '' limit 20) t), '[]'::jsonb)
$$;
revoke all on function piefirme_app.invm_limpiar_inconsistencias(jsonb) from public, anon;

-- ───────────── contexto: respeta el cierre de la sucursal y de la persona ─────────────
create or replace function piefirme_app.invm_ctx(p_crear_zona boolean default true) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles; v_sede uuid; v_conteo uuid; v_cerrada timestamptz; v_zona uuid; v_nom text;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('inventarista', 'administrador', 'supervisor', 'operario', 'encargado') then raise exception 'tu cuenta no puede capturar inventario' using errcode = '42501'; end if;
  v_sede := p.inv_sede_id;
  if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  select id, captura_cerrada_en into v_conteo, v_cerrada from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado in ('borrador', 'capturado') order by created_at limit 1;
  if v_conteo is null then raise exception 'Administración todavía no abre el conteo de tu sucursal' using errcode = 'PF409'; end if;
  if v_cerrada is not null then raise exception 'La captura del inventario inicial de tu sucursal ya está cerrada. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  if p.inv_captura_cerrada then raise exception 'Administración cerró tu captura del inventario inicial. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  v_nom := 'Móvil · ' || p.nombre;
  select id into v_zona from piefirme.conteo_zonas where conteo_id = v_conteo and lower(btrim(nombre)) = lower(btrim(v_nom));
  if v_zona is null and p_crear_zona then
    insert into piefirme.conteo_zonas (organizacion_id, sede_id, conteo_id, nombre) values (p.organizacion_id, v_sede, v_conteo, v_nom) returning id into v_zona;
  end if;
  return jsonb_build_object('org', p.organizacion_id, 'sede', v_sede, 'conteo', v_conteo, 'zona', v_zona, 'persona', p.nombre,
    'ciego', coalesce((select (parametros->>'invm_ciego')::boolean from piefirme.organizaciones where id = p.organizacion_id), false));
end $$;

-- ───────────── búsqueda: todos los atributos para comparar (sin costos) ─────────────
create or replace function piefirme.invm_buscar(p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v text := btrim(coalesce(p_codigo, '')); pr piefirme.productos%rowtype; v_prod uuid; v_precio numeric; v_cap record; v_exist numeric; v_hoy date;
begin
  if v = '' then return null; end if;
  select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and (p.codigo_barras = v or p.sku = v or p.clave_alterna = v)
   order by (p.codigo_barras = v) desc, (p.estado = 'activo') desc, p.created_at limit 1;
  if not found then
    select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and p.codigo_barras is not null
       and ltrim(p.codigo_barras, '0') = ltrim(v, '0') and ltrim(v, '0') <> '' order by (p.estado = 'activo') desc, p.created_at limit 1;
    if not found then
      select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado'
         and ((v ~ '^[0-9]{10,}$' and p.codigo_barras ~ '^[0-9]{10,}$' and (v like '%' || p.codigo_barras or p.codigo_barras like '%' || v or v like p.codigo_barras || '%' or p.codigo_barras like v || '%'))
              or p.sku = 'PROV-' || v)
       order by (p.estado = 'activo') desc, p.created_at limit 1;
      if not found then return null; end if;
    end if;
  end if;
  v_prod := pr.id; v_hoy := piefirme_app.hoy_org((c->>'org')::uuid);
  select precio into v_precio from piefirme.precios where producto_id = v_prod and item_tipo = 'producto' and sede_id is null
     and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
  select cantidad, foto_path, precio_observado, inconsistencias into v_cap from piefirme.conteo_capturas where zona_id = (c->>'zona')::uuid and producto_id = v_prod;
  if not (c->>'ciego')::boolean then
    select coalesce(sum(existencia), 0) into v_exist from piefirme.inventario_sede where producto_id = v_prod and sede_id = (c->>'sede')::uuid;
  end if;
  return jsonb_build_object('id', v_prod, 'nombre', pr.nombre, 'precio_lista', v_precio,
    'existencia_sistema', case when (c->>'ciego')::boolean then null else v_exist end,
    'ya_contado', v_cap.cantidad, 'foto_path', v_cap.foto_path, 'precio_observado', v_cap.precio_observado, 'ciego', (c->>'ciego')::boolean,
    'inconsistencias', coalesce(v_cap.inconsistencias, '[]'::jsonb),
    'atributos', jsonb_strip_nulls(jsonb_build_object(
      'sku', pr.sku, 'codigo_barras', pr.codigo_barras, 'linea', pr.categoria,
      'tipo', (select t.nombre from piefirme.tipos_producto t where t.id = pr.tipo_producto_id),
      'fabricante', pr.marca, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color,
      'medida', case when pr.medida_ancho is not null or pr.medida_alto is not null then concat_ws(' × ', pr.medida_ancho::text, pr.medida_alto::text) || ' cm' end,
      'proveedor', coalesce((select v2.nombre from piefirme.proveedor_productos pp join piefirme.proveedores v2 on v2.id = pp.proveedor_id
                              where pp.producto_id = pr.id order by pp.ultima_compra desc nulls last, pp.updated_at desc nulls last limit 1), pr.provisional_proveedor),
      'estado', pr.estado)));
end $$;
revoke all on function piefirme.invm_buscar(text) from public, anon;
grant execute on function piefirme.invm_buscar(text) to authenticated;

-- ───────────── guardar producto existente (con inconsistencias) ─────────────
drop function if exists piefirme.invm_guardar(uuid, numeric, numeric, text);
create or replace function piefirme.invm_guardar(p_producto uuid, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_inconsistencias jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_vig numeric; v_org uuid; v_hoy date; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias);
begin
  v_org := (c->>'org')::uuid; v_hoy := piefirme_app.hoy_org(v_org);
  if p_cantidad is null or p_cantidad < 0 then raise exception 'escribe cuántas piezas hay (cero o más)' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  if not exists (select 1 from piefirme.productos where id = p_producto and organizacion_id = v_org) then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado, inconsistencias)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, p_producto, p_cantidad, 'camara', p_foto_path, p_precio, v_inc)
  on conflict (zona_id, producto_id) do update set cantidad = excluded.cantidad, foto_path = coalesce(excluded.foto_path, piefirme.conteo_capturas.foto_path),
     precio_observado = excluded.precio_observado, inconsistencias = excluded.inconsistencias, actualizado_por = auth.uid(), actualizado_en = now();
  if p_precio is not null then
    select precio into v_vig from piefirme.precios where producto_id = p_producto and item_tipo = 'producto' and sede_id is null
       and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
    if v_vig is distinct from p_precio then
      insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
      values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, p_producto, p_precio, v_vig)
      on conflict (conteo_id, producto_id, propuesto_por) do update set precio = excluded.precio, precio_vigente = excluded.precio_vigente, estado = 'pendiente', propuesto_en = now();
    end if;
  end if;
  return jsonb_build_object('ok', true, 'cantidad', p_cantidad, 'precio_en_revision', p_precio is not null and v_vig is distinct from p_precio,
    'con_inconsistencia', jsonb_array_length(v_inc) > 0);
end $$;
revoke all on function piefirme.invm_guardar(uuid, numeric, numeric, text, jsonb) from public, anon;
grant execute on function piefirme.invm_guardar(uuid, numeric, numeric, text, jsonb) to authenticated;

-- ───────────── producto nuevo: talla y precio obligatorios, proveedor, inconsistencias ─────────────
drop function if exists piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric);
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias);
begin
  v_org := (c->>'org')::uuid;
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_talla is null or length(btrim(p_talla)) = 0 then raise exception 'elige la talla (o «Sin talla» si el producto no la tiene)' using errcode = '22023'; end if;
  if p_precio is null then raise exception 'escribe el precio de venta (el de la etiqueta)' using errcode = '22023'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'la cantidad debe ser cero o más' using errcode = '22023'; end if;
  if p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  if p_ancho is not null and p_ancho <= 0 then raise exception 'el ancho debe ser mayor que cero' using errcode = '22023'; end if;
  if p_alto is not null and p_alto <= 0 then raise exception 'el alto debe ser mayor que cero' using errcode = '22023'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if p_foto_atras_path is not null and split_part(p_foto_atras_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or sku = 'PROV-' || v_cod)) then
    raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
  end if;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path, talla, color, provisional_foto_atras_path, modelo, descripcion_web, medida_ancho, medida_alto, provisional_proveedor)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), btrim(p_talla), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''), p_ancho, p_alto, nullif(left(btrim(coalesce(p_proveedor, '')), 200), ''))
  returning id into v_id;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado, inconsistencias)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, p_precio, v_inc);
  insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional', 'con_inconsistencia', jsonb_array_length(v_inc) > 0);
end $$;
revoke all on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb) from public, anon;
grant execute on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb) to authenticated;

-- Nombres de proveedores para sugerir al escribir (solo nombres; sin costos).
create or replace function piefirme.invm_proveedores() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false);
begin
  return coalesce((select jsonb_agg(nombre order by nombre) from (select distinct btrim(v.nombre) nombre from piefirme.proveedores v
     where v.organizacion_id = (c->>'org')::uuid and coalesce(btrim(v.nombre), '') <> '' limit 500) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_proveedores() from public, anon;
grant execute on function piefirme.invm_proveedores() to authenticated;

-- ───────────── lo último que contaste: con marca de inconsistencia ─────────────
create or replace function piefirme.invm_mis_capturas(p_limite int default 30) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false);
begin
  if (c->>'zona') is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', k.id, 'producto', pr.nombre, 'cantidad', k.cantidad, 'precio_observado', k.precio_observado,
      'foto_path', k.foto_path, 'hora', k.actualizado_en, 'provisional', pr.estado = 'provisional', 'con_inconsistencia', k.con_inconsistencia, 'inconsistencias', k.inconsistencias) x
    from piefirme.conteo_capturas k join piefirme.productos pr on pr.id = k.producto_id
   where k.zona_id = (c->>'zona')::uuid order by k.actualizado_en desc limit least(coalesce(p_limite, 30), 100)) t), '[]'::jsonb);
end $$;

-- ───────────── revisión: levantamiento con inconsistencias ─────────────
create or replace function piefirme.invm_levantamiento(p_sede uuid default null, p_limite int default 500) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text;
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'hora') desc) from (
    select jsonb_build_object('id', k.id, 'producto_id', k.producto_id, 'sede_id', k.sede_id, 'sede', s.nombre, 'persona', coalesce(pf.nombre, '—'), 'producto', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras,
        'cantidad', k.cantidad, 'precio_observado', k.precio_observado, 'importe', case when k.precio_observado is not null then round(k.cantidad * k.precio_observado, 2) end,
        'foto_path', k.foto_path, 'foto_atras_path', pr.provisional_foto_atras_path, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color, 'descripcion', pr.descripcion_web,
        'medida_ancho', pr.medida_ancho, 'medida_alto', pr.medida_alto,
        'proveedor', coalesce((select string_agg(v.nombre, ', ' order by v.nombre) from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = pr.id), pr.provisional_proveedor),
        'conteo_estado', c.estado, 'autorizado', c.estado not in ('borrador', 'capturado'),
        'hora', k.actualizado_en, 'nuevo', pr.estado = 'provisional',
        'con_inconsistencia', k.con_inconsistencia, 'inconsistencias', k.inconsistencias,
        'existencia_sistema', (select coalesce(sum(i.existencia), 0) from piefirme.inventario_sede i where i.producto_id = k.producto_id and i.sede_id = k.sede_id)) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      join piefirme.conteos_fisicos c on c.id = k.conteo_id
      left join piefirme.perfiles pf on pf.id = k.actualizado_por
     where k.organizacion_id = v_org and (p_sede is null or k.sede_id = p_sede) and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.nombre like 'Móvil · %')
     order by k.actualizado_en desc limit least(coalesce(p_limite, 500), 2000)) t), '[]'::jsonb);
end $$;

-- ───────────── avance por sucursal: inconsistencias y estado de la captura ─────────────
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
      'con_inconsistencia', (select count(*) from piefirme.conteo_capturas k where k.conteo_id = c.id and k.con_inconsistencia),
      'nuevos', (select count(*) from piefirme.productos p where p.provisional_conteo_id = c.id),
      'precios_pendientes', (select count(*) from piefirme.inv_precios_observados o where o.conteo_id = c.id and o.estado = 'pendiente'),
      'personas_activas', (select count(*) from piefirme.perfiles pf where pf.organizacion_id = v_org and pf.activo and pf.inv_sede_id = s.id),
      'personas_pendientes', (select count(*) from piefirme.perfiles pf where pf.organizacion_id = v_org and pf.rol::text = 'inventarista' and not pf.activo and pf.inv_sede_id = s.id),
      'personas', (select coalesce(jsonb_agg(jsonb_build_object('id', pf.id, 'nombre', pf.nombre, 'cerrada', pf.inv_captura_cerrada) order by pf.nombre), '[]'::jsonb)
                     from piefirme.perfiles pf where pf.organizacion_id = v_org and pf.activo and pf.inv_sede_id = s.id),
      'captura_cerrada_en', c.captura_cerrada_en,
      'ultima_captura', (select max(k.actualizado_en) from piefirme.conteo_capturas k where k.conteo_id = c.id)
    ) order by s.nombre)
    from piefirme.sedes s left join lateral (select * from piefirme.conteos_fisicos x where x.sede_id = s.id and x.tipo = 'inicial' order by (x.estado in ('borrador','capturado')) desc, x.created_at desc limit 1) c on true
   where s.organizacion_id = v_org), '[]'::jsonb);
end $$;

-- ───────────── cierre de la captura (Administración) ─────────────
create or replace function piefirme.invm_captura_cerrar(p_conteo uuid, p_cerrar boolean) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración cierra o reabre la captura' using errcode = '42501'; end if;
  update piefirme.conteos_fisicos set captura_cerrada_en = case when p_cerrar then now() end, captura_cerrada_por = case when p_cerrar then auth.uid() end
   where id = p_conteo and organizacion_id = piefirme_app.org_id() and tipo = 'inicial';
  if not found then raise exception 'conteo inexistente' using errcode = 'PF404'; end if;
  return jsonb_build_object('conteo', p_conteo, 'cerrada', p_cerrar);
end $$;
revoke all on function piefirme.invm_captura_cerrar(uuid, boolean) from public, anon;
grant execute on function piefirme.invm_captura_cerrar(uuid, boolean) to authenticated;

create or replace function piefirme.invm_persona_cerrar(p_perfil uuid, p_cerrar boolean) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración cierra o reabre la captura' using errcode = '42501'; end if;
  update piefirme.perfiles set inv_captura_cerrada = coalesce(p_cerrar, false) where id = p_perfil and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'persona inexistente' using errcode = 'PF404'; end if;
  return jsonb_build_object('perfil', p_perfil, 'cerrada', p_cerrar);
end $$;
revoke all on function piefirme.invm_persona_cerrar(uuid, boolean) from public, anon;
grant execute on function piefirme.invm_persona_cerrar(uuid, boolean) to authenticated;

-- ───────────── productividad: capturas por persona y por hora ─────────────
-- Administración y supervisión ven a todos (o una sucursal); quien captura se ve a sí mismo y el total de su sucursal (para autorregularse).
-- Se cuenta cada producto la PRIMERA vez que se capturó (creado_en), en la hora local de la clínica.
create or replace function piefirme.invm_productividad(p_dia date default null, p_sede uuid default null) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid; v_tz text; v_dia date; v_yo uuid := auth.uid(); v_admin boolean; v_sede uuid := p_sede; v_rol text;
begin
  select organizacion_id, rol::text into v_org, v_rol from piefirme.perfiles where id = v_yo and activo;
  if v_org is null then raise exception 'sin perfil activo' using errcode = '42501'; end if;
  v_admin := v_rol in ('administrador', 'supervisor');
  if not v_admin then
    select inv_sede_id into v_sede from piefirme.perfiles where id = v_yo;
    if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  end if;
  v_tz := piefirme_app.zona_org(v_org);
  v_dia := coalesce(p_dia, piefirme_app.hoy_org(v_org));
  return (
    with k as (
      select k.creado_por, k.sede_id, k.foto_path, k.con_inconsistencia, pr.estado = 'provisional' as nuevo,
             extract(hour from k.creado_en at time zone v_tz)::int as hora, k.creado_en
        from piefirme.conteo_capturas k join piefirme.productos pr on pr.id = k.producto_id
       where k.organizacion_id = v_org and (k.creado_en at time zone v_tz)::date = v_dia
         and (v_sede is null or k.sede_id = v_sede)
         and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.organizacion_id = v_org and z.nombre like 'Móvil · %')
    ), vis as (select * from k where v_admin or k.creado_por = v_yo)
    select jsonb_build_object(
      'dia', v_dia, 'todas', v_admin,
      'total', (select count(*) from vis),
      'total_sucursal', (select count(*) from k),
      'horas', coalesce((select jsonb_agg(jsonb_build_object('hora', h, 'n', (select count(*) from vis where vis.hora = h), 'sucursal', (select count(*) from k where k.hora = h)) order by h)
                  from generate_series(coalesce((select min(hora) from k), 8), greatest(coalesce((select max(hora) from k), 8), coalesce((select min(hora) from k), 8))) h), '[]'::jsonb),
      'personas', coalesce((select jsonb_agg(x order by (x->>'total')::int desc) from (
          select jsonb_build_object('perfil_id', vis.creado_por, 'persona', coalesce(pf.nombre, '—'), 'sede', s.nombre,
                   'total', count(*), 'nuevos', count(*) filter (where vis.nuevo), 'con_foto', count(*) filter (where vis.foto_path is not null),
                   'inconsistencias', count(*) filter (where vis.con_inconsistencia),
                   'primera', min(vis.creado_en), 'ultima', max(vis.creado_en),
                   'por_hora', (select jsonb_object_agg(h2.hora::text, h2.n) from (select v2.hora, count(*) n from vis v2 where v2.creado_por is not distinct from vis.creado_por group by v2.hora) h2)) x
            from vis left join piefirme.perfiles pf on pf.id = vis.creado_por left join piefirme.sedes s on s.id = vis.sede_id
           group by vis.creado_por, pf.nombre, s.nombre) t), '[]'::jsonb)));
end $$;
revoke all on function piefirme.invm_productividad(date, uuid) from public, anon;
grant execute on function piefirme.invm_productividad(date, uuid) to authenticated;

notify pgrst, 'reload schema';
