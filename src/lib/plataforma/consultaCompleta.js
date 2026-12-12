// Lógica pura de la Consulta completa de productos (administrador y supervisora): existencia por sucursal, resumen por sucursal,
// precio de compra vigente (proveedor de la compra más reciente) y margen. Sin React, para probarla con node --test.

const n = v => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v))

/** Filas de inventario [{ producto_id, sede_id, existencia }] → { producto_id: { sede_id: existencia } } (suma si hay varias filas). */
export function existenciasPorSede(filas = []) {
  const m = {}
  for (const f of filas) {
    if (!f?.producto_id || !f?.sede_id) continue
    const p = (m[f.producto_id] ??= {})
    p[f.sede_id] = n(p[f.sede_id]) + n(f.existencia)
  }
  return m
}

/** Por cada sucursal: cuántos de los productos consultados tiene con existencia y cuántas piezas. */
export function resumenPorSede(productos = [], porSede = {}, sedes = []) {
  return sedes.map(s => {
    let productosCon = 0, piezas = 0
    for (const p of productos) {
      const e = n(porSede[p.id]?.[s.id])
      if (e > 0) { productosCon++; piezas += e }
    }
    return { id: s.id, nombre: s.nombre, productos: productosCon, piezas }
  })
}

/**
 * Precio de compra vigente de cada producto: el de la compra más reciente en proveedor_productos (ese proveedor es el «proveedor actual»).
 * filas: [{ producto_id, proveedor_id, ultimo_costo, ultima_compra, updated_at }], nombres: { proveedor_id: nombre }.
 * → { producto_id: { proveedor, proveedor_id, costo, fecha } }. Las filas de un proveedor sin nombre (no visible) se ignoran.
 */
export function ultimaCompra(filas = [], nombres = {}) {
  const ult = {}
  const clave = x => `${x.ultima_compra ?? ''}|${x.updated_at ?? ''}`
  for (const x of filas) {
    if (!x?.producto_id || !nombres[x.proveedor_id]) continue
    if (!ult[x.producto_id] || clave(x) > clave(ult[x.producto_id])) ult[x.producto_id] = x
  }
  return Object.fromEntries(Object.entries(ult).map(([k, x]) => [k, {
    proveedor: nombres[x.proveedor_id], proveedor_id: x.proveedor_id, costo: x.ultimo_costo == null ? null : Number(x.ultimo_costo), fecha: x.ultima_compra ? String(x.ultima_compra).slice(0, 10) : null,
  }]))
}

/** Margen sobre el precio de venta, en %: (venta − costo) / venta × 100. null si falta alguno o la venta es 0. */
export function margenPct(venta, costo) {
  if (venta == null || costo == null || venta === '' || costo === '') return null
  const v = Number(venta), c = Number(costo)
  if (!(v > 0) || Number.isNaN(c)) return null
  return ((v - c) / v) * 100
}
