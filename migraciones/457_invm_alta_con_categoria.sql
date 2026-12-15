-- 457: la categoría se elige al dar de alta desde el celular (ya no queda «Por clasificar» para que Administración lo haga después).
-- Solo cambia la función de alta de productos NUEVOS: no toca productos, capturas ni precios ya existentes (Centenario queda igual).

-- ── 1. Categorías disponibles para elegir (las que ya usa el catálogo, de más a menos usadas) ──
create or replace function piefirme.invm_categorias() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid;
begin
  return coalesce((select jsonb_agg(x.categoria order by x.n desc, x.categoria) from (
    select min(btrim(p.categoria)) as categoria, count(*) as n from piefirme.productos p
     where p.organizacion_id = v_org and p.categoria is not null and btrim(p.categoria) <> '' and btrim(p.categoria) <> 'Por clasificar' and p.estado <> 'pausado'
     group by lower(btrim(p.categoria))) x), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_categorias() from public, anon;
grant execute on function piefirme.invm_categorias() to authenticated;

-- ── 2. Alta de producto nuevo con categoría obligatoria (17 argumentos; reemplaza a la de 16) ──
drop function if exists piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text, boolean);

create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb, p_fabricante text default null, p_confirmo_nuevo boolean default false, p_categoria text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias); v_prov uuid; v_clave text;
        v_original text; v_par record; v_sim jsonb; v_cat text;
begin
  v_org := (c->>'org')::uuid;
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_talla is null or length(btrim(p_talla)) = 0 then raise exception 'elige la talla (o «Sin talla» si el producto no la tiene)' using errcode = '22023'; end if;
  -- 457: quien da de alta el producto lo CLASIFICA en ese momento (menos trabajo después en oficina): categoría obligatoria y de las que ya existen.
  if p_categoria is null or length(btrim(p_categoria)) = 0 or btrim(p_categoria) = 'Por clasificar' then raise exception 'elige la categoría del producto' using errcode = '22023'; end if;
  select pc.categoria into v_cat from piefirme.productos pc
   where pc.organizacion_id = v_org and pc.categoria is not null and btrim(pc.categoria) <> 'Por clasificar' and lower(btrim(pc.categoria)) = lower(btrim(p_categoria))
   order by (pc.categoria = btrim(p_categoria)) desc, pc.created_at limit 1;
  if v_cat is null then raise exception 'esa categoría no existe en el catálogo: elige una de la lista' using errcode = '22023'; end if;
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
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), btrim(v_cat), 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), btrim(p_talla), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''), p_ancho, p_alto, nullif(left(btrim(coalesce(p_proveedor, '')), 200), ''), nullif(btrim(coalesce(p_fabricante, '')), ''), v_original)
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

revoke all on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text, boolean, text) from public, anon;
grant execute on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text, boolean, text) to authenticated;

notify pgrst, 'reload schema';
