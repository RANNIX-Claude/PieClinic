// Reglas puras para el nombre, el código de barras y el precio de un producto (pedido del dueño, 2026-12-13; migración 430).
// Las usan la captura por foto (ocrProducto.js / HojaCaptura.jsx) y el reporte de saneamiento (plataforma/saneamiento.js).
// Sin IA ni servicios externos: diccionario del ramo + distancia de edición. Todo lo que no se puede decidir con certeza se MARCA, no se adivina.

// ───────────────────────────── texto ─────────────────────────────
/** «Muñequera ELÁSTICA» → «munequera elastica»: sin acentos, sin mayúsculas, sin signos. Igual que piefirme_app.texto_normalizado. */
export const normalizarTexto = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const MENORES = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'o', 'u', 'para', 'con', 'sin', 'por', 'en', 'a', 'al'])
const UNIDADES = /^(\d+(?:[.,]\d+)?)?(cm|mm|ml|g|kg|mg|lt|l|oz|pzas?|pz)$/i
/** Capitalización tipo título en español: «RODILLERA PARA DOLOR DE 12CM» → «Rodillera para Dolor de 12cm». Respeta códigos (WT-025) y unidades. */
export function tituloEspanol(t) {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return s.split(' ').map((w, i) => {
    if (/\d/.test(w) && /[A-Za-z]/.test(w) && /[-/]/.test(w)) return w.toUpperCase()          // código o modelo: WT-025, T0COC05-3
    if (UNIDADES.test(w)) return w.toLowerCase()
    if (/^[A-Z]{1,3}$/.test(w) && ['CH', 'M', 'G', 'XG', 'XL', 'S', 'L', 'XXL', 'XCH'].includes(w)) return w   // tallas
    const l = w.toLowerCase()
    if (i > 0 && MENORES.has(l)) return l
    return l.charAt(0).toUpperCase() + l.slice(1)
  }).join(' ')
}

// ───────────────────────────── ortografía (diccionario del ramo) ─────────────────────────────
// Palabras correctas que se esperan en un catálogo de podología y ortopedia. La forma sin acento es la llave.
const VOCABULARIO = `para con sin por del las los una uno dos tres plantilla plantillas ortopedica ortopedico ortopedicas ortopedicos graduado graduada graduados graduadas
rodillera rodilleras tobillera tobilleras munequera munequeras codera coderas faja fajas soporte soportes hombro hombros espalda lumbar cervical collarin
calcetin calcetines calceta calcetas media medias compresion zapato zapatos sandalia sandalias pantufla pantuflas tenis bota botas
crema cremas gel locion talco spray aceite unguento pomada solucion antimicotico antimicotica hongos callos callo callicida juanete juanetes
separador separadores dedos dedo protector protectores almohadilla almohadillas talonera taloneras talon talones arco arcos metatarsal metatarsales
corrector correctores postura pie pies una unas uneros enterrada encarnada lima limas cortaunas alicate tijera tijeras piedra pomez
magnetico magnetica magneticos magneticas elastico elastica elasticos elasticas ajustable ajustables neopreno silicon silicona algodon lycra
dolor alivio cuidado hidratante hidratacion antitranspirante desodorante refrescante relajante diabetico diabetica diabeticos
chico chica mediano mediana grande extra unitalla unica negro negra blanco blanca beige azul rojo gris cafe rosa morado verde
hombre mujer nino nina unisex adulto adultos infantil derecho derecha izquierdo izquierda par pieza piezas juego paquete
termico termica deportivo deportiva fascitis plantar esguince inmovilizador ferula andadera baston muleta muletas silla ruedas
masajeador masaje rodillo pelota terapia frio calor bolsa compresa venda vendas vendaje gasa cinta kinesiologica tape`
export const PALABRAS_RAMO = new Set(VOCABULARIO.split(/\s+/).filter(Boolean))
// Errores ya vistos en producción (y su corrección exacta).
const TYPOS = { gruduado: 'graduado', gruduada: 'graduada', paea: 'para', pra: 'para', rodilera: 'rodillera', tobilera: 'tobillera', munequrea: 'munequera', plantila: 'plantilla', plantilas: 'plantillas' }

/** Distancia de edición (Damerau acotada: inserción, borrado, sustitución y transposición de vecinas). */
export function distancia(a, b) {
  a = String(a); b = String(b)
  if (Math.abs(a.length - b.length) > 2) return 3
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}

