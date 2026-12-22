// Traspasos · buscador de artículos: reglas puras (sin pantalla) para texto de búsqueda, teclado y partidas.
// La búsqueda en sí vive en el servidor (RPC traspaso_buscar_articulos, migración 485); aquí solo lo que se prueba sin base.

export const MIN_CARACTERES = 2
export const DEBOUNCE_MS = 300
export const MAX_VISIBLES = 20
export const MAX_PANEL = 50   // el panel del traspaso pide de 50 en 50 y se recorre completo (migración 499)

/** Minúsculas y sin acentos (igual que piefirme.norm_busqueda en el servidor). */
export const normalizarBusqueda = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ñ/g, 'n').trim()

/** ¿El texto ya alcanza para buscar? (≥ 2 caracteres sin contar espacios de los lados) */
export const puedeBuscar = t => String(t ?? '').trim().length >= MIN_CARACTERES

/** «1 artículo encontrado» / «N artículos encontrados» (+ aviso si hay más de los que se muestran). */
export function textoConteo(total, mostrados = total) {
  const n = Number(total) || 0
  if (n === 0) return ''
  const base = `${n.toLocaleString('es-MX')} ${n === 1 ? 'artículo encontrado' : 'artículos encontrados'}`
  return n > mostrados ? `${base} · mostrando los primeros ${mostrados}` : base
}

/** Texto de la lista sin escribir nada (modo explorar): cuántos hay con existencia y cómo filtrar. */
export function textoExplorar(total, mostrados = total) {
  const n = Number(total) || 0
  if (n === 0) return ''
  const base = `${n.toLocaleString('es-MX')} ${n === 1 ? 'artículo con existencia' : 'artículos con existencia'}`
  return n > mostrados ? `${base} · escribe para buscar` : base
}

/** Siguiente posición resaltada con flechas (da la vuelta). dir: 1 abajo, -1 arriba. Sin resultados = -1. */
export function moverResaltado(actual, total, dir) {
  if (!total) return -1
  if (actual < 0 || actual >= total) return dir > 0 ? 0 : total - 1
  return (actual + dir + total) % total
}

const llave = l => `${l.producto_id}|${l.lote_id || ''}`

/** Piezas de un producto ya capturadas en las partidas (todos sus lotes). */
export const enPartidas = (lineas, productoId) => lineas.filter(l => l.producto_id === productoId).reduce((s, l) => s + (Number(l.cantidad) || 0), 0)

/** Cuánto más se puede agregar de un producto sin pasarse de la existencia del origen. */
export const restante = (existencia, lineas, productoId) => Math.max(0, (Number(existencia) || 0) - enPartidas(lineas, productoId))

/**
 * Agrega un artículo a las partidas SIN duplicar: si ya está (mismo producto y mismo lote) suma la cantidad en su misma posición.
 * Nunca deja pasar de la existencia del origen: si no cabe todo lo pedido, devuelve { lineas, error } sin tocar nada.
 */
export function agregarPartida(lineas, nueva, existencia) {
  const cant = Number(nueva.cantidad) || 0
  if (!(cant > 0)) return { lineas, error: 'La cantidad debe ser mayor a cero' }
  const libre = restante(existencia, lineas, nueva.producto_id)
  if (cant > libre) {
    const ya = enPartidas(lineas, nueva.producto_id)
    return { lineas, error: libre === 0 ? `Ya tienes en la lista todas las piezas disponibles (${Number(existencia) || 0})` : `Solo quedan ${libre} por agregar (existencia ${Number(existencia) || 0}${ya ? `, ya tienes ${ya} en la lista` : ''})` }
  }
  const i = lineas.findIndex(l => llave(l) === llave(nueva))
  if (i < 0) return { lineas: [...lineas, { ...nueva, cantidad: cant }], error: null }
  return { lineas: lineas.map((l, j) => (j === i ? { ...l, cantidad: (Number(l.cantidad) || 0) + cant } : l)), error: null }
}

/** Tope de la cantidad que se puede escribir en la partida `i` (existencia menos lo que llevan las demás partidas del mismo producto). */
export function topePartida(lineas, i, existencia) {
  const l = lineas[i]
  const otras = lineas.reduce((s, x, j) => (j !== i && x.producto_id === l.producto_id ? s + (Number(x.cantidad) || 0) : s), 0)
  return Math.max(0, (Number(existencia) || 0) - otras)
}

/** Productos del catálogo que se parecen a lo escrito (código exacto primero, luego todas las palabras en el nombre o modelo): se ofrecen antes de crear uno nuevo. */
export function parecidosCatalogo(productos, { nombre = '', codigo = '' } = {}, max = 6) {
  const cod = normalizarBusqueda(codigo), palabras = normalizarBusqueda(nombre).split(/\s+/).filter(Boolean)
  const buscaNombre = palabras.join('').length >= 3
  const exactos = [], otros = []
  for (const p of productos) {
    if (!['activo', 'sin_existencia'].includes(p.estado)) continue
    const codigos = [p.sku, p.codigo_barras, p.clave_alterna].filter(Boolean).map(normalizarBusqueda)
    const texto = normalizarBusqueda(`${codigos.join(' ')} ${p.modelo ?? ''} ${p.nombre ?? ''}`)
    if (cod && codigos.includes(cod)) exactos.push(p)
    else if (buscaNombre && palabras.every(w => texto.includes(w))) otros.push(p)
  }
  return [...exactos, ...otros].slice(0, max)
}

/** Lo que falta para dar de alta desde un traspaso (null = completo). `existente` = solo se da existencia a un producto del catálogo. */
export function faltaAltaTraspaso(f, existente = false) {
  if (!existente) {
    if (!String(f.nombre ?? '').trim()) return 'Escribe el nombre'
    if (!String(f.categoria ?? '').trim()) return 'Elige la línea'
    if (!(Number(f.precio) > 0)) return 'Falta el precio de venta'
  }
  if (!Number.isInteger(Number(f.piezas)) || Number(f.piezas) < 1) return 'Indica cuántas piezas hay (entero, 1 o más)'
  if (String(f.motivo ?? '').trim().length < 5) return 'Escribe el motivo'
  return null
}
