-- 474 · Inventario con foto (pedido del dueño 2026-12-17): ya aplicado el inventario inicial, una vista del inventario real con la FOTO que se tomó
--  al contar, el producto, el precio de lista contra el precio que se vio en la etiqueta y la existencia (de la sucursal elegida o el total).
--  · inv_fotos_inventario(): por producto, la captura MÁS RECIENTE con foto (cualquier sucursal y conteo): foto, precio visto, sucursal, persona y hora.
--    Solo Administración o supervisión (las fotos del inventario móvil son suyas; recepción y podología siguen con la tabla de existencias).

create or replace function piefirme.inv_fotos_inventario() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('producto_id', t.producto_id, 'foto_path', t.foto_path, 'precio_foto', t.precio_observado,
                                                       'sede', t.sede, 'persona', t.persona, 'hora', t.actualizado_en))
    from (select distinct on (k.producto_id) k.producto_id, k.foto_path, k.precio_observado, s.nombre as sede, coalesce(pf.nombre, '—') as persona, k.actualizado_en
            from piefirme.conteo_capturas k
            join piefirme.sedes s on s.id = k.sede_id
            left join piefirme.perfiles pf on pf.id = k.actualizado_por
           where k.organizacion_id = v_org and k.foto_path is not null
           order by k.producto_id, k.actualizado_en desc) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.inv_fotos_inventario() from public, anon;
grant execute on function piefirme.inv_fotos_inventario() to authenticated;

notify pgrst, 'reload schema';
