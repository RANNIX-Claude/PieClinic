// ¿Esta factura ya se cargó? Compara la factura leída contra las compras ya registradas (prp_compras_documentos).
// Sin dependencias del navegador (node --test).
//   · mismo UUID fiscal ............................ BLOQUEA (la base tampoco lo deja: el inventario se duplicaría)
//   · mismo proveedor + misma serie y folio ........ advertencia fuerte (pide confirmar)
//   · mismo proveedor + misma fecha + mismo total .. advertencia (pide confirmar)
//   · mismo proveedor + mismo total (otra fecha) ... aviso (pide confirmar)
// «Mismo proveedor» = mismo proveedor_id o mismo RFC emisor (o, si ninguno de los dos se conoce, se compara solo serie/folio/monto).

const norm = s => String(s ?? '').trim().toUpperCase()
const normFolio = s => norm(s).replace(/[\s-]/g, '').replace(/^0+(?=\d)/, '')
const mismoMonto = (a, b) => a != null && b != null && a !== '' && b !== '' && Number(a) > 0 && Math.abs(Number(a) - Number(b)) <= 0.01

/**
 * @param doc  factura leída { uuid, serie, folio, fecha, total, subtotal, emisor: { rfc } }
 * @param registrados filas de prp_compras_documentos
 * @param proveedorId proveedor elegido en pantalla
 * @returns [{ registro, motivos: string[], bloquea: boolean }] ordenadas de más a menos grave
 */
export function buscarDuplicados(doc, registrados, proveedorId = null) {
  if (!doc) return []
  const uuid = norm(doc.uuid), folio = normFolio(doc.folio), serie = norm(doc.serie), rfc = norm(doc.emisor?.rfc)
  const total = doc.total ?? doc.subtotal ?? null
  const out = []
  for (const r of registrados ?? []) {
    const motivos = []
    let bloquea = false
    if (uuid && norm(r.uuid_fiscal) === uuid) { motivos.push('mismo UUID fiscal (folio del SAT)'); bloquea = true }
    const conocido = (proveedorId && r.proveedor_id) || (rfc && r.rfc_emisor)
    const mismoProv = (proveedorId && r.proveedor_id === proveedorId) || (rfc && norm(r.rfc_emisor) === rfc) || !conocido
    if (mismoProv) {
      if (folio && normFolio(r.folio) === folio && norm(r.serie) === serie) motivos.push(`misma serie y folio (${[r.serie, r.folio].filter(Boolean).join('-')})`)
      const montoIgual = mismoMonto(total, r.total) || (doc.subtotal != null && mismoMonto(doc.subtotal, r.subtotal))
      if (montoIgual && doc.fecha && String(r.fecha).slice(0, 10) === String(doc.fecha).slice(0, 10)) motivos.push('mismo proveedor, misma fecha y mismo monto')
      else if (montoIgual) motivos.push('mismo proveedor y mismo monto')
    }
    if (motivos.length) out.push({ registro: r, motivos, bloquea })
  }
  const peso = d => (d.bloquea ? 100 : 0) + (d.motivos.some(m => m.startsWith('misma serie')) ? 10 : 0) + (d.motivos.some(m => m.includes('misma fecha')) ? 5 : 0) + d.motivos.length
  return out.sort((a, b) => peso(b) - peso(a))
}

/** Filtro or() de PostgREST para traer solo los candidatos (UUID, folio o monto iguales). Los valores van entre comillas. */
export function filtroCandidatos(doc) {
  const q = v => `"${String(v).replace(/["\\]/g, '')}"`
  const partes = []
  if (doc?.uuid) partes.push(`uuid_fiscal.eq.${q(String(doc.uuid).trim())}`)
  if (doc?.folio) partes.push(`folio.ilike.${q(`%${normFolio(doc.folio)}`)}`)
  const total = doc?.total ?? doc?.subtotal
  if (Number(total) > 0) partes.push(`total.eq.${Number(total).toFixed(2)}`)
  if (Number(doc?.subtotal) > 0) partes.push(`subtotal.eq.${Number(doc.subtotal).toFixed(2)}`)
  return partes.join(',')
}
