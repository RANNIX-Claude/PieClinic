-- 405 · Cédula de lo capturado + fabricante en el producto nuevo (inventario móvil; pedido del dueño, 2026-12-12).
--   · «Lo último que contaste» ahora trae TODO el detalle de cada captura (SKU, código, línea, fabricante, modelo, talla, color, medida,
--     descripción, proveedor, fotos de frente y atrás, precio actual, estado del conteo) para abrir la cédula al dar clic. Sin costos.
--   · Producto nuevo: además del PROVEEDOR (a quién se le compra) se captura el FABRICANTE (marca); se guarda en productos.marca.
drop function if exists piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb);
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null, p_proveedor text default null, p_inconsistencias jsonb default '[]'::jsonb, p_fabricante text default null) returns jsonb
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
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path, talla, color, provisional_foto_atras_path, modelo, descripcion_web, medida_ancho, medida_alto, provisional_proveedor, marca)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), btrim(p_talla), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''), p_ancho, p_alto, nullif(left(btrim(coalesce(p_proveedor, '')), 200), ''), nullif(btrim(coalesce(p_fabricante, '')), ''))
  returning id into v_id;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado, inconsistencias)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, p_precio, v_inc);
  insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional', 'con_inconsistencia', jsonb_array_length(v_inc) > 0);
end $$;
revoke all on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text) from public, anon;
grant execute on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric, text, jsonb, text) to authenticated;

create or replace function piefirme.invm_mis_capturas(p_limite int default 30) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_hoy date;
begin
  if (c->>'zona') is null then return '[]'::jsonb; end if;
  v_hoy := piefirme_app.hoy_org((c->>'org')::uuid);
  return coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', k.id, 'producto', pr.nombre, 'cantidad', k.cantidad, 'precio_observado', k.precio_observado,
      'foto_path', k.foto_path, 'hora', k.actualizado_en, 'provisional', pr.estado = 'provisional', 'con_inconsistencia', k.con_inconsistencia, 'inconsistencias', k.inconsistencias,
      'producto_id', pr.id, 'sku', pr.sku, 'codigo', pr.codigo_barras, 'linea', pr.categoria, 'fabricante', pr.marca, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color,
      'descripcion', pr.descripcion_web, 'medida_ancho', pr.medida_ancho, 'medida_alto', pr.medida_alto, 'foto_atras_path', pr.provisional_foto_atras_path,
      'proveedor', coalesce((select string_agg(v.nombre, ', ' order by v.nombre) from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = pr.id), pr.provisional_proveedor),
      'precio_lista', (select p.precio from piefirme.precios p where p.producto_id = pr.id and p.item_tipo = 'producto' and p.sede_id is null
                          and p.vigente_desde <= v_hoy and (p.vigente_hasta is null or p.vigente_hasta >= v_hoy) order by p.vigente_desde desc limit 1),
      'abierta', cf.estado in ('borrador', 'capturado')) x
    from piefirme.conteo_capturas k join piefirme.productos pr on pr.id = k.producto_id join piefirme.conteos_fisicos cf on cf.id = k.conteo_id
   where k.zona_id = (c->>'zona')::uuid order by k.actualizado_en desc limit least(coalesce(p_limite, 30), 100)) t), '[]'::jsonb);
end $$;

notify pgrst, 'reload schema';
