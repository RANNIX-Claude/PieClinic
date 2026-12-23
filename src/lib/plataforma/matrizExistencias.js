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

/** Por qué se puede agrupar la matriz (tabla dinámica): [campo del producto, nombre]. */
export const GRUPOS_MATRIZ = [['tipo_producto', 'Tipo de producto'], ['categoria', 'Línea'], ['marca', 'Fabricante (marca)'], ['zona_cuerpo', 'Zona del cuerpo'], ['talla', 'Talla'], ['color', 'Color']]
// «Negro», «NEGRO» y « negro » son el mismo grupo.
const llave = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
export const llaveGrupo = (p, campos) => campos.map(k => llave(p[k])).join('|')

/** Junta los renglones de la matriz por uno o dos campos → [{ id, valores, productos, total, porSede }], de más a menos piezas; lo que no tiene dato, al final. */
export function agruparMatriz(filas, campos, sedes, matriz) {
  const g = new Map()
  for (const p of filas ?? []) {
    const id = llaveGrupo(p, campos)
    if (!g.has(id)) g.set(id, { id, valores: campos.map(k => String(p[k] ?? '').trim()), productos: 0, total: 0, porSede: {} })
    const r = g.get(id)
    r.productos++
    r.total += n(matriz.total[p.id])
    for (const s of sedes) r.porSede[s.id] = (r.porSede[s.id] ?? 0) + n(matriz.porProducto[p.id]?.[s.id])
  }
  return [...g.values()].sort((a, b) => !a.valores[0] - !b.valores[0] || b.total - a.total || a.id.localeCompare(b.id, 'es'))
}