// Las formas con acento y ñ que se devuelven al corregir (la llave del vocabulario va sin acento).
const CON_ACENTO = { ortopedica: 'ortopédica', ortopedico: 'ortopédico', ortopedicas: 'ortopédicas', ortopedicos: 'ortopédicos', munequera: 'muñequera', munequeras: 'muñequeras',
  calcetin: 'calcetín', collarin: 'collarín', magnetico: 'magnético', magnetica: 'magnética', magneticos: 'magnéticos', magneticas: 'magnéticas', elastico: 'elástico',
  elastica: 'elástica', elasticos: 'elásticos', elasticas: 'elásticas', diabetico: 'diabético', diabetica: 'diabética', diabeticos: 'diabéticos', termico: 'térmico', termica: 'térmica',
  talon: 'talón', talones: 'talones', compresion: 'compresión', locion: 'loción', solucion: 'solución', unguento: 'ungüento', antimicotico: 'antimicótico', antimicotica: 'antimicótica',
  algodon: 'algodón', silicon: 'silicón', una: 'uña', unas: 'uñas', cortaunas: 'cortaúñas', uneros: 'uñeros', nino: 'niño', nina: 'niña', unica: 'única', cafe: 'café', pomez: 'pómez',
  ferula: 'férula', baston: 'bastón', kinesiologica: 'kinesiológica', hidratacion: 'hidratación' }

/**
 * Palabras con posible error de ortografía y su corrección: [{ palabra, sugerencia }].
 * `extra` = palabras frecuentes del propio catálogo (Set de formas normalizadas) que también cuentan como correctas.
 * Solo propone cuando hay UNA corrección clara (error conocido, o una sola palabra del vocabulario a distancia 1; a distancia 2 si la palabra es larga).
 */
export function erroresOrtografia(texto, { extra = null } = {}) {
  const salida = []
  for (const original of String(texto ?? '').split(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/).filter(Boolean)) {
    const k = normalizarTexto(original)
    if (k.length < 4 || PALABRAS_RAMO.has(k) || extra?.has(k)) continue
    let sug = TYPOS[k] ?? null
    if (!sug) {
      // palabras cortas solo con errores conocidos (TYPOS): a distancia 1 una marca corta («Medix») se confundiría con «media»
      if (k.length < 6) continue
      const tope = k.length >= 9 ? 2 : 1
      const cands = [...PALABRAS_RAMO].filter(p => Math.abs(p.length - k.length) <= tope && p[0] === k[0] && distancia(k, p) <= tope)
      if (cands.length === 1 && !(cands[0] === k + 's' || k === cands[0] + 's')) sug = cands[0]
    }
    if (sug && !salida.some(s => s.palabra === original)) salida.push({ palabra: original, sugerencia: CON_ACENTO[sug] ?? sug })
  }
  return salida
}

/** Aplica las correcciones claras al texto, respetando mayúsculas de cada palabra. */
export function corregirOrtografia(texto, opciones) {
  let t = String(texto ?? '')
  for (const { palabra, sugerencia } of erroresOrtografia(t, opciones)) {
    const reemplazo = palabra === palabra.toUpperCase() ? sugerencia.toUpperCase() : palabra[0] === palabra[0].toUpperCase() ? sugerencia[0].toUpperCase() + sugerencia.slice(1) : sugerencia
    t = t.replace(new RegExp(`(^|[^\\p{L}])${palabra}(?=$|[^\\p{L}])`, 'u'), `$1${reemplazo}`)
  }
  return t
}

// ───────────────────────────── español / inglés ─────────────────────────────
const ES = /\b(para|con|de|del|la|el|los|las|sin|por|soporte|hombros?|rodilleras?|tobilleras?|mu[ñn]equeras?|coderas?|espalda|fajas?|magn[eé]tic[oa]s?|crema|plantillas?|calcetines|zapatos?|pies?|u[ñn]as?|dolor|alivio|cuidado|talla|ajustable|el[aá]stic[oa]|ortop[eé]dic[oa]|graduad[oa]s?|separador|protector|talonera|corrector|medias?)\b/gi
const EN = /\b(the|for|with|and|support|shoulder|knee|ankle|wrist|elbow|back|brace|cream|insoles?|socks?|shoes?|foot|feet|pain|care|relief|magnetic|professional|advanced|core|quality|adjustable|size|toe|heel|bunion|corrector|separator|stocking|compression|sleeve|strap|pad|guard|night|splint)\b/gi
/** >0 español, <0 inglés, 0 no se sabe. */
export const idioma = t => { const s = String(t ?? ''); const es = (s.match(ES) ?? []).length + (/[áéíóúñ¿¡]/i.test(s) ? 1 : 0), en = (s.match(EN) ?? []).length; return es - en }

