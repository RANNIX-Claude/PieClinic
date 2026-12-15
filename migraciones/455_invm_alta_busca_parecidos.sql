-- 455 · Alta de producto nuevo en el inventario móvil: buscar antes de crear (decisión del dueño, 2026-12-15).
-- En el inventario inicial casi la mitad de lo capturado entró como provisional, y varios eran productos que YA estaban en el catálogo
-- (o que la otra sucursal ya había dado de alta): códigos leídos sin el 7 inicial o con el prefijo del lector («]C1…»), y productos sin
-- código que cada captura daba de alta con un código interno nuevo. El escaneo (invm_buscar) ya tolera esos dígitos, pero el ALTA no:
-- solo rechazaba un código idéntico. Ahora:
--   1. piefirme_app.codigo_parecido(a, b): misma regla tolerante que invm_buscar (ceros a la izquierda; con 10+ dígitos, uno contenido al
--      inicio o al final del otro) más el prefijo de simbología del lector (]C1, ]E0…). Los códigos internos INT- solo cuentan si son idénticos.
--   2. piefirme.invm_parecidos(código, nombre, talla, marca): los productos del CATÁLOGO DEL GRUPO (de todas las sucursales) que se parecen,
--      por código o por nombre (palabras en común), con su talla, marca, precio de catálogo y en qué sucursales ya se capturó (no a ciegas).
--      La app los muestra («¿Es alguno de estos?») antes de dar de alta.
--   3. piefirme.invm_producto_nuevo gana p_confirmo_nuevo (por omisión false): con un código parecido a uno del catálogo no da de alta
--      hasta que la persona confirma que es otro producto. Lo demás igual que la 435.
-- No toca ningún dato existente: capturas, productos y precios quedan como están.

create or replace function piefirme_app.sin_prefijo_lector(p text) returns text
language sql immutable parallel safe as $$ select regexp_replace(btrim(coalesce(p, '')), '^\][A-Za-z][0-9]', '') $$;

create or replace function piefirme_app.codigo_parecido(p_a text, p_b text) returns boolean
language sql immutable parallel safe as $$
  with x as (select piefirme_app.sin_prefijo_lector(p_a) a, piefirme_app.sin_prefijo_lector(p_b) b)
  select coalesce((select case
    when a = '' or b = '' then false
    when a = b then true
    when upper(a) like 'INT-%' or upper(b) like 'INT-%' or upper(a) like 'PROV-INT-%' or upper(b) like 'PROV-INT-%' then false
    when ltrim(a, '0') = ltrim(b, '0') and ltrim(a, '0') <> '' then true
    when a ~ '^[0-9]{10,}$' and b ~ '^[0-9]{10,}$' then (a like '%' || b or b like '%' || a or a like b || '%' or b like a || '%')
    else false end from x), false)
$$;

-- Talla comparable: CH/CHICA/S, M/MD/MED, G/GD/GDE/L, XG/XL, XXG/XXL; «Única», «Sin talla» o vacía = sin talla.
create or replace function piefirme_app.talla_norm(p text) returns text
language sql immutable parallel safe as $$
  select case t when '' then null when 'UNICA' then null when 'UNI' then null when 'UNIVERSAL' then null when 'SIN TALLA' then null
    when 'CH' then 'CH' when 'CHICA' then 'CH' when 'CHICO' then 'CH' when 'S' then 'CH' when 'XCH' then 'XCH' when 'XS' then 'XCH'
    when 'M' then 'M' when 'MD' then 'M' when 'MED' then 'M' when 'MEDIANA' then 'M' when 'MEDIANO' then 'M'
    when 'G' then 'G' when 'GD' then 'G' when 'GDE' then 'G' when 'GRANDE' then 'G' when 'L' then 'G'
    when 'XG' then 'XG' when 'XL' then 'XG' when 'EX' then 'XG' when 'XXG' then 'XXG' when 'XXL' then 'XXG' else t end
  from (select upper(coalesce(piefirme_app.texto_normalizado(p), '')) t) s
$$;

