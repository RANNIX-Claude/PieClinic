-- 522 · Traspasos · «¿No está? Darlo de alta» (pedido del dueño, 2026-12-22): un producto que se omitió en el inventario inicial se da de alta desde
-- Nuevo traspaso, con su existencia en la sucursal de ORIGEN y un motivo obligatorio que queda en el kardex y en la bitácora. Solo Administración (mueve inventario, P-086).
--   · p_producto null → producto nuevo (producto_alta_interno: catálogo, precio y código propio o interno).
--   · con p_producto  → ya está en el catálogo pero sin existencia en esa sucursal: solo se le da existencia (no se duplica el producto).
-- p_cantidad = piezas que HAY físicamente; el movimiento es la diferencia contra la existencia registrada (que puede ser negativa).
-- Devuelve el artículo con la misma forma que traspaso_buscar_articulos. Depende de: 440, 492.
create or replace function piefirme.traspaso_alta_producto(p_sede uuid, p_cantidad numeric, p_motivo text, p_producto uuid default null,
  p_nombre text default null, p_categoria text default null, p_precio numeric default null, p_marca text default null, p_modelo text default null,
  p_color text default null, p_talla text default null, p_costo numeric default 0, p_iva_tipo text default '16', p_codigo text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_id uuid := p_producto; v_motivo text := btrim(coalesce(p_motivo, '')); v_antes numeric; p piefirme.productos%rowtype;
begin
  if not piefirme_app.org_activa() or not piefirme_app.es_admin() then
    raise exception 'solo Administración da de alta productos con existencia desde un traspaso' using errcode = '42501';
  end if;
  if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) or not piefirme_app.puede_sede(p_sede) then
    raise exception 'sucursal no permitida' using errcode = '42501';
  end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad <> trunc(p_cantidad) then
    raise exception 'indica cuántas piezas hay en la sucursal de origen (entero, 1 o más)' using errcode = '22023';
  end if;
  if length(v_motivo) < 5 then raise exception 'escribe el motivo de la entrada' using errcode = '22023'; end if;
  -- Al aprobar un conteo inicial, lo que no se contó queda en cero: esta existencia se perdería. La captura complementaria (520) no pone en cero, por eso se permite.
  if exists (select 1 from piefirme.conteos_fisicos c where c.organizacion_id = v_org and c.sede_id = p_sede and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado')
                and coalesce((to_jsonb(c) ->> 'complemento')::boolean, false) = false) then
    raise exception 'esta sucursal todavía tiene abierto su inventario inicial: agrega el producto en ese conteo' using errcode = 'PF409';
  end if;

  if v_id is null then
    v_id := (piefirme.producto_alta_interno(p_nombre, p_categoria, p_precio, p_marca, p_modelo, p_color, p_talla, p_costo, p_iva_tipo, null, 'venta', p_codigo) ->> 'id')::uuid;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_sede::text || v_id::text, 522));   -- dos clics o dos personas a la vez no suman doble
  select * into p from piefirme.productos where id = v_id and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p.estado not in ('activo', 'sin_existencia') then
    raise exception 'el producto está % en el catálogo: actívalo o complétalo antes de traspasarlo', p.estado using errcode = 'PF409';
  end if;
  select existencia into v_antes from piefirme.inventario_sede where sede_id = p_sede and producto_id = v_id;
  v_antes := coalesce(v_antes, 0);
  if v_antes > 0 then
    raise exception 'ese producto ya tiene % pieza(s) en esta sucursal: búscalo en la lista', trim_scale(v_antes) using errcode = 'PF409';
  end if;

  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, nota, usuario_id, fecha)
  values (v_org, p_sede, v_id, 'ajuste', p_cantidad - v_antes, 'alta_traspaso', v_id, left('Alta desde Traspasos: ' || v_motivo, 500), auth.uid(), now());
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'crear', 'inventario_sede', v_id::text,
          jsonb_build_object('origen', 'alta_traspaso', 'producto', p.nombre, 'nuevo', p_producto is null, 'antes', v_antes, 'despues', p_cantidad, 'motivo', v_motivo));
  return jsonb_build_object('producto_id', v_id, 'sku', p.sku, 'codigo_barras', p.codigo_barras, 'modelo', p.modelo, 'nombre', p.nombre, 'nuevo', p_producto is null,
    'unidad', coalesce(nullif(p.unidad_venta, ''), 'pieza'), 'existencia', p_cantidad::float8, 'precio', piefirme.precio_vigente('producto', v_id, p_sede));
end $$;
revoke all on function piefirme.traspaso_alta_producto(uuid, numeric, text, uuid, text, text, numeric, text, text, text, text, numeric, text, text) from public, anon;
grant execute on function piefirme.traspaso_alta_producto(uuid, numeric, text, uuid, text, text, numeric, text, text, text, text, numeric, text, text) to authenticated;
notify pgrst, 'reload schema';
