-- 421 · Eliminar un producto (solo Administración). Pedido del dueño, 2026-12-12.
-- Flujo: producto_eliminar_revisar(id) dice qué tiene asociado (existencia por sucursal, capturas del conteo, precios propuestos,
-- ventas y movimientos de kardex) para avisarlo en pantalla; tras confirmar, producto_eliminar(id, motivo) borra el producto con
-- todo lo asociado (capturas, precios propuestos, precios, existencias, fotos por liga, relación con proveedores).
-- Si el producto ya tiene historia que no se puede borrar (ventas, kardex, compras, traspasos…), NO se borra: se pausa
-- (estado 'pausado', fuera de catálogo y de la captura) y se quitan sus capturas y precios propuestos. Todo queda en la bitácora.

create or replace function piefirme.producto_eliminar_revisar(p_producto uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); pr piefirme.productos%rowtype;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración elimina productos' using errcode = '42501'; end if;
  select * into pr from piefirme.productos where id = p_producto and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  return jsonb_build_object(
    'id', pr.id, 'nombre', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras, 'estado', pr.estado,
    'existencias', coalesce((select jsonb_agg(jsonb_build_object('sede', s.nombre, 'existencia', i.existencia) order by s.nombre)
                               from piefirme.inventario_sede i join piefirme.sedes s on s.id = i.sede_id
                              where i.producto_id = pr.id and i.existencia <> 0), '[]'::jsonb),
    'piezas', (select coalesce(sum(existencia), 0) from piefirme.inventario_sede where producto_id = pr.id),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('sede', x.sede, 'capturas', x.n, 'piezas', x.piezas) order by x.sede) from (
                   select s.nombre sede, count(*) n, sum(k.cantidad) piezas from piefirme.conteo_capturas k join piefirme.sedes s on s.id = k.sede_id
                    where k.producto_id = pr.id group by s.nombre) x), '[]'::jsonb),
    'precios_propuestos', (select count(*) from piefirme.inv_precios_observados where producto_id = pr.id),
    'ventas', (select count(*) from piefirme.venta_lineas where producto_id = pr.id),
    'movimientos', (select count(*) from piefirme.movimientos_inventario where producto_id = pr.id));
end $$;
revoke all on function piefirme.producto_eliminar_revisar(uuid) from public, anon;
grant execute on function piefirme.producto_eliminar_revisar(uuid) to authenticated;

create or replace function piefirme.producto_eliminar(p_producto uuid, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); pr piefirme.productos%rowtype; v_caps int; v_obs int; v_razon text;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración elimina productos' using errcode = '42501'; end if;
  select * into pr from piefirme.productos where id = p_producto and organizacion_id = v_org for update;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;

  -- lo «comentado» sobre el producto en el levantamiento: capturas (con sus inconsistencias) y precios propuestos
  delete from piefirme.inv_precios_observados where producto_id = pr.id; get diagnostics v_obs = row_count;
  delete from piefirme.conteo_capturas where producto_id = pr.id;          get diagnostics v_caps = row_count;

  begin
    delete from piefirme.producto_foto_urls where producto_id = pr.id;
    delete from piefirme.proveedor_productos where producto_id = pr.id;
    delete from piefirme.precios where item_tipo = 'producto' and producto_id = pr.id;
    delete from piefirme.inventario_sede where producto_id = pr.id;
    delete from piefirme.productos where id = pr.id;
    insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
    values (v_org, auth.uid(), 'eliminar', 'productos', pr.id::text,
            jsonb_build_object('nombre', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras, 'motivo', p_motivo, 'capturas', v_caps, 'precios_propuestos', v_obs));
    return jsonb_build_object('resultado', 'eliminado', 'capturas', v_caps, 'precios_propuestos', v_obs);
  exception when others then
    v_razon := sqlerrm;   -- tiene historia (ventas, kardex, compras, traspasos…): se pausa en lugar de borrarse
  end;
  update piefirme.productos set estado = 'pausado' where id = pr.id;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'pausar', 'productos', pr.id::text,
          jsonb_build_object('nombre', pr.nombre, 'sku', pr.sku, 'motivo', p_motivo, 'no_se_borro_por', v_razon, 'capturas', v_caps, 'precios_propuestos', v_obs));
  return jsonb_build_object('resultado', 'pausado', 'razon', v_razon, 'capturas', v_caps, 'precios_propuestos', v_obs);
end $$;
revoke all on function piefirme.producto_eliminar(uuid, text) from public, anon;
grant execute on function piefirme.producto_eliminar(uuid, text) to authenticated;
notify pgrst, 'reload schema';
