-- 422 · Catálogos de TALLA y COLOR de producto (pedido del dueño, 2026-12-12): los campos Talla y Color dejan de ser texto libre
-- y se eligen de una lista (combo). Viven en catalogos_clinica (catálogos 'talla_producto' y 'color_producto'); se editan en
-- Utilerías › Catálogos (Superadministrador) y en Configuración › Catálogos. meta->>'descripcion' es la leyenda («CH» = Chica).
-- catalogo_valores(catalogo): lectura para cualquier perfil de la clínica, incluido el inventarista (que no tiene políticas sobre tablas).

insert into piefirme.catalogos_clinica (organizacion_id, catalogo, clave, nombre, orden, editable, meta)
select o.id, v.cat, v.clave, v.nombre, v.orden, true, case when v.descr is null then '{}'::jsonb else jsonb_build_object('descripcion', v.descr) end
  from piefirme.organizaciones o
 cross join (values
   ('talla_producto', 'sin_talla', 'Sin talla', 1, 'El producto no maneja talla'),
   ('talla_producto', 'xch', 'XCH', 2, 'Extra chica'),
   ('talla_producto', 'ch', 'CH', 3, 'Chica'),
   ('talla_producto', 'md', 'MD', 4, 'Mediana'),
   ('talla_producto', 'gd', 'GD', 5, 'Grande'),
   ('talla_producto', 'xg', 'XG', 6, 'Extra grande'),
   ('talla_producto', 'xxg', 'XXG', 7, 'Doble extra grande'),
   ('talla_producto', 'unica', 'Única', 8, 'Unitalla / universal'),
   ('talla_producto', 'n22', '22', 20, 'Calzado'), ('talla_producto', 'n22_5', '22.5', 21, 'Calzado'),
   ('talla_producto', 'n23', '23', 22, 'Calzado'), ('talla_producto', 'n23_5', '23.5', 23, 'Calzado'),
   ('talla_producto', 'n24', '24', 24, 'Calzado'), ('talla_producto', 'n24_5', '24.5', 25, 'Calzado'),
   ('talla_producto', 'n25', '25', 26, 'Calzado'), ('talla_producto', 'n25_5', '25.5', 27, 'Calzado'),
   ('talla_producto', 'n26', '26', 28, 'Calzado'), ('talla_producto', 'n26_5', '26.5', 29, 'Calzado'),
   ('talla_producto', 'n27', '27', 30, 'Calzado'), ('talla_producto', 'n27_5', '27.5', 31, 'Calzado'),
   ('talla_producto', 'n28', '28', 32, 'Calzado'), ('talla_producto', 'n28_5', '28.5', 33, 'Calzado'),
   ('talla_producto', 'n29', '29', 34, 'Calzado'), ('talla_producto', 'n30', '30', 35, 'Calzado'),
   ('color_producto', 'negro', 'Negro', 1, null), ('color_producto', 'blanco', 'Blanco', 2, null),
   ('color_producto', 'beige', 'Beige', 3, null), ('color_producto', 'piel', 'Piel', 4, null),
   ('color_producto', 'crema', 'Crema', 5, null), ('color_producto', 'gris', 'Gris', 6, null),
   ('color_producto', 'azul', 'Azul', 7, null), ('color_producto', 'azul_marino', 'Azul marino', 8, null),
   ('color_producto', 'rojo', 'Rojo', 9, null), ('color_producto', 'vino', 'Vino', 10, null),
   ('color_producto', 'rosa', 'Rosa', 11, null), ('color_producto', 'morado', 'Morado', 12, null),
   ('color_producto', 'verde', 'Verde', 13, null), ('color_producto', 'amarillo', 'Amarillo', 14, null),
   ('color_producto', 'naranja', 'Naranja', 15, null), ('color_producto', 'cafe', 'Café', 16, null),
   ('color_producto', 'multicolor', 'Multicolor', 17, null), ('color_producto', 'sin_color', 'Sin color', 18, 'No aplica')
 ) v(cat, clave, nombre, orden, descr)
on conflict (organizacion_id, catalogo, clave) do nothing;

-- Valores activos de un catálogo de la clínica, en orden. Para cualquier perfil (activo o inventarista recién registrado) de la organización.
create or replace function piefirme.catalogo_valores(p_catalogo text) returns jsonb
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('clave', c.clave, 'nombre', c.nombre, 'descripcion', c.meta->>'descripcion') order by c.orden, c.nombre), '[]'::jsonb)
    from piefirme.catalogos_clinica c
   where c.catalogo = p_catalogo and c.activo
     and c.organizacion_id = (select organizacion_id from piefirme.perfiles where id = auth.uid())
$$;
revoke all on function piefirme.catalogo_valores(text) from public, anon;
grant execute on function piefirme.catalogo_valores(text) to authenticated;
notify pgrst, 'reload schema';
