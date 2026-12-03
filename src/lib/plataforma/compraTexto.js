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
const tieneDecimales = raw => /[.,]\d{1,4}$/.test(String(raw ?? '').replace(/\s/g, ''))
/** Lecturas posibles de un número: si el OCR perdió el punto decimal («7974» por 79.74), también /100 y /10. */
const alternativas = (n, raw) => tieneDecimales(raw) || n < 100 ? [n] : [n, r2(n / 100), r2(n / 10)]
/** Mismo número de dígitos y solo uno distinto (el OCR confundió un dígito: 5195.76 → 5105.76). */
const unDigito = (a, b) => { const x = a.toFixed(2).replace('.', ''), y = b.toFixed(2).replace('.', ''); return x.length === y.length && [...x].filter((ch, i) => ch !== y[i]).length === 1 }
const ultimos = (n, k = 4) => n.toFixed(2).replace('.', '').slice(-k)
// Tolerancia: el redondeo del precio unitario a centavos (medio centavo por pieza), nunca un porcentaje del importe
const cuadra = (c, vu, imp) => Math.abs(r2(c * vu) - imp) <= Math.max(0.05, c * 0.005 + 0.01)
const NUM = '\\$?\\s?\\d{1,3}(?:[,.]?\\d{3})*(?:[.,]\\d{1,4})?'

/** Limpia una línea de OCR: bordes de tabla, espacios repetidos. */
// Además quita lo que el OCR pega a los números al leer los bordes de la tabla: «10]», «213.65/», «— 207.80».
const limpiar = l => String(l ?? '').replace(/[|¦│[\]—–]/g, ' ').replace(/(\d)[/)](?=\s|$)/g, '$1').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()

/**
 * Convierte el texto de una factura (una línea por renglón) en un borrador de compra.
 * Renglón reconocido: [código] descripción cantidad precio_unitario importe  (el código es opcional; los tres números al final son obligatorios).
 */
