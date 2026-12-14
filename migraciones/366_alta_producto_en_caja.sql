-- 366 · Alta de producto en el momento del cobro (Caja) y alta móvil.
-- producto_alta_interno (365) gana: p_codigo (si el producto sí trae código y no estaba en el catálogo, se conserva; si no, se genera el interno)
-- y puede darlo de alta la encargada de sucursal además de Administración (el operario pide a la encargada). Queda en bitácora con la sucursal.

drop function if exists piefirme.producto_alta_interno(text, text, numeric, text, text, text, text, numeric, text, text, text);

create or replace function piefirme.producto_alta_interno(p_nombre text, p_categoria text, p_precio numeric, p_marca text default null, p_modelo text default null,
  p_color text default null, p_talla text default null, p_costo numeric default 0, p_iva_tipo text default '16', p_descripcion text default null, p_tipo text default 'venta',
  p_codigo text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_id uuid; v_cod text; v_cuerpo text; v_hoy date; v_ext text := nullif(btrim(coalesce(p_codigo, '')), ''); v_sku text;
begin
  if not piefirme_app.org_activa() or not (piefirme_app.es_admin() or piefirme_app.rol()::text = 'encargado') then
    raise exception 'solo Administración o la encargada de sucursal dan de alta productos' using errcode = '42501';
  end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_categoria is null or length(btrim(p_categoria)) = 0 or btrim(p_categoria) = 'Por clasificar' then raise exception 'elige la línea o categoría' using errcode = '22023'; end if;
  if p_precio is null or p_precio <= 0 then raise exception 'falta el precio de venta' using errcode = '22023'; end if;
  if coalesce(p_costo, 0) < 0 then raise exception 'el costo no puede ser negativo' using errcode = '22023'; end if;
  if coalesce(p_iva_tipo, '16') not in ('exento', '16', 'tasa0') then raise exception 'IVA inválido' using errcode = '22023'; end if;
  if coalesce(p_tipo, 'venta') not in ('venta', 'insumo_clinico', 'por_encargo') then raise exception 'tipo inválido' using errcode = '22023'; end if;
  if v_ext is not null then
    if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_ext or sku = v_ext or clave_alterna = v_ext)) then
      raise exception 'ese código ya existe en el catálogo; búscalo por su código' using errcode = 'PF409';
    end if;
    v_cod := v_ext; v_sku := 'INT-' || v_ext;
    if exists (select 1 from piefirme.productos where organizacion_id = v_org and sku = v_sku) then raise exception 'ese código ya existe en el catálogo' using errcode = 'PF409'; end if;
  else
    loop
      v_cuerpo := '2' || lpad(nextval('piefirme.seq_codigo_interno')::text, 11, '0');
      v_cod := v_cuerpo || piefirme_app.ean13_digito(v_cuerpo)::text;
      exit when not exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = 'INT-' || v_cod));
    end loop;
    v_sku := 'INT-' || v_cod;
  end if;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, marca, modelo, color, talla, tipo, costo_promedio, iva_tipo, estado, origen, descripcion_web)
  values (v_org, v_sku, v_cod, btrim(p_nombre), btrim(p_categoria), nullif(btrim(coalesce(p_marca, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''),
          nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_talla, '')), ''), coalesce(p_tipo, 'venta'), coalesce(p_costo, 0), coalesce(p_iva_tipo, '16'), 'activo',
          case when v_ext is null then 'interno' else 'caja' end, nullif(btrim(coalesce(p_descripcion, '')), ''))
  returning id into v_id;
  v_hoy := piefirme_app.hoy_org(v_org);
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo)
  values (v_org, 'producto', v_id, v_hoy, p_precio, 'fijo', case when v_ext is null then 'Alta de producto sin código de barras (código interno)' else 'Alta de producto desde Caja' end);
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'crear', 'productos', v_id::text, jsonb_build_object('codigo', v_cod, 'nombre', btrim(p_nombre), 'interno', v_ext is null));
  return jsonb_build_object('id', v_id, 'sku', v_sku, 'codigo_barras', v_cod, 'nombre', btrim(p_nombre), 'iva_tipo', coalesce(p_iva_tipo, '16'), 'precio', p_precio);
end $$;
revoke all on function piefirme.producto_alta_interno(text, text, numeric, text, text, text, text, numeric, text, text, text, text) from public, anon;
grant execute on function piefirme.producto_alta_interno(text, text, numeric, text, text, text, text, numeric, text, text, text, text) to authenticated;
notify pgrst, 'reload schema';
