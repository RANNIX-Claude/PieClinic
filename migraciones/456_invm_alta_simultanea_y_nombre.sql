-- 456 · Alta de producto con 5 sucursales capturando A LA VEZ, y búsqueda por nombre que encuentra palabras sueltas (decisión del dueño, 2026-12-15).
-- La 455 busca parecidos ANTES de dar de alta, pero entre que la persona busca y graba otra sucursal puede dar de alta el mismo producto:
-- ninguna de las dos lo ve y queda duplicado. Ahora:
--   1. invm_producto_nuevo toma un candado por organización (pg_advisory_xact_lock): dos altas de la misma clínica se hacen una tras otra,
--      y la segunda ya ve lo que la primera grabó.
--   2. Sin la confirmación de la persona, al GRABAR se vuelve a revisar en el servidor, además del código casi igual, la DESCRIPCIÓN y el
--      MONTO: nombre parecido + misma talla y un precio que no contradice (±25 % del precio de catálogo o del propuesto) = «se parece al de…»,
--      y la app vuelve a mostrar «¿Es alguno de estos?». Doble chequeo antes de grabar.
--   3. invm_parecidos recibe el precio capturado (p_precio): marca «mismo precio» y lo usa para ordenar; muestra también el precio propuesto
--      por la sucursal cuando el producto aún no tiene precio de catálogo (los provisionales recién dados de alta).
--   4. invm_buscar_nombre busca por PALABRAS (sin acentos ni mayúsculas, en cualquier orden): «faja lumbar» encuentra «Faja Sacro Lumbar»;
--      tolera una palabra mal leída de la etiqueta; trae precio, talla, estado y en qué sucursal ya se capturó.
-- No toca ningún dato existente: capturas, productos y precios quedan como están. Solo cambian funciones.

-- ── 3. invm_parecidos con el precio capturado (se quita la firma de la 455 para no dejar dos versiones) ──
drop function if exists piefirme.invm_parecidos(text, text, text, text, int);

create or replace function piefirme.invm_parecidos(p_codigo text default null, p_nombre text default null, p_talla text default null, p_marca text default null, p_precio numeric default null, p_limite int default 8)
returns jsonb language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid; v_ciego boolean := coalesce((c->>'ciego')::boolean, false);
        v_cod text := btrim(coalesce(p_codigo, '')); v_pal text[]; v_n int; v_talla text := piefirme_app.talla_norm(p_talla);
        v_marca text := piefirme_app.texto_normalizado(p_marca); v_hoy date := piefirme_app.hoy_org(v_org);
        v_precio numeric := case when p_precio > 0 then p_precio end;
begin
  -- palabras del nombre que distinguen (3+ letras, sin las de relleno ni las tallas)
  select coalesce(array_agg(distinct w), '{}') into v_pal
    from unnest(string_to_array(coalesce(piefirme_app.texto_normalizado(p_nombre), ''), ' ')) w
   where length(w) >= 3 and w not in ('para', 'con', 'del', 'las', 'los', 'por', 'sin', 'marca', 'par', 'pieza', 'piezas', 'unico', 'unica', 'talla',
                                       'chico', 'chica', 'mediano', 'mediana', 'grande', 'med', 'gde', 'xch', 'xxg', 'xxl', 'universal', 'caja');
  v_n := coalesce(array_length(v_pal, 1), 0);
  if v_cod = '' and v_n = 0 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x.j order by x.orden) from (
    select row_number() over (order by k.por_codigo desc, k.aciertos desc, (v_talla is not null and piefirme_app.talla_norm(k.talla) = v_talla) desc,
                                       (v_precio is not null and k.precio_ref is not null and abs(k.precio_ref - v_precio) <= 0.05 * k.precio_ref) desc,
                                       (v_marca is not null and piefirme_app.texto_normalizado(k.marca) = v_marca) desc, (k.estado = 'activo') desc, k.nombre) as orden,
           jsonb_strip_nulls(jsonb_build_object('id', k.id, 'nombre', k.nombre, 'sku', k.sku, 'codigo', k.codigo_barras, 'marca', k.marca, 'talla', k.talla,
             'color', k.color, 'modelo', k.modelo, 'estado', k.estado,
             'motivo', case when k.por_codigo then 'Código casi igual' else 'Nombre parecido' end,
             'misma_talla', v_talla is not null and piefirme_app.talla_norm(k.talla) = v_talla,
             'sin_talla_ambos', v_talla is null and piefirme_app.talla_norm(k.talla) is null,
             'precio_lista', k.precio_lista, 'precio_propuesto', case when k.precio_lista is null then k.precio_prop end,
             'mismo_precio', v_precio is not null and k.precio_ref is not null and abs(k.precio_ref - v_precio) <= 0.05 * k.precio_ref,
             'precio_contradice', v_precio is not null and k.precio_ref is not null and abs(k.precio_ref - v_precio) > 0.25 * k.precio_ref,
             'capturado_en', case when v_ciego then null else (select string_agg(distinct s.nombre, ', ') from piefirme.conteo_capturas cc join piefirme.sedes s on s.id = cc.sede_id where cc.producto_id = k.id) end)) as j
      from (select b.*, coalesce(b.precio_lista, b.precio_prop) as precio_ref from (
              select p.*, (v_cod <> '' and (piefirme_app.codigo_parecido(p.codigo_barras, v_cod) or piefirme_app.codigo_parecido(p.clave_alterna, v_cod) or p.sku = 'PROV-' || v_cod)) as por_codigo,
                     (select count(*) from unnest(v_pal) w where p.nombre_normalizado like '%' || w || '%')::int as aciertos,
                     (select pr.precio from piefirme.precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id is null
                         and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1) as precio_lista,
                     (select o.precio from piefirme.inv_precios_observados o where o.producto_id = p.id and o.organizacion_id = v_org and o.estado <> 'rechazado' order by o.propuesto_en desc limit 1) as precio_prop
                from piefirme.productos p where p.organizacion_id = v_org and p.estado <> 'pausado' and p.tipo = 'venta') b
             where b.por_codigo or (v_n > 0 and b.aciertos >= least(2, v_n) and b.aciertos >= ceil(v_n * 0.6))) k
     order by 1 limit least(greatest(coalesce(p_limite, 8), 1), 20)) x), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_parecidos(text, text, text, text, numeric, int) from public, anon;
