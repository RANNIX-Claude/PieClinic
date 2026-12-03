// Lectura de facturas de compra que NO vienen en XML: texto sacado de un PDF (pdf.js) o de una foto (OCR con tesseract.js), y tablas de Excel/CSV.
// Sin dependencias del navegador (se prueba con node --test). Devuelve la misma forma que leerCfdi para que la pantalla trate igual a todas las fuentes:
//   { ok, errores[], advertencias[], uuid, fecha, serie, folio, subtotal, iva, total, emisor: { rfc, nombre }, conceptos: [{ clave, descripcion, cantidad, valorUnitario, importe, descuento, costoUnitario }] }
// No inventa nada: un renglón que no cuadra (cantidad × precio ≠ importe) se marca con advertencia, y lo que no se entiende no se agrega.

const r2 = n => Math.round(n * 100) / 100
const r4 = n => Math.round(n * 10000) / 10000
/** Número escrito en una factura: «1,594.80», «$ 79.74», «1594,80». */
export function numero(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = String(v).replace(/[$\s]/g, '')
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')   // 1.594,80
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.')                              // 1594,80
  else s = s.replace(/,/g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
const cuadra = (c, vu, imp) => Math.abs(r2(c * vu) - imp) <= Math.max(0.05, imp * 0.005)
const NUM = '\\$?\\s?\\d{1,3}(?:[,.]?\\d{3})*(?:[.,]\\d{1,4})?'

/** Limpia una línea de OCR: bordes de tabla, espacios repetidos. */
const limpiar = l => String(l ?? '').replace(/[|¦│]/g, ' ').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()

/**
 * Convierte el texto de una factura (una línea por renglón) en un borrador de compra.
 * Renglón reconocido: [código] descripción cantidad precio_unitario importe  (el código es opcional; los tres números al final son obligatorios).
 */
export function leerTextoFactura(texto) {
  const errores = [], advertencias = []
  const lineas = String(texto ?? '').split(/\r?\n/).map(limpiar).filter(Boolean)
  const todo = lineas.join('\n')
  const rfcs = [...todo.matchAll(/\b([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})\b/g)].map(m => m[1])
  // UUID: el OCR confunde 0 con O y 1 con I/l; se corrige solo dentro de algo con forma de UUID
  const uuid = (todo.match(/\b([0-9A-FOIL]{8}-[0-9A-FOIL]{4}-[0-9A-FOIL]{4}-[0-9A-FOIL]{4}-[0-9A-FOIL]{12})\b/i)?.[1] ?? '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1') || null
  const fecha = (todo.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)?.slice(1, 4).join('-')) ?? (() => {
    const m = todo.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null
  })()
  const fol = todo.match(/factura\s*(?:no\.?|n[uú]m\.?|folio)?\s*:?\s*([A-Z]{1,5})?-?\s?(\d{1,10})\b/i)
  const serie = fol?.[1] ?? '', folio = fol?.[2] ?? ''
  const total = (re) => { for (const l of lineas) { const m = l.match(re); if (m) return numero(m[1]) } return null }
  const subtotal = total(new RegExp(`^sub\\s?-?total\\s*:?\\s*(${NUM})$`, 'i'))
  const iva = total(new RegExp(`^i\\.?v\\.?a\\.?(?:\\s*\\d{1,2}\\s*%)?\\s*:?\\s*(${NUM})$`, 'i'))
  const tot = total(new RegExp(`^total\\s*:?\\s*(${NUM})$`, 'i'))
  const nombre = lineas.find(l => !/factura|rfc|simulada|fecha|cliente|c[oó]digo/i.test(l) && /[A-Za-z]{3}/.test(l)) ?? ''

  const conceptos = []
  const reRenglon = new RegExp(`^(?:(\\d{8,14}|[A-Z0-9][A-Z0-9-]{2,24})\\s+)?(.+?)\\s+(\\d{1,5}(?:[.,]\\d{1,3})?)\\s+(${NUM})\\s+(${NUM})$`)
  for (const l of lineas) {
    if (/^(sub\s?-?total|i\.?v\.?a|total|c[oó]digo\s)/i.test(l)) continue
    const m = l.match(reRenglon)
    if (!m) continue
    let [, clave = '', descripcion, c, vu, imp] = m
    if (clave && !/\d/.test(clave)) { descripcion = `${clave} ${descripcion}`; clave = '' }   // una palabra en mayúsculas no es clave
    const cantidad = numero(c)
    let valorUnitario = numero(vu), importe = numero(imp)
    if (!(cantidad > 0) || valorUnitario == null || importe == null) continue
    if (!cuadra(cantidad, valorUnitario, importe)) {
      // El OCR suele perder un punto o los primeros dígitos. Se queda con el número que explica al otro; si ninguno, avisa.
      const dig = n => n.toFixed(2).replace('.', '')
      if (dig(r2(cantidad * valorUnitario)).endsWith(dig(importe))) importe = r2(cantidad * valorUnitario)
      else if (dig(valorUnitario).replace(/0+$/, '') === dig(r4(importe / cantidad)).replace(/0+$/, '') || dig(r4(importe / cantidad)).endsWith(dig(valorUnitario))) valorUnitario = r4(importe / cantidad)
      advertencias.push(cuadra(cantidad, valorUnitario, importe)
        ? `«${descripcion.slice(0, 40)}»: corregí un número mal leído (${cantidad} × ${valorUnitario.toFixed(2)} = ${importe.toFixed(2)}); revísalo.`
        : `«${descripcion.slice(0, 40)}»: ${cantidad} × ${valorUnitario.toFixed(2)} no da ${importe.toFixed(2)}; revisa el renglón.`)
    }
    conceptos.push({ clave: clave.trim(), descripcion: descripcion.trim(), cantidad, unidad: '', valorUnitario, importe, descuento: 0, costoUnitario: r4(importe / cantidad) })
  }
  if (!conceptos.length) errores.push('No encontré renglones con cantidad, precio unitario e importe. Prueba con una foto más nítida o captura la compra a mano.')
  if (subtotal != null && conceptos.length) {
    const suma = r2(conceptos.reduce((a, x) => a + x.importe, 0))
    if (Math.abs(suma - subtotal) > 0.05) advertencias.push(`La suma de los renglones leídos (${suma.toFixed(2)}) no coincide con el subtotal (${subtotal.toFixed(2)}): puede faltar un renglón.`)
  }
  return { ok: !errores.length, errores, advertencias, uuid, tipo: 'I', fecha, serie, folio, moneda: 'MXN', subtotal, descuento: 0, iva, total: tot,
    emisor: { rfc: rfcs[0] ?? '', nombre }, receptor: { rfc: rfcs[1] ?? '', nombre: '' }, conceptos }
}

/**
 * Renglones de una hoja de Excel/CSV (arreglo de arreglos, como sheet_to_json con header:1). Busca la fila de encabezados:
 * código (opcional), descripción, cantidad, precio/costo unitario e importe (opcional).
 */
export function leerTablaCompra(filas) {
  const errores = [], advertencias = []
  const t = v => String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const iEnc = (filas ?? []).findIndex(f => f.some(v => /^cantidad|^cant\.?$|^piezas$/.test(t(v))) && f.some(v => /descripcion|producto|concepto|nombre/.test(t(v))))
  if (iEnc < 0) return { ok: false, errores: ['No encontré los encabezados (Descripción y Cantidad) en el archivo.'], advertencias, conceptos: [] }
  const enc = filas[iEnc].map(t)
  const col = re => enc.findIndex(h => re.test(h))
  const c = { clave: col(/^(codigo|clave|sku|no\.? ?ident|id)/), desc: col(/descripcion|producto|concepto|nombre/), cant: col(/^cantidad|^cant\.?$|^piezas$/),
              vu: col(/(precio|costo|valor).*(unit|u\.?$)|^precio$|^costo$|^p\.? ?u\.?$/), imp: col(/^importe|^subtotal|^total$/) }
  const conceptos = []
  for (const f of filas.slice(iEnc + 1)) {
    const descripcion = String(f[c.desc] ?? '').trim(), cantidad = numero(f[c.cant])
    if (!descripcion && c.clave < 0) continue
    if (!(cantidad > 0)) continue
    let vu = c.vu >= 0 ? numero(f[c.vu]) : null, imp = c.imp >= 0 ? numero(f[c.imp]) : null
    if (vu == null && imp != null) vu = r4(imp / cantidad)
    if (imp == null && vu != null) imp = r2(vu * cantidad)
    if (vu == null) { advertencias.push(`«${descripcion.slice(0, 40)}» no trae precio: captúralo.`) }
    conceptos.push({ clave: c.clave >= 0 ? String(f[c.clave] ?? '').trim() : '', descripcion, cantidad, unidad: '', valorUnitario: vu, importe: imp, descuento: 0,
      costoUnitario: imp != null ? r4(imp / cantidad) : null })
  }
  if (!conceptos.length) errores.push('El archivo no trae renglones con cantidad.')
  return { ok: !errores.length, errores, advertencias, uuid: null, tipo: 'I', fecha: null, serie: '', folio: '', moneda: 'MXN',
    subtotal: r2(conceptos.reduce((a, x) => a + (x.importe ?? 0), 0)), descuento: 0, iva: null, total: null, emisor: { rfc: '', nombre: '' }, receptor: { rfc: '', nombre: '' }, conceptos }
}

/** Agrupa los fragmentos de texto de pdf.js ({ str, transform:[,,,,x,y] }) en líneas de arriba a abajo. */
export function lineasDePdf(items) {
  const filas = []
  for (const it of items ?? []) {
    if (!it?.str?.trim()) continue
    const x = it.transform?.[4] ?? 0, y = it.transform?.[5] ?? 0
    let f = filas.find(r => Math.abs(r.y - y) < 3)
    if (!f) { f = { y, partes: [] }; filas.push(f) }
    f.partes.push({ x, s: it.str.trim() })
  }
  return filas.sort((a, b) => b.y - a.y).map(f => f.partes.sort((a, b) => a.x - b.x).map(p => p.s).join(' ')).join('\n')
}
