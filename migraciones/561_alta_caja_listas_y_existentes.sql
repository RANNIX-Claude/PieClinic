-- 561 · «Agregar artículo» en Caja sin texto libre ni duplicados (pedido del dueño, 2026-12-23). Sustituye a producto_alta_en_caja de la 491:
--   · p_producto con valor → el producto YA está en el catálogo pero aquí marca cero (o negativo): solo se le da existencia, con su precio de catálogo.
--     p_cantidad = piezas que HAY físicamente; el movimiento es la diferencia contra lo registrado (misma regla que traspaso_alta_producto, 522).
--   · producto nuevo → línea, marca, tipo, talla y color solo de las listas que ya existen; y no se crea otro igual (nombre, marca, modelo, talla y color).
--   · Queda en el kardex y en la bitácora quién metió las piezas, cuántas había y cuántas quedaron.
-- Mismos permisos que el alta en Caja: administrador, encargado y operario de la sucursal. Una pantalla anterior sigue funcionando (parámetros nuevos opcionales).
-- Depende de: 371, 422, 485 (norm_busqueda), 491, 492.
drop function if exists piefirme.producto_alta_en_caja(uuid, text, text, numeric, numeric, text, text, text, text, numeric, text, text);

create or replace function piefirme.producto_alta_en_caja(p_sede uuid, p_nombre text default null, p_categoria text default null, p_precio numeric default null, p_cantidad numeric default null,
  p_marca text default null, p_modelo text default null, p_color text default null, p_talla text default null, p_costo numeric default 0, p_iva_tipo text default '16', p_codigo text default null,
  p_tipo_producto uuid default null, p_producto uuid default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_id uuid := p_producto; v_antes numeric; v_precio numeric; v_otro text; p piefirme.productos%rowtype;
begin
  if not piefirme_app.org_activa() or not (piefirme_app.es_admin() or piefirme_app.rol()::text in ('encargado', 'operario')) then
    raise exception 'solo Administración, la encargada o el operario agregan artículos en Caja' using errcode = '42501';
  end if;
  if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) or not piefirme_app.puede_sede(p_sede) then
    raise exception 'sucursal no permitida' using errcode = '42501';
  end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad <> trunc(p_cantidad) then raise exception 'indica cuántas piezas hay en esta sucursal (entero, 1 o más)' using errcode = '22023'; end if;

  if v_id is null then
    if not exists (select 1 from piefirme.productos where organizacion_id = v_org and categoria = btrim(p_categoria)) then
      raise exception 'elige la línea de la lista' using errcode = '22023';
    end if;
    if nullif(btrim(p_marca), '') is not null and not exists (select 1 from piefirme.productos where organizacion_id = v_org and btrim(marca) = btrim(p_marca)) then
      raise exception 'elige la marca de la lista' using errcode = '22023';
    end if;
    if nullif(btrim(p_talla), '') is not null and not exists (select 1 from piefirme.catalogos_clinica where organizacion_id = v_org and catalogo = 'talla_producto' and activo and nombre = btrim(p_talla)) then
      raise exception 'elige la talla de la lista' using errcode = '22023';
    end if;
    if nullif(btrim(p_color), '') is not null and not exists (select 1 from piefirme.catalogos_clinica where organizacion_id = v_org and catalogo = 'color_producto' and activo and nombre = btrim(p_color)) then
      raise exception 'elige el color de la lista' using errcode = '22023';
    end if;
    if p_tipo_producto is not null and not exists (select 1 from piefirme.tipos_producto where id = p_tipo_producto and organizacion_id = v_org and activo) then
      raise exception 'elige el tipo de producto de la lista' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || btrim(piefirme.norm_busqueda(p_nombre)), 561));   -- dos cajas a la vez no crean el mismo
    select x.sku into v_otro from piefirme.productos x
     where x.organizacion_id = v_org and btrim(piefirme.norm_busqueda(x.nombre)) = btrim(piefirme.norm_busqueda(p_nombre))
       and btrim(piefirme.norm_busqueda(coalesce(x.marca, ''))) = btrim(piefirme.norm_busqueda(coalesce(p_marca, ''))) and btrim(piefirme.norm_busqueda(coalesce(x.modelo, ''))) = btrim(piefirme.norm_busqueda(coalesce(p_modelo, '')))
       and btrim(piefirme.norm_busqueda(coalesce(x.talla, ''))) = btrim(piefirme.norm_busqueda(coalesce(p_talla, ''))) and btrim(piefirme.norm_busqueda(coalesce(x.color, ''))) = btrim(piefirme.norm_busqueda(coalesce(p_color, '')))
     limit 1;
    if v_otro is not null then raise exception 'ese producto ya está en el catálogo (%): elígelo de la lista de parecidos o pide a Administración que lo active', v_otro using errcode = 'PF409'; end if;
    v_id := (piefirme.producto_alta_interno(p_nombre, p_categoria, p_precio, p_marca, p_modelo, p_color, p_talla, p_costo, p_iva_tipo, null, 'venta', p_codigo) ->> 'id')::uuid;
    if p_tipo_producto is not null then update piefirme.productos set tipo_producto_id = p_tipo_producto where id = v_id; end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_sede::text || v_id::text, 522));   -- mismo candado que el alta desde Traspasos: no se suma doble
  select * into p from piefirme.productos where id = v_id and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p.estado::text not in ('activo', 'sin_existencia') or p.tipo::text = 'insumo_clinico' then
    raise exception 'ese producto no está a la venta en el catálogo: pide a Administración que lo active' using errcode = 'PF409';
  end if;
  v_precio := piefirme.precio_vigente('producto', v_id, p_sede);
  if coalesce(v_precio, 0) <= 0 then raise exception 'ese producto no tiene precio de venta: pide a Administración que lo capture' using errcode = 'PF409'; end if;
  select existencia into v_antes from piefirme.inventario_sede where sede_id = p_sede and producto_id = v_id;
  v_antes := coalesce(v_antes, 0);
  if v_antes > 0 then raise exception 'ese producto ya tiene % pieza(s) en esta sucursal: agrégalo desde el buscador', trim_scale(v_antes) using errcode = 'PF409'; end if;

  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, nota, usuario_id, fecha)
  values (v_org, p_sede, v_id, 'ajuste', p_cantidad - v_antes, 'alta_caja', v_id,
          case when p_producto is null then 'Alta del artículo en Caja: existencia inicial de la sucursal' else 'Agregar artículo en Caja: ya estaba en el catálogo, piezas encontradas en la sucursal' end, auth.uid(), now());
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'crear', 'inventario_sede', v_id::text,
          jsonb_build_object('sede_id', p_sede, 'origen', 'alta_en_caja', 'producto', p.nombre, 'nuevo', p_producto is null, 'cantidad', p_cantidad, 'antes', v_antes, 'despues', p_cantidad));
  return jsonb_build_object('id', v_id, 'sku', p.sku, 'codigo_barras', p.codigo_barras, 'nombre', p.nombre, 'iva_tipo', p.iva_tipo, 'precio', v_precio,
    'nuevo', p_producto is null, 'existencia', p_cantidad, 'sede_id', p_sede);
end $$;
revoke all on function piefirme.producto_alta_en_caja(uuid, text, text, numeric, numeric, text, text, text, text, numeric, text, text, uuid, uuid) from public, anon;
grant execute on function piefirme.producto_alta_en_caja(uuid, text, text, numeric, numeric, text, text, text, text, numeric, text, text, uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
