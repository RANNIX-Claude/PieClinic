-- 412 · Cédula de lo capturado: la foto de ATRÁS del producto existente (la que se guarda en la captura, migración 404) también se muestra.
--   Antes solo se leía la del producto provisional. Orden: la de esta captura, la del alta del producto, la última que alguien capturó de ese producto.
create or replace function piefirme.invm_mis_capturas(p_limite int default 30) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_hoy date;
begin
  if (c->>'zona') is null then return '[]'::jsonb; end if;
  v_hoy := piefirme_app.hoy_org((c->>'org')::uuid);
  return coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', k.id, 'producto', pr.nombre, 'cantidad', k.cantidad, 'precio_observado', k.precio_observado,
      'foto_path', k.foto_path, 'hora', k.actualizado_en, 'provisional', pr.estado = 'provisional', 'con_inconsistencia', k.con_inconsistencia, 'inconsistencias', k.inconsistencias,
      'producto_id', pr.id, 'sku', pr.sku, 'codigo', pr.codigo_barras, 'linea', pr.categoria, 'fabricante', pr.marca, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color,
      'descripcion', pr.descripcion_web, 'medida_ancho', pr.medida_ancho, 'medida_alto', pr.medida_alto, 'foto_atras_path', coalesce(k.foto_atras_path, pr.provisional_foto_atras_path, (select k2.foto_atras_path from piefirme.conteo_capturas k2 where k2.producto_id = pr.id and k2.foto_atras_path is not null order by k2.actualizado_en desc limit 1)),
      'proveedor', coalesce((select string_agg(v.nombre, ', ' order by v.nombre) from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = pr.id), pr.provisional_proveedor),
      'precio_lista', (select p.precio from piefirme.precios p where p.producto_id = pr.id and p.item_tipo = 'producto' and p.sede_id is null
                          and p.vigente_desde <= v_hoy and (p.vigente_hasta is null or p.vigente_hasta >= v_hoy) order by p.vigente_desde desc limit 1),
      'abierta', cf.estado in ('borrador', 'capturado')) x
    from piefirme.conteo_capturas k join piefirme.productos pr on pr.id = k.producto_id join piefirme.conteos_fisicos cf on cf.id = k.conteo_id
   where k.zona_id = (c->>'zona')::uuid order by k.actualizado_en desc limit least(coalesce(p_limite, 30), 100)) t), '[]'::jsonb);
end $$;
notify pgrst, 'reload schema';
