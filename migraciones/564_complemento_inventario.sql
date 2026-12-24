-- 564 · Complemento de inventario en el celular (pedido del dueño, 2026-12-23): Administración agrega desde el teléfono lo que una sucursal no dio
-- de alta en su inventario inicial, con la misma captura (código, fotos, piezas y precio) pero SIN pasar por autorización:
--   · si el producto no está en el catálogo se da de alta ACTIVO, con su precio, y con las piezas de esa sucursal;
--   · si ya está, solo se ponen las piezas de esa sucursal (y su precio, si no tenía o si Administración lo cambió);
--   · uno provisional queda activo en ese momento.
-- SOLO administrador. La existencia cambia por el kardex («ajuste» por la diferencia) y queda en la bitácora y en inv_complementos.
-- No se puede donde el inventario inicial sigue abierto (al aprobarlo se perdería) ni si el producto espera autorización en la captura
-- complementaria de esa sucursal (al autorizarla se sumaría dos veces). Depende de: 454-457, 520, 560, 563.
--   · inv_complemento_sedes()                 → sucursales activas y, si ahí no se puede, el porqué.
--   · inv_complemento_leer(sede, que, args)   → las búsquedas de la captura móvil para la sucursal elegida, sin abrir ningún conteo.
--   · inv_complemento_aplicar(...)            → todo o nada; p_clave evita que un doble envío lo aplique dos veces.

create table if not exists piefirme.inv_complementos (
  id              uuid primary key,
  organizacion_id uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id         uuid not null references piefirme.sedes(id) on delete cascade,
  producto_id     uuid not null references piefirme.productos(id) on delete cascade,
  producto_nuevo  boolean not null,
  antes           numeric(14,3) not null,
  piezas          numeric(14,3) not null,
  precio          numeric(12,2) not null,
  foto_path       text,
  foto_atras_path text,
  observaciones   jsonb not null default '[]'::jsonb,
  usuario_id      uuid,
  created_at      timestamptz not null default clock_timestamp()
);
create index if not exists inv_complementos_sede on piefirme.inv_complementos (organizacion_id, sede_id, created_at desc);
create index if not exists inv_complementos_producto on piefirme.inv_complementos (producto_id);
alter table piefirme.inv_complementos enable row level security;
revoke all on piefirme.inv_complementos from public, anon, authenticated;
grant select on piefirme.inv_complementos to authenticated;
drop policy if exists inv_complementos_sel on piefirme.inv_complementos;
create policy inv_complementos_sel on piefirme.inv_complementos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin());

