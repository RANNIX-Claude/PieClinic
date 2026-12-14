-- 332 · GRAN PRODUCTO (modelo) con variantes · FUNCIONES de alta y edición (todas las escrituras).
-- SECURITY DEFINER con comprobación explícita de organización, rol y clínica activa (igual que pedidos especiales, 321). Solo administrador y supervisor.
-- Ninguna es ejecutable por anon. Las variantes son filas de `productos`: sus triggers (folio PRD, bitácora t_aud) corren igual.

-- ───────────────────────────── ayudas internas ─────────────────────────────
create or replace function piefirme_app.modelo_exigir_alta() returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then
    raise exception 'solo administración y supervisión dan de alta modelos y variantes' using errcode = '42501';
  end if;
  if not piefirme_app.org_activa() then raise exception 'la clínica está en solo lectura' using errcode = '42501'; end if;
  return piefirme_app.org_id();
end $$;

-- Texto libre → valor limpio (sin espacios dobles); null si queda vacío.
create or replace function piefirme_app.valor_variante(p_texto text) returns text
language sql immutable as $$ select nullif(regexp_replace(btrim(coalesce(p_texto, '')), '\s+', ' ', 'g'), '') $$;

-- Valor canónico de un color o talla: respeta la escritura del catálogo de la organización; si es nuevo lo agrega (tallas en mayúsculas, colores con inicial mayúscula).
create or replace function piefirme_app.variante_canonica(p_org uuid, p_eje text, p_texto text) returns text
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v text := piefirme_app.valor_variante(p_texto); c text;
begin
  if v is null then return null; end if;
  select valor into c from piefirme.variante_valores where organizacion_id = p_org and eje = p_eje and lower(valor) = lower(v);
  if c is not null then return c; end if;
  c := case when p_eje = 'talla' then upper(v) else upper(left(v, 1)) || substr(v, 2) end;
  insert into piefirme.variante_valores (organizacion_id, eje, valor) values (p_org, p_eje, c) on conflict do nothing;
  return c;
end $$;

