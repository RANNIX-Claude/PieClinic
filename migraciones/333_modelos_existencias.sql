-- 333 · GRAN PRODUCTO · EXISTENCIAS por modelo × variante × sucursal.
--  · prp_modelo_existencias (security_invoker): la vista de ADMINISTRACIÓN. Une modelo, variante y sucursal; respeta el RLS de cada tabla (el usuario ve las sedes
--    que le tocan) y el costo solo lo ve quien tiene piefirme_app.ve_costos() (administrador y supervisor; recepción y podología NUNCA).
--  · modelo_existencias(): la CONSULTA de toda la red (SECURITY DEFINER, sin costos): cada sucursal ve cuánto hay en las demás, por ID/SKU/código de barras/nombre del
--    modelo. Devuelve una fila por variante × sucursal donde la variante se maneja, y una fila sin sucursal para las variantes que aún no están en ninguna.
--    También regresa los productos sin modelo (un «modelo» de una sola pieza) para que la consulta sea una sola.

create or replace view piefirme.prp_modelo_existencias with (security_invoker = true) as
select m.id as modelo_id, m.organizacion_id, m.folio as modelo_folio, m.codigo as modelo, m.nombre as modelo_nombre, m.marca, m.categoria, m.estado as modelo_estado,
       p.id as producto_id, p.sku, p.codigo_barras, p.color, p.talla, p.estado as producto_estado, p.precio_hereda,
       piefirme.precio_vigente('producto', p.id, null, null)::numeric as precio_lista,
       i.id as inventario_id, i.sede_id, s.nombre as sede_nombre, i.existencia, i.minimo, i.maximo, i.ubicacion,
       case when i.id is null then null
            when i.existencia <= 0 then 'sin_existencia'
            when i.existencia < i.minimo then 'bajo_minimo'
            when i.existencia = i.minimo and i.minimo > 0 then 'en_el_minimo'
            else 'ok' end as estado_existencia,
       (case when piefirme_app.ve_costos() then p.costo_promedio end)::numeric(14,2) as costo_promedio,
       (case when piefirme_app.ve_costos() and i.id is not null then round(i.existencia * p.costo_promedio, 2) end) as valor
  from piefirme.producto_modelos m
  join piefirme.productos p on p.modelo_id = m.id
  left join piefirme.inventario_sede i on i.producto_id = p.id
  left join piefirme.sedes s on s.id = i.sede_id;

create or replace function piefirme.modelo_existencias(p_texto text default null, p_modelo uuid default null, p_limite integer default 20)
returns table (modelo_id uuid, modelo_codigo text, modelo_nombre text, marca text, categoria text, producto_id uuid, sku text, codigo_barras text, color text, talla text,
               nombre text, imagen_path text, precio_lista numeric, precio_hereda boolean, sede_id uuid, sede_nombre text, existencia numeric, minimo numeric, maximo numeric, ubicacion text)
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); t text := lower(btrim(coalesce(p_texto, ''))); z text := ltrim(btrim(coalesce(p_texto, '')), '0');
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor', 'recepcion', 'podologo') then raise exception 'sin permiso' using errcode = '42501'; end if;
  return query
  with hit as (
    select p.id, p.modelo_id as mid from piefirme.productos p left join piefirme.producto_modelos m on m.id = p.modelo_id
     where p.organizacion_id = v_org and p.estado <> 'pausado'
       and ( (p_modelo is not null and p.modelo_id = p_modelo)
          or (p_modelo is null and t <> ''
              and ( lower(p.sku) = t or p.codigo_barras = btrim(p_texto) or lower(coalesce(p.clave_alterna, '')) = t or lower(coalesce(m.codigo, p.modelo, '')) = t
                 or (z <> '' and p.codigo_barras is not null and ltrim(p.codigo_barras, '0') = z)
                 or (length(t) >= 2 and not exists (
                      select 1 from unnest(string_to_array(t, ' ')) w
                       where w <> '' and lower(concat_ws(' ', p.nombre, p.sku, m.codigo, m.nombre, p.color, p.talla, p.marca, m.marca)) not like '%' || w || '%')))))),
  claves as (select distinct coalesce(h.mid, h.id) as k from hit h),
  top as (select k from claves order by k limit greatest(1, least(coalesce(p_limite, 20), 100)))
  select m.id, coalesce(m.codigo, p.sku), coalesce(m.nombre, p.nombre), coalesce(m.marca, p.marca), coalesce(m.categoria, p.categoria),
         p.id, p.sku, p.codigo_barras, p.color, p.talla, p.nombre, p.imagen_path,
         piefirme.precio_vigente('producto', p.id, null, null)::numeric, p.precio_hereda,
         s.id, s.nombre, i.existencia, i.minimo, i.maximo, i.ubicacion
    from top
    join piefirme.productos p on p.organizacion_id = v_org and coalesce(p.modelo_id, p.id) = top.k and p.estado <> 'pausado'
    left join piefirme.producto_modelos m on m.id = p.modelo_id
    left join piefirme.inventario_sede i on i.producto_id = p.id
    left join piefirme.sedes s on s.id = i.sede_id and s.activa
   where i.id is null or s.id is not null
   order by coalesce(m.codigo, p.sku), p.color nulls first, p.talla nulls first, p.sku, s.nombre;
end $$;

revoke all on function piefirme.modelo_existencias(text, uuid, integer) from public, anon;
grant execute on function piefirme.modelo_existencias(text, uuid, integer) to authenticated;
revoke all on piefirme.prp_modelo_existencias from public, anon;
grant select on piefirme.prp_modelo_existencias to authenticated;
grant all on piefirme.prp_modelo_existencias to service_role;

notify pgrst, 'reload schema';