create or replace function piefirme_app.invm_ctx(p_crear_zona boolean default true) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles; v_sede uuid; v_conteo uuid; v_cerrada timestamptz; v_zona uuid; v_nom text;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('inventarista', 'administrador', 'supervisor', 'operario', 'encargado') then raise exception 'tu cuenta no puede capturar inventario' using errcode = '42501'; end if;
  -- 564: «Complemento de inventario»: Administración busca en el catálogo para una sucursal elegida, sin conteo de por medio (solo lectura).
  if nullif(current_setting('app.inv_complemento_sede', true), '') is not null and p.rol::text = 'administrador' then
    return jsonb_build_object('org', p.organizacion_id, 'sede', current_setting('app.inv_complemento_sede', true)::uuid, 'conteo', null, 'zona', null,
                              'persona', p.nombre, 'complemento', true, 'ciego', false);
  end if;
  v_sede := p.inv_sede_id;
  if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  select id, captura_cerrada_en into v_conteo, v_cerrada from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado in ('borrador', 'capturado') order by created_at limit 1;
  -- Sucursal ya autorizada: se abre sola la captura complementaria (sin corte: la sucursal sigue vendiendo).
  if v_conteo is null and exists (select 1 from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado = 'autorizado') then
    if not p_crear_zona then raise exception 'Abre primero «Contar» para seguir capturando' using errcode = 'PF409'; end if;
    perform pg_advisory_xact_lock(hashtext('invm_complemento'), hashtext(v_sede::text));
    select id, captura_cerrada_en into v_conteo, v_cerrada from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado in ('borrador', 'capturado') order by created_at limit 1;
    if v_conteo is null then
      insert into piefirme.conteos_fisicos (organizacion_id, sede_id, tipo, estado, nota, complemento)
      values (p.organizacion_id, v_sede, 'inicial', 'borrador', 'Captura complementaria del inventario inicial', true) returning id into v_conteo;
    end if;
  end if;
  if v_conteo is null then raise exception 'Administración todavía no abre el conteo de tu sucursal' using errcode = 'PF409'; end if;
  if v_cerrada is not null then raise exception 'La captura del inventario inicial de tu sucursal ya está cerrada. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  if p.inv_captura_cerrada then raise exception 'Administración cerró tu captura del inventario inicial. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  v_nom := 'Móvil · ' || p.nombre;
  select id into v_zona from piefirme.conteo_zonas where conteo_id = v_conteo and lower(btrim(nombre)) = lower(btrim(v_nom));
  if v_zona is null and p_crear_zona then
    insert into piefirme.conteo_zonas (organizacion_id, sede_id, conteo_id, nombre) values (p.organizacion_id, v_sede, v_conteo, v_nom) returning id into v_zona;
  end if;
  return jsonb_build_object('org', p.organizacion_id, 'sede', v_sede, 'conteo', v_conteo, 'zona', v_zona, 'persona', p.nombre,
    'complemento', (select complemento from piefirme.conteos_fisicos where id = v_conteo),
    'ciego', p.rol::text not in ('administrador', 'supervisor') and coalesce((select (parametros->>'invm_ciego')::boolean from piefirme.organizaciones where id = p.organizacion_id), false));
end $$;

create or replace function piefirme_app.inv_complemento_exigir(p_sede uuid) returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if v_org is null or piefirme_app.org_activa() is not true or piefirme_app.es_admin() is not true then
    raise exception 'solo Administración usa el complemento de inventario' using errcode = '42501';
  end if;
  if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org and activa) or piefirme_app.puede_sede(p_sede) is not true then
    raise exception 'sucursal no permitida' using errcode = '42501';
  end if;
  return v_org;
end $$;
revoke all on function piefirme_app.inv_complemento_exigir(uuid) from public, anon, authenticated;

-- Por qué no se puede poner la existencia de ese producto en esa sucursal (null = sí se puede).
create or replace function piefirme_app.inv_complemento_bloqueo(p_org uuid, p_sede uuid, p_producto uuid) returns text
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(piefirme_app.piezas_bloqueo(p_org, p_sede, p_producto),
    (select 'Ya está capturado aquí (' || trim_scale(sum(k.cantidad)) || ' pieza(s)) y espera autorización en Inventario inicial: autorízalo ahí'
       from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id
      where c.organizacion_id = p_org and c.sede_id = p_sede and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado') and k.producto_id = p_producto
     having count(*) > 0))
$$;
revoke all on function piefirme_app.inv_complemento_bloqueo(uuid, uuid, uuid) from public, anon, authenticated;

-- Categoría con la escritura del catálogo; debe existir y no vale «Por clasificar» (misma regla que la captura móvil, 457).
create or replace function piefirme_app.inv_complemento_categoria(p_org uuid, p_categoria text) returns text
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v text;
begin
  select btrim(categoria) into v from piefirme.productos where organizacion_id = p_org and lower(btrim(categoria)) = lower(btrim(coalesce(p_categoria, ''))) and btrim(categoria) not in ('', 'Por clasificar')
   order by (categoria = btrim(p_categoria)) desc, created_at limit 1;
  if v is null then raise exception 'elige la categoría del producto' using errcode = '22023'; end if;
  return v;