export function leerTextoFactura(texto) {
  const errores = [], advertencias = []
  const lineas = String(texto ?? '').split(/\r?\n/).map(limpiar).filter(Boolean)
  const todo = lineas.join('\n')
  // RFC: en la fecha (6 dígitos) el OCR lee 0 como O («PCLO10101AB2»)
  const rfcs = [...todo.matchAll(/\b([A-ZÑ&]{3,4}?)([0-9O]{6})([A-Z0-9]{3})\b/g)].filter(m => /\d/.test(m[2])).map(m => m[1] + m[2].replace(/O/g, '0') + m[3])
  // UUID: el OCR confunde 0 con O y 1 con I/l; se corrige solo dentro de algo con forma de UUID
  // Sin \b al inicio: a veces el OCR pega una letra antes («S5COFO000-…»). El 4.º grupo empieza con 8, 9, A o B: un 3 ahí es un 8 mal leído.
  const uuid = (todo.match(/([0-9A-FOIL]{8}-[0-9A-FOIL]{4}-[0-9A-FOIL]{4}-[0-9A-FOIL]{4}-[0-9A-FOIL]{12})\b/i)?.[1] ?? '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
    .replace(/^(\w{8}-\w{4}-\w{4}-)3/, '$18') || null
  const fecha = (todo.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)?.slice(1, 4).join('-')) ?? (() => {
    const m = todo.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null
  })()
  const fol = todo.match(/factura\s*(?:no\.?|n[uú]m\.?|folio)?\s*:?\s*([A-Z]{1,5})?-?\s?(\d{1,10})\b/i)
  const serie = fol?.[1] ?? '', folio = fol?.[2] ?? ''
  const total = (re) => { for (const l of lineas) { const m = l.match(re); if (m) return numero(m[1]) } return null }
  const subtotalLeido = total(new RegExp(`^sub\\s?-?total\\s*:?\\s*(${NUM})$`, 'i'))
  const iva = total(new RegExp(`^i\\.?v\\.?a\\.?(?:\\s*\\d{1,2}\\s*%)?\\s*:?\\s*(${NUM})$`, 'i'))
  const tot = total(new RegExp(`^total\\s*:?\\s*(${NUM})$`, 'i'))
  // Subtotal sin punto decimal («2143275»): se usa la lectura que cuadra con IVA y total
  let subtotal = subtotalLeido
  if (subtotal != null && iva != null && tot != null && Math.abs(subtotal + iva - tot) > 0.05) {
    const alt = [r2(subtotal / 100), r2(subtotal / 10)].find(x => Math.abs(x + iva - tot) <= 0.05)
    if (alt != null) subtotal = alt
  }
  const nombre = lineas.find(l => !/factura|rfc|simulada|fecha|cliente|c[oó]digo/i.test(l) && /[A-Za-z]{3}/.test(l)) ?? ''

  const conceptos = []
  const reRenglon = new RegExp(`^(?:(\\d{8,14}|[A-Z0-9][A-Z0-9-]{2,24})\\s+)?(.+?)\\s+(\\d{1,5}(?:[.,]\\d{1,3})?)\\s+(${NUM})\\s+(${NUM})$`)
  // Renglón sin cantidad legible (el OCR la perdió): código, descripción, precio e importe; la cantidad sale de importe ÷ precio si da entera.
  const reSinCant = new RegExp(`^(\\d{8,14})\\s+(.+?)\\s+(${NUM})\\s+(${NUM})$`)
  const exacto = (i, c) => Math.abs(r2(i / c) * c - i) < 0.005
  for (const l of lineas) {
    if (/^(sub\s?-?total|i\.?v\.?a|total|c[oó]digo\s)/i.test(l)) continue
    let m = l.match(reRenglon), sinCant = false
    if (!m) {
      const k = l.match(reSinCant); if (!k) continue
      const vu0 = numero(k[3]), imp0 = numero(k[4]); if (!(vu0 > 0) || imp0 == null) continue
      const c0 = imp0 / vu0; if (!(Math.round(c0) >= 1 && Math.abs(c0 - Math.round(c0)) < 0.01)) continue
      m = [l, k[1], k[2], String(Math.round(c0)), k[3], k[4]]; sinCant = true
    }
    let [, clave = '', descripcion, c, vuRaw, impRaw] = m
    if (clave && !/\d/.test(clave)) { descripcion = `${clave} ${descripcion}`; clave = '' }   // una palabra en mayúsculas no es clave
    const cantidad = numero(c)
    let valorUnitario = numero(vuRaw), importe = numero(impRaw), dudoso = false
    if (!(cantidad > 0) || valorUnitario == null || importe == null) continue
    if (!cuadra(cantidad, valorUnitario, importe)) {
      // El OCR pierde el punto decimal, un dígito o los primeros dígitos. Se busca la lectura en la que precio e importe se explican entre sí.
      let par = null
      for (const v of alternativas(valorUnitario, vuRaw)) for (const i of alternativas(importe, impRaw)) if (!par && cuadra(cantidad, v, i)) par = [v, i]
      if (!par && tieneDecimales(impRaw) && !tieneDecimales(vuRaw) && exacto(importe, cantidad)) par = [r2(importe / cantidad), importe]   // precio ilegible, importe bien
      if (!par && tieneDecimales(vuRaw) && !tieneDecimales(impRaw)) par = [valorUnitario, r2(cantidad * valorUnitario)]                     // importe ilegible, precio bien
      if (!par && tieneDecimales(vuRaw) && ultimos(r2(cantidad * valorUnitario)) === ultimos(importe)) par = [valorUnitario, r2(cantidad * valorUnitario)]  // un dígito del importe mal leído
      if (!par && tieneDecimales(vuRaw) && unDigito(r2(cantidad * valorUnitario), importe)) par = [valorUnitario, r2(cantidad * valorUnitario)]   // ídem, en medio
      if (!par && tieneDecimales(impRaw) && exacto(importe, cantidad) && unDigito(r2(importe / cantidad), valorUnitario)) par = [r2(importe / cantidad), importe]   // un dígito del precio
      if (!par) {
        const dig = n => n.toFixed(2).replace('.', '')
        if (dig(r2(cantidad * valorUnitario)).endsWith(dig(importe))) par = [valorUnitario, r2(cantidad * valorUnitario)]
        else if (dig(valorUnitario).replace(/0+$/, '') === dig(r4(importe / cantidad)).replace(/0+$/, '') || dig(r4(importe / cantidad)).endsWith(dig(valorUnitario))) par = [r4(importe / cantidad), importe]
      }
      if (par) [valorUnitario, importe] = par
      dudoso = !par
      advertencias.push(par
        ? `«${descripcion.slice(0, 40)}»: corregí un número mal leído (${cantidad} × ${valorUnitario.toFixed(2)} = ${importe.toFixed(2)}); revísalo.`
        : `«${descripcion.slice(0, 40)}»: ${cantidad} × ${valorUnitario.toFixed(2)} no da ${importe.toFixed(2)}; revisa el renglón.`)
    }
    if (sinCant) advertencias.push(`«${descripcion.slice(0, 40)}»: no se leyó la cantidad; la calculé de importe ÷ precio (${cantidad}). Revísala.`)
    conceptos.push({ clave: clave.trim(), descripcion: descripcion.trim(), cantidad, unidad: '', valorUnitario, importe, descuento: 0, costoUnitario: r4(importe / cantidad), _dudoso: dudoso, _vuRaw: vuRaw,
      _sinPunto: !dudoso && !tieneDecimales(vuRaw) && !tieneDecimales(impRaw) && valorUnitario >= 100 })
  }
  // Si queda UN solo renglón que no cuadra, lo que falta para llegar al subtotal es su importe, pero solo se acepta si además
  // cuadra con su cantidad y alguna lectura de su precio (si no, la diferencia puede ser un renglón que no se leyó).
  const dudosos = conceptos.filter(x => x._dudoso)
  if (dudosos.length === 1 && subtotal != null) {
    const d = dudosos[0], resto = r2(subtotal - conceptos.filter(x => x !== d).reduce((a, x) => a + x.importe, 0))
    const v = alternativas(d.valorUnitario, d._vuRaw).find(v => cuadra(d.cantidad, v, resto))
    if (resto > 0 && v != null) {
      Object.assign(d, { valorUnitario: v, importe: resto, costoUnitario: r4(resto / d.cantidad) })
      advertencias.push(`«${d.descripcion.slice(0, 40)}»: tomé el importe que cuadra con el subtotal (${d.cantidad} × ${v.toFixed(2)} = ${resto.toFixed(2)}); revísalo.`)
    }
  }
  // Renglones donde el OCR perdió el punto en precio E importe («5 14657 73285» por 5 × 146.57 = 732.85) cuadran entre sí y no se notan;
  // se descubren con el subtotal: se prueba dividir entre 100 los que no traen decimales hasta que la suma llegue al subtotal.
  // Si casi todos los renglones sí traen decimales, los que no los traen en ningún número son punto perdido aunque no haya subtotal confiable.
  if (conceptos.length >= 3 && conceptos.filter(x => !x._sinPunto).length / conceptos.length >= 0.6) {
    for (const x of conceptos.filter(x => x._sinPunto)) {
      Object.assign(x, { valorUnitario: r2(x.valorUnitario / 100), importe: r2(x.importe / 100), _sinPunto: false }); x.costoUnitario = r4(x.importe / x.cantidad)
      advertencias.push(`«${x.descripcion.slice(0, 40)}»: el precio y el importe venían sin punto decimal (los demás renglones sí lo traen); los ajusté a ${x.cantidad} × ${x.valorUnitario.toFixed(2)} = ${x.importe.toFixed(2)}; revísalo.`)
    }
  }
  const sinPunto = conceptos.filter(x => x._sinPunto).slice(0, 8)
  const sumaDe = () => r2(conceptos.reduce((a, x) => a + x.importe, 0))
  if (subtotal != null && sinPunto.length && Math.abs(sumaDe() - subtotal) > 0.05) {
    const base = sumaDe()
    for (let mask = 1; mask < 1 << sinPunto.length; mask++) {
      const elegidos = sinPunto.filter((_, i) => mask & (1 << i))
      if (Math.abs(r2(base - elegidos.reduce((a, x) => a + x.importe * 0.99, 0)) - subtotal) > 0.05) continue
      for (const x of elegidos) {
        Object.assign(x, { valorUnitario: r2(x.valorUnitario / 100), importe: r2(x.importe / 100) }); x.costoUnitario = r4(x.importe / x.cantidad)
        advertencias.push(`«${x.descripcion.slice(0, 40)}»: el precio y el importe venían sin punto decimal; los ajusté con el subtotal (${x.cantidad} × ${x.valorUnitario.toFixed(2)} = ${x.importe.toFixed(2)}); revísalo.`)
      }
      break
    }
  }
  for (const x of conceptos) { delete x._dudoso; delete x._vuRaw; delete x._sinPunto }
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
