-- 423 · Inventario inicial: VALIDAR una captura (pedido del dueño, 2026-12-12; etapa de afinar el catálogo).
-- El administrador o la supervisora ven la foto, los datos y el precio de lo que capturó el operario, corrigen lo necesario
-- y lo «palomean»: en ese momento ese producto queda listo en esa sucursal (existencia = lo contado) y se puede cobrar.
--   · Administrador: puede cambiar el precio de venta (precio central único; si ya se fijó hoy, se corrige el de hoy).
--   · Supervisor: valida en SUS sucursales con el precio propuesto o vigente (no cambia precios: solo Administración fija precios).
--   · Un producto PROVISIONAL se completa aquí mismo (nombre, línea, talla, color…) y queda activo.
-- A diferencia de inventario_inicial_aplicar_producto (401), no se detiene por «precios distintos entre sucursales»: quien valida decide.
create or replace function piefirme.inventario_inicial_validar(p_conteo uuid, p_producto uuid, p_precio numeric default null, p_datos jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_sedes uuid[];
        c piefirme.conteos_fisicos%rowtype; p piefirme.productos%rowtype; d jsonb := coalesce(p_datos, '{}'::jsonb);
        v_hoy date; v_vig piefirme.precios%rowtype; v_hay_vig boolean; v_prop numeric; v_precio numeric; v_precio_cambio boolean := false;
        v_contado numeric; v_actual numeric; v_delta numeric; v_cat text;
begin
  if v_rol not in ('administrador', 'supervisor') or not piefirme_app.org_activa() then raise exception 'solo Administración o supervisión validan el inventario inicial' using errcode = '42501'; end if;
  select * into c from piefirme.conteos_fisicos where id = p_conteo and organizacion_id = v_org for update;
  if not found or c.tipo <> 'inicial' then raise exception 'conteo inexistente' using errcode = 'PF404'; end if;
  if c.estado not in ('borrador', 'capturado') then raise exception 'el inventario inicial de esta sucursal ya está %', c.estado using errcode = 'PF409'; end if;
  if v_rol = 'supervisor' then
    select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid();
    if not (c.sede_id = any (v_sedes)) then raise exception 'esta sucursal no está a tu cargo' using errcode = '42501'; end if;
  end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org for update;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if not exists (select 1 from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto) then
    raise exception 'este producto no se contó en esta sucursal' using errcode = 'PF404';
  end if;
  v_hoy := piefirme_app.hoy_org(v_org);

  -- 1. datos del producto (lo que se corrigió al validar); un provisional queda activo
  v_cat := nullif(btrim(coalesce(d->>'categoria', '')), '');
  if p.estado = 'provisional' and coalesce(v_cat, nullif(p.categoria, 'Por clasificar')) is null then
    raise exception 'elige la línea del producto para darlo de alta' using errcode = '22023';
  end if;
  if d ? 'nombre' and length(btrim(coalesce(d->>'nombre', ''))) = 0 then raise exception 'el nombre no puede quedar vacío' using errcode = '22023'; end if;
  update piefirme.productos set
      nombre    = coalesce(nullif(btrim(d->>'nombre'), ''), nombre),
      categoria = coalesce(v_cat, categoria),
      marca     = case when d ? 'marca'  then nullif(btrim(d->>'marca'), '')  else marca end,
      modelo    = case when d ? 'modelo' then nullif(btrim(d->>'modelo'), '') else modelo end,
      talla     = case when d ? 'talla'  then nullif(btrim(d->>'talla'), '')  else talla end,
      color     = case when d ? 'color'  then nullif(btrim(d->>'color'), '')  else color end,
      estado    = case when estado = 'provisional' then 'activo' else estado end
   where id = p_producto;

  -- 2. precio de venta (lista, IVA incluido)
  select * into v_vig from piefirme.precios
   where producto_id = p_producto and item_tipo = 'producto' and sede_id is null and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy)
   order by vigente_desde desc limit 1;
  v_hay_vig := found;
  select precio into v_prop from piefirme.inv_precios_observados where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente' order by propuesto_en desc limit 1;
  if p_precio is not null and v_rol <> 'administrador' and (not v_hay_vig or p_precio <> v_vig.precio) and p_precio is distinct from v_prop then
    raise exception 'solo Administración cambia el precio de venta' using errcode = '42501';
  end if;
  v_precio := coalesce(p_precio, v_prop, case when v_hay_vig then v_vig.precio end);
  if v_precio is null or v_precio <= 0 then raise exception 'falta el precio de venta' using errcode = '22023'; end if;
  if not v_hay_vig or v_vig.precio <> v_precio then
    if v_hay_vig and v_vig.vigente_desde >= v_hoy then
      update piefirme.precios set precio = v_precio, motivo = 'Ajuste (validación del inventario inicial)' where id = v_vig.id;
    else
      insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo)
      values (v_org, 'producto', p_producto, v_hoy, v_precio, 'fijo', case when v_hay_vig then 'Ajuste (validación del inventario inicial)' else 'Alta inicial (validación del inventario inicial)' end);
    end if;
    v_precio_cambio := true;
  end if;
  update piefirme.inv_precios_observados set estado = case when precio = v_precio then 'aprobado' else 'rechazado' end, resuelto_por = auth.uid(), resuelto_en = now()
   where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente';

  -- 3. existencia: lo contado entra a la sucursal (ajuste contra la existencia de este momento)
  select coalesce(sum(cantidad), 0) into v_contado from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto;
  perform set_config('app.c_rpc', 'on', true);
  select coalesce(sum(existencia), 0) into v_actual from piefirme.inventario_sede where sede_id = c.sede_id and producto_id = p_producto;
  v_delta := v_contado - v_actual;
  if v_delta <> 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (v_org, c.sede_id, p_producto, 'conteo', v_delta, 'conteo', c.id, c.folio, 'inventario inicial validado por producto');
  end if;
  update piefirme.inventario_sede set ultimo_conteo = c.fecha where sede_id = c.sede_id and producto_id = p_producto;
  perform piefirme_app.conteo_sync_linea(p_conteo, p_producto);
  update piefirme.conteo_lineas set esperado = v_contado, aplicado_en = now(), aplicado_por = auth.uid(), aplicado_cantidad = v_contado
   where conteo_id = p_conteo and producto_id = p_producto and lote_id is null;

  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'validar', 'inventario_inicial', p_producto::text,
          jsonb_build_object('conteo', c.folio, 'sede_id', c.sede_id, 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta,
                             'precio', v_precio, 'precio_cambio', v_precio_cambio, 'era_provisional', p.estado = 'provisional', 'datos', d));
  return jsonb_build_object('producto', coalesce(nullif(btrim(d->>'nombre'), ''), p.nombre), 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta,
                            'precio', v_precio, 'precio_cambio', v_precio_cambio, 'activado', p.estado = 'provisional');
end $$;
revoke all on function piefirme.inventario_inicial_validar(uuid, uuid, numeric, jsonb) from public, anon;
grant execute on function piefirme.inventario_inicial_validar(uuid, uuid, numeric, jsonb) to authenticated;
notify pgrst, 'reload schema';