end $$;
revoke all on function piefirme_app.inv_complemento_categoria(uuid, text) from public, anon, authenticated;

create or replace function piefirme.inv_complemento_sedes() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if v_org is null or piefirme_app.es_admin() is not true then raise exception 'solo Administración usa el complemento de inventario' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre, 'bloqueo', piefirme_app.piezas_bloqueo(v_org, s.id, null)) order by s.nombre)
                     from piefirme.sedes s where s.organizacion_id = v_org and s.activa and piefirme_app.puede_sede(s.id)), '[]'::jsonb);
end $$;

create or replace function piefirme.inv_complemento_leer(p_sede uuid, p_que text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.inv_complemento_exigir(p_sede); a jsonb := coalesce(p_args, '{}'::jsonb); r jsonb; pr piefirme.productos%rowtype; v_cod text;
begin
  if p_que = 'ultimos' then
    return coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
      select c.created_at, jsonb_build_object('id', c.id, 'producto_id', c.producto_id, 'producto', p.nombre, 'codigo', coalesce(p.codigo_barras, p.sku), 'nuevo', c.producto_nuevo,
               'antes', c.antes::float8, 'piezas', c.piezas::float8, 'precio', c.precio::float8, 'cuando', c.created_at, 'quien', f.nombre) as j
        from piefirme.inv_complementos c join piefirme.productos p on p.id = c.producto_id left join piefirme.perfiles f on f.id = c.usuario_id
       where c.organizacion_id = v_org and c.sede_id = p_sede order by c.created_at desc limit 20) x), '[]'::jsonb);
  end if;
  perform set_config('app.inv_complemento_sede', p_sede::text, true);
  if p_que = 'invm_buscar' then
    v_cod := btrim(coalesce(a->>'p_codigo', ''));
    r := piefirme.invm_buscar(v_cod);
    if r is not null then
      select * into pr from piefirme.productos where id = (r->>'id')::uuid;
      r := r || jsonb_build_object('estado', pr.estado, 'categoria', pr.categoria, 'bloqueo', piefirme_app.inv_complemento_bloqueo(v_org, p_sede, pr.id),
        'fotos', jsonb_strip_nulls(jsonb_build_object('frente', pr.foto_inventario_path, 'atras', pr.foto_inventario_atras_path)) || coalesce(r->'fotos', '{}'::jsonb));
    elsif v_cod <> '' then
      select * into pr from piefirme.productos where organizacion_id = v_org and estado = 'pausado' and (codigo_barras = v_cod or sku = v_cod or clave_alterna = v_cod) limit 1;
      if found then r := jsonb_build_object('pausado', true, 'id', pr.id, 'nombre', pr.nombre); end if;
    end if;
  elsif p_que = 'invm_buscar_nombre' then r := piefirme.invm_buscar_nombre(a->>'p_texto', coalesce((a->>'p_limite')::int, 15));
  elsif p_que = 'invm_parecidos' then
    r := piefirme.invm_parecidos(a->>'p_codigo', a->>'p_nombre', a->>'p_talla', a->>'p_marca', (a->>'p_precio')::numeric, coalesce((a->>'p_limite')::int, 8));
  elsif p_que = 'invm_listas' then r := piefirme.invm_listas() || jsonb_build_object('categorias', piefirme.invm_categorias(), 'org', v_org);
  else perform set_config('app.inv_complemento_sede', '', true); raise exception 'consulta desconocida' using errcode = '22023'; end if;
  perform set_config('app.inv_complemento_sede', '', true);
  return r;
end $$;

