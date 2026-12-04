-- 355: Administración da de alta, con un botón, el producto nuevo que capturó una sucursal: lo activa con su precio de lista y pone sus piezas en
-- el inventario de ESA sucursal (así ya se puede vender en Caja). Es el mismo resultado que completar el provisional y aprobar el conteo, pero por producto.
-- No duplica existencia: el movimiento es de tipo «conteo» y deja la sucursal en lo contado; al aprobar después el conteo de la sucursal no cambia nada.
create or replace function piefirme.invm_alta_producto(p_captura uuid, p_precio numeric, p_categoria text default null, p_nombre text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare k piefirme.conteo_capturas%rowtype; p piefirme.productos%rowtype; v_actual numeric; v_dif numeric; v_folio text;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  select * into k from piefirme.conteo_capturas where id = p_captura and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'captura inexistente' using errcode = 'PF404'; end if;
  select * into p from piefirme.productos where id = k.producto_id;
  if p.estado = 'provisional' then
    perform piefirme.producto_provisional_completar(p.id, coalesce(nullif(btrim(coalesce(p_nombre, '')), ''), p.nombre), p.marca,
              coalesce(nullif(btrim(coalesce(p_categoria, '')), ''), p.categoria), 0, p_precio);
  end if;
  perform set_config('app.c_rpc', 'on', true);
  select coalesce(sum(existencia), 0) into v_actual from piefirme.inventario_sede where producto_id = k.producto_id and sede_id = k.sede_id;
  v_dif := k.cantidad - v_actual;
  select folio into v_folio from piefirme.conteos_fisicos where id = k.conteo_id;
  if v_dif <> 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (k.organizacion_id, k.sede_id, k.producto_id, 'conteo', v_dif, 'conteo', k.conteo_id, v_folio, 'Alta del producto nuevo capturado en la sucursal (inventario móvil)');
  end if;
  return jsonb_build_object('producto_id', k.producto_id, 'sede_id', k.sede_id, 'existencia', k.cantidad);
end $$;
revoke all on function piefirme.invm_alta_producto(uuid, numeric, text, text) from public, anon;
grant execute on function piefirme.invm_alta_producto(uuid, numeric, text, text) to authenticated;
notify pgrst, 'reload schema';
