-- 455 · Traspasos: buscador incremental de artículos (reemplaza el combo con todo el catálogo).
-- RPC de SOLO LECTURA: devuelve los artículos de una sucursal (la de origen) con existencia mayor a cero cuyo código, modelo o nombre contengan
-- el texto (en cualquier parte, sin mayúsculas ni acentos; varias palabras = todas deben aparecer). La existencia y el precio son los de ESA sucursal:
-- existencia de inventario_sede y precio_vigente('producto', id, sede) (el precio propio de la sede si lo hay; si no, el de lista).
-- No devuelve costos. security invoker: el RLS de inventario y productos sigue mandando (nadie ve sedes que no le tocan).
-- Sin índice trigram: el catálogo es de pocos miles de renglones y la búsqueda ya acota por sede y existencia (pg_trgm no está instalada).
-- ADITIVA. No toca el flujo de traspasos. Depende de: 020, 040, 076, 328.
set search_path = piefirme, piefirme_app, extensions;

-- minúsculas y sin acentos (ñ→n, ü→u), para comparar texto de forma tolerante
create or replace function piefirme.norm_busqueda(p_texto text) returns text
language sql immutable parallel safe set search_path = pg_catalog as $$
  select lower(translate(coalesce(p_texto, ''), 'áéíóúüñÁÉÍÓÚÜÑàèìòùÀÈÌÒÙ', 'aeiouunAEIOUUNaeiouAEIOU'))
$$;

create or replace function piefirme.traspaso_buscar_articulos(p_sede uuid, p_texto text, p_limite int default 20)
returns jsonb language plpgsql stable security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_txt   text := btrim(piefirme.norm_busqueda(p_texto));
  v_term  text[];
  v_lim   int := least(greatest(coalesce(p_limite, 20), 1), 50);
  v_total int;
  v_filas jsonb;
begin
  if p_sede is null or char_length(v_txt) < 2 then
    return jsonb_build_object('total', 0, 'filas', '[]'::jsonb);
  end if;
  -- cada palabra se escapa para que % _ \ del usuario se busquen literalmente
  v_term := array(select '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%'
                    from unnest(regexp_split_to_array(v_txt, '\s+')) t where t <> '');

  with hit as (
    select p.id as producto_id,
           case when piefirme.norm_busqueda(p.sku) = v_txt or piefirme.norm_busqueda(p.codigo_barras) = v_txt or piefirme.norm_busqueda(p.clave_alterna) = v_txt then 0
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
revoke all on function piefirme.traspaso_buscar_articulos(uuid, text, int) from public, anon;
grant execute on function piefirme.traspaso_buscar_articulos(uuid, text, int) to authenticated;