// Glosario inglés → español del ramo (frases primero). Lo que no está aquí NO se inventa: se marca para traducir.
const GLOSARIO = [
  ['wrist support', 'muñequera'], ['wrist brace', 'muñequera'], ['wrist wrap', 'muñequera'], ['knee support', 'rodillera'], ['knee brace', 'rodillera'], ['knee sleeve', 'rodillera'],
  ['ankle support', 'tobillera'], ['ankle brace', 'tobillera'], ['elbow support', 'codera'], ['elbow brace', 'codera'], ['back support', 'faja lumbar'], ['back brace', 'faja lumbar'],
  ['lumbar support', 'faja lumbar'], ['shoulder support', 'soporte para hombro'], ['posture corrector', 'corrector de postura'], ['bunion corrector', 'corrector de juanete'],
  ['toe separator', 'separador de dedos'], ['toe separators', 'separador de dedos'], ['heel cup', 'talonera'], ['heel pad', 'talonera'], ['heel cushion', 'talonera'],
  ['night splint', 'férula nocturna'], ['plantar fasciitis', 'fascitis plantar'], ['compression socks', 'calcetines de compresión'], ['compression stocking', 'media de compresión'],
  ['insoles', 'plantillas'], ['insole', 'plantilla'], ['arch support', 'soporte de arco'], ['foot cream', 'crema para pies'], ['cervical collar', 'collarín cervical'],
  ['magnetic', 'magnético'], ['adjustable', 'ajustable'], ['support', 'soporte'], ['brace', 'soporte'], ['socks', 'calcetines'], ['cream', 'crema'],
]

/**
 * Nombre del producto en ESPAÑOL a partir de lo que trae la caja.
 * «Muñequera / Wrist Support» → { nombre: 'Muñequera', original: null }.
 * «Wrist Support» → { nombre: 'Muñequera', original: 'Wrist Support', traducido: true }.
 * Sin traducción conocida → { nombre: 'Heel Spur Gel', original: 'Heel Spur Gel', traducir: true } (se marca para revisión).
 */