-- Abreviatura para el SKU: sin acentos ni símbolos, en mayúsculas.
create or replace function piefirme_app.abrev_variante(p text, p_largo integer default null) returns text
language sql immutable as $$
  select upper(case when p_largo is null then x else left(x, p_largo) end)
    from (select regexp_replace(translate(lower(coalesce(p, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]', '', 'g') as x) t $$;

create or replace function piefirme_app.sku_variante(p_codigo text, p_color text, p_talla text) returns text
language sql immutable as $$
  select concat_ws('-', nullif(piefirme_app.abrev_variante(p_codigo), ''), nullif(piefirme_app.abrev_variante(p_color, 3), ''),
                   nullif(replace(upper(regexp_replace(translate(lower(coalesce(p_talla, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9.]', '', 'g')), '.', '-'), '')) $$;

create or replace function piefirme_app.nombre_variante(p_nombre text, p_color text, p_talla text) returns text
language sql immutable as $$ select concat_ws(' · ', p_nombre, p_color, p_talla) $$;

-- Código de barras INTERNO (EAN-13 que empieza con 29: rango de uso de la tienda) con consecutivo por organización.
create or replace function piefirme_app.ean_interno(p_org uuid) returns text
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare n integer; c text; s integer; i integer;
begin
  loop
    insert into piefirme.contadores_catalogo (organizacion_id, tipo, ultimo) values (p_org, 'ean_interno', 1)
    on conflict (organizacion_id, tipo) do update set ultimo = piefirme.contadores_catalogo.ultimo + 1 returning ultimo into n;
    c := '29' || lpad(n::text, 10, '0'); s := 0;
    for i in 1..12 loop s := s + substr(c, i, 1)::int * case when i % 2 = 0 then 3 else 1 end; end loop;
    c := c || ((10 - s % 10) % 10)::text;
    exit when not exists (select 1 from piefirme.productos where organizacion_id = p_org and codigo_barras = c);
  end loop;
  return c;
end $$;

-- Fija el precio de lista (con IVA) de un producto como versión nueva en `precios` (el anterior queda en el histórico; nunca se sobrescribe).
create or replace function piefirme_app.precio_producto_fijar(p_org uuid, p_producto uuid, p_precio numeric, p_motivo text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_hoy date := piefirme_app.hoy_org(p_org); v_act piefirme.precios%rowtype;
begin
  if p_precio is null then return; end if;
  if p_precio < 0 then raise exception 'el precio no puede ser negativo' using errcode = '22023'; end if;
  select * into v_act from piefirme.precios
   where organizacion_id = p_org and item_tipo = 'producto' and producto_id = p_producto and sede_id is null and vigente_hasta is null;
  if found then
    if v_act.precio = p_precio then return; end if;
    if v_act.vigente_desde >= v_hoy then
      raise exception 'el producto % ya cambió de precio hoy: corrígelo mañana o desde el catálogo', (select sku from piefirme.productos where id = p_producto) using errcode = 'PF409';
    end if;
  end if;
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, sede_id, vigente_desde, precio, tipo_precio, motivo)
  values (p_org, 'producto', p_producto, null, v_hoy, p_precio, 'fijo', left(coalesce(p_motivo, 'Modelo'), 200));
end $$;

-- Inserta variantes de un modelo. p_variantes: [{ "color": "Negro", "talla": "26", "sku"?: "...", "codigo_barras"?: "...", "precio"?: 1200 }]
-- Sin sku → se arma (MODELO-COL-TALLA, con sufijo si ya existe); sin código → interno si p_barras = 'interno'; sin precio → hereda el precio base del modelo.
create or replace function piefirme_app.modelo_insertar_variantes(p_modelo piefirme.producto_modelos, p_variantes jsonb, p_barras text) returns text[]
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v jsonb; v_color text; v_talla text; v_sku text; v_base text; v_cb text; v_precio numeric; v_id uuid; v_n integer; v_skus text[] := '{}'; v_vistos text[] := '{}';
begin
  if p_variantes is null or jsonb_typeof(p_variantes) <> 'array' or jsonb_array_length(p_variantes) = 0 then raise exception 'no hay variantes por crear' using errcode = '22023'; end if;
  if jsonb_array_length(p_variantes) > 400 then raise exception 'son demasiadas variantes de una vez (máximo 400)' using errcode = '22023'; end if;
  for v in select * from jsonb_array_elements(p_variantes) loop
    v_color := case when p_modelo.eje_color then piefirme_app.variante_canonica(p_modelo.organizacion_id, 'color', v ->> 'color') end;
    v_talla := case when p_modelo.eje_talla then piefirme_app.variante_canonica(p_modelo.organizacion_id, 'talla', v ->> 'talla') end;
    if p_modelo.eje_color and v_color is null then raise exception 'falta el color de una variante' using errcode = '22023'; end if;
    if p_modelo.eje_talla and v_talla is null then raise exception 'falta la talla de una variante' using errcode = '22023'; end if;
    if lower(coalesce(v_color, '') || '|' || coalesce(v_talla, '')) = any (v_vistos) then
      raise exception 'la combinación % / % está repetida', coalesce(v_color, '—'), coalesce(v_talla, '—') using errcode = '22023';
    end if;
    v_vistos := v_vistos || lower(coalesce(v_color, '') || '|' || coalesce(v_talla, ''));
    if exists (select 1 from piefirme.productos where organizacion_id = p_modelo.organizacion_id and modelo_id = p_modelo.id
                  and lower(coalesce(color, '')) = lower(coalesce(v_color, '')) and lower(coalesce(talla, '')) = lower(coalesce(v_talla, '')) and estado <> 'pausado') then
      raise exception 'la variante % / % ya existe en el modelo %', coalesce(v_color, '—'), coalesce(v_talla, '—'), p_modelo.codigo using errcode = 'PF409';
    end if;
    -- SKU
    v_sku := piefirme_app.valor_variante(v ->> 'sku');
    if v_sku is not null then
      if exists (select 1 from piefirme.productos where organizacion_id = p_modelo.organizacion_id and sku = v_sku) then
        raise exception 'el SKU % ya existe', v_sku using errcode = 'PF409';
      end if;
    else
      v_base := piefirme_app.sku_variante(p_modelo.codigo, v_color, v_talla); v_sku := v_base; v_n := 1;
      while exists (select 1 from piefirme.productos where organizacion_id = p_modelo.organizacion_id and sku = v_sku) loop v_n := v_n + 1; v_sku := v_base || '-' || v_n; end loop;
    end if;
    -- código de barras
    v_cb := piefirme_app.valor_variante(v ->> 'codigo_barras');
    if v_cb is not null then
      if exists (select 1 from piefirme.productos where organizacion_id = p_modelo.organizacion_id and codigo_barras = v_cb and estado <> 'pausado') then
        raise exception 'el código de barras % ya lo tiene otro producto', v_cb using errcode = 'PF409';
      end if;
    elsif coalesce(p_barras, 'interno') = 'interno' then
      v_cb := piefirme_app.ean_interno(p_modelo.organizacion_id);
    end if;
    -- precio propio (opcional): si no hay, hereda el del modelo
    v_precio := nullif(v ->> 'precio', '')::numeric;
    if v_precio is not null and v_precio < 0 then raise exception 'el precio no puede ser negativo' using errcode = '22023'; end if;
    v_id := gen_random_uuid();
    insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, marca, tipo, iva_tipo, estado, modelo_id, color, talla, precio_hereda, origen)
    values (v_id, p_modelo.organizacion_id, v_sku, v_cb, piefirme_app.nombre_variante(p_modelo.nombre, v_color, v_talla), p_modelo.categoria, p_modelo.marca,
            p_modelo.tipo, p_modelo.iva_tipo, 'activo', p_modelo.id, v_color, v_talla, v_precio is null, 'modelo');
    perform piefirme_app.precio_producto_fijar(p_modelo.organizacion_id, v_id, coalesce(v_precio, p_modelo.precio_base), case when v_precio is null then 'Precio base del modelo ' || p_modelo.codigo else 'Precio propio de la variante' end);
    v_skus := v_skus || v_sku;
  end loop;
  return v_skus;
end $$;

-- ───────────────────────────── alta del modelo con sus variantes (una transacción) ─────────────────────────────
-- p_datos: { codigo, nombre, marca?, categoria?, descripcion?, precio_base?, iva_tipo?, tipo?, eje_color, eje_talla, datos_prueba? }
create or replace function piefirme.modelo_crear(p_datos jsonb, p_variantes jsonb, p_barras text default 'interno') returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.modelo_exigir_alta(); m piefirme.producto_modelos%rowtype; v_skus text[];
begin
  if p_barras not in ('interno', 'ninguno') then raise exception 'p_barras debe ser interno o ninguno' using errcode = '22023'; end if;
  m.id := gen_random_uuid(); m.organizacion_id := v_org;
  m.codigo := piefirme_app.valor_variante(p_datos ->> 'codigo');
  m.nombre := piefirme_app.valor_variante(p_datos ->> 'nombre');
  if m.codigo is null then raise exception 'el ID del modelo es obligatorio' using errcode = '22023'; end if;
  if m.nombre is null then raise exception 'el nombre del modelo es obligatorio' using errcode = '22023'; end if;
  m.marca := piefirme_app.valor_variante(p_datos ->> 'marca');
  m.categoria := coalesce(piefirme_app.valor_variante(p_datos ->> 'categoria'), 'General');
  m.descripcion := piefirme_app.valor_variante(p_datos ->> 'descripcion');
  m.precio_base := nullif(p_datos ->> 'precio_base', '')::numeric;
  if m.precio_base is not null and m.precio_base < 0 then raise exception 'el precio base no puede ser negativo' using errcode = '22023'; end if;
  m.iva_tipo := coalesce(nullif(p_datos ->> 'iva_tipo', ''), '16');
  m.tipo := coalesce(nullif(p_datos ->> 'tipo', ''), 'venta');
  m.eje_color := coalesce((p_datos ->> 'eje_color')::boolean, false);
  m.eje_talla := coalesce((p_datos ->> 'eje_talla')::boolean, false);
  m.datos_prueba := coalesce((p_datos ->> 'datos_prueba')::boolean, false);
  if not (m.eje_color or m.eje_talla) then raise exception 'el modelo necesita al menos un eje de variante: color, talla o ambos' using errcode = '22023'; end if;
  if exists (select 1 from piefirme.producto_modelos where organizacion_id = v_org and lower(codigo) = lower(m.codigo)) then
    raise exception 'ya existe un modelo con el ID %', m.codigo using errcode = 'PF409';
  end if;
  insert into piefirme.producto_modelos (id, organizacion_id, codigo, nombre, marca, categoria, descripcion, precio_base, iva_tipo, tipo, eje_color, eje_talla, datos_prueba, creado_por)
  values (m.id, v_org, m.codigo, m.nombre, m.marca, m.categoria, m.descripcion, m.precio_base, m.iva_tipo, m.tipo, m.eje_color, m.eje_talla, m.datos_prueba, auth.uid())
  returning * into m;
  v_skus := piefirme_app.modelo_insertar_variantes(m, p_variantes, p_barras);
  return jsonb_build_object('modelo_id', m.id, 'folio', m.folio, 'codigo', m.codigo, 'variantes', coalesce(array_length(v_skus, 1), 0), 'skus', to_jsonb(v_skus));
end $$;

-- Agrega variantes sueltas a un modelo existente (p_variantes como en modelo_crear).
create or replace function piefirme.modelo_variantes_agregar(p_modelo uuid, p_variantes jsonb, p_barras text default 'interno') returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.modelo_exigir_alta(); m piefirme.producto_modelos%rowtype; v_skus text[];
begin
  select * into m from piefirme.producto_modelos where id = p_modelo and organizacion_id = v_org for update;
  if not found then raise exception 'modelo inexistente' using errcode = 'PF404'; end if;
  if m.estado = 'pausado' then raise exception 'el modelo está pausado: reactívalo para agregar variantes' using errcode = 'PF409'; end if;
  v_skus := piefirme_app.modelo_insertar_variantes(m, p_variantes, p_barras);
  return jsonb_build_object('variantes', coalesce(array_length(v_skus, 1), 0), 'skus', to_jsonb(v_skus));
end $$;

-- Genera las combinaciones color × talla que FALTAN (las que ya existen se omiten). Útil al sumar un color o una talla nueva al modelo.
create or replace function piefirme.modelo_variantes_generar(p_modelo uuid, p_colores text[], p_tallas text[], p_barras text default 'interno') returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.modelo_exigir_alta(); m piefirme.producto_modelos%rowtype; v_cols text[]; v_tals text[]; c text; t text; v_lista jsonb := '[]'; v_omitidas integer := 0; v_skus text[] := '{}';
begin
  select * into m from piefirme.producto_modelos where id = p_modelo and organizacion_id = v_org for update;
  if not found then raise exception 'modelo inexistente' using errcode = 'PF404'; end if;
  if m.estado = 'pausado' then raise exception 'el modelo está pausado: reactívalo para agregar variantes' using errcode = 'PF409'; end if;
  v_cols := case when m.eje_color then (select array_agg(distinct piefirme_app.variante_canonica(v_org, 'color', x)) from unnest(p_colores) x where piefirme_app.valor_variante(x) is not null) else array[null::text] end;
  v_tals := case when m.eje_talla then (select array_agg(distinct piefirme_app.variante_canonica(v_org, 'talla', x)) from unnest(p_tallas) x where piefirme_app.valor_variante(x) is not null) else array[null::text] end;
  if m.eje_color and coalesce(array_length(v_cols, 1), 0) = 0 then raise exception 'indica al menos un color' using errcode = '22023'; end if;
  if m.eje_talla and coalesce(array_length(v_tals, 1), 0) = 0 then raise exception 'indica al menos una talla' using errcode = '22023'; end if;
  foreach c in array v_cols loop
    foreach t in array v_tals loop
      if exists (select 1 from piefirme.productos where organizacion_id = v_org and modelo_id = p_modelo
                  and lower(coalesce(color, '')) = lower(coalesce(c, '')) and lower(coalesce(talla, '')) = lower(coalesce(t, '')) and estado <> 'pausado') then
        v_omitidas := v_omitidas + 1;
      else
        v_lista := v_lista || jsonb_build_array(jsonb_build_object('color', c, 'talla', t));
      end if;
    end loop;
  end loop;
  if jsonb_array_length(v_lista) > 0 then v_skus := piefirme_app.modelo_insertar_variantes(m, v_lista, p_barras); end if;
  return jsonb_build_object('creadas', coalesce(array_length(v_skus, 1), 0), 'omitidas', v_omitidas, 'skus', to_jsonb(v_skus));
end $$;

-- ───────────────────────────── edición del modelo ─────────────────────────────
-- p_datos (solo lo que cambia): codigo, nombre, marca, categoria, descripcion, precio_base, iva_tipo, estado ('activo'|'pausado'), aplicar_a_todas (true: todas las variantes pasan a heredar el precio base).
-- Los ejes (color/talla) no se cambian una vez creado el modelo. Si cambia el precio base, lo heredan las variantes que no tienen precio propio.
create or replace function piefirme.modelo_actualizar(p_modelo uuid, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.modelo_exigir_alta(); m piefirme.producto_modelos%rowtype; o piefirme.producto_modelos%rowtype; r record; v_n integer := 0; v_todas boolean := coalesce((p_datos ->> 'aplicar_a_todas')::boolean, false);
begin
  select * into o from piefirme.producto_modelos where id = p_modelo and organizacion_id = v_org for update;
  if not found then raise exception 'modelo inexistente' using errcode = 'PF404'; end if;
  m := o;
  if p_datos ? 'codigo' then m.codigo := piefirme_app.valor_variante(p_datos ->> 'codigo'); end if;
  if p_datos ? 'nombre' then m.nombre := piefirme_app.valor_variante(p_datos ->> 'nombre'); end if;
  if p_datos ? 'marca' then m.marca := piefirme_app.valor_variante(p_datos ->> 'marca'); end if;
  if p_datos ? 'categoria' then m.categoria := coalesce(piefirme_app.valor_variante(p_datos ->> 'categoria'), 'General'); end if;
  if p_datos ? 'descripcion' then m.descripcion := piefirme_app.valor_variante(p_datos ->> 'descripcion'); end if;
  if p_datos ? 'iva_tipo' then m.iva_tipo := p_datos ->> 'iva_tipo'; end if;
  if p_datos ? 'precio_base' then m.precio_base := nullif(p_datos ->> 'precio_base', '')::numeric; end if;
  if p_datos ? 'estado' then m.estado := p_datos ->> 'estado'; end if;
  if m.codigo is null or m.nombre is null then raise exception 'el ID y el nombre del modelo son obligatorios' using errcode = '22023'; end if;
  if m.precio_base is not null and m.precio_base < 0 then raise exception 'el precio base no puede ser negativo' using errcode = '22023'; end if;
  if m.estado not in ('activo', 'pausado') then raise exception 'estado inválido' using errcode = '22023'; end if;
  if lower(m.codigo) <> lower(o.codigo) and exists (select 1 from piefirme.producto_modelos where organizacion_id = v_org and lower(codigo) = lower(m.codigo) and id <> o.id) then
    raise exception 'ya existe un modelo con el ID %', m.codigo using errcode = 'PF409';
  end if;
  update piefirme.producto_modelos set codigo = m.codigo, nombre = m.nombre, marca = m.marca, categoria = m.categoria, descripcion = m.descripcion,
         iva_tipo = m.iva_tipo, precio_base = m.precio_base, estado = m.estado where id = o.id;
  -- propaga a las variantes: código (texto), línea, marca, IVA; el nombre solo a las que nacieron del modelo
  update piefirme.productos set modelo = m.codigo, categoria = m.categoria, marca = m.marca, iva_tipo = m.iva_tipo where modelo_id = o.id and organizacion_id = v_org;
  if m.nombre is distinct from o.nombre then
    update piefirme.productos set nombre = piefirme_app.nombre_variante(m.nombre, color, talla) where modelo_id = o.id and organizacion_id = v_org and origen = 'modelo';
  end if;
  if m.estado is distinct from o.estado then
    update piefirme.productos set estado = case when m.estado = 'pausado' then 'pausado' else 'activo' end
     where modelo_id = o.id and organizacion_id = v_org and (m.estado = 'pausado' and estado <> 'pausado' or m.estado = 'activo' and estado = 'pausado');
  end if;
  if m.precio_base is distinct from o.precio_base or v_todas then
    if v_todas then update piefirme.productos set precio_hereda = true where modelo_id = o.id and organizacion_id = v_org; end if;
    if m.precio_base is not null then
      for r in select id from piefirme.productos where modelo_id = o.id and organizacion_id = v_org and precio_hereda and estado <> 'pausado' loop
        perform piefirme_app.precio_producto_fijar(v_org, r.id, m.precio_base, 'Precio base del modelo ' || m.codigo); v_n := v_n + 1;
      end loop;
    end if;
  end if;
  return jsonb_build_object('modelo_id', o.id, 'precios_actualizados', v_n);
end $$;

-- ───────────────────────────── edición de una variante ─────────────────────────────
-- p_datos (solo lo que cambia): sku, codigo_barras (null = quitarlo), precio (null = vuelve a heredar el del modelo), estado ('activo'|'pausado'), color, talla.
create or replace function piefirme.variante_guardar(p_producto uuid, p_datos jsonb) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.modelo_exigir_alta(); p piefirme.productos%rowtype; m piefirme.producto_modelos%rowtype;
        v_sku text; v_cb text; v_color text; v_talla text; v_precio numeric;
begin
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org for update;
  if not found or p.modelo_id is null then raise exception 'variante inexistente' using errcode = 'PF404'; end if;
  select * into m from piefirme.producto_modelos where id = p.modelo_id;
  v_sku := p.sku; v_cb := p.codigo_barras; v_color := p.color; v_talla := p.talla;
  if p_datos ? 'sku' then
    v_sku := piefirme_app.valor_variante(p_datos ->> 'sku');
    if v_sku is null then raise exception 'el SKU no puede quedar vacío' using errcode = '22023'; end if;
    if v_sku <> p.sku and exists (select 1 from piefirme.productos where organizacion_id = v_org and sku = v_sku) then raise exception 'el SKU % ya existe', v_sku using errcode = 'PF409'; end if;
  end if;
  if p_datos ? 'codigo_barras' then
    v_cb := piefirme_app.valor_variante(p_datos ->> 'codigo_barras');
    if v_cb is not null and v_cb is distinct from p.codigo_barras
       and exists (select 1 from piefirme.productos where organizacion_id = v_org and codigo_barras = v_cb and estado <> 'pausado' and id <> p.id) then
      raise exception 'el código de barras % ya lo tiene otro producto', v_cb using errcode = 'PF409';
    end if;
  end if;
  if p_datos ? 'color' and m.eje_color then v_color := piefirme_app.variante_canonica(v_org, 'color', p_datos ->> 'color'); if v_color is null then raise exception 'falta el color' using errcode = '22023'; end if; end if;
  if p_datos ? 'talla' and m.eje_talla then v_talla := piefirme_app.variante_canonica(v_org, 'talla', p_datos ->> 'talla'); if v_talla is null then raise exception 'falta la talla' using errcode = '22023'; end if; end if;
  if (v_color is distinct from p.color or v_talla is distinct from p.talla) and exists (
       select 1 from piefirme.productos where organizacion_id = v_org and modelo_id = p.modelo_id and id <> p.id and estado <> 'pausado'
          and lower(coalesce(color, '')) = lower(coalesce(v_color, '')) and lower(coalesce(talla, '')) = lower(coalesce(v_talla, ''))) then
    raise exception 'ya existe otra variante % / % en el modelo', coalesce(v_color, '—'), coalesce(v_talla, '—') using errcode = 'PF409';
  end if;
  update piefirme.productos set sku = v_sku, codigo_barras = v_cb, color = v_color, talla = v_talla,
         nombre = case when origen = 'modelo' then piefirme_app.nombre_variante(m.nombre, v_color, v_talla) else nombre end,
         estado = coalesce(case when p_datos ? 'estado' and (p_datos ->> 'estado') in ('activo', 'pausado') then p_datos ->> 'estado' end, estado)
   where id = p.id;
  if p_datos ? 'precio' then
    v_precio := nullif(p_datos ->> 'precio', '')::numeric;
    if v_precio is null then
      update piefirme.productos set precio_hereda = true where id = p.id;
      perform piefirme_app.precio_producto_fijar(v_org, p.id, m.precio_base, 'Vuelve al precio base del modelo ' || m.codigo);
    else
      update piefirme.productos set precio_hereda = false where id = p.id;
      perform piefirme_app.precio_producto_fijar(v_org, p.id, v_precio, 'Precio propio de la variante');
    end if;
  end if;
end $$;

-- ───────────────────────────── inventario por sucursal de las variantes de un modelo ─────────────────────────────
-- p_lineas: [{ "producto_id", "sede_id", "existencia"?: n (se SUMA como entrada «ajuste» con la leyenda de alta), "minimo"?, "maximo"? (null = sin máximo), "ubicacion"? }]
-- Da de alta la variante en la sucursal (existencia 0 si no se indica) y fija mínimo, máximo y ubicación. La existencia solo entra por kardex (movimiento), como siempre.
create or replace function piefirme.inventario_variantes_guardar(p_modelo uuid, p_lineas jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.modelo_exigir_alta(); m piefirme.producto_modelos%rowtype; l jsonb; v_prod uuid; v_sede uuid; v_exist numeric; v_min numeric; v_max numeric; v_ubic text;
        v_lineas integer := 0; v_mov integer := 0; v_sku text;
begin
  select * into m from piefirme.producto_modelos where id = p_modelo and organizacion_id = v_org;
  if not found then raise exception 'modelo inexistente' using errcode = 'PF404'; end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'no hay renglones por guardar' using errcode = '22023'; end if;
  for l in select * from jsonb_array_elements(p_lineas) loop
    v_prod := (l ->> 'producto_id')::uuid; v_sede := (l ->> 'sede_id')::uuid;
    select sku into v_sku from piefirme.productos where id = v_prod and organizacion_id = v_org and modelo_id = p_modelo;
    if not found then raise exception 'la variante no pertenece al modelo' using errcode = 'PF404'; end if;
    if not exists (select 1 from piefirme.sedes where id = v_sede and organizacion_id = v_org and activa) then raise exception 'sucursal inexistente o inactiva' using errcode = 'PF404'; end if;
    if not piefirme_app.puede_sede(v_sede) then raise exception 'no tienes acceso a esa sucursal' using errcode = '42501'; end if;
    v_exist := nullif(l ->> 'existencia', '')::numeric;
    if v_exist is not null and v_exist < 0 then raise exception 'la existencia inicial no puede ser negativa (%)', v_sku using errcode = '22023'; end if;
    v_min := nullif(l ->> 'minimo', '')::numeric; v_max := nullif(l ->> 'maximo', '')::numeric; v_ubic := piefirme_app.valor_variante(l ->> 'ubicacion');
    if v_min is not null and v_min < 0 then raise exception 'el mínimo no puede ser negativo (%)', v_sku using errcode = '22023'; end if;
    if v_max is not null and v_max < coalesce(v_min, (select minimo from piefirme.inventario_sede where sede_id = v_sede and producto_id = v_prod), 0) then
      raise exception 'el máximo no puede ser menor que el mínimo (%)', v_sku using errcode = '22023';
    end if;
    insert into piefirme.inventario_sede as i (organizacion_id, sede_id, producto_id, minimo, maximo, ubicacion)
    values (v_org, v_sede, v_prod, coalesce(v_min, 0), v_max, v_ubic)
    on conflict (sede_id, producto_id) do update
      set minimo = coalesce(v_min, i.minimo),
          maximo = case when l ? 'maximo' then v_max else i.maximo end,
          ubicacion = case when l ? 'ubicacion' then v_ubic else i.ubicacion end;
    v_lineas := v_lineas + 1;
    if v_exist is not null and v_exist > 0 then
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
      values (v_org, v_sede, v_prod, 'ajuste', v_exist, 'alta_modelo', m.id, m.folio, 'Existencia inicial al dar de alta la variante en la sucursal (modelo ' || m.codigo || ')');
      v_mov := v_mov + 1;
    end if;
  end loop;
  return jsonb_build_object('renglones', v_lineas, 'movimientos', v_mov);
end $$;

revoke all on function piefirme.modelo_crear(jsonb, jsonb, text), piefirme.modelo_variantes_agregar(uuid, jsonb, text), piefirme.modelo_variantes_generar(uuid, text[], text[], text),
  piefirme.modelo_actualizar(uuid, jsonb), piefirme.variante_guardar(uuid, jsonb), piefirme.inventario_variantes_guardar(uuid, jsonb) from public, anon;
grant execute on function piefirme.modelo_crear(jsonb, jsonb, text), piefirme.modelo_variantes_agregar(uuid, jsonb, text), piefirme.modelo_variantes_generar(uuid, text[], text[], text),
  piefirme.modelo_actualizar(uuid, jsonb), piefirme.variante_guardar(uuid, jsonb), piefirme.inventario_variantes_guardar(uuid, jsonb) to authenticated;
revoke all on function piefirme_app.modelo_exigir_alta(), piefirme_app.variante_canonica(uuid, text, text), piefirme_app.ean_interno(uuid), piefirme_app.precio_producto_fijar(uuid, uuid, numeric, text),
  piefirme_app.modelo_insertar_variantes(piefirme.producto_modelos, jsonb, text), piefirme_app.siguiente_folio_modelo(uuid) from public, anon;
grant execute on function piefirme_app.modelo_exigir_alta(), piefirme_app.variante_canonica(uuid, text, text), piefirme_app.ean_interno(uuid), piefirme_app.precio_producto_fijar(uuid, uuid, numeric, text),
  piefirme_app.modelo_insertar_variantes(piefirme.producto_modelos, jsonb, text), piefirme_app.siguiente_folio_modelo(uuid) to authenticated;

notify pgrst, 'reload schema';
