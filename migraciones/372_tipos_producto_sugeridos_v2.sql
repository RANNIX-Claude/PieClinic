-- 372 · Tipos de producto: lista de arranque corregida tras revisar la clasificación por nombre en QA.
--   · «corrector» suelto mandaba «Corrector de postura» a Separador de dedos → ahora «corrector de dedo/juanete» y un tipo propio «Corrector de postura».
--   · Nuevos: «Compresa frío / calor» (las compresas de gel caían en Cuidado del pie) y «Bota inmovilizadora (walker)» (caía en Calzado).
--   · Media de compresión reconoce «calcetín».
-- Además la sugerencia en pantalla ahora da prioridad a la palabra que aparece primero en el nombre (src/lib/comercial/criteriosProductos.js).
-- Las organizaciones que ya cargaron la lista de 371 reciben las palabras nuevas SOLO si no las han editado; los tipos nuevos se agregan
-- al volver a pulsar «Cargar tipos sugeridos».

create or replace function piefirme.tipos_producto_sugeridos() returns integer
language plpgsql security invoker set search_path = piefirme, piefirme_app, public as $$
declare v_org uuid := piefirme_app.org_id(); n integer;
begin
  if v_org is null or piefirme_app.rol()::text <> 'administrador' then raise exception 'Solo Administración puede cargar los tipos de producto'; end if;
  insert into piefirme.tipos_producto (organizacion_id, nombre, palabras_clave, orden)
  select v_org, t.nombre, t.palabras, t.orden
    from (values
      ('Silla de ruedas', array['silla de ruedas', 'silla ruedas'], 1),
      ('Andadera', array['andadera', 'andador'], 2),
      ('Bastón', array['baston'], 3),
      ('Muleta', array['muleta'], 4),
      ('Faja', array['faja', 'cinturon lumbar', 'lumbar', 'sacrolumbar', 'abdominal'], 5),
      ('Collarín', array['collarin', 'cervical'], 6),
      ('Rodillera', array['rodillera'], 7),
      ('Tobillera', array['tobillera'], 8),
      ('Muñequera', array['muñequera', 'munequera'], 9),
      ('Codera', array['codera', 'epicondil'], 10),
      ('Hombrera / cabestrillo', array['hombrera', 'cabestrillo', 'inmovilizador de hombro'], 11),
      ('Férula', array['ferula'], 12),
      ('Media de compresión', array['media', 'pantimedia', 'calceta', 'calcetin', 'compresion', 'mmhg'], 13),
      ('Plantilla', array['plantilla'], 14),
      ('Calzado', array['zapato', 'calzado', 'sandalia', 'tenis', 'bota'], 15),
      ('Separador / corrector de dedos', array['separador', 'corrector de dedo', 'corrector de juanete', 'juanete', 'hallux', 'dedo'], 16),
      ('Talonera / almohadilla', array['talonera', 'almohadilla', 'metatarsal', 'taloneta'], 17),
      ('Auxiliar de baño', array['baño', 'bano', 'regadera', 'excusado', 'elevador', 'asiento para'], 18),
      ('Cojín', array['cojin', 'almohada'], 19),
      ('Cuidado del pie (cremas y lociones)', array['crema', 'locion', 'gel', 'spray', 'talco', 'antimicotico'], 20),
      ('Instrumental e insumo', array['gasa', 'venda', 'guante', 'alcohol', 'bisturi', 'fresa', 'pinza'], 21),
      ('Corrector de postura', array['corrector de postura', 'postura'], 22),
      ('Compresa frío / calor', array['compresa', 'terapia fria', 'frio caliente'], 23),
      ('Bota inmovilizadora (walker)', array['bota walker', 'walker', 'bota neumatica'], 24)
    ) as t(nombre, palabras, orden)
   where not exists (select 1 from piefirme.tipos_producto x where x.organizacion_id = v_org and lower(btrim(x.nombre)) = lower(t.nombre));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function piefirme.tipos_producto_sugeridos() from public, anon;
grant execute on function piefirme.tipos_producto_sugeridos() to authenticated;

update piefirme.tipos_producto set palabras_clave = array['media', 'pantimedia', 'calceta', 'calcetin', 'compresion', 'mmhg']
 where nombre = 'Media de compresión' and palabras_clave = array['media', 'pantimedia', 'calceta', 'compresion', 'mmhg'];
update piefirme.tipos_producto set palabras_clave = array['separador', 'corrector de dedo', 'corrector de juanete', 'juanete', 'hallux', 'dedo']
 where nombre = 'Separador / corrector de dedos' and palabras_clave = array['separador', 'corrector', 'juanete', 'hallux', 'dedo'];

notify pgrst, 'reload schema';