revoke all on function piefirme_app.sin_prefijo_lector(text), piefirme_app.codigo_parecido(text, text), piefirme_app.talla_norm(text) from public, anon;
grant execute on function piefirme_app.sin_prefijo_lector(text), piefirme_app.codigo_parecido(text, text), piefirme_app.talla_norm(text) to authenticated;

create or replace function piefirme.invm_parecidos(p_codigo text default null, p_nombre text default null, p_talla text default null, p_marca text default null, p_limite int default 8)
returns jsonb language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid; v_ciego boolean := coalesce((c->>'ciego')::boolean, false);
        v_cod text := btrim(coalesce(p_codigo, '')); v_pal text[]; v_n int; v_talla text := piefirme_app.talla_norm(p_talla);
        v_marca text := piefirme_app.texto_normalizado(p_marca); v_hoy date := piefirme_app.hoy_org(v_org);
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
                                       (v_marca is not null and piefirme_app.texto_normalizado(k.marca) = v_marca) desc, (k.estado = 'activo') desc, k.nombre) as orden,
           jsonb_strip_nulls(jsonb_build_object('id', k.id, 'nombre', k.nombre, 'sku', k.sku, 'codigo', k.codigo_barras, 'marca', k.marca, 'talla', k.talla,
             'color', k.color, 'modelo', k.modelo, 'estado', k.estado,
             'motivo', case when k.por_codigo then 'Código casi igual' else 'Nombre parecido' end,
             'misma_talla', v_talla is not null and piefirme_app.talla_norm(k.talla) = v_talla,
             'precio_lista', (select pr.precio from piefirme.precios pr where pr.producto_id = k.id and pr.item_tipo = 'producto' and pr.sede_id is null
                                 and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1),
             'capturado_en', case when v_ciego then null else (select string_agg(distinct s.nombre, ', ') from piefirme.conteo_capturas cc join piefirme.sedes s on s.id = cc.sede_id where cc.producto_id = k.id) end)) as j
      from (select p.*, (v_cod <> '' and (piefirme_app.codigo_parecido(p.codigo_barras, v_cod) or piefirme_app.codigo_parecido(p.clave_alterna, v_cod) or p.sku = 'PROV-' || v_cod)) as por_codigo,
                   (select count(*) from unnest(v_pal) w where p.nombre_normalizado like '%' || w || '%')::int as aciertos
              from piefirme.productos p where p.organizacion_id = v_org and p.estado <> 'pausado' and p.tipo = 'venta') k
     where k.por_codigo or (v_n > 0 and k.aciertos >= least(2, v_n) and k.aciertos >= ceil(v_n * 0.6))
     order by 1 limit least(greatest(coalesce(p_limite, 8), 1), 20)) x), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_parecidos(text, text, text, text, int) from public, anon;
grant execute on function piefirme.invm_parecidos(text, text, text, text, int) to authenticated;

-- invm_producto_nuevo con p_confirmo_nuevo (se quita la firma anterior para no dejar dos versiones)
drop function if exists piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text);

create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb, p_fabricante text default null, p_confirmo_nuevo boolean default false) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias); v_prov uuid; v_clave text;
        v_original text; v_par record;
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
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or sku = 'PROV-' || v_cod)) then
    raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
  end if;
  -- 455: un código que solo difiere en dígitos de los extremos (el 7 inicial que se pierde, ceros, prefijo del lector) es casi siempre el MISMO
  -- producto: no se da de alta sin que la persona confirme que es otro (la app le muestra antes los parecidos con invm_parecidos).
  if not coalesce(p_confirmo_nuevo, false) then
    select p.nombre, coalesce(p.codigo_barras, p.clave_alterna, p.sku) as cod into v_par from piefirme.productos p
     where p.organizacion_id = v_org and p.estado <> 'pausado'
       and (piefirme_app.codigo_parecido(p.codigo_barras, v_cod) or piefirme_app.codigo_parecido(p.clave_alterna, v_cod))
     order by (p.estado = 'activo') desc, p.created_at limit 1;
    if found then
      raise exception 'ese código se parece al de «%» (%) del catálogo: si es el mismo producto, elígelo; si es otro, confírmalo como nuevo', v_par.nombre, v_par.cod using errcode = 'PF409';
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
