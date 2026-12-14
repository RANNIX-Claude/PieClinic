// Compras por producto (Catálogo de productos): qué productos se han comprado de verdad, en qué nota o factura y a qué costo.
// Fuente: las notas y facturas capturadas desde sus fotos (compras_documentos + compras_renglones, «Cargar compras»).
// Del proveedor se pueden tener 2,000 productos dados de alta y solo comprarle 100: este cruce separa lo que sí se usa.
// Costos: solo administrador y supervisor (la pantalla solo lo carga con inventario.ver_costos).

const fechaCorta = f => (f ? String(f).slice(0, 10) : '')

/**
 * Referencia corta y estable de una nota o factura para mostrar, filtrar y agrupar.
 * Con folio: «SC-1005» o «36452». Sin folio (muchas notas a mano no lo traen): «S/F·3F9A2B», con el inicio del ID del documento.
 */
export function refDocumento(d) {
  if (!d) return ''
  const folio = String(d.folio ?? '').trim(), serie = String(d.serie ?? '').trim()
  if (folio) return serie ? `${serie}-${folio}` : folio
  return `S/F·${String(d.id ?? '').replace(/-/g, '').slice(0, 6).toUpperCase()}`
}

/**
 * Índice producto → compras. renglones: [{ producto_id, documento_id, cantidad, costo_unitario }], docs: [{ id, folio, serie, fecha, proveedor }].
 * → Map(producto_id → { notas: [{ documento_id, ref, fecha, proveedor, cantidad, costo }] (la más reciente primero), piezas, ultimoCosto, ultimaFecha, ultimaRef })
 */
export function indexarCompras(renglones, docs) {
  const doc = new Map((docs ?? []).map(d => [d.id, d]))
  const m = new Map()
  for (const r of renglones ?? []) {
    if (!r.producto_id) continue
    const d = doc.get(r.documento_id)
    const e = m.get(r.producto_id) ?? { notas: [], piezas: 0 }
    const ya = e.notas.find(n => n.documento_id === r.documento_id)
    const costo = Number(r.costo_unitario)
    if (ya) { ya.cantidad += Number(r.cantidad ?? 0); if (costo > 0) ya.costo = costo }
    else e.notas.push({ documento_id: r.documento_id, ref: refDocumento(d ?? { id: r.documento_id }), fecha: fechaCorta(d?.fecha), proveedor: d?.proveedor ?? '', cantidad: Number(r.cantidad ?? 0), costo: costo > 0 ? costo : null })
    e.piezas += Number(r.cantidad ?? 0)
    m.set(r.producto_id, e)
  }
  for (const e of m.values()) {
    e.notas.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
    const conCosto = e.notas.find(n => n.costo != null)
    e.ultimoCosto = conCosto?.costo ?? null
    e.ultimaFecha = e.notas[0]?.fecha ?? ''
    e.ultimaRef = e.notas[0]?.ref ?? ''
  }
  return m
}

/**
 * Calidad de cada nota: si una nota trae 10 productos, al agrupar por ella deben salir 10.
 * → [{ id, ref, fecha, proveedor, renglones, productos, piezas, sumaImportes, total, diferencia, omitidos, avisos[] }] (más reciente primero)
 */
export function calidadNotas(renglones, docs) {
  const por = new Map()
  for (const r of renglones ?? []) (por.get(r.documento_id) ?? por.set(r.documento_id, []).get(r.documento_id)).push(r)
  return (docs ?? []).map(d => {
    const rs = por.get(d.id) ?? []
    const productos = new Set(rs.map(r => r.producto_id).filter(Boolean)).size
    const suma = Math.round(rs.reduce((t, r) => t + (Number(r.importe) || Number(r.cantidad ?? 0) * Number(r.costo_unitario ?? 0)), 0) * 100) / 100
    const total = Number(d.total) || 0, sub = Number(d.subtotal) || 0
    // El importe de los renglones suele ir sin IVA: cuadra contra el total, contra el subtotal o con el 16 % de IVA encima.
    const diferencia = total > 0 ? Math.round(Math.min(Math.abs(suma - total), sub > 0 ? Math.abs(suma - sub) : Infinity, Math.abs(suma * 1.16 - total)) * 100) / 100 : null
    const avisos = []
    if (!String(d.folio ?? '').trim()) avisos.push('Sin folio')
    if (!(total > 0)) avisos.push('Total en 0: no se puede cuadrar')
    else if (diferencia > Math.max(1, total * 0.01)) avisos.push(`No cuadra por ${diferencia.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}`)
    if (Number(d.renglones_omitidos) > 0) avisos.push(`${d.renglones_omitidos} renglón(es) de la foto sin capturar`)
    if (productos < rs.length) avisos.push(`${rs.length - productos} renglón(es) repiten producto`)
    if (!d.proveedor) avisos.push('Sin proveedor')
    return { id: d.id, ref: refDocumento(d), fecha: fechaCorta(d.fecha), proveedor: d.proveedor ?? '', renglones: rs.length, productos, piezas: rs.reduce((t, r) => t + Number(r.cantidad ?? 0), 0), sumaImportes: suma, total, diferencia, omitidos: Number(d.renglones_omitidos) || 0, avisos, archivo: d.archivo_path ?? null }
  }).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
}
