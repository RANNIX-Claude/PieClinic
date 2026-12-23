-- 562 · Foto del producto desde «Agregar artículo» de Caja (pedido del dueño, 2026-12-23): quien da de alta o registra piezas puede tomarle foto y se ve en Caja,
-- Catálogo y Consulta de producto. Se guarda como foto de REFERENCIA (productos.foto_inventario_path, 560); la oficial (imagen_path) sigue siendo de Administración
-- o de quien tenga la función «fotos_catalogo». No reemplaza una foto que ya exista. El archivo se sube antes al bucket del inventario, en <org>/<sucursal>/caja/.
-- Depende de: 337, 351 (operario y encargado suben al bucket), 560, 561.
create or replace function piefirme.producto_foto_caja(p_sede uuid, p_producto uuid, p_path text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); p piefirme.productos%rowtype;
begin
  if not piefirme_app.org_activa() or not (piefirme_app.es_admin() or piefirme_app.rol()::text in ('encargado', 'operario')) then
    raise exception 'solo Administración, la encargada o el operario agregan fotos desde Caja' using errcode = '42501';
  end if;
  if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) or not piefirme_app.puede_sede(p_sede) then
    raise exception 'sucursal no permitida' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ ('^' || v_org::text || '/' || p_sede::text || '/caja/[A-Za-z0-9-]+\.jpg$')
     or not exists (select 1 from storage.objects where bucket_id = 'pf-inventario-movil' and name = p_path) then
    raise exception 'la foto no se subió bien: vuelve a tomarla' using errcode = '22023';
  end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org for update;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if nullif(p.imagen_path, '') is not null or nullif(p.foto_inventario_path, '') is not null then
    raise exception 'ese producto ya tiene foto: para cambiarla, pide a Administración' using errcode = 'PF409';
  end if;
  update piefirme.productos set foto_inventario_path = p_path, foto_inventario_sede_id = p_sede where id = p_producto;
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'actualizar', 'productos', p_producto::text, jsonb_build_object('origen', 'alta_en_caja', 'campo', 'foto_inventario_path', 'foto', p_path));
  return jsonb_build_object('id', p_producto, 'foto_inventario_path', p_path);
end $$;
revoke all on function piefirme.producto_foto_caja(uuid, uuid, text) from public, anon;
grant execute on function piefirme.producto_foto_caja(uuid, uuid, text) to authenticated;
notify pgrst, 'reload schema';
