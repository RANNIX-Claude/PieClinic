// Compra individual (Cargar compras › «Compra individual»): reglas puras, sin pantalla ni base (node --test).
import { normalizarBusqueda, puedeBuscar } from './buscarArticulos.js'

export const IVA = 0.16
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100
const r4 = n => Math.round((n + Number.EPSILON) * 10000) / 10000
const clave = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Texto capturado → número; vacío o no numérico = null. Acepta «$1,250.50». */
export const aNumero = v => {
  const t = String(v ?? '').replace(/[$,\s]/g, '')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** Producto cuyo código de barras, SKU o clave alterna es EXACTAMENTE lo leído (lector de códigos). Si hay más de uno, null: que elija la persona. */
export function productoPorCodigo(texto, productos) {
  const k = clave(texto)
  if (!k) return null
  const r = (productos ?? []).filter(p => [p.codigo_barras, p.sku, p.clave_alterna].some(c => c && clave(c) === k))
  return r.length === 1 ? r[0] : null
}

/** Busca por palabras sueltas en código, nombre, marca, modelo, color y talla; sin acentos y en cualquier orden. */
export function buscarProductos(texto, productos, limite = 30) {
  if (!puedeBuscar(texto)) return { total: 0, filas: [] }
  const palabras = normalizarBusqueda(texto).split(/\s+/).filter(Boolean)
  const filas = (productos ?? []).filter(p => {
    const t = normalizarBusqueda([p.sku, p.codigo_barras, p.clave_alterna, p.nombre, p.marca, p.modelo, p.color, p.talla].filter(Boolean).join(' '))
    return palabras.every(w => t.includes(w))
  })
  return { total: filas.length, filas: filas.slice(0, limite) }
}

/**
 * Importes de la compra. El costo que entra al inventario va SIEMPRE sin IVA.
 * @param precio  lo capturado; `es` = 'pieza' (precio por pieza) | 'total' (lo que se pagó por todas)
 * @param conIva  true si el precio capturado ya incluye el IVA
 * @returns { costo, subtotal, iva, total } o null si falta cantidad o precio
 */
export function calcularCompra({ cantidad, precio, es = 'pieza', conIva = false }) {
  const c = aNumero(cantidad), p = aNumero(precio)
  if (!(c > 0) || p == null || p < 0) return null
  const capturado = es === 'total' ? p : p * c
  const total = r2(capturado)
  const subtotal = conIva ? r2(capturado / (1 + IVA)) : total
  return { costo: r4((conIva ? capturado / (1 + IVA) : capturado) / c), subtotal, iva: r2(total - subtotal), total }
}

/** Primer dato que falta o está mal, o null si se puede registrar. */
export function faltaEnCompra({ sede, producto_id, cantidad, precio, fecha }, hoy) {
  if (!sede) return 'Elige la sucursal donde entra la mercancía'
  if (!producto_id) return 'Elige el producto que se compró'
  if (!(aNumero(cantidad) > 0)) return 'Escribe cuántas piezas se compraron'
  const p = aNumero(precio)
  if (p == null || p < 0) return 'Escribe el precio de compra'
  if (!fecha) return 'Falta la fecha de la compra'
  if (hoy && fecha > hoy) return 'La fecha de la compra es futura'
  return null
}

/** De los parecidos de buscarDuplicados, los que valen para una compra suelta: mismo folio, o misma fecha y monto (el mismo monto otro día es una recompra normal). */
export const duplicadosRelevantes = dups => (dups ?? []).filter(d => d.bloquea || d.motivos.some(m => m.startsWith('misma serie') || m.includes('misma fecha')))

/** Solo se compra lo que está dado de alta en el catálogo: ni provisionales (falta completarlos) ni pausados (dados de baja o fusionados). */
export const enCatalogo = p => ['activo', 'sin_existencia'].includes(p?.estado)

/** ¿Lo escrito en el buscador es un código (y no un nombre)? */
export const pareceCodigo = t => /^[A-Za-z0-9-]{6,}$/.test(t) && /\d/.test(t)

/** Lo que falta para dar de alta el producto en el catálogo (null = completo). */
export function faltaEnAlta(f) {
  if (!String(f.nombre ?? '').trim()) return 'Escribe el nombre'
  if (!String(f.categoria ?? '').trim() || String(f.categoria).trim() === 'Por clasificar') return 'Elige la línea'
  if (!(Number(f.precio) > 0)) return 'Falta el precio de venta'
  return null
}