export function nombreEspanol(texto) {
  const s = String(texto ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return { nombre: '', original: null }
  const partes = s.split(/\s*(?:\/|\||·|–|—|\s-\s)\s*/).map(x => x.trim()).filter(Boolean)
  if (partes.length > 1) {
    const es = [...partes].sort((a, b) => idioma(b) - idioma(a))[0]
    if (idioma(es) > 0 || partes.some(p => idioma(p) < 0)) return { nombre: es, original: null }
  }
  if (idioma(s) >= 0) return { nombre: s, original: null }
  const k = normalizarTexto(s)
  for (const [en, es] of GLOSARIO) if (k.includes(en)) return { nombre: es.charAt(0).toUpperCase() + es.slice(1), original: s, traducido: true }
  return { nombre: s, original: s, traducir: true }
}

/** Nombre listo para guardar: español, sin errores evidentes, tipo título. Devuelve también lo que se corrigió y el original en inglés. */
export function limpiarNombre(texto, opciones) {
  const es = nombreEspanol(texto)
  const errores = erroresOrtografia(es.nombre, opciones)
  const nombre = tituloEspanol(corregirOrtografia(es.nombre, opciones))
  return { nombre, original: es.original, traducido: !!es.traducido, traducir: !!es.traducir, correcciones: errores }
}

// ───────────────────────────── código de barras ─────────────────────────────
const digito = cuerpo => (10 - ([...cuerpo].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10
/** EAN-13 (13 dígitos) o UPC-A (12 dígitos) con dígito de control correcto. Igual que piefirme_app.gtin_valido. */
export function gtinValido(c) {
  const s = String(c ?? '')
  if (!/^\d{12,13}$/.test(s)) return false
  const e = s.padStart(13, '0')
  return digito(e.slice(0, 12)) === Number(e[12])
}
/** Tipo y estado de un código: valido (EAN-13/UPC-A) · interno · sku · por_confirmar · sin_codigo. Igual que piefirme_app.codigo_barras_estado. */
export function estadoCodigo(codigo, sku = '') {
  const c = String(codigo ?? '').trim(), k = String(sku ?? '')
  if (!c) return { estado: k.startsWith('PROV-INT-') ? 'interno' : 'sin_codigo', tipo: null }
  if (c.startsWith('INT-') || k.startsWith('PROV-INT-')) return { estado: 'interno', tipo: 'Interno' }
  if (/^\d{13}$/.test(c) && c.startsWith('2') && gtinValido(c)) return { estado: 'interno', tipo: 'Interno (EAN de tienda)' }
  if (/^\d{12,13}$/.test(c) && gtinValido(c)) return { estado: 'valido', tipo: c.length === 13 ? 'EAN-13' : 'UPC-A' }
  if (/^\d+$/.test(c)) return { estado: 'por_confirmar', tipo: c.length === 13 ? 'EAN-13' : c.length === 12 ? 'UPC-A' : `${c.length} dígitos` }
  return { estado: 'sku', tipo: 'SKU de proveedor' }
}

/**
 * Corrección sugerida para un código que no valida, usando a sus «hermanos» (códigos válidos de la misma familia, p. ej. misma marca).
 * Caso real: 502276687471 (12 dígitos, no valida) y sus hermanos empiezan con 750227668 → le falta el 7 inicial: 7502276687471.
 * Prueba: anteponer un dígito, quitar el primero o el último, y corregir el dígito de control; gana la que valida y comparte el prefijo
 * más largo con algún hermano. Devuelve { sugerencia, motivo } o null.
 */
export function sugerirCodigo(codigo, hermanos = []) {
  const c = String(codigo ?? '').replace(/\D/g, '')
  if (!c || gtinValido(c)) return null
  const validos = [...new Set(hermanos.map(String).filter(h => h !== c && gtinValido(h)))]
  const prefijo = cand => Math.max(0, ...validos.map(h => { let i = 0; while (i < h.length && h[i] === cand[i]) i++; return i }))
  const cands = []
  if (c.length === 12) for (let d = 0; d <= 9; d++) cands.push({ v: d + c, motivo: `le falta el ${d} inicial` })
  if (c.length === 14) cands.push({ v: c.slice(1), motivo: 'sobra el primer dígito' }, { v: c.slice(0, 13), motivo: 'sobra el último dígito' })
  if (c.length === 12 || c.length === 13) cands.push({ v: c.slice(0, -1) + digito(c.padStart(13, '0').slice(0, 12)), motivo: 'el dígito de control no cuadra' })
  const buenas = cands.filter(x => gtinValido(x.v)).map(x => ({ ...x, p: prefijo(x.v) }))
  if (!buenas.length) return null
  buenas.sort((a, b) => b.p - a.p)
  const mejor = buenas[0]
  // sin hermanos que lo respalden, solo se sugiere corregir el dígito de control (es lo único que no se adivina)
  if (mejor.p < 7 && !/control/.test(mejor.motivo)) { const ctl = buenas.find(x => /control/.test(x.motivo)); return ctl ? { sugerencia: ctl.v, motivo: ctl.motivo, respaldo: 0 } : null }
  if (buenas.length > 1 && buenas[1].p === mejor.p && mejor.p >= 7) return { sugerencia: mejor.v, motivo: `${mejor.motivo} (hay más de una opción: confirmar con la caja)`, respaldo: mejor.p }
  return { sugerencia: mejor.v, motivo: mejor.p >= 7 ? `${mejor.motivo}; sus hermanos empiezan con ${mejor.v.slice(0, mejor.p)}` : mejor.motivo, respaldo: mejor.p }
}

// ───────────────────────────── precio ─────────────────────────────
// Patrones que NO son precio aunque tengan dígitos.
const RE_MODELO = /\b[A-Za-z]{1,6}[-‐–]\s?\d{1,6}[A-Za-z]?\b|\b[A-Za-z]{1,4}\d{2,6}\b/g     // WT-025, SC-675, RK200
const RE_PORCENTAJE = /\d{1,3}(?:[.,]\d+)?\s?%/g
const RE_TALLA = /\b(?:talla|tama[ñn]o|size|no\.?|n[uú]m(?:ero)?\.?|t\.)\s*[:#.]?\s*\d{1,2}(?:[.,]5)?\b/gi
const RE_MEDIDA = /\d+(?:[.,]\d+)?\s?(?:cm|mm|ml|g|kg|mg|lt|l|oz|pzas?|piezas|x)\b/gi
const RE_CODIGO = /\d(?:[ \t-]?\d){7,}/g
const quitar = (t, re) => t.replace(re, m => ' '.repeat(m.length))

/**
 * Candidatos a precio en el texto de UNA foto, con su peso:
 *  · alto: junto a «$», «MXN», «pesos» o «precio» (o en una etiqueta adherible que solo trae el número)
 *  · bajo: número suelto de 2 a 5 dígitos que no es modelo/SKU, código de barras, talla, medida ni porcentaje
 * Devuelve [{ monto, conSigno, peso }] sin repetir, el más probable primero.
 */
export function candidatosPrecio(texto, { etiqueta = false } = {}) {
  let t = String(texto ?? '')
  for (const re of [RE_CODIGO, RE_MODELO, RE_PORCENTAJE, RE_TALLA, RE_MEDIDA]) t = quitar(t, re)
  const salida = []
  const poner = (monto, conSigno, peso) => {
    if (!(monto >= 1 && monto <= 99999)) return
    const ya = salida.find(p => p.monto === monto)
    if (ya) { ya.peso = Math.max(ya.peso, peso); ya.conSigno ||= conSigno } else salida.push({ monto, conSigno, peso })
  }
  const num = s => Number(String(s).replace(/,(?=\d{3}\b)/g, '').replace(',', '.'))
  for (const m of t.matchAll(/\$\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,5}(?:[.,]\d{1,2})?)/g)) poner(num(m[1]), true, 3)
  for (const m of t.matchAll(/(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d{1,5})(?:[.,]\d{2})?\s*(?:pesos|mxn|m\.n\.)/gi)) poner(num(m[1]), true, 3)
  for (const m of t.matchAll(/precio\s*(?:de\s*venta|p[uú]blico)?\s*[:.]?\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d{1,5})(?:[.,]\d{2})?/gi)) poner(num(m[1]), true, 3)
  for (const linea of t.split('\n')) {
    if (/lote|cad\b|reg\.|c\.p\.|tel\b|rfc/i.test(linea)) continue
    const solos = [...linea.matchAll(/(?<![\d.,])(\d{2,5})(?:[.,]\d{1,2})?(?![\d])/g)]
    // una etiqueta adherible suele traer SOLO el número, a veces escrito a mano
    const soloNumero = solos.length === 1 && linea.replace(/[^\p{L}]/gu, '').length <= 2
    for (const m of solos) poner(Number(m[1]), false, etiqueta || soloNumero ? 2 : 1)
  }
  return salida.sort((a, b) => b.peso - a.peso || Number(b.conSigno) - Number(a.conSigno))
}

/**
 * Decide el precio de la PRIMERA foto. Regla del dueño: si la confianza es baja o hay dos o más candidatos del mismo peso, NO se asigna:
 * queda «precio pendiente de revisión».
 * → { monto|null, confianza: 'alta'|'media'|'baja'|'ninguna', pendiente, motivo, candidatos }
 */
export function elegirPrecio(candidatos) {
  const c = (candidatos ?? []).filter(x => x.monto > 0)
  if (!c.length) return { monto: null, confianza: 'ninguna', pendiente: true, motivo: 'La primera foto no trae un precio legible.', candidatos: [] }
  const top = c[0].peso, empatados = c.filter(x => x.peso === top)
  if (empatados.length > 1) return { monto: null, confianza: 'baja', pendiente: true, motivo: `Hay ${empatados.length} posibles precios (${empatados.map(x => `$${x.monto}`).join(', ')}): elige el correcto.`, candidatos: c }
  if (top >= 3) return { monto: c[0].monto, confianza: 'alta', pendiente: false, motivo: 'Junto a un signo de pesos o la palabra «precio».', candidatos: c }
  if (top === 2) return { monto: c[0].monto, confianza: 'media', pendiente: false, motivo: 'Número solo en una etiqueta: confírmalo.', candidatos: c }
  return { monto: null, confianza: 'baja', pendiente: true, motivo: `Número suelto sin signo de pesos ($${c[0].monto}): no se toma como precio.`, candidatos: c }
}
