// Productos que de verdad compramos (612): cruce de lo comprado con el catálogo. Lógica pura, sin React (node --test).
// prods = prp_productos_compra (un renglón por producto) · pares = prp_proveedor_productos_compra (un renglón por proveedor y producto).
// Un artículo puede tener varias altas (mismo SKU escrito distinto): los conteos de «productos que compramos» son por artículo, no por alta.

const n = v => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v))

export const ORIGEN_PRECIO = {
  compra: ['De factura', 'Precio de la compra más reciente de este producto'],
  compra_equivalente: ['De factura (otra alta)', 'El mismo artículo está dado de alta con otra clave y la factura se cargó en esa'],
  lista: ['Costo cargado', 'Costo cargado en el catálogo; no hay factura con precio'],
}
export const SIN_PRECIO = 'Sin precio de compra'
export const origenTexto = o => ORIGEN_PRECIO[o]?.[0] ?? SIN_PRECIO
export const conFactura = p => p.precio_origen === 'compra' || p.precio_origen === 'compra_equivalente'

/** Un renglón por artículo: se queda el alta con existencia (o la que trae la factura) y suma las piezas de todas; `altas` dice cuántas son. */
export function unicos(prods = []) {
  const m = new Map()
  const vale = p => (n(p.existencia) !== 0 ? 2 : 0) + (p.comprado_directo ? 1 : 0)
  for (const p of prods) {
    const x = m.get(p.articulo)
    if (!x) m.set(p.articulo, { ...p, existencia: n(p.existencia), altas: 1 })
    else m.set(p.articulo, { ...(vale(p) > vale(x) ? p : x), existencia: n(x.existencia) + n(p.existencia), altas: x.altas + 1 })
  }
  return [...m.values()]
}

/** Cuadro resumen: de cada universo, cuántos productos tienen precio de compra (y de dónde) y a cuántos les falta. */
export function cobertura(prods = []) {
  const linea = (id, label, l) => {
    const factura = l.filter(conFactura).length, lista = l.filter(p => p.precio_origen === 'lista').length, total = l.length
    return { id, label, total, factura, lista, sin: total - factura - lista, pct: total ? ((factura + lista) / total) * 100 : null }
  }
  return [
    linea('comprados', 'Productos que compramos', unicos(prods.filter(p => p.comprado))),
    linea('existencia', 'Productos con existencia', prods.filter(p => n(p.existencia) > 0)),
    linea('catalogo', 'Todo el catálogo', prods.filter(p => p.estado !== 'pausado')),
  ]
}

/** Por proveedor: cuántos productos suyos hay en el catálogo y cuántos distintos le compramos de verdad. */
export function porProveedor(pares = []) {
  const m = new Map()
  for (const x of pares) {
    const id = x.proveedor_id ?? 'sin'
    const p = m.get(id) ?? { id, nombre: x.proveedor_nombre ?? 'Compras sin proveedor', cat: new Set(), comp: new Set(), precio: new Set(), piezas: 0, importe: 0, ultima: null }
    p.cat.add(x.articulo)
    if (x.comprado) {
      p.comp.add(x.articulo); if (x.precio_de_compra) p.precio.add(x.articulo)
      p.piezas += n(x.piezas); p.importe += n(x.importe)
      if (x.ultima_compra && (!p.ultima || x.ultima_compra > p.ultima)) p.ultima = x.ultima_compra
    }
    m.set(id, p)
  }
  return [...m.values()].map(({ cat, comp, precio, ...p }) => ({
    ...p, catalogo: cat.size, comprados: comp.size, pct: cat.size ? (comp.size / cat.size) * 100 : null, conPrecio: precio.size, sinPrecio: comp.size - precio.size,
  })).sort((a, b) => b.comprados - a.comprados || a.nombre.localeCompare(b.nombre, 'es'))
}

/** Lista de productos según lo que se quiere ver y el proveedor elegido ('' = todos, 'sin' = compras sin proveedor). */
export function filtrarProductos(prods = [], pares = [], { ver = 'comprados', proveedor = '' } = {}) {
  let l = prods
  if (proveedor) {
    const soloComprado = ver === 'comprados' || ver === 'comprados_sin'
    const arts = new Set(pares.filter(x => (x.proveedor_id ?? 'sin') === proveedor && (!soloComprado || x.comprado)).map(x => x.articulo))
    l = l.filter(p => arts.has(p.articulo))
  }
  if (ver === 'comprados' || ver === 'comprados_sin') { l = unicos(l.filter(p => p.comprado)); return ver === 'comprados' ? l : l.filter(p => !conFactura(p)) }
  if (ver === 'existencia') return l.filter(p => n(p.existencia) > 0)
  if (ver === 'existencia_sin') return l.filter(p => n(p.existencia) > 0 && !p.precio_origen)
  return l.filter(p => p.estado !== 'pausado')
}
