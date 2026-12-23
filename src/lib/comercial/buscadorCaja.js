// Buscador de Caja (paso 2): qué productos salen, en qué orden y con qué precio y existencia. Lógica pura, sin React.
import { busquedaRapida, plano } from './criteriosProductos.js'

export const MAX_PRODUCTOS = 8

/**
 * Productos que coinciden con lo escrito: primero el código exacto, luego los que EMPIEZAN con lo escrito («silla» → «Silla cómodo…» antes que
 * «Recipiente para silla») y después el resto; dentro de cada grupo, primero los que tienen piezas en la sucursal.
 * existencia(p) → piezas en la sucursal, o null si no se sabe (no cambia el orden). Devuelve { filas, total } (total = sin recortar).
 */
export function buscarProductosCaja(productos, texto, existencia = () => null, max = MAX_PRODUCTOS) {
  const t = plano(texto)
  if (t.length < 2) return { filas: [], total: 0 }
  const conPiezas = p => (Number(existencia(p) ?? 0) > 0 ? 0 : 1)
  const base = [...(productos ?? [])].sort((a, b) => conPiezas(a) - conPiezas(b))   // sort estable: conserva el orden alfabético recibido
  const filas = busquedaRapida(base, t)
  const ya = new Set(filas.map(p => p.id))
  filas.push(...base.filter(p => !ya.has(p.id) && plano(p.folio).includes(t)))
  return { filas: filas.slice(0, max), total: filas.length }
}

/** Precios propios de la sucursal (prp_precios_historial, situación «vigente») → { producto_id: precio }; si hay varios, el que empezó a regir al último. */
export function preciosDeSede(historial) {
  const m = {}
  for (const h of historial ?? []) if (!m[h.item_id] || h.vigente_desde > m[h.item_id].desde) m[h.item_id] = { desde: h.vigente_desde, precio: Number(h.precio) }
  return Object.fromEntries(Object.entries(m).map(([id, x]) => [id, x.precio]))
}

/** Texto y tono de la existencia. Sin dato no se inventa un cero. */
export function textoExistencia(piezas) {
  if (piezas == null) return { texto: 'Existencia sin dato', tono: 'nd' }
  const n = Number(piezas)
  if (!(n > 0)) return { texto: 'Sin existencia', tono: 'no' }
  return { texto: `${n.toLocaleString('es-MX')} ${n === 1 ? 'pza' : 'pzas'}`, tono: 'si' }
}
