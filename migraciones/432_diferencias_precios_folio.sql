-- 432 · Diferencias de precios: cada renglón trae el ID del producto (folio) y modelo, y por sucursal quién capturó (también si nadie
-- corrigió la captura: antes salía vacío) y las rutas de las dos fotos, para validar en la ficha (pedido del dueño, 2026-12-14).

create or replace function piefirme.invm_precios_diferencias() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_hoy date;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  return coalesce((select jsonb_agg(x order by (x->>'nuevo') desc, x->>'producto') from (
    select jsonb_build_object('producto_id', p.id, 'producto', p.nombre, 'folio', p.folio, 'modelo', p.modelo, 'marca', p.marca, 'categoria', nullif(p.categoria, 'Por clasificar'), 'sku', p.sku, 'codigo', p.codigo_barras, 'nuevo', p.estado = 'provisional',
      'conflicto', p.id in (select piefirme.inv_precios_en_conflicto(v_org)),
      'foto_path', (select k.foto_path from piefirme.conteo_capturas k where k.producto_id = p.id and k.foto_path is not null order by k.actualizado_en desc limit 1),
      'precio_catalogo', (select pr.precio from piefirme.precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id is null
                           and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1),
      'proveedor_id', (select pp.proveedor_id from piefirme.proveedor_productos pp where pp.producto_id = p.id order by pp.created_at limit 1),
      'sedes', (select jsonb_agg(jsonb_build_object('sede_id', k.sede_id, 'sede', s.nombre, 'precio', k.precio_observado, 'piezas', k.cantidad, 'persona', pf.nombre, 'hora', k.actualizado_en, 'foto', k.foto_path, 'foto_atras', k.foto_atras_path, 'inconsistencias', k.inconsistencias, 'captura_id', k.id, 'conteo_estado', c.estado) order by s.nombre)
                  from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id join piefirme.sedes s on s.id = k.sede_id
                  left join piefirme.perfiles pf on pf.id = coalesce(k.actualizado_por, k.creado_por)
                 where k.producto_id = p.id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado'))) as x
      from piefirme.productos p
     where p.organizacion_id = v_org and (p.estado = 'provisional' or p.id in (select piefirme.inv_precios_en_conflicto(v_org)))
       and exists (select 1 from piefirme.conteo_capturas k join piefirme.conteos_fisicos c on c.id = k.conteo_id where k.producto_id = p.id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado'))
  ) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_precios_diferencias() from public, anon;
grant execute on function piefirme.invm_precios_diferencias() to authenticated;
notify pgrst, 'reload schema';
