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

/**
 * Por cada sucursal: cuántos de los productos consultados tiene con existencia, cuántas piezas y cuánto valen
 * a precio de compra (`costoDe(p)`: último precio de compra o, si no hay, costo promedio) y a precio de venta (`ventaDe(p)`).
 * Los productos con existencia sin precio cuentan en `sinCosto` / `sinPrecio` para avisar que el valor está incompleto.
 */
export function resumenPorSede(productos = [], porSede = {}, sedes = [], { costoDe = () => null, ventaDe = () => null } = {}) {
  const r2 = x => Math.round(x * 100) / 100
  return sedes.map(s => {
    let productosCon = 0, piezas = 0, valorCompra = 0, valorVenta = 0, sinCosto = 0, sinPrecio = 0
    for (const p of productos) {
      const e = n(porSede[p.id]?.[s.id])
      if (e > 0) {
        productosCon++; piezas += e
        const c = costoDe(p), v = ventaDe(p)
        if (c == null || c === '') sinCosto++; else valorCompra += e * n(c)
        if (!(n(v) > 0)) sinPrecio++; else valorVenta += e * n(v)
      }
    }
    return { id: s.id, nombre: s.nombre, productos: productosCon, piezas, valorCompra: r2(valorCompra), valorVenta: r2(valorVenta), sinCosto, sinPrecio }
  })
}

/** Suma de todas las sucursales (cómo está el negocio). `productos` = productos distintos con existencia en alguna. */
export function totalNegocio(resumen = [], productosDistintos = 0) {
  const r2 = x => Math.round(x * 100) / 100
  const t = resumen.reduce((a, r) => ({ piezas: a.piezas + r.piezas, valorCompra: a.valorCompra + r.valorCompra, valorVenta: a.valorVenta + r.valorVenta, sinCosto: a.sinCosto + r.sinCosto, sinPrecio: a.sinPrecio + r.sinPrecio }),
    { piezas: 0, valorCompra: 0, valorVenta: 0, sinCosto: 0, sinPrecio: 0 })
  return { ...t, productos: productosDistintos, valorCompra: r2(t.valorCompra), valorVenta: r2(t.valorVenta) }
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

/** Lo mismo a partir de prp_productos_compra (612): última factura con precio, aunque se haya cargado en otra alta del mismo artículo, o el costo cargado. */
export function comprasDeReferencia(filas = []) {
  return Object.fromEntries(filas.map(r => [r.id, {
    proveedor: r.proveedor_nombre ?? null, proveedor_id: r.proveedor_id ?? null, costo: n(r.precio_compra) > 0 ? Number(r.precio_compra) : null,
    fecha: r.precio_fecha ? String(r.precio_fecha).slice(0, 10) : null, origen: r.precio_origen ?? null,
  }]))
}

/** Margen sobre el precio de venta, en %: (venta − costo) / venta × 100. null si falta alguno o la venta es 0. */
export function margenPct(venta, costo) {
  if (venta == null || costo == null || venta === '' || costo === '') return null
  const v = Number(venta), c = Number(costo)
  if (!(v > 0) || Number.isNaN(c)) return null
  return ((v - c) / v) * 100
}
