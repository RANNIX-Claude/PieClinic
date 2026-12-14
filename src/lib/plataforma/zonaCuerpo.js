// Zona del cuerpo sugerida por el NOMBRE del producto (migración 434, catálogo 'zona_cuerpo'): «¿en qué parte del cuerpo va esta pieza?».
// Reglas por palabra clave, sin IA. Una palabra clave coincide al inicio de una palabra; gana la que aparece MÁS AL PRINCIPIO del nombre
// (el sustantivo va primero: «RODILLERA con varilla», «FAJA SACRO-LUMBAR») y, si empatan, la más larga. La sugerencia la confirma una persona.
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export const ZONAS = {
  'Cabeza y cuello': ['collarin', 'cervical', 'cuello', 'mentonera'],
  'Hombro': ['hombro', 'cabestrillo', 'clavicula', 'charnela de hombro'],
  'Brazo y codo': ['codo', 'codera', 'brazo', 'antebrazo', 'epicondil', 'humero', 'brazalete'],
  'Muñeca y mano': ['muneca', 'munequera', 'mano', 'pulgar', 'palma', 'carpo', 'tunel carpiano', 'dedo de la mano', 'manos', 'guante', 'ejercitador de dedos', 'fortalecedor de dedos'],
  'Columna y espalda': ['lumbar', 'sacro', 'espalda', 'columna', 'postura', 'postural', 'dorsal', 'dorso', 'taylor', 'corset', 'corse', 'jewett'],
  'Tórax y abdomen': ['abdomen', 'abdominal', 'inguinal', 'hernia', 'reductor', 'vientre', 'costal', 'torax', 'toracic', 'suspensorio', 'postparto', 'posparto', 'cintura', 'umbilical'],
  'Cadera y muslo': ['cadera', 'muslo', 'muslera', 'gluteo', 'pavlik', 'femur'],
  'Rodilla': ['rodilla', 'rodillera', 'rotula', 'rotuliano', 'patelar', 'menisco'],
  'Pierna y tobillo': ['tobillo', 'tobillera', 'pierna', 'pantorrilla', 'espinilla', 'walker', 'bota', 'media de compresion', 'medias', 'varices', 'tibia', 'aquiles'],
  'Pie': ['pie', 'pies', 'plantilla', 'zapato', 'calzado', 'sandalia', 'talon', 'talonera', 'juanete', 'juanetera', 'hallux', 'metatars', 'fascitis', 'separador', 'callo', 'una', 'unas', 'calcetin', 'calceta', 'dedo del pie', 'dedos del pie', 'ortopie', 'arco'],
  'Movilidad y traslado': ['silla de ruedas', 'silla', 'andadera', 'andador', 'baston', 'muleta', 'traslado', 'ducha', 'regadera', 'comodo', 'cono', 'llanta', 'canuela', 'pedales', 'elevador de asiento', 'barra de apoyo', 'grua', 'sanitario', 'wc'],
  'Equipo y diagnóstico': ['baumanometro', 'oximetro', 'termometro', 'lampara', 'glucometro', 'nebulizador', 'estetoscopio', 'bascula', 'tensiometro', 'cubre bocas', 'cubrebocas', 'mascarilla', 'inspirometro', 'inpirometro', 'aspirador', 'dopler', 'doppler', 'dobler', 'mandil', 'tina'],
  'Varias zonas / general': ['venda', 'vendaje', 'kinesiolog', 'compresa', 'manta', 'colchon', 'cojin', 'pelota', 'liga', 'ligas', 'gel', 'crema', 'cinta', 'banda', 'plastilina', 'disco', 'rodillo', 'pesas', 'mancuerna', 'ferula de aluminio'],
}
// Expresiones de varias palabras que cambian la zona aunque otra palabra aparezca antes («manga para RODILLA», «media de compresión»).
const LISTA = Object.entries(ZONAS).flatMap(([zona, ps]) => ps.map(p => ({ zona, p: norm(p) })))

/** Zona sugerida por el nombre → { zona, palabra } o null. */
export function sugerirZona(nombre) {
  const t = ` ${norm(nombre).replace(/[^a-z0-9]+/g, ' ').trim()} `
  if (t.trim() === '') return null
  let mejor = null
  for (const { zona, p } of LISTA) {
    const i = t.indexOf(` ${p}`)
    if (i < 0) continue
    // «pie» y «una» solo como palabra completa (no «piel», «unas» ya está aparte, «unitalla»)
    if (['pie', 'una', 'arco', 'liga', 'gel', 'mano', 'cono', 'bota', 'silla'].includes(p) && t[i + p.length + 1] !== ' ') continue
    if (!mejor || i < mejor.i || (i === mejor.i && p.length > mejor.p.length)) mejor = { zona, p, i }
  }
  return mejor ? { zona: mejor.zona, palabra: mejor.p } : null
}

/** Estado de la zona capturada contra la sugerida (mismo vocabulario que atributosProducto: ok | falta | distinta | sin_dato). */
export function validarZona(p) {
  const s = sugerirZona(p.nombre), a = String(p.zona_cuerpo ?? '').trim()
  if (!s) return { estado: a ? 'ok' : 'sin_dato', sugerida: null, actual: a }
  if (!a) return { estado: 'falta', sugerida: s.zona, actual: a, palabra: s.palabra }
  return norm(a) === norm(s.zona) ? { estado: 'ok', sugerida: null, actual: a } : { estado: 'distinta', sugerida: s.zona, actual: a, palabra: s.palabra }
}