-- p_datos: { codigo, nombre, categoria, talla, color, modelo, descripcion, ancho, alto, proveedor, fabricante, nombre_original, ligar_codigo }
create or replace function piefirme.inv_complemento_aplicar(p_clave uuid, p_sede uuid, p_producto uuid, p_antes numeric, p_piezas numeric, p_precio numeric,
  p_foto_path text default null, p_foto_atras_path text default null, p_datos jsonb default '{}'::jsonb, p_confirmo_nuevo boolean default false, p_observaciones jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.inv_complemento_exigir(p_sede); d jsonb := coalesce(p_datos, '{}'::jsonb); p piefirme.productos%rowtype; h piefirme.inv_complementos%rowtype;
        v_cod text := nullif(btrim(coalesce(p_datos->>'codigo', '')), ''); v_id uuid := p_producto; v_cat text; v_ahora numeric; v_bloqueo text; v_sim jsonb; v_alta jsonb;
        v_precio numeric; v_hoy date := piefirme_app.hoy_org(v_org); v_prov uuid; v_clave text; v_nota text; v_foto text; v_obs jsonb := piefirme_app.invm_limpiar_inconsistencias(p_observaciones);
begin
  if p_clave is null then raise exception 'falta la clave de la captura' using errcode = '22023'; end if;
  if p_piezas is null or p_piezas < 0 or p_piezas > 99999 or p_piezas <> trunc(p_piezas) then raise exception 'las piezas deben ser un número entero, cero o más' using errcode = '22023'; end if;
  if p_precio is null or p_precio <= 0 or p_precio > 9999999 then raise exception 'escribe el precio de venta' using errcode = '22023'; end if;
  foreach v_foto in array array[p_foto_path, p_foto_atras_path] loop
    if v_foto is not null and (v_foto !~ ('^' || v_org::text || '/' || p_sede::text || '/complemento/[A-Za-z0-9-]+\.jpg$')
       or not exists (select 1 from storage.objects where bucket_id = 'pf-inventario-movil' and name = v_foto)) then
      raise exception 'la foto no se subió bien: vuelve a tomarla' using errcode = '22023';
    end if;
  end loop;
  -- Las altas de la clínica van una tras otra (mismo candado que la captura del inventario inicial): así un doble envío o dos altas iguales se ven entre sí.
  perform pg_advisory_xact_lock(hashtextextended('piefirme.invm_producto_nuevo:' || v_org::text, 0));
  select * into h from piefirme.inv_complementos where id = p_clave;
  if found then
    if h.organizacion_id <> v_org or h.usuario_id is distinct from auth.uid() then raise exception 'clave de captura inválida' using errcode = '22023'; end if;
    return (select jsonb_build_object('producto_id', h.producto_id, 'nombre', x.nombre, 'codigo', x.codigo_barras, 'nuevo', h.producto_nuevo, 'antes', h.antes::float8, 'piezas', h.piezas::float8, 'repetido', true)
              from piefirme.productos x where x.id = h.producto_id);
  end if;

  if v_id is null then
    -- ── No está en el catálogo: alta como producto activo ──
    if p_foto_path is null then raise exception 'falta la foto del producto' using errcode = '22023'; end if;
    if nullif(btrim(coalesce(d->>'nombre', '')), '') is null then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
    if nullif(btrim(coalesce(d->>'talla', '')), '') is null then raise exception 'elige la talla (o «Sin talla» si el producto no la tiene)' using errcode = '22023'; end if;
    v_cat := piefirme_app.inv_complemento_categoria(v_org, d->>'categoria');
    if v_cod ~* '^INT-' then v_cod := null; end if;   -- «Producto sin código»: se le genera su código interno
    v_bloqueo := piefirme_app.piezas_bloqueo(v_org, p_sede, null);
    if v_bloqueo is not null then raise exception '%', v_bloqueo using errcode = 'PF409'; end if;
    if v_cod is not null and exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or clave_alterna = v_cod or sku = 'PROV-' || v_cod)) then
      raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
    end if;
    if p_confirmo_nuevo is not true then
      perform set_config('app.inv_complemento_sede', p_sede::text, true);
      select e into v_sim from jsonb_array_elements(piefirme.invm_parecidos(v_cod, d->>'nombre', d->>'talla', d->>'fabricante', p_precio, 20)) e
       where e->>'motivo' = 'Código casi igual'
          or ((coalesce((e->>'misma_talla')::boolean, false) or coalesce((e->>'sin_talla_ambos')::boolean, false)) and not coalesce((e->>'precio_contradice')::boolean, false)) limit 1;
      perform set_config('app.inv_complemento_sede', '', true);
      if v_sim is not null then
        raise exception 'ese producto se parece al de «%» del catálogo: si es el mismo producto, elígelo; si es otro, confírmalo como nuevo', v_sim->>'nombre' using errcode = 'PF409';
      end if;
    end if;
    v_alta := piefirme.producto_alta_interno(p_nombre => d->>'nombre', p_categoria => v_cat, p_precio => p_precio, p_marca => d->>'fabricante', p_modelo => d->>'modelo',
                p_color => d->>'color', p_talla => d->>'talla', p_descripcion => d->>'descripcion', p_codigo => v_cod);
    v_id := (v_alta->>'id')::uuid;
    update piefirme.productos set medida_ancho = nullif((d->>'ancho')::numeric, 0), medida_alto = nullif((d->>'alto')::numeric, 0),
           nombre_original = nullif(left(btrim(coalesce(d->>'nombre_original', '')), 200), '') where id = v_id;
    -- Proveedor: si ya existe se liga; si es nuevo se da de alta (Administración completa sus datos después).
    if nullif(btrim(coalesce(d->>'proveedor', '')), '') is not null then
      v_clave := upper(left(piefirme.proveedor_norm(d->>'proveedor'), 12));
      select id into v_prov from piefirme.proveedores where organizacion_id = v_org and (lower(btrim(nombre)) = lower(btrim(d->>'proveedor')) or clave = v_clave) order by activo desc, created_at limit 1;
      if v_prov is null and v_clave is not null then
        insert into piefirme.proveedores (organizacion_id, clave, nombre, categoria) values (v_org, v_clave, left(btrim(d->>'proveedor'), 200), 'insumos') returning id into v_prov;
      end if;
      if v_prov is not null then
        insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values (v_org, v_prov, v_id) on conflict (proveedor_id, producto_id) do nothing;
      end if;
    end if;
    select * into p from piefirme.productos where id = v_id;
  else
    -- ── Ya está en el catálogo: solo se complementa ──
    select * into p from piefirme.productos where id = v_id and organizacion_id = v_org for update;
    if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
    if p.estado = 'pausado' then raise exception 'ese producto está pausado en el catálogo: actívalo antes de ponerle piezas' using errcode = 'PF409'; end if;
    v_bloqueo := piefirme_app.inv_complemento_bloqueo(v_org, p_sede, v_id);
    if v_bloqueo is not null then raise exception '%', v_bloqueo using errcode = 'PF409'; end if;
    if p_foto_path is null and coalesce(nullif(p.imagen_path, ''), nullif(p.foto_inventario_path, ''), nullif(p.provisional_foto_path, '')) is null then
      raise exception 'falta la foto del producto' using errcode = '22023';
    end if;
    select precio into v_precio from piefirme.precios where producto_id = v_id and item_tipo = 'producto' and sede_id is null
       and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
    if p.estado = 'provisional' then
      v_cat := case when nullif(btrim(coalesce(p.categoria, '')), '') is null or btrim(p.categoria) = 'Por clasificar'
                    then piefirme_app.inv_complemento_categoria(v_org, d->>'categoria') else p.categoria end;
      perform piefirme.producto_provisional_completar(v_id, p.nombre, p.marca, v_cat, coalesce(p.costo_promedio, 0), coalesce(v_precio, p_precio));
      v_precio := coalesce(v_precio, p_precio);
    end if;
    if v_precio is distinct from p_precio then
      perform piefirme.invm_precio_decidir(v_id, p_precio);   -- el precio es uno solo para todas las sucursales
    end if;
    -- «Sí, es este»: el código leído se le agrega al producto; si no se puede, las piezas se guardan igual y se avisa.
    v_cod := nullif(btrim(coalesce(d->>'ligar_codigo', '')), '');
    if v_cod is not null and v_cod !~* '^INT-' then
      begin
        perform set_config('app.inv_complemento_sede', p_sede::text, true);
        perform piefirme.invm_ligar_codigo(v_id, v_cod);
      exception when others then v_nota := 'El código ' || v_cod || ' no se le agregó: ' || sqlerrm; end;
      perform set_config('app.inv_complemento_sede', '', true);
    end if;
  end if;

  -- Foto de referencia: solo si no tenía (la oficial y la del inventario inicial no se reemplazan). El reverso, cuando no hay código de fábrica válido.
  update piefirme.productos set foto_inventario_path = p_foto_path, foto_inventario_sede_id = p_sede,
         foto_inventario_atras_path = case when codigo_estado is distinct from 'valido' then p_foto_atras_path end
   where id = v_id and p_foto_path is not null and nullif(foto_inventario_path, '') is null;

  -- ── Piezas de la sucursal: la diferencia entra por el kardex ──
  insert into piefirme.inventario_sede (organizacion_id, sede_id, producto_id, existencia) values (v_org, p_sede, v_id, 0) on conflict (sede_id, producto_id) do nothing;
  select existencia into v_ahora from piefirme.inventario_sede where sede_id = p_sede and producto_id = v_id for update;
  if v_ahora <> coalesce(p_antes, 0) then
    raise exception 'ahora hay % pieza(s) en esa sucursal, no %. Vuelve a buscar el producto y revisa', trim_scale(v_ahora), trim_scale(coalesce(p_antes, 0)) using errcode = 'PF409';
  end if;
  if p_piezas <> v_ahora then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, nota, usuario_id, fecha)
    values (v_org, p_sede, v_id, 'ajuste', p_piezas - v_ahora, 'complemento_inventario', p_clave, 'Complemento de inventario (celular)', auth.uid(), now());
  end if;
  insert into piefirme.inv_complementos (id, organizacion_id, sede_id, producto_id, producto_nuevo, antes, piezas, precio, foto_path, foto_atras_path, observaciones, usuario_id)
  values (p_clave, v_org, p_sede, v_id, p_producto is null, v_ahora, p_piezas, p_precio, p_foto_path, p_foto_atras_path, v_obs, auth.uid());
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'actualizar', 'inventario_sede', v_id::text,
          jsonb_build_object('origen', 'complemento_inventario', 'producto', p.nombre, 'nuevo', p_producto is null, 'antes', v_ahora, 'despues', p_piezas, 'precio', p_precio));
  return jsonb_strip_nulls(jsonb_build_object('producto_id', v_id, 'nombre', p.nombre, 'codigo', (select codigo_barras from piefirme.productos where id = v_id), 'nuevo', p_producto is null,
    'antes', v_ahora::float8, 'piezas', p_piezas::float8, 'nota', v_nota));
end $$;

revoke all on function piefirme.inv_complemento_sedes() from public, anon;
revoke all on function piefirme.inv_complemento_leer(uuid, text, jsonb) from public, anon;
revoke all on function piefirme.inv_complemento_aplicar(uuid, uuid, uuid, numeric, numeric, numeric, text, text, jsonb, boolean, jsonb) from public, anon;
grant execute on function piefirme.inv_complemento_sedes() to authenticated;
grant execute on function piefirme.inv_complemento_leer(uuid, text, jsonb) to authenticated;
grant execute on function piefirme.inv_complemento_aplicar(uuid, uuid, uuid, numeric, numeric, numeric, text, text, jsonb, boolean, jsonb) to authenticated;
notify pgrst, 'reload schema';
