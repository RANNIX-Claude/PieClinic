// Matriz producto × sucursal: cómo se reparte entre las sucursales la existencia total de cada producto.
const n = v => Number(v) || 0

/**
 * sedes = [{ id, nombre }] · filas = [{ producto_id, sede_id, existencia }]
 * → { porProducto: { producto_id: { sede_id: piezas } }, total: { producto_id: piezas }, porSede: { sede_id: piezas }, piezas }
 * Solo suma las sucursales de la lista, para que las columnas siempre den el total.
 */
export function matrizExistencias(sedes, filas) {
  const ids = new Set((sedes ?? []).map(s => s.id))
  const porProducto = {}, total = {}
  for (const f of filas ?? []) {
    if (!ids.has(f.sede_id) || !n(f.existencia)) continue
    const p = (porProducto[f.producto_id] ??= {})
    p[f.sede_id] = (p[f.sede_id] ?? 0) + n(f.existencia)
    total[f.producto_id] = (total[f.producto_id] ?? 0) + n(f.existencia)
  }
  return { porProducto, total }
}

/** Productos de la consulta con piezas en alguna sucursal, de más a menos piezas, y los totales al pie de cada columna. */
export function renglonesMatriz(productos, sedes, matriz) {
  const filas = (productos ?? []).filter(p => matriz.porProducto[p.id])
    .sort((a, b) => matriz.total[b.id] - matriz.total[a.id] || String(a.nombre ?? '').localeCompare(String(b.nombre ?? ''), 'es'))
  const porSede = Object.fromEntries((sedes ?? []).map(s => [s.id, filas.reduce((t, p) => t + n(matriz.porProducto[p.id][s.id]), 0)]))
  return { filas, porSede, piezas: filas.reduce((t, p) => t + matriz.total[p.id], 0), sinPiezas: (productos ?? []).length - filas.length }
}
