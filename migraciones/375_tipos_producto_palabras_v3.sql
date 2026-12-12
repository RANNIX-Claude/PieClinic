-- 375 · Palabras clave de los tipos de producto, v3 (revisión con el catálogo real de Pie Clinic, dic-2026).
-- La coincidencia ahora es por PALABRA COMPLETA (admite plural), en src/lib/comercial/criteriosProductos.js → sugerirTipo:
-- «media» ya no atrapa «mediano», «venda» ya no atrapa «vendaje». Se quitan palabras que clasificaban mal («compresion», «cervical»,
-- «dedo», «gel») y se agregan las que faltaban (tobimedia, collar, anillo subrotuliano, soporte para tobillo/muñeca, bota alta/corta/larga walker…).
-- La función de tipos sugeridos queda con la v3; las organizaciones que ya cargaron los tipos se actualizan solo si no tocaron esas palabras.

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
      ('Faja', array['faja', 'cinturon lumbar', 'cinturon de sujecion lumbar', 'lumbar', 'sacrolumbar', 'abdominal'], 5),
      ('Collarín', array['collarin', 'collar', 'collar cervical', 'collar filadelfia'], 6),
      ('Rodillera', array['rodillera', 'anillo subrotuliano', 'anillo subrutuliano', 'subrotuliano', 'subrutuliano'], 7),
      ('Tobillera', array['tobillera', 'soporte para tobillo', 'estabilizador de tobillo'], 8),
      ('Muñequera', array['muñequera', 'munequera', 'soporte para muñeca', 'soporte para muneca'], 9),
      ('Codera', array['codera', 'epicondilitis', 'soporte para tenista'], 10),
      ('Hombrera / cabestrillo', array['hombrera', 'cabestrillo', 'inmovilizador de hombro'], 11),
      ('Férula', array['ferula', 'fer'], 12),
      ('Media de compresión', array['media', 'pantimedia', 'tobimedia', 'calceta', 'calcetin', 'mmhg'], 13),
      ('Plantilla', array['plantilla'], 14),
      ('Calzado', array['zapato', 'calzado', 'sandalia', 'tenis', 'bota'], 15),
      ('Separador / corrector de dedos', array['separador', 'corrector de dedo', 'corrector de juanete', 'juanete', 'hallux', 'alineador de dedo'], 16),
      ('Talonera / almohadilla', array['talonera', 'almohadilla', 'metatarsal', 'taloneta'], 17),
      ('Auxiliar de baño', array['baño', 'bano', 'regadera', 'excusado', 'elevador', 'asiento para'], 18),
      ('Cojín', array['cojin', 'almohada'], 19),
      ('Cuidado del pie (cremas y lociones)', array['crema', 'locion', 'spray', 'talco', 'antimicotico'], 20),
      ('Instrumental e insumo', array['gasa', 'venda', 'guante', 'alcohol', 'bisturi', 'fresa', 'pinza'], 21),
      ('Corrector de postura', array['corrector de postura', 'postura'], 22),
      ('Compresa frío / calor', array['compresa', 'terapia fria', 'frio caliente'], 23),
      ('Bota inmovilizadora (walker)', array['bota walker', 'walker', 'bota neumatica', 'bota alta walker', 'bota corta walker', 'bota larga walker'], 24)
    ) as t(nombre, palabras, orden)
   where not exists (select 1 from piefirme.tipos_producto x where x.organizacion_id = v_org and lower(btrim(x.nombre)) = lower(t.nombre));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function piefirme.tipos_producto_sugeridos() from public, anon;
grant execute on function piefirme.tipos_producto_sugeridos() to authenticated;

update piefirme.tipos_producto set palabras_clave = array['faja', 'cinturon lumbar', 'cinturon de sujecion lumbar', 'lumbar', 'sacrolumbar', 'abdominal']
 where nombre = 'Faja' and palabras_clave = array['faja', 'cinturon lumbar', 'lumbar', 'sacrolumbar', 'abdominal'];
update piefirme.tipos_producto set palabras_clave = array['collarin', 'collar', 'collar cervical', 'collar filadelfia']
 where nombre = 'Collarín' and palabras_clave = array['collarin', 'cervical'];
update piefirme.tipos_producto set palabras_clave = array['rodillera', 'anillo subrotuliano', 'anillo subrutuliano', 'subrotuliano', 'subrutuliano']
 where nombre = 'Rodillera' and palabras_clave = array['rodillera'];
update piefirme.tipos_producto set palabras_clave = array['tobillera', 'soporte para tobillo', 'estabilizador de tobillo']
 where nombre = 'Tobillera' and palabras_clave = array['tobillera'];
update piefirme.tipos_producto set palabras_clave = array['muñequera', 'munequera', 'soporte para muñeca', 'soporte para muneca']
 where nombre = 'Muñequera' and palabras_clave = array['muñequera', 'munequera'];
update piefirme.tipos_producto set palabras_clave = array['ferula', 'fer']
 where nombre = 'Férula' and palabras_clave = array['ferula'];
update piefirme.tipos_producto set palabras_clave = array['media', 'pantimedia', 'tobimedia', 'calceta', 'calcetin', 'mmhg']
 where nombre = 'Media de compresión' and palabras_clave = array['media', 'pantimedia', 'calceta', 'calcetin', 'compresion', 'mmhg'];
update piefirme.tipos_producto set palabras_clave = array['separador', 'corrector de dedo', 'corrector de juanete', 'juanete', 'hallux', 'alineador de dedo']
 where nombre = 'Separador / corrector de dedos' and palabras_clave = array['separador', 'corrector de dedo', 'corrector de juanete', 'juanete', 'hallux', 'dedo'];
update piefirme.tipos_producto set palabras_clave = array['bota walker', 'walker', 'bota neumatica', 'bota alta walker', 'bota corta walker', 'bota larga walker']
 where nombre = 'Bota inmovilizadora (walker)' and palabras_clave = array['bota walker', 'walker', 'bota neumatica'];
update piefirme.tipos_producto set palabras_clave = array['crema', 'locion', 'spray', 'talco', 'antimicotico']
 where nombre = 'Cuidado del pie (cremas y lociones)' and palabras_clave = array['crema', 'locion', 'gel', 'spray', 'talco', 'antimicotico'];
update piefirme.tipos_producto set palabras_clave = array['codera', 'epicondilitis', 'soporte para tenista']
 where nombre = 'Codera' and palabras_clave = array['codera', 'epicondil'];

notify pgrst, 'reload schema';
