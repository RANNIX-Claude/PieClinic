// Buscador de Caja (paso 2): qué productos salen, en qué orden y con qué precio y existencia. Lógica pura, sin React.
import { busquedaRapida, plano } from './criteriosProductos.js'

export const MAX_PRODUCTOS = 8

/**
 * Productos que coinciden con lo escrito: primero el código exacto, luego los que EMPIEZAN con lo escrito («silla» → «Silla cómodo…» antes que
 * «Recipiente para silla») y después el resto; dentro de cada grupo, primero los que tienen piezas en la sucursal y luego los que hay en otra.
 * existencia(p) → piezas en la sucursal, o null si no se sabe (no cambia el orden). Devuelve { filas, total } (total = sin recortar).
 */
export function buscarProductosCaja(productos, texto, existencia = () => null, max = MAX_PRODUCTOS, enOtras = () => []) {
  const t = plano(texto)
  if (t.length < 2) return { filas: [], total: 0 }
  const lugar = p => (Number(existencia(p) ?? 0) > 0 ? 0 : enOtras(p).length ? 1 : 2)
  const base = [...(productos ?? [])].sort((a, b) => lugar(a) - lugar(b))   // sort estable: conserva el orden alfabético recibido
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

/**
 * Piezas de cada producto en las DEMÁS sucursales, de más a menos: { producto_id: [{ sede, piezas }] }.
 * red = respuesta de inv_matriz_existencias() = { sedes: [{ id, nombre }], filas: [{ producto_id, sede_id, existencia }] }.
 */
export function existenciasEnOtras(red, sedeActivaId) {
  const nombre = Object.fromEntries((red?.sedes ?? []).map(s => [s.id, s.nombre.replace(/^pie clinic\s+/i, '')]))
  const m = {}
  for (const f of red?.filas ?? []) if (f.sede_id !== sedeActivaId && nombre[f.sede_id] && Number(f.existencia) > 0) (m[f.producto_id] ??= []).push({ sede: nombre[f.sede_id], piezas: Number(f.existencia) })
  for (const l of Object.values(m)) l.sort((a, b) => b.piezas - a.piezas || a.sede.localeCompare(b.sede, 'es'))
  return m
}

/** «2 en Pabellón del Valle · 1 en Chalco Centro · y en 1 más» (dos sucursales a la vista); '' si no hay en ninguna otra. */
export function textoOtras(otras, max = 2) {
  const l = otras ?? []
  return [...l.slice(0, max).map(o => `${o.piezas.toLocaleString('es-MX')} en ${o.sede}`), ...(l.length > max ? [`y en ${l.length - max} más`] : [])].join(' · ')
}

/** Texto y tono de la existencia. Sin dato no se inventa un cero. */
export function textoExistencia(piezas) {
  if (piezas == null) return { texto: 'Existencia sin dato', tono: 'nd' }
  const n = Number(piezas)
  if (!(n > 0)) return { texto: 'Sin existencia', tono: 'no' }
  return { texto: `${n.toLocaleString('es-MX')} ${n === 1 ? 'pza' : 'pzas'}`, tono: 'si' }
}
