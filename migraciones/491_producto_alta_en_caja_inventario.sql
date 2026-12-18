-- 491 · «Agregar artículo» en Caja: da de alta el producto (catálogo y precio, como producto_alta_interno) Y lo mete al inventario de la sucursal que opera
-- con la existencia que se cuenta en el momento (movimiento 'ajuste' del kardex, con nota). Solo Administración o la encargada de la sucursal (misma regla que el alta).
create or replace function piefirme.producto_alta_en_caja(p_sede uuid, p_nombre text, p_categoria text, p_precio numeric, p_cantidad numeric, p_marca text default null,
  p_modelo text default null, p_color text default null, p_talla text default null, p_costo numeric default 0, p_iva_tipo text default '16', p_codigo text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); r jsonb; v_id uuid;
begin
  if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) or not piefirme_app.puede_sede(p_sede) then
    raise exception 'sucursal no permitida' using errcode = '42501';
  end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad <> trunc(p_cantidad) then raise exception 'indica cuántas piezas hay en esta sucursal (entero, 1 o más)' using errcode = '22023'; end if;
  r := piefirme.producto_alta_interno(p_nombre, p_categoria, p_precio, p_marca, p_modelo, p_color, p_talla, p_costo, p_iva_tipo, null, 'venta', p_codigo);
  v_id := (r ->> 'id')::uuid;
  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, nota, usuario_id, fecha)
  values (v_org, p_sede, v_id, 'ajuste', p_cantidad, 'alta_caja', v_id, 'Alta del artículo en Caja: existencia inicial de la sucursal', auth.uid(), now());
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'crear', 'inventario_sede', v_id::text, jsonb_build_object('sede_id', p_sede, 'cantidad', p_cantidad, 'origen', 'alta_en_caja'));
  return r || jsonb_build_object('existencia', p_cantidad, 'sede_id', p_sede);
end $$;
revoke all on function piefirme.producto_alta_en_caja(uuid, text, text, numeric, numeric, text, text, text, text, numeric, text, text) from public, anon;
grant execute on function piefirme.producto_alta_en_caja(uuid, text, text, numeric, numeric, text, text, text, text, numeric, text, text) to authenticated;
notify pgrst, 'reload schema';
