// Agrupa las filas de piefirme.inventario_red (una por variante × sucursal) por MODELO, para la consulta de producto.
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

/** Agrupa las filas (variante × sucursal) por modelo → { modelo, nombre, marca, categoria, variantes:[{ producto_id, sku, color, talla, precio, porSede:{sede_id: existencia} }] }. */
export function agruparRed(filas) {
  const vars = new Map()
  for (const r of filas) {
    if (!vars.has(r.producto_id)) vars.set(r.producto_id, { producto_id: r.producto_id, sku: r.sku, modelo: r.modelo, color: r.color, talla: r.talla, nombre: r.nombre, marca: r.marca, categoria: r.categoria, codigo: r.codigo_barras, precio: r.precio_lista == null ? null : Number(r.precio_lista), porSede: {} })
    vars.get(r.producto_id).porSede[r.sede_id] = num(r.existencia)
  }
  const grupos = new Map()
  for (const v of vars.values()) {
    const k = v.modelo ?? `sku:${v.sku}`
    if (!grupos.has(k)) grupos.set(k, { clave: k, modelo: v.modelo ?? v.sku, nombre: v.nombre, marca: v.marca, categoria: v.categoria, variantes: [] })
    grupos.get(k).variantes.push(v)
  }
  return [...grupos.values()]
}

