// Tabla dinámica de productos (/inventario/tabla-dinamica): como la de Excel, pero ya con las variables del catálogo.
// Se agrupa por hasta dos dimensiones en filas (proveedor, fabricante, línea, tipo, zona del cuerpo, color, talla, comprado, sucursal…)
// y, opcionalmente, una en columnas. Las medidas: productos (contador), piezas, valor a precio de compra, valor a precio de venta,
// utilidad y margen. El universo es una sucursal o todas. Lógica pura para probarla con node --test.

export const DIMENSIONES = [
  ['proveedor', 'Proveedor'], ['marca', 'Fabricante (marca)'], ['linea', 'Línea'], ['tipo', 'Tipo de producto'], ['zona', 'Zona del cuerpo'],
  ['color', 'Color'], ['talla', 'Talla'], ['comprado', 'Comprado en nota'], ['estado', 'Estatus'], ['sucursal', 'Sucursal'],
]
export const NOMBRE_DIM = Object.fromEntries(DIMENSIONES)
export const MEDIDAS = [
  ['productos', 'Productos', 'num'], ['piezas', 'Piezas', 'num'], ['compra', 'Valor a precio de compra', 'moneda'], ['venta', 'Valor a precio de venta', 'moneda'],
  ['utilidad', 'Utilidad esperada (con costo)', 'moneda'], ['margen', 'Margen %', 'pct'], ['sinCosto', 'Con piezas y sin precio de compra', 'num'],
]
export const NOMBRE_MEDIDA = Object.fromEntries(MEDIDAS.map(([k, l]) => [k, l]))
export const TIPO_MEDIDA = Object.fromEntries(MEDIDAS.map(([k, , t]) => [k, t]))
export const SIN_DATO = '(sin dato)'

const num = v => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
const txt = v => { const s = String(v ?? '').trim(); return s || SIN_DATO }

/**
 * Precio de compra de cada producto: la nota de compra más reciente (compras capturadas) > el último costo del proveedor
 * (proveedor_productos, compra más reciente) > el costo promedio. → (producto) → número o null
 */
export function precioCompra({ comprasDe, ultimoProveedor } = {}) {
  return p => num(comprasDe?.get?.(p.id)?.ultimoCosto) ?? num(ultimoProveedor?.[p.id]?.costo) ?? (num(p.costo_promedio) > 0 ? num(p.costo_promedio) : null)
}

/** Valor de una dimensión para un hecho ({ p, sede, piezas }). ctx: { proveedor(p), tipo(p), comprado(p), sedeNombre(id) } */
export function valorDimension(h, k, ctx = {}) {
  const p = h.p
  switch (k) {
    case 'proveedor': return txt(ctx.proveedor?.(p))
    case 'marca': return txt(p.marca)
    case 'linea': return txt(p.categoria)
    case 'tipo': return txt(ctx.tipo?.(p) ?? p.tipo_producto)
    case 'zona': return txt(p.zona_cuerpo)
    case 'color': return txt(p.color)
    case 'talla': return txt(p.talla)
    case 'comprado': return ctx.comprado?.(p) ? 'Sí' : 'No'
    case 'estado': return txt(p.estado)
    case 'sucursal': return h.sede ? txt(ctx.sedeNombre?.(h.sede) ?? h.sede) : '(sin existencia)'
    default: return SIN_DATO
  }
}

/**
 * Hechos de la tabla: uno por producto (piezas sumadas en el universo) o, si se agrupa por sucursal, uno por producto y sucursal
 * con existencia (más uno «sin existencia» para el producto que no tiene piezas en el universo).
 * existencias: [{ producto_id, sede_id, existencia }]; sede: id de la sucursal o null = todas.
 */
export function hechos(productos, existencias, { sede = null, porSucursal = false, soloConExistencia = false } = {}) {
  const por = new Map()
  for (const e of existencias ?? []) {
    if (sede && e.sede_id !== sede) continue
    const n = Number(e.existencia) || 0
    if (!n) continue
    const m = por.get(e.producto_id) ?? new Map()
    m.set(e.sede_id, (m.get(e.sede_id) ?? 0) + n)
    por.set(e.producto_id, m)
  }
  const out = []
  for (const p of productos ?? []) {
    const m = por.get(p.id)
    const total = m ? [...m.values()].reduce((a, b) => a + b, 0) : 0
    if (soloConExistencia && !(total > 0)) continue
    if (porSucursal && m) for (const [s, n] of m) out.push({ p, sede: s, piezas: n })
    else out.push({ p, sede: porSucursal ? null : sede, piezas: total })
  }
  return out
}