grant execute on function piefirme.invm_parecidos(text, text, text, text, numeric, int) to authenticated;

-- ── 4. Búsqueda por nombre por palabras (misma firma que la 357) ──
create or replace function piefirme.invm_buscar_nombre(p_texto text, p_limite int default 15) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid; v_ciego boolean := coalesce((c->>'ciego')::boolean, false);
        v_q text := coalesce(piefirme_app.texto_normalizado(p_texto), ''); v_pal text[]; v_n int; v_hoy date := piefirme_app.hoy_org(v_org);
begin
  if length(v_q) < 3 then return '[]'::jsonb; end if;
  select coalesce(array_agg(distinct w), '{}') into v_pal from unnest(string_to_array(v_q, ' ')) w
   where length(w) >= 2 and w not in ('de', 'la', 'el', 'en', 'y', 'para', 'con', 'del', 'las', 'los', 'por');
  v_n := coalesce(array_length(v_pal, 1), 0);
  if v_n = 0 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(t.j order by t.aciertos desc, t.empieza desc, t.activo desc, t.nombre) from (
    select k.aciertos, k.empieza, k.estado = 'activo' as activo, k.nombre,
           jsonb_strip_nulls(jsonb_build_object('id', k.id, 'nombre', k.nombre, 'sku', k.sku, 'marca', k.marca, 'talla', k.talla, 'color', k.color, 'modelo', k.modelo,
             'codigo', k.codigo_barras, 'tiene_codigo', k.codigo_barras is not null, 'estado', k.estado,
             'precio_lista', (select pr.precio from piefirme.precios pr where pr.producto_id = k.id and pr.item_tipo = 'producto' and pr.sede_id is null
                                 and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1),
             'capturado_en', case when v_ciego then null else (select string_agg(distinct s.nombre, ', ') from piefirme.conteo_capturas cc join piefirme.sedes s on s.id = cc.sede_id where cc.producto_id = k.id) end)) as j
      from (select p.*, (select count(*) from unnest(v_pal) w where p.texto_busca like '%' || w || '%')::int as aciertos,
                   p.nombre_normalizado like v_q || '%' as empieza
              from (select p0.*, coalesce(p0.nombre_normalizado, '') || ' ' || coalesce(piefirme_app.texto_normalizado(p0.marca), '') || ' ' || coalesce(piefirme_app.texto_normalizado(p0.modelo), '')
                           || ' ' || lower(coalesce(p0.sku, '')) || ' ' || lower(coalesce(p0.codigo_barras, '')) as texto_busca
                      from piefirme.productos p0 where p0.organizacion_id = v_org and p0.estado <> 'pausado' and p0.tipo = 'venta') p) k
     -- todas las palabras; con 3 o más se tolera una mal leída (la foto de la etiqueta)
     where k.aciertos >= case when v_n >= 3 then v_n - 1 else v_n end
     order by k.aciertos desc, k.empieza desc, (k.estado = 'activo') desc, k.nombre
     limit least(greatest(coalesce(p_limite, 15), 1), 30)) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_buscar_nombre(text, int) from public, anon;
grant execute on function piefirme.invm_buscar_nombre(text, int) to authenticated;

-- ── 1 y 2. invm_producto_nuevo: candado por organización y rechequeo por descripción y monto ──
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb, p_fabricante text default null, p_confirmo_nuevo boolean default false) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias); v_prov uuid; v_clave text;
        v_original text; v_par record; v_sim jsonb;
