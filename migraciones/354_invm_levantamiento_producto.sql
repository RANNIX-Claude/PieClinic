-- 354: el levantamiento incluye producto_id para mostrarlo en el catálogo de productos (existencia por aprobar, precio visto, foto).
-- LEVANTAMIENTO: lo que capturaron en las sucursales (producto, piezas, precio visto, importe, foto, quién y a qué hora). Solo Administración y supervisión; sin costos.
create or replace function piefirme.invm_levantamiento(p_sede uuid default null, p_limite int default 500) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'hora') desc) from (
    select jsonb_build_object('id', k.id, 'producto_id', k.producto_id, 'sede_id', k.sede_id, 'sede', s.nombre, 'persona', coalesce(pf.nombre, '—'), 'producto', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras,
        'cantidad', k.cantidad, 'precio_observado', k.precio_observado, 'importe', case when k.precio_observado is not null then round(k.cantidad * k.precio_observado, 2) end,
        'foto_path', k.foto_path, 'hora', k.actualizado_en, 'nuevo', pr.estado = 'provisional',
        'existencia_sistema', (select coalesce(sum(i.existencia), 0) from piefirme.inventario_sede i where i.producto_id = k.producto_id and i.sede_id = k.sede_id)) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      left join piefirme.perfiles pf on pf.id = k.actualizado_por
     where k.organizacion_id = v_org and (p_sede is null or k.sede_id = p_sede) and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.nombre like 'Móvil · %')
     order by k.actualizado_en desc limit least(coalesce(p_limite, 500), 2000)) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_levantamiento(uuid, int) from public, anon;
grant execute on function piefirme.invm_levantamiento(uuid, int) to authenticated;
notify pgrst, 'reload schema';