const nuevo = () => ({ ids: new Set(), piezas: 0, compra: 0, venta: 0, ventaConCosto: 0, sinCosto: new Set() })
function sumar(a, h, costoDe, ventaDe) {
  a.ids.add(h.p.id)
  a.piezas += h.piezas
  if (h.piezas > 0) {
    const c = costoDe(h.p), v = ventaDe(h.p)
    if (c != null) a.compra += h.piezas * c; else a.sinCosto.add(h.p.id)
    if (v != null) { a.venta += h.piezas * v; if (c != null) a.ventaConCosto += h.piezas * v }
  }
}
/**
 * Cierra un acumulado → { productos, piezas, compra, venta, utilidad, margen, sinCosto, ventaConCosto }.
 * Utilidad y margen solo con las piezas que tienen precio de compra (si no, un producto sin costo daría 100 % de margen).
 */
export function cerrar(a) {
  const r = x => Math.round(x * 100) / 100
  const compra = r(a.compra), venta = r(a.venta), vc = r(a.ventaConCosto)
  return { productos: a.ids.size, piezas: a.piezas, compra, venta, ventaConCosto: vc, utilidad: compra > 0 || vc > 0 ? r(vc - compra) : null, margen: vc > 0 ? Math.round(((vc - compra) / vc) * 1000) / 10 : null, sinCosto: a.sinCosto.size }
}

/**
 * Tabla dinámica. filas: [dim1, dim2?], columna: dim o null.
 * → { columnas: [valor…] (si hay columna), filas: [{ claves: [v1, v2?], total, celdas: { valorColumna: medidas } }], total, totalPorColumna }
 */
export function dinamica(hs, { filas = ['linea'], columna = null, ctx = {}, costoDe = () => null, ventaDe = () => null } = {}) {
  const grupos = new Map(), totalPorColumna = new Map(), total = nuevo(), cols = new Set()
  for (const h of hs) {
    const claves = filas.map(k => valorDimension(h, k, ctx))
    const llave = claves.join('\u0001')
    const g = grupos.get(llave) ?? { claves, total: nuevo(), celdas: new Map() }
    sumar(g.total, h, costoDe, ventaDe)
    sumar(total, h, costoDe, ventaDe)
    if (columna) {
      const c = valorDimension(h, columna, ctx)
      cols.add(c)
      if (!g.celdas.has(c)) g.celdas.set(c, nuevo())
      sumar(g.celdas.get(c), h, costoDe, ventaDe)
      if (!totalPorColumna.has(c)) totalPorColumna.set(c, nuevo())
      sumar(totalPorColumna.get(c), h, costoDe, ventaDe)
    }
    grupos.set(llave, g)
  }
  const orden = (a, b) => (a === SIN_DATO) - (b === SIN_DATO) || String(a).localeCompare(String(b), 'es', { numeric: true })
  return {
    columnas: [...cols].sort(orden),
    filas: [...grupos.values()].map(g => ({ claves: g.claves, total: cerrar(g.total), celdas: Object.fromEntries([...g.celdas].map(([k, v]) => [k, cerrar(v)])) }))
      .sort((a, b) => { for (let i = 0; i < a.claves.length; i++) { const o = orden(a.claves[i], b.claves[i]); if (o) return o } return 0 }),
    total: cerrar(total),
    totalPorColumna: Object.fromEntries([...totalPorColumna].map(([k, v]) => [k, cerrar(v)])),
  }
}

/** Criterios del Catálogo de productos para ver los productos de una fila (las dimensiones que el catálogo filtra). */
export function criteriosCatalogo(filas, claves) {
  const mapa = { proveedor: 'proveedor', marca: 'marca', linea: 'linea', tipo: 'tipo', zona: 'zona', color: 'color', talla: 'talla' }
  const o = { estatus: '' }
  filas.forEach((k, i) => {
    if (k === 'comprado') o.compra = claves[i] === 'Sí' ? 'si' : 'no'
    else if (mapa[k] && claves[i] !== SIN_DATO) o[mapa[k]] = claves[i]
  })
  return o
}
