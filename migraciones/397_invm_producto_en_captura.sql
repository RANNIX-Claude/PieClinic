-- 397 · Ficha del producto (web): lo que el inventario inicial móvil lleva capturado y SIN aprobar, para que Administración vea por qué la
-- existencia y el precio de venta todavía no cambian (decisión del dueño, 2026-12-12).
--   · Piezas contadas por sucursal (suma de todas las personas que lo contaron), quién, cuándo y si la captura está cerrada.
--   · Precios de venta propuestos desde el anaquel que esperan aprobación.
--   · Solo Administración y supervisión; para los demás devuelve vacío (la ficha no falla). Sin costos.
-- Además: un producto SIN precio de venta en el sistema ya no se marca como inconsistencia al capturar su precio (el precio capturado es
-- justamente la propuesta que falta); se limpian las marcas que se guardaron así.

create or replace function piefirme.invm_producto_en_captura(p_producto uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if coalesce(piefirme_app.rol()::text, '') not in ('administrador', 'supervisor') then return jsonb_build_object('sedes', '[]'::jsonb, 'precios', '[]'::jsonb); end if;
  return jsonb_build_object(
    'sedes', coalesce((select jsonb_agg(x order by x->>'sede') from (
        select jsonb_build_object('sede_id', c.sede_id, 'sede', s.nombre, 'conteo_id', c.id, 'conteo_estado', c.estado, 'cerrada', c.captura_cerrada_en is not null,
                 'cantidad', sum(k.cantidad), 'personas', string_agg(distinct coalesce(pf.nombre, '—'), ', '), 'ultima', max(k.actualizado_en),
                 'con_inconsistencia', bool_or(k.con_inconsistencia)) x
          from piefirme.conteo_capturas k
          join piefirme.conteos_fisicos c on c.id = k.conteo_id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado')
          join piefirme.sedes s on s.id = c.sede_id
          left join piefirme.perfiles pf on pf.id = k.creado_por
         where k.producto_id = p_producto and k.organizacion_id = v_org
         group by c.id, c.sede_id, s.nombre, c.estado, c.captura_cerrada_en) t), '[]'::jsonb),
    'precios', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'precio', o.precio, 'precio_vigente', o.precio_vigente, 'sede', s.nombre,
                 'persona', coalesce(pf.nombre, '—'), 'fecha', o.propuesto_en) order by o.propuesto_en desc)
          from piefirme.inv_precios_observados o
          left join piefirme.sedes s on s.id = o.sede_id
          left join piefirme.perfiles pf on pf.id = o.propuesto_por
         where o.producto_id = p_producto and o.organizacion_id = v_org and o.estado = 'pendiente'), '[]'::jsonb));
end $$;
revoke all on function piefirme.invm_producto_en_captura(uuid) from public, anon;
grant execute on function piefirme.invm_producto_en_captura(uuid) to authenticated;

-- Marcas falsas: «El producto no tiene precio en el sistema.» no es una inconsistencia.
update piefirme.conteo_capturas
   set inconsistencias = coalesce((select jsonb_agg(e) from jsonb_array_elements(inconsistencias) e
                                    where not (e->>'campo' = 'precio' and e->>'mensaje' like 'El producto no tiene precio en el sistema%')), '[]'::jsonb)
 where con_inconsistencia
   and exists (select 1 from jsonb_array_elements(inconsistencias) e where e->>'campo' = 'precio' and e->>'mensaje' like 'El producto no tiene precio en el sistema%');

notify pgrst, 'reload schema';
