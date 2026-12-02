// Lector de facturas electrónicas (CFDI 3.3 / 4.0, XML) de PROVEEDORES → borrador de compra. Sin dependencias del navegador (se prueba con node --test).
// No valida el sello ni consulta al SAT: solo lee lo que dice el XML. Lo que no entiende lo reporta en `errores` o `advertencias` y NO inventa nada.
//
//   leerCfdi(xmlTexto) → { ok, errores[], advertencias[], uuid, tipo, fecha, serie, folio, moneda, subtotal, descuento, iva, total,
//                          emisor: { rfc, nombre }, receptor: { rfc, nombre }, conceptos: [{ clave, claveSat, cantidad, unidad, descripcion, valorUnitario, importe, descuento, costoUnitario }] }
// costoUnitario = (importe − descuento) / cantidad, SIN IVA: es el precio de compra que va al kardex.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decodificar = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m }
  return ENT[e.toLowerCase()] ?? m
})

/** Atributos de una etiqueta: { Nombre: valor }. */
function atributos(txt) {
  const a = {}
  for (const m of txt.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[m[1].replace(/^.*:/, '')] = decodificar(m[2] ?? m[3] ?? '')
  return a
}

/** Todas las etiquetas de apertura cuyo nombre (sin prefijo de espacio de nombres) es `nombre`. */
function etiquetas(xml, nombre) {
  const out = []
  const re = new RegExp(`<(?:[\\w.-]+:)?${nombre}(?=[\\s/>])([^>]*)>`, 'g')
  for (const m of xml.matchAll(re)) out.push({ attrs: atributos(m[1]), pos: m.index })
  return out
}

const num = v => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null }
const r2 = n => Math.round(n * 100) / 100
const r4 = n => Math.round(n * 10000) / 10000

export function leerCfdi(xmlTexto) {
  const errores = [], advertencias = []
  const xml = String(xmlTexto ?? '').replace(/^﻿/, '')
  const comp = etiquetas(xml, 'Comprobante')[0]?.attrs
  if (!comp) return { ok: false, errores: ['El archivo no es una factura electrónica (CFDI): no encontré el nodo Comprobante.'], advertencias, conceptos: [] }

  const tipo = (comp.TipoDeComprobante ?? '').toUpperCase()
  if (tipo && tipo !== 'I') errores.push(tipo === 'E' ? 'Es una nota de crédito (egreso), no una compra: no se carga como entrada de inventario.' : `Tipo de comprobante «${tipo}»: solo se cargan facturas de ingreso (I).`)
  const moneda = (comp.Moneda ?? 'MXN').toUpperCase()
  if (moneda !== 'MXN' && moneda !== 'XXX') errores.push(`La factura está en ${moneda}: por ahora solo se cargan compras en pesos (MXN).`)

  const emisor = etiquetas(xml, 'Emisor')[0]?.attrs ?? {}
  const receptor = etiquetas(xml, 'Receptor')[0]?.attrs ?? {}
  const uuid = (etiquetas(xml, 'TimbreFiscalDigital')[0]?.attrs.UUID ?? '').toUpperCase() || null
  if (!uuid) advertencias.push('La factura no trae timbre fiscal (UUID): no se podrá detectar si se carga dos veces.')
  if (!emisor.Rfc) errores.push('No encontré el RFC del emisor (proveedor).')

  const conceptos = etiquetas(xml, 'Concepto').map(({ attrs: c }, i) => {
    const cantidad = num(c.Cantidad), vu = num(c.ValorUnitario), importe = num(c.Importe) ?? (cantidad != null && vu != null ? r2(cantidad * vu) : null)
    const descuento = num(c.Descuento) ?? 0
    if (!(cantidad > 0)) { errores.push(`Renglón ${i + 1}: cantidad inválida.`); }
    const costoUnitario = cantidad > 0 && importe != null ? r4((importe - descuento) / cantidad) : null
    return { clave: (c.NoIdentificacion ?? '').trim(), claveSat: c.ClaveProdServ ?? '', cantidad, unidad: c.Unidad ?? c.ClaveUnidad ?? '', descripcion: (c.Descripcion ?? '').trim(),
             valorUnitario: vu, importe, descuento, costoUnitario }
  })
  if (!conceptos.length) errores.push('La factura no trae conceptos.')

  // IVA: el total de impuestos trasladados del comprobante (el último nodo Impuestos con TotalImpuestosTrasladados es el de nivel comprobante)
  const imp = etiquetas(xml, 'Impuestos').map(x => x.attrs).filter(a => a.TotalImpuestosTrasladados != null)
  const iva = imp.length ? num(imp[imp.length - 1].TotalImpuestosTrasladados) : 0
  const subtotal = num(comp.SubTotal), total = num(comp.Total), descuento = num(comp.Descuento) ?? 0
  if (subtotal != null && conceptos.length && conceptos.every(c => c.importe != null)) {
    const suma = r2(conceptos.reduce((a, c) => a + c.importe, 0))
    if (Math.abs(suma - subtotal) > 0.05) advertencias.push(`La suma de los renglones (${suma.toFixed(2)}) no coincide con el subtotal de la factura (${subtotal.toFixed(2)}).`)
  }
  if (conceptos.some(c => (c.unidad ?? '').toLowerCase().match(/caja|paquete|kit|juego|docena|bolsa/))) advertencias.push('Hay renglones en cajas o paquetes: revisa que la cantidad sea en piezas, porque así se maneja el inventario.')

  return {
    ok: !errores.length, errores, advertencias, uuid, tipo, fecha: (comp.Fecha ?? '').slice(0, 10) || null, serie: comp.Serie ?? '', folio: comp.Folio ?? '',
    moneda: moneda === 'XXX' ? 'MXN' : moneda, subtotal, descuento, iva, total,
    emisor: { rfc: (emisor.Rfc ?? '').toUpperCase(), nombre: emisor.Nombre ?? '' }, receptor: { rfc: (receptor.Rfc ?? '').toUpperCase(), nombre: receptor.Nombre ?? '' }, conceptos,
  }
}
