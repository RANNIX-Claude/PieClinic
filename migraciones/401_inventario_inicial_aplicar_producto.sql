-- 401 · Inventario inicial (consolidado): «Aplicar» POR PRODUCTO, además de por sucursal (pedido del dueño, 2026-12-12).
-- Una sucursal con productos provisionales sin completar no se puede aplicar completa; así se avanza producto por producto con lo que ya está listo.
-- Aplicar un producto de una sucursal:
--   · aprueba su precio propuesto (si lo hay) y lo vuelve precio de venta del catálogo;
--   · mete a la existencia de esa sucursal lo contado (movimiento de kardex «conteo» con el folio del conteo);
--   · queda marcado como aplicado (conteo_lineas.aplicado_*). Si después se vuelve a contar y la cantidad cambia, la pantalla lo avisa y se aplica otra vez.
-- Al aplicar después la sucursal completa no se duplica nada: el ajuste se calcula contra la existencia de ese momento.
-- Bloqueos: producto provisional (se completa primero) y precios distintos entre sucursales (se decide en Diferencias de precios). Solo Administración.

alter table piefirme.conteo_lineas add column if not exists aplicado_en timestamptz;
alter table piefirme.conteo_lineas add column if not exists aplicado_por uuid references piefirme.perfiles(id) on delete set null;
alter table piefirme.conteo_lineas add column if not exists aplicado_cantidad numeric(14,3);

create or replace function piefirme.inventario_inicial_aplicar_producto(p_conteo uuid, p_producto uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); c piefirme.conteos_fisicos%rowtype; p piefirme.productos%rowtype; v_contado numeric; v_actual numeric; v_delta numeric;
        o record; v_precio numeric; v_mov boolean := false;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración aplica el inventario inicial' using errcode = '42501'; end if;
  select * into c from piefirme.conteos_fisicos where id = p_conteo and organizacion_id = v_org for update;
  if not found or c.tipo <> 'inicial' then raise exception 'conteo inexistente' using errcode = 'PF404'; end if;
  if c.estado not in ('borrador', 'capturado') then raise exception 'el inventario inicial de esta sucursal ya está %', c.estado using errcode = 'PF409'; end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p.estado = 'provisional' then raise exception 'el producto es provisional: complétalo primero en «Productos provisionales»' using errcode = 'PF409'; end if;
  if p_producto in (select piefirme.inv_precios_en_conflicto(v_org)) then
    raise exception 'las sucursales propusieron precios distintos para este producto: decídelo en «Diferencias de precios»' using errcode = 'PF409';
  end if;
  select coalesce(sum(cantidad), 0) into v_contado from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto;
  if not exists (select 1 from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto) then
    raise exception 'este producto no se contó en esta sucursal' using errcode = 'PF404';
  end if;

  -- 1. precio propuesto → precio de venta
  for o in select * from piefirme.inv_precios_observados where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente' order by propuesto_en desc limit 1 loop
    perform piefirme.conteo_precio_fijar(p_conteo, p_producto, o.precio, true);
    update piefirme.inv_precios_observados set estado = 'aprobado', resuelto_por = auth.uid(), resuelto_en = now()
     where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente';
    v_precio := o.precio;
  end loop;

  -- 2. existencia: lo contado entra a la sucursal (ajuste contra la existencia de este momento)
  perform set_config('app.c_rpc', 'on', true);
  select coalesce(sum(existencia), 0) into v_actual from piefirme.inventario_sede where sede_id = c.sede_id and producto_id = p_producto;
  v_delta := v_contado - v_actual;
  if v_delta <> 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (v_org, c.sede_id, p_producto, 'conteo', v_delta, 'conteo', c.id, c.folio, 'inventario inicial aplicado por producto');
    v_mov := true;
  end if;
  update piefirme.inventario_sede set ultimo_conteo = c.fecha where sede_id = c.sede_id and producto_id = p_producto;

  -- 3. marca de aplicado (la línea la mantiene el trigger de capturas)
  perform piefirme_app.conteo_sync_linea(p_conteo, p_producto);
  update piefirme.conteo_lineas set esperado = v_contado, aplicado_en = now(), aplicado_por = auth.uid(), aplicado_cantidad = v_contado
   where conteo_id = p_conteo and producto_id = p_producto and lote_id is null;

  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'inventario_inicial', p_producto::text,
          jsonb_build_object('conteo', c.folio, 'sede_id', c.sede_id, 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta, 'precio', v_precio));
  return jsonb_build_object('producto', p.nombre, 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta, 'movimiento', v_mov, 'precio', v_precio);
end $$;
revoke all on function piefirme.inventario_inicial_aplicar_producto(uuid, uuid) from public, anon;
grant execute on function piefirme.inventario_inicial_aplicar_producto(uuid, uuid) to authenticated;

-- La vista del consolidado dice si el producto ya se aplicó (y con qué cantidad). Columnas nuevas al final.
create or replace view piefirme.prp_inventario_inicial with (security_invoker = true) as
  select c.organizacion_id, c.sede_id, s.nombre as sede_nombre, c.id as conteo_id, c.folio, c.estado as conteo_estado,
         k.producto_id, p.sku, p.codigo_barras, p.nombre, p.categoria, p.marca, p.estado as producto_estado,
         k.piezas, k.ultima_captura,
         pv.precio as precio_vigente, k.precio_propuesto,
         coalesce(k.precio_propuesto, pv.precio) as precio_aplicar,
         round(k.piezas * coalesce(k.precio_propuesto, pv.precio, 0), 2) as importe,
         coalesce((select sum(i.existencia) from piefirme.inventario_sede i where i.sede_id = c.sede_id and i.producto_id = k.producto_id), 0) as existencia_sistema,
         p.costo_promedio as costo_unitario,
         round(k.piezas * p.costo_promedio, 2) as importe_costo,
         cl.aplicado_en, cl.aplicado_cantidad,
         (cl.aplicado_en is not null and cl.aplicado_cantidad = k.piezas) as aplicado
    from piefirme.conteos_fisicos c
    join piefirme.sedes s on s.id = c.sede_id
    join lateral (
      select x.producto_id, sum(x.cantidad) as piezas, max(x.actualizado_en) as ultima_captura,
             (array_agg(x.precio_observado order by x.actualizado_en desc) filter (where x.precio_observado is not null))[1] as precio_propuesto
        from piefirme.conteo_capturas x where x.conteo_id = c.id group by x.producto_id) k on true
    join piefirme.productos p on p.id = k.producto_id
    left join piefirme.conteo_lineas cl on cl.conteo_id = c.id and cl.producto_id = k.producto_id and cl.lote_id is null
    left join lateral (
      select pr.precio from piefirme.precios pr
       where pr.producto_id = k.producto_id and pr.item_tipo = 'producto' and pr.sede_id is null
         and pr.vigente_desde <= piefirme_app.hoy_org(c.organizacion_id) and (pr.vigente_hasta is null or pr.vigente_hasta >= piefirme_app.hoy_org(c.organizacion_id))
       order by pr.vigente_desde desc limit 1) pv on true
   where c.tipo = 'inicial' and c.estado in ('borrador', 'capturado', 'autorizado')
     and piefirme_app.ve_costos();

notify pgrst, 'reload schema';
