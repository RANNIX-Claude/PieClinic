-- 488 · Traspasos · el buscador de artículos también EXPLORA: al hacer clic en la caja vacía lista una muestra (por nombre) de los artículos con existencia
-- en la sucursal de origen, con el total real, para que se vea qué hay sin tener que escribir (pedido del dueño, 2026-12-17).
-- Mismo resultado que la 485 (existencia y precio de la sucursal, sin costos, security invoker); agrega p_explorar (por omisión false = igual que antes:
-- con menos de 2 caracteres no devuelve nada). Reemplaza la función de la 485 (cambia la firma, por eso se borra la anterior). Depende de: 485.
set search_path = piefirme, piefirme_app, extensions;

drop function if exists piefirme.traspaso_buscar_articulos(uuid, text, int);

create or replace function piefirme.traspaso_buscar_articulos(p_sede uuid, p_texto text, p_limite int default 20, p_explorar boolean default false)
returns jsonb language plpgsql stable security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_txt   text := btrim(piefirme.norm_busqueda(p_texto));
  v_term  text[];
  v_lim   int := least(greatest(coalesce(p_limite, 20), 1), 50);
  v_total int;
  v_filas jsonb;
begin
  if p_sede is null or (char_length(v_txt) < 2 and not coalesce(p_explorar, false)) then
    return jsonb_build_object('total', 0, 'filas', '[]'::jsonb);
  end if;
  if char_length(v_txt) < 2 then
    v_txt := '';
    v_term := array['%'];   -- explorar: todo lo que tenga existencia
  else
    -- cada palabra se escapa para que % _ \ del usuario se busquen literalmente
    v_term := array(select '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%'
                      from unnest(regexp_split_to_array(v_txt, '\s+')) t where t <> '');
  end if;

  with hit as (
    select p.id as producto_id,
           case when v_txt = '' then 2
                when piefirme.norm_busqueda(p.sku) = v_txt or piefirme.norm_busqueda(p.codigo_barras) = v_txt or piefirme.norm_busqueda(p.clave_alterna) = v_txt then 0
                when piefirme.norm_busqueda(p.sku) like v_txt || '%' or piefirme.norm_busqueda(p.codigo_barras) like v_txt || '%' then 1
                else 2 end as orden
      from piefirme.inventario_sede i
      join piefirme.productos p on p.id = i.producto_id
     where i.sede_id = p_sede and i.existencia > 0 and p.estado <> 'pausado'
       and piefirme.norm_busqueda(concat_ws(' ', p.sku, p.codigo_barras, p.clave_alterna, p.modelo, p.nombre)) like all (v_term)
  ), top as (
    select h.producto_id, h.orden, p.sku, p.codigo_barras, p.modelo, p.nombre
      from hit h join piefirme.productos p on p.id = h.producto_id
     order by h.orden, p.nombre limit v_lim
  )
  select (select count(*) from hit),
         coalesce((select jsonb_agg(jsonb_build_object('producto_id', t.producto_id, 'sku', t.sku, 'codigo_barras', t.codigo_barras, 'modelo', t.modelo, 'nombre', t.nombre,
                     'unidad', coalesce(nullif(pp.unidad_venta, ''), 'pieza'), 'existencia', i.existencia::float8,
                     'precio', piefirme.precio_vigente('producto', t.producto_id, p_sede)) order by t.orden, t.nombre)
                     from top t join piefirme.productos pp on pp.id = t.producto_id
                     join piefirme.inventario_sede i on i.sede_id = p_sede and i.producto_id = t.producto_id), '[]'::jsonb)
    into v_total, v_filas;

  return jsonb_build_object('total', v_total, 'filas', v_filas);
end $$;
revoke all on function piefirme.traspaso_buscar_articulos(uuid, text, int, boolean) from public, anon;
grant execute on function piefirme.traspaso_buscar_articulos(uuid, text, int, boolean) to authenticated;
notify pgrst, 'reload schema';
