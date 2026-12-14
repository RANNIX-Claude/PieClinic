// Sugerencias de nombre y código a partir de la foto de un producto nuevo (conteo inicial).
import { candidatosPrecio, elegirPrecio, limpiarNombre, gtinValido } from './textoProducto.js'
// La lectura del texto (OCR) corre en el navegador con tesseract.js: no hay llave ni servicio externo de IA. Lo que sale es SOLO una
// sugerencia: la persona la acepta, la corrige o la ignora. Las funciones puras de abajo se prueban con `node --test src/lib`.

const RUIDO = /^(contenido|content|net\b|neto|lote|lot\b|cad\b|caducidad|fabricado|hecho en|made in|ingredientes|modo de uso|uso externo|precio|www\.|http|tel\b|rfc|importado|distribuido|reg\.?\s|sanitario|c\.?p\.?\s|\d)/i
const soloLetras = t => (t.match(/\p{L}/gu) ?? []).length

/** «CREMA HIDRATANTE» → «Crema hidratante»; si ya trae minúsculas se respeta. */
export function acomodarMayusculas(t) {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  const letras = s.replace(/[^\p{L}]/gu, '')
  if (letras && letras === letras.toUpperCase()) return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
  return s
}

/** EAN-13 válido (dígito verificador). */
export const ean13Valido = c => /^\d{13}$/.test(c) && ((10 - ([...c.slice(0, 12)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10) === Number(c[12])

/**
 * Código de barras impreso en la foto: tiras de 8 a 14 dígitos (el OCR puede separarlas con espacios o guiones).
 * Los EAN-13 con dígito verificador correcto van primero.
 */
export function codigosDeTexto(texto) {
  const salida = []
  for (const m of String(texto ?? '').matchAll(/\d(?:[ \t-]?\d){7,13}/g)) {
    const c = m[0].replace(/\D/g, '')
    if (c.length >= 8 && c.length <= 14 && !salida.includes(c)) salida.push(c)
  }
  // Códigos alfanuméricos de proveedor (p. ej. T0COC05-3, SC-675, PF-CC-002): letras y números juntos, con guiones opcionales.
  for (const m of String(texto ?? '').toUpperCase().matchAll(/\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{1,10}(?:-[A-Z0-9]{1,8}){0,3}\b/g)) {
    const c = m[0]
    if (c.length >= 5 && c.length <= 20 && !salida.includes(c)) salida.push(c)
  }
  return salida.sort((a, b) => Number(ean13Valido(b)) - Number(ean13Valido(a)))
}

/** Dígito verificador EAN-13 de los primeros 12 dígitos. */
export const digitoEan13 = d12 => (10 - ([...d12].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10

/** Código de barras INTERNO (EAN-13 que empieza con 2, el rango que el estándar reserva para uso de la tienda) para productos sin código. */
export function generarCodigoInterno(semilla = Date.now(), azar = Math.random) {
  const cuerpo = `2${String(semilla).slice(-8).padStart(8, '0')}${String(Math.floor(azar() * 1000)).padStart(3, '0')}`
  return cuerpo + digitoEan13(cuerpo)
}

/**
 * Precios escritos en la etiqueta (a mano o impresos): primero los que traen «$»; si no hay, números sueltos de 2 a 5 dígitos que no sean
 * parte de un código de barras, lote o medida. Devuelve [{ monto, conSigno }] sin repetir, el más probable primero. Es solo una sugerencia.
 */
export function preciosDeTexto(texto) {
  const t = String(texto ?? '')
  const salida = []
  const poner = (monto, conSigno) => { if (monto >= 1 && monto <= 99999 && !salida.some(p => p.monto === monto)) salida.push({ monto, conSigno }) }
  for (const m of t.matchAll(/\$\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,5}(?:[.,]\d{1,2})?)/g)) poner(Number(m[1].replace(/,(?=\d{3}\b)/g, '').replace(',', '.')), true)
  for (const m of t.matchAll(/(?<![\d.,])(\d{1,5})(?:[.,]00)?\s*(?:pesos|mxn|m\.n\.)/gi)) poner(Number(m[1]), true)
  if (!salida.length) {
    for (const linea of t.split('\n')) {
      if (/lote|cad\b|\bmg\b|\bml\b|\bg\b|pzas?|piezas|\bcm\b|\bkg\b|reg\.|c\.p\./i.test(linea)) continue
      if (/\d{8,}/.test(linea.replace(/[\s-]/g, ''))) continue   // renglón con un código de barras
      for (const m of linea.matchAll(/(?<![\d.,])(\d{2,5})(?:[.,]\d{1,2})?(?!\d)/g)) poner(Number(m[1]), false)
    }
  }
  return salida.sort((a, b) => Number(b.conSigno) - Number(a.conSigno))
}

/**
 * Nombres sugeridos a partir de las líneas del OCR: [{ text, confidence (0-100), altura (px) }, …] en orden de lectura.
 * Gana el texto más grande y más seguro, que en un empaque casi siempre es la marca o el nombre del producto.
 * Devuelve hasta 3 opciones: la mejor línea, la mejor línea con su vecina inmediata (nombre en dos renglones) y la siguiente mejor.
 */
// Idioma probable de un renglón del empaque: el nombre del producto se sugiere en ESPAÑOL (muchos empaques traen el texto en inglés y en español).
const PAL_ES = /\b(para|con|de|del|la|el|los|las|sin|por|soporte|hombro|hombros|rodilla|rodillera|tobillo|tobillera|mu[ñn]eca|mu[ñn]equera|codo|codera|espalda|faja|magn[eé]tic[oa]s?|crema|plantillas?|calcetines|zapatos?|pie|pies|u[ñn]as?|dolor|alivio|cuidado|talla|ajustable|elastic[oa]|ortopedic[oa])\b/gi
const PAL_EN = /\b(the|for|with|and|support|shoulder|knee|ankle|wrist|elbow|back|brace|cream|insoles?|socks?|shoes?|foot|feet|pain|care|relief|magnetic|professional|advanced|core|quality|adjustable|size)\b/gi
export const esEspanol = t => { const es = (String(t).match(PAL_ES) ?? []).length + (/[áéíóúñ¿¡]/i.test(t) ? 1 : 0), en = (String(t).match(PAL_EN) ?? []).length; return es > en ? 1 : en > es ? -1 : 0 }

export function nombresSugeridos(lineas, { max = 3 } = {}) {
  const buenas = (lineas ?? [])
    .map((l, i) => ({ i, texto: String(l.text ?? '').replace(/[|_~=<>{}[\]\\*#@]/g, ' ').replace(/\s+/g, ' ').trim(), conf: Number(l.confidence ?? 0), altura: Number(l.altura ?? 0) }))
    .filter(l => l.texto.length >= 4 && l.texto.length <= 60 && soloLetras(l.texto) / l.texto.length >= 0.6 && l.conf >= 55 && !RUIDO.test(l.texto))
    .map(l => ({ ...l, puntos: (l.altura || 10) * (l.conf / 100) * (soloLetras(l.texto) / l.texto.length) * (esEspanol(l.texto) > 0 ? 3 : esEspanol(l.texto) < 0 ? 0.35 : 1) }))
    .sort((a, b) => b.puntos - a.puntos)
  const salida = []
  const poner = t => { const n = acomodarMayusculas(t); if (n && !salida.includes(n)) salida.push(n) }
  const [primera, ...resto] = buenas
  if (!primera) return []
  poner(primera.texto)
  const vecina = buenas.find(l => Math.abs(l.i - primera.i) === 1 && l.altura >= primera.altura * 0.6)
  if (vecina) { const a = acomodarMayusculas(primera.texto), b = acomodarMayusculas(vecina.texto); poner(vecina.i > primera.i ? `${a} ${b}` : `${b} ${a}`) }
  for (const l of resto) { if (salida.length >= max) break; poner(l.texto) }
  return salida.slice(0, max)
}

// ───────── Atributos de la etiqueta: modelo, talla, color y descripción completa (se leen del frente y de la parte de atrás) ─────────
const COLORES = [['Negro', /negro|black/i], ['Blanco', /blanco|white/i], ['Beige', /beige|nude|arena|crema\b(?=\s*\/|\s*$)/i], ['Azul', /azul|blue|marino|navy/i], ['Rojo', /rojo|red|vino|guinda/i], ['Verde', /verde|green/i],
  ['Gris', /gris|gr[ae]y/i], ['Café', /caf[eé]|marr[oó]n|brown|camel|chocolate/i], ['Rosa', /rosa|pink|fiusha|fucsia/i], ['Morado', /morado|purple|lila|violeta/i], ['Naranja', /naranja|orange/i], ['Amarillo', /amarillo|yellow/i]]
const TALLAS = [['Única', /[uú]nica|unitalla|one\s*size|talla\s*[uú]nica/i], ['XG', /extra\s*grande|x{1,2}l\b|\bxg\b|\bxxl\b/i], ['CH', /\bchic[ao]s?\b|\bsmall\b|\bch\b|\bs\b/i], ['M', /\bmediana?\b|\bmedium\b|\bmed\b|\bm\b/i], ['G', /\bgrande\b|\blarge\b|\bg\b|\bl\b/i]]
const normTalla = t => { for (const [n, re] of TALLAS) if (re.test(t)) return n; return null }

/** Talla, color y modelo escritos en el texto de una etiqueta. Cada uno es null si no se identifica; son sugerencias. */
export function atributosDeTexto(texto) {
  const t = String(texto ?? '')
  let talla = null
  const et = t.match(/(?:talla|tamaño|tamano|size|t\.)\s*[:.\-]?\s*([^\n]{1,22})/i)
  if (et) {
    const v = et[1].trim()
    talla = normTalla(v) ?? (/^\d{2}(?:[.,]5)?\b/.test(v) ? v.match(/^\d{2}(?:[.,]5)?/)[0].replace(',', '.') : null)
  }
  let color = null
  const ec = t.match(/colou?r\s*[:.\-]?\s*([^\n]{1,22})/i)
  if (ec) color = COLORES.find(([, re]) => re.test(ec[1]))?.[0] ?? null
  if (!color) color = COLORES.find(([, re]) => /\b(?:negro|black|blanco|white|beige|azul|blue|rojo|red|verde|green|gris|gr[ae]y|caf[eé]|rosa|pink|morado|naranja|amarillo|yellow)\b/i.test(t) && re.test(t))?.[0] ?? null
  let modelo = null
  const em = t.match(/(?:modelo|model|mod\.?|ref\.?|referencia|art[ií]culo|style|estilo)\s*[:.#\-]?\s*([A-Z0-9][A-Z0-9\-\/]{2,17})/i)
  if (em && /[A-Za-z0-9]{3}/.test(em[1]) && !/^(?:talla|color|size|marca|brand)$/i.test(em[1])) modelo = em[1].toUpperCase()
  return { talla, color, modelo }
}

/** Descripción completa: los renglones legibles del empaque (frente y atrás), en español primero, sin precios ni códigos, sin repetir. */
export function descripcionDeLineas(lineas, { max = 320 } = {}) {
  const vistos = new Set(), salida = []
  for (const crudo of lineas ?? []) {
    const l = String(crudo ?? '').replace(/[|_~=<>{}[\]\\*#@]/g, ' ').replace(/\s+/g, ' ').trim()
    if (l.length < 8 || l.length > 90 || soloLetras(l) / l.length < 0.6 || RUIDO.test(l) || /\$|\d{6,}/.test(l)) continue
    if (esEspanol(l) < 0) continue
    const k = l.toLowerCase(); if (vistos.has(k)) continue
    vistos.add(k); salida.push(acomodarMayusculas(l))
  }
  let d = ''
  for (const l of salida) { if ((d + ' ' + l).trim().length > max) break; d = (d + ' ' + l).trim() }
  return d
}

/**
 * Junta las lecturas de las fotos de un producto NUEVO (regla del dueño, 2026-12-13):
 *  · Nombre, marca, modelo, talla, color, descripción y PRECIO salen SOLO de la PRIMERA foto (el frente con la etiqueta).
 *  · De la segunda foto en adelante (parte trasera, instructivo) SOLO se toma el código de barras, y solo si la primera no traía uno.
 *    Si la primera ya traía código y otra foto trae uno distinto, manda el de la primera y se marca para revisión.
 *  · El precio no se adivina: con baja confianza o con dos o más candidatos queda «pendiente de revisión» (elegirPrecio).
 *  · El nombre se guarda en ESPAÑOL, corregido y en tipo título; si venía solo en inglés se traduce y el original se conserva.
 * `resto` puede ser una lectura o una lista de lecturas. `opciones.codigoEscaneado` = el código con que se abrió la hoja.
 */
export function combinarLecturas(frente, resto, { codigoEscaneado = null } = {}) {
  const f = frente ?? {}
  const otras = (Array.isArray(resto) ? resto : [resto]).filter(Boolean)
  const precio = elegirPrecio(f.candidatos ?? candidatosPrecio(f.texto ?? ''))
  const limpio = f.nombres?.[0] ? limpiarNombre(f.nombres[0]) : null
  const nombres = [...new Set((f.nombres ?? []).map(n => limpiarNombre(n).nombre).filter(Boolean))].slice(0, 3)
  const gtin = lista => (lista ?? []).filter(c => /^\d{12,13}$/.test(c) && gtinValido(c))
  const codigoFrente = gtin(f.codigos)[0] ?? null
  const codigoOtras = [...new Set(otras.flatMap(o => gtin(o.codigos)))]
  const revision = []
  let codigo = codigoFrente ? { valor: codigoFrente, fuente: 'primera foto' } : codigoOtras[0] ? { valor: codigoOtras[0], fuente: 'otra foto' } : null
  const base = codigoEscaneado || codigoFrente
  const distinto = codigoOtras.find(c => base && c !== base)
  if (distinto) revision.push({ campo: 'codigo', mensaje: `El código de otra foto (${distinto}) no coincide con el ${codigoEscaneado ? 'escaneado' : 'de la primera foto'} (${base}): se deja el ${codigoEscaneado ? 'escaneado' : 'de la primera'}; revisar.`, esperado: base, capturado: distinto })
  if (codigo && codigoEscaneado && codigo.valor === codigoEscaneado) codigo = null   // ya es el de la hoja: nada que sugerir
  if (precio.pendiente) revision.push({ campo: 'precio_pendiente', mensaje: `Precio pendiente de revisión: ${precio.motivo}` })
  if (limpio?.original) revision.push({ campo: 'nombre_original', mensaje: limpio.traducir ? 'Nombre solo en inglés, sin traducción conocida: traducir.' : 'Nombre traducido del inglés.', capturado: limpio.original })
  return {
    nombre: limpio?.nombre ?? '', nombreOriginal: limpio?.original ?? null, correcciones: limpio?.correcciones ?? [], nombres, lineas: f.lineas ?? [],
    precio, precios: precio.monto != null ? [{ monto: precio.monto, conSigno: precio.confianza === 'alta' }] : [],
    codigo, codigos: [...new Set([...(f.codigos ?? []), ...codigoOtras])],
    talla: f.atributos?.talla ?? null, color: f.atributos?.color ?? null, modelo: f.atributos?.modelo ?? null,
    descripcion: descripcionDeLineas(f.todas ?? []), revision,
  }
}

/** Lee el texto de una imagen (Blob/File/canvas) y devuelve { nombres, codigos, texto }. tesseract.js se descarga solo cuando se usa. */
export async function leerFotoProducto(imagen, { alAvanzar } = {}) {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('spa', 1, { logger: m => { if (m?.status === 'recognizing text') alAvanzar?.(Math.round((m.progress ?? 0) * 100)) } })
  try {
    const { data } = await worker.recognize(imagen)
    const lineas = (data.lines ?? []).map(l => ({ text: l.text, confidence: l.confidence, altura: (l.bbox?.y1 ?? 0) - (l.bbox?.y0 ?? 0) }))
    const legibles = lineas.map(l => String(l.text ?? '').replace(/[|_~=<>{}[\]\\*#@]/g, ' ').replace(/\s+/g, ' ').trim()).filter(t => t.length >= 3 && t.length <= 80 && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(t)).slice(0, 12)
    return { nombres: nombresSugeridos(lineas), lineas: legibles, todas: lineas.map(l => l.text), atributos: atributosDeTexto(data.text), codigos: codigosDeTexto(data.text), precios: preciosDeTexto(data.text), candidatos: candidatosPrecio(data.text), texto: data.text ?? '' }
  } finally { await worker.terminate().catch(() => {}) }
}
