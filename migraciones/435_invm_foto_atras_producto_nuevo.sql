-- 435 · La FOTO DE ATRÁS de un producto NUEVO capturado en el móvil no aparecía en la captura (reporte del dueño, 2026-12-14:
-- «no muestra la foto dos, la de atrás» en Diferencias de precios). Causa: invm_producto_nuevo guardaba la foto de atrás solo en el producto
-- provisional (productos.provisional_foto_atras_path) e insertaba el renglón de conteo_capturas únicamente con la foto de frente; las pantallas
-- (Diferencias de precios, Validar captura, Vista de fotografías) leen la foto de atrás de la captura. Con un producto que ya existía
-- (invm_guardar) sí se guardaban las dos.
--   1. invm_producto_nuevo (misma definición que la 430) ahora inserta también foto_atras_path en la captura.
--   2. Se recuperan las capturas ya hechas: la foto de atrás del producto provisional se copia a su captura cuando la captura no tiene
--      foto de atrás y la foto está en la carpeta de la MISMA sucursal que capturó (es su propia foto). No se borra ni se cambia ningún archivo.

create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb, p_fabricante text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias); v_prov uuid; v_clave text;
        v_original text;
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

update piefirme.conteo_capturas k
   set foto_atras_path = p.provisional_foto_atras_path
  from piefirme.productos p
 where p.id = k.producto_id
   and k.foto_atras_path is null
   and p.provisional_foto_atras_path is not null
   and split_part(p.provisional_foto_atras_path, '/', 1) = k.organizacion_id::text
   and split_part(p.provisional_foto_atras_path, '/', 2) = k.sede_id::text;

notify pgrst, 'reload schema';
