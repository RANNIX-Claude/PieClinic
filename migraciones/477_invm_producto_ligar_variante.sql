-- 477 · Ligar (corrige la 476: retira el provisional antes de copiar el modelo) un producto PROVISIONAL del conteo con el producto que ya existía (de una compra o del catálogo).
--  Pedido del dueño 2026-12-17: «¿no hay datos aquí que estamos batallando cuando ya venían en las compras?». Al contar, la app no encontró
--  el producto (código mal leído) y creó un provisional duplicado. invm_producto_ligar(provisional, destino):
--   · las capturas pasan al producto destino (conservan piezas, fotos y sucursal); si en la misma zona ya había captura del destino, se suman
--     las piezas en esa y la del provisional se borra. conteo_lineas se recalcula sola (trigger t_despues de conteo_capturas).
--   · precios observados y relación con proveedor pasan al destino (sin duplicar).
--   · el destino recibe lo que le FALTA: talla, color, modelo, medidas, fabricante, tipo, y la línea si la suya es genérica (General/Por
--     clasificar/vacía); el código de barras solo si el destino no tiene. Si el destino no tiene precio de lista vigente, se le crea con el
--     del provisional (versión nueva; los precios no se sobrescriben). Proveedor, SKU y costo del destino NO se tocan.
--   · el provisional queda «pausado» con el nombre marcado [LIGADO], sin existencia (si tuviera existencia distinta de 0 se rechaza).
--   · bitácora 'producto_ligado' con todo lo movido, para poder deshacer.
--  Solo Administración. El conteo de las capturas debe seguir abierto (lo impone el trigger de conteo_capturas).

create or replace function piefirme.invm_producto_ligar(p_provisional uuid, p_destino uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); pv piefirme.productos%rowtype; ds piefirme.productos%rowtype; k record; v_otra uuid;
        n_cap int := 0; n_sum int := 0; v_precio numeric; v_creo_precio boolean := false;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración liga productos' using errcode = '42501'; end if;
  if p_provisional = p_destino then raise exception 'el provisional y el destino son el mismo producto' using errcode = '22023'; end if;
  select * into pv from piefirme.productos where id = p_provisional and organizacion_id = v_org for update;
  if not found then raise exception 'producto provisional inexistente' using errcode = 'PF404'; end if;
  if pv.estado <> 'provisional' then raise exception 'el producto % no es provisional', pv.nombre using errcode = 'PF409'; end if;
  select * into ds from piefirme.productos where id = p_destino and organizacion_id = v_org for update;
  if not found then raise exception 'producto destino inexistente' using errcode = 'PF404'; end if;
  if ds.estado = 'provisional' then raise exception 'el destino % también es provisional', ds.nombre using errcode = 'PF409'; end if;
  if exists (select 1 from piefirme.inventario_sede where producto_id = p_provisional and coalesce(existencia, 0) <> 0) then
    raise exception 'el provisional % ya tiene existencia en una sucursal: no se liga automáticamente', pv.nombre using errcode = 'PF409';
  end if;

  -- 1) capturas
  for k in select * from piefirme.conteo_capturas where producto_id = p_provisional and organizacion_id = v_org loop
    select id into v_otra from piefirme.conteo_capturas where zona_id = k.zona_id and producto_id = p_destino;
    if v_otra is not null then
      update piefirme.conteo_capturas set cantidad = coalesce(cantidad, 0) + coalesce(k.cantidad, 0),
             foto_path = coalesce(foto_path, k.foto_path), foto_atras_path = coalesce(foto_atras_path, k.foto_atras_path),
             precio_observado = coalesce(precio_observado, k.precio_observado), actualizado_por = auth.uid(), actualizado_en = now()
       where id = v_otra;
      delete from piefirme.conteo_capturas where id = k.id;
      n_sum := n_sum + 1;
    else
      update piefirme.conteo_capturas set producto_id = p_destino, actualizado_por = auth.uid(), actualizado_en = now() where id = k.id;
      n_cap := n_cap + 1;
    end if;
  end loop;
  delete from piefirme.conteo_lineas where producto_id = p_provisional and aplicado_en is null
     and not exists (select 1 from piefirme.conteo_capturas c where c.conteo_id = conteo_lineas.conteo_id and c.producto_id = p_provisional);

  -- 2) precios observados y proveedor
  update piefirme.inv_precios_observados o set producto_id = p_destino
   where o.producto_id = p_provisional
     and not exists (select 1 from piefirme.inv_precios_observados x where x.conteo_id = o.conteo_id and x.producto_id = p_destino and x.propuesto_por is not distinct from o.propuesto_por);
  delete from piefirme.inv_precios_observados where producto_id = p_provisional;
  insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id)
  select v_org, proveedor_id, p_destino from piefirme.proveedor_productos where producto_id = p_provisional
  on conflict (proveedor_id, producto_id) do nothing;
  delete from piefirme.inventario_sede where producto_id = p_provisional;

  -- 3) el provisional se retira ANTES (sin borrarlo): libera su modelo/color/talla, que el índice productos_variante_unica no admite repetidos
  update piefirme.productos set estado = 'pausado', nombre = left('[LIGADO] ' || nombre, 300), modelo = null where id = p_provisional;

  -- 4) datos que le faltan al destino
  update piefirme.productos set
    talla = coalesce(nullif(talla, ''), pv.talla), color = coalesce(nullif(color, ''), pv.color), modelo = coalesce(nullif(modelo, ''), pv.modelo),
    medida_ancho = coalesce(medida_ancho, pv.medida_ancho), medida_alto = coalesce(medida_alto, pv.medida_alto),
    marca = coalesce(nullif(marca, ''), pv.marca), tipo_producto_id = coalesce(tipo_producto_id, pv.tipo_producto_id),
    categoria = case when coalesce(categoria, '') in ('', 'General', 'Por clasificar') and coalesce(pv.categoria, '') not in ('', 'General', 'Por clasificar') then pv.categoria else categoria end,
    codigo_barras = coalesce(nullif(codigo_barras, ''), case when pv.codigo_barras !~ '^INT-' and not exists (select 1 from piefirme.productos o where o.organizacion_id = v_org and o.codigo_barras = pv.codigo_barras and o.id not in (p_provisional, p_destino)) then pv.codigo_barras end)
   where id = p_destino;
  if not exists (select 1 from piefirme.precios where producto_id = p_destino and item_tipo = 'producto' and sede_id is null and vigente_hasta is null) then
    select precio into v_precio from piefirme.precios where producto_id = p_provisional and item_tipo = 'producto' and sede_id is null and vigente_hasta is null limit 1;
    if v_precio is not null then
      insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, motivo, creado_por)
      values (v_org, 'producto', p_destino, now(), v_precio, 'Precio del conteo (producto provisional ligado)', auth.uid());
      v_creo_precio := true;
    end if;
  end if;


  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'producto_ligado', p_provisional::text,
          jsonb_build_object('provisional', p_provisional, 'provisional_nombre', pv.nombre, 'destino', p_destino, 'destino_nombre', ds.nombre,
                             'capturas_movidas', n_cap, 'capturas_sumadas', n_sum, 'precio_creado', case when v_creo_precio then v_precio end,
                             'destino_antes', to_jsonb(ds), 'provisional_antes', to_jsonb(pv)));
  return jsonb_build_object('ok', true, 'destino', ds.nombre, 'capturas_movidas', n_cap, 'capturas_sumadas', n_sum, 'precio_creado', case when v_creo_precio then v_precio end);
end $$;

revoke all on function piefirme.invm_producto_ligar(uuid, uuid) from public, anon;
grant execute on function piefirme.invm_producto_ligar(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
