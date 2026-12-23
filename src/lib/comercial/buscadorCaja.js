// Buscador de Caja (paso 2): qué productos salen, en qué orden y con qué precio y existencia. Lógica pura, sin React.
import { busquedaRapida, plano } from './criteriosProductos.js'

export const MAX_PRODUCTOS = 8

/** ¿Se ofrece de entrada en esta sucursal? Con piezas, sobre pedido (no lleva existencia) o sin dato de existencia (no se esconde nada por no saber). */
export const seOfreceAqui = (p, piezas) => piezas == null || Number(piezas) > 0 || p.tipo === 'por_encargo'

/**
 * Productos que coinciden con lo escrito: primero el código exacto, luego los que EMPIEZAN con lo escrito («silla» → «Silla cómodo…» antes que
 * «Recipiente para silla») y después el resto; dentro de cada grupo, primero los que tienen piezas en la sucursal y luego los que hay en otra.
 * existencia(p) → piezas en la sucursal, o null si no se sabe (no cambia el orden). Devuelve { filas, total, fuera } (total = sin recortar).
 * soloAqui: parte del inventario de la sucursal; lo que aquí no hay no sale en filas y solo se cuenta en fuera.
 */
export function buscarProductosCaja(productos, texto, existencia = () => null, max = MAX_PRODUCTOS, enOtras = () => [], soloAqui = false) {
  const t = plano(texto)
  if (t.length < 2) return { filas: [], total: 0, fuera: 0 }
  const lugar = p => (Number(existencia(p) ?? 0) > 0 ? 0 : enOtras(p).length ? 1 : 2)
  const base = [...(productos ?? [])].sort((a, b) => lugar(a) - lugar(b))   // sort estable: conserva el orden alfabético recibido
  const filas = busquedaRapida(base, t)
  const ya = new Set(filas.map(p => p.id))
  filas.push(...base.filter(p => !ya.has(p.id) && plano(p.folio).includes(t)))
  const aqui = soloAqui ? filas.filter(p => seOfreceAqui(p, existencia(p))) : filas
  return { filas: aqui.slice(0, max), total: aqui.length, fuera: filas.length - aqui.length }
}

/**
 * Por qué NO se pueden poner «pedidas» piezas de p en el ticket, o null si sí se puede. Sin existencia no se vende (regla de Roberto, 2026-12-23);
 * no aplica a lo que es sobre pedido ni cuando no se pudo leer la existencia (la caja no se detiene por no saber).
 */
export function motivoSinPiezas(p, piezas, pedidas = 1, otras = []) {
  if (piezas == null || p.tipo === 'por_encargo' || Number(pedidas) <= Math.max(0, Number(piezas))) return null
  const hay = Number(piezas) > 0 ? `solo hay ${textoExistencia(piezas).texto} en esta sucursal` : 'no hay existencia en esta sucursal'
  const donde = textoOtras(otras)
  return `«${p.nombre}»: ${hay}.${donde ? ` Hay ${donde}.` : ''}`
}

/** Piezas que el ticket pide de cada producto, sin contar las que ya traía una cuenta retomada (previa: ya se entregaron) → { producto_id: piezas }. */
export function piezasPedidas(lineas) {
  const m = {}
  for (const l of lineas ?? []) if (l.tipo === 'producto' && l.producto_id) m[l.producto_id] = (m[l.producto_id] ?? 0) + Math.max(0, (Number(l.cantidad) || 0) - (l.previa ?? 0))
  return m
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
