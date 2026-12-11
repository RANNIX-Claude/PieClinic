-- 363 · Catálogo para trabajar SIN CONEXIÓN en la app móvil de captura (/inv/).
-- El celular baja este catálogo (sin costos, sin existencias) y lo guarda localmente; con él reconoce códigos, SKU y claves alternas aunque no haya señal.
-- Misma regla de búsqueda que invm_buscar. Solo para quien puede capturar (invm_ctx); no incluye productos pausados.
create or replace function piefirme.invm_catalogo() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid; v_hoy date;
begin
  v_org := (c->>'org')::uuid; v_hoy := piefirme_app.hoy_org(v_org);
  return jsonb_build_object('generado', now(), 'ciego', (c->>'ciego')::boolean, 'productos', coalesce((
    select jsonb_agg(jsonb_build_object('i', p.id, 'n', p.nombre, 'c', p.codigo_barras, 's', p.sku, 'a', p.clave_alterna,
        'p', (select pr.precio from piefirme.precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id is null
               and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1),
        't', p.talla, 'k', p.color, 'e', (p.estado = 'provisional')) order by p.nombre)
    from piefirme.productos p where p.organizacion_id = v_org and p.estado <> 'pausado'), '[]'::jsonb));
end $$;
revoke all on function piefirme.invm_catalogo() from public, anon;
grant execute on function piefirme.invm_catalogo() to authenticated;
notify pgrst, 'reload schema';