begin
  v_org := (c->>'org')::uuid;
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_talla is null or length(btrim(p_talla)) = 0 then raise exception 'elige la talla (o «Sin talla» si el producto no la tiene)' using errcode = '22023'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'la cantidad debe ser cero o más' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero (o déjalo vacío: queda pendiente de precio)' using errcode = '22023'; end if;
  if p_ancho is not null and p_ancho <= 0 then raise exception 'el ancho debe ser mayor que cero' using errcode = '22023'; end if;
  if p_alto is not null and p_alto <= 0 then raise exception 'el alto debe ser mayor que cero' using errcode = '22023'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if p_foto_atras_path is not null and split_part(p_foto_atras_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  -- 456: las altas de una misma clínica van una tras otra (5 sucursales capturando a la vez): lo que otra sucursal acaba de grabar ya se ve abajo.
  perform pg_advisory_xact_lock(hashtextextended('piefirme.invm_producto_nuevo:' || v_org::text, 0));
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or sku = 'PROV-' || v_cod)) then
    raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
  end if;
  if not coalesce(p_confirmo_nuevo, false) then
    -- 455: código que solo difiere en los extremos (el 7 inicial que se pierde, ceros, prefijo del lector) = casi siempre el MISMO producto.
    select p.nombre, coalesce(p.codigo_barras, p.clave_alterna, p.sku) as cod into v_par from piefirme.productos p
     where p.organizacion_id = v_org and p.estado <> 'pausado'
       and (piefirme_app.codigo_parecido(p.codigo_barras, v_cod) or piefirme_app.codigo_parecido(p.clave_alterna, v_cod))
     order by (p.estado = 'activo') desc, p.created_at limit 1;
    if found then
      raise exception 'ese código se parece al de «%» (%) del catálogo: si es el mismo producto, elígelo; si es otro, confírmalo como nuevo', v_par.nombre, v_par.cod using errcode = 'PF409';
    end if;
    -- 456: doble chequeo por DESCRIPCIÓN y MONTO: nombre parecido, misma talla (o ninguno tiene) y un precio que no contradice.
    select e into v_sim from jsonb_array_elements(piefirme.invm_parecidos(null, p_nombre, p_talla, p_fabricante, p_precio, 20)) e
     where (coalesce((e->>'misma_talla')::boolean, false) or coalesce((e->>'sin_talla_ambos')::boolean, false))
       and not coalesce((e->>'precio_contradice')::boolean, false)
     limit 1;
    if v_sim is not null then
      raise exception 'ese producto se parece al de «%» del catálogo: si es el mismo producto, elígelo; si es otro, confírmalo como nuevo',
        (v_sim->>'nombre') || coalesce(', talla ' || (v_sim->>'talla'), '')
          || coalesce(', $' || to_char(coalesce((v_sim->>'precio_lista')::numeric, (v_sim->>'precio_propuesto')::numeric), 'FM999,990.00'), '')
        using errcode = 'PF409';
    end if;
  end if;
  v_original := nullif(left(btrim(coalesce((select e->>'capturado' from jsonb_array_elements(v_inc) e where e->>'campo' = 'nombre_original' limit 1), '')), 200), '');
  -- la sin precio queda marcada para revisión (se ve en rojo en los listados)
  if p_precio is null and not exists (select 1 from jsonb_array_elements(v_inc) e where e->>'campo' = 'precio_pendiente') then
    v_inc := v_inc || jsonb_build_array(jsonb_build_object('campo', 'precio_pendiente', 'mensaje', 'Precio pendiente de revisión: no se capturó precio de la etiqueta.'));
  end if;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path, talla, color, provisional_foto_atras_path, modelo, descripcion_web, medida_ancho, medida_alto, provisional_proveedor, marca, nombre_original)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), btrim(p_talla), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''), p_ancho, p_alto, nullif(left(btrim(coalesce(p_proveedor, '')), 200), ''), nullif(btrim(coalesce(p_fabricante, '')), ''), v_original)
  returning id into v_id;
  -- Proveedor: si ya existe se liga; si es nuevo se DA DE ALTA como proveedor (Administración completa sus datos después).
  if nullif(btrim(coalesce(p_proveedor, '')), '') is not null then
    v_clave := upper(left(piefirme.proveedor_norm(p_proveedor), 12));
    select id into v_prov from piefirme.proveedores where organizacion_id = v_org and (lower(btrim(nombre)) = lower(btrim(p_proveedor)) or (v_clave is not null and clave = v_clave)) order by activo desc, created_at limit 1;
    if v_prov is null and v_clave is not null then
      insert into piefirme.proveedores (organizacion_id, clave, nombre, categoria) values (v_org, v_clave, left(btrim(p_proveedor), 200), 'insumos')
      on conflict (organizacion_id, clave) do nothing returning id into v_prov;
      if v_prov is null then select id into v_prov from piefirme.proveedores where organizacion_id = v_org and clave = v_clave; end if;
    end if;
    if v_prov is not null then
      insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values (v_org, v_prov, v_id) on conflict (proveedor_id, producto_id) do nothing;
    end if;
  end if;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, foto_atras_path, precio_observado, inconsistencias)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, nullif(btrim(coalesce(p_foto_atras_path, '')), ''), p_precio, v_inc);
  if p_precio is not null then
    insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
    values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  end if;
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional', 'con_inconsistencia', jsonb_array_length(v_inc) > 0, 'precio_pendiente', p_precio is null);
end $$;

revoke all on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text, boolean) from public, anon;
grant execute on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text, boolean) to authenticated;

notify pgrst, 'reload schema';
