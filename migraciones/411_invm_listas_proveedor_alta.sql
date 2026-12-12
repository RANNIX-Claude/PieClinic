-- 411 · Alta de producto en el inventario móvil con LISTAS (pedido del dueño, 2026-12-12).
--   · invm_listas(): fabricantes, proveedores, colores y tallas ya usados en el catálogo, para los combos de la hoja de captura.
--   · invm_producto_nuevo: el proveedor que se escribe y no existe se da de alta como proveedor nuevo y se liga al producto (ya no queda solo como texto).
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb, p_fabricante text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias); v_prov uuid; v_clave text;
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
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path, talla, color, provisional_foto_atras_path, modelo, descripcion_web, medida_ancho, medida_alto, provisional_proveedor, marca)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), btrim(p_talla), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''), p_ancho, p_alto, nullif(left(btrim(coalesce(p_proveedor, '')), 200), ''), nullif(btrim(coalesce(p_fabricante, '')), ''))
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
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado, inconsistencias)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, p_precio, v_inc);
  insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional', 'con_inconsistencia', jsonb_array_length(v_inc) > 0);
end $$;
create or replace function piefirme.invm_listas() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid;
begin
  return jsonb_build_object(
    'fabricantes', coalesce((select jsonb_agg(x order by x) from (select distinct btrim(marca) x from piefirme.productos where organizacion_id = v_org and estado <> 'pausado' and coalesce(btrim(marca), '') <> '' limit 800) t), '[]'::jsonb),
    'proveedores', coalesce((select jsonb_agg(x order by x) from (select distinct btrim(nombre) x from piefirme.proveedores where organizacion_id = v_org and activo and coalesce(btrim(nombre), '') <> '' limit 800) t), '[]'::jsonb),
    'colores', coalesce((select jsonb_agg(x order by x) from (select distinct btrim(color) x from piefirme.productos where organizacion_id = v_org and coalesce(btrim(color), '') <> '' limit 400) t), '[]'::jsonb),
    'tallas', coalesce((select jsonb_agg(x order by x) from (select distinct btrim(talla) x from piefirme.productos where organizacion_id = v_org and coalesce(btrim(talla), '') <> '' limit 400) t), '[]'::jsonb));
end $$;
revoke all on function piefirme.invm_listas() from public, anon;
grant execute on function piefirme.invm_listas() to authenticated;
notify pgrst, 'reload schema';
