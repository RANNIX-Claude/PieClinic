-- 434 · ZONA DEL CUERPO del producto (pedido del dueño, 2026-12-14): la clasificación que usa la supervisora en tienda, «¿en qué
-- parte del cuerpo va esta pieza?» (rodilla, brazo, columna, pie…). Es otro eje, distinto del TIPO (qué es: faja, rodillera, manga) y
-- de la LÍNEA: una manga puede ser de rodilla o de brazo. Sirve para filtrar el catálogo («todo lo que va para la rodilla»).
-- Valores en catalogos_clinica, catálogo 'zona_cuerpo' (se editan en Utilerías › Catálogos y Configuración › Catálogos, como talla y color).
-- La sugerencia por nombre vive en el cliente (src/lib/plataforma/zonaCuerpo.js) y la confirma una persona en «Revisión de talla, color y marca».
-- Se lee directo de productos.zona_cuerpo (no se toca la vista prp_productos, que difiere entre ambientes).

alter table piefirme.productos add column if not exists zona_cuerpo text;
create index if not exists productos_zona_cuerpo_idx on piefirme.productos (organizacion_id, zona_cuerpo);
comment on column piefirme.productos.zona_cuerpo is 'Parte del cuerpo en que va el producto (catálogo zona_cuerpo de catalogos_clinica). Migración 434.';

insert into piefirme.catalogos_clinica (organizacion_id, catalogo, clave, nombre, orden, editable, meta)
select o.id, 'zona_cuerpo', v.clave, v.nombre, v.orden, true, jsonb_build_object('descripcion', v.descr)
  from piefirme.organizaciones o
 cross join (values
   ('cabeza_cuello', 'Cabeza y cuello', 1, 'Collarines, almohadas cervicales'),
   ('hombro', 'Hombro', 2, 'Cabestrillos, inmovilizadores de hombro y clavícula'),
   ('brazo_codo', 'Brazo y codo', 3, 'Coderas, mangas de brazo, epicondilitis'),
   ('muneca_mano', 'Muñeca y mano', 4, 'Muñequeras, férulas de pulgar y de mano'),
   ('columna', 'Columna y espalda', 5, 'Fajas sacro-lumbares, correctores de postura, corsés'),
   ('torax_abdomen', 'Tórax y abdomen', 6, 'Fajas abdominales e inguinales, suspensorios, costales'),
   ('cadera_muslo', 'Cadera y muslo', 7, 'Musleras, arnés de cadera'),
   ('rodilla', 'Rodilla', 8, 'Rodilleras, mangas de rodilla, inmovilizadores de rodilla'),
   ('pierna_tobillo', 'Pierna y tobillo', 9, 'Tobilleras, botas walker, medias de compresión'),
   ('pie', 'Pie', 10, 'Plantillas, zapatos, taloneras, separadores, juaneteras'),
   ('movilidad', 'Movilidad y traslado', 11, 'Sillas de ruedas, andaderas, bastones, muletas, baño'),
   ('equipo', 'Equipo y diagnóstico', 12, 'Baumanómetros, oxímetros, termómetros, lámparas'),
   ('general', 'Varias zonas / general', 13, 'Vendas, cintas, compresas, mantas, rehabilitación general')
 ) v(clave, nombre, orden, descr)
on conflict (organizacion_id, catalogo, clave) do nothing;

notify pgrst, 'reload schema';
