// Tarifario de pedidos especiales (migración 338): el precio sale de PARÁMETROS (familia · concepto · talla · variante), no de un catálogo de productos.
// Lógica pura que comparten la captura del pedido, la pantalla de tarifas y las pruebas. La autoridad real es la base (RPC pedido_crear valida talla y precio).
import { redondear } from '../comercial/dinero.js'

export const FAMILIAS = {
  zapato_ortopedico: 'Zapatos y tenis ortopédicos',
  zapato_diabetico: 'Zapatos para diabético',
  arreglo: 'Arreglos ortopédicos',
  plantilla: 'Plantillas',
  otro: 'Otros y casos especiales',
}
export const TIPO_DE_FAMILIA = { zapato_ortopedico: 'zapato', zapato_diabetico: 'zapato', plantilla: 'plantilla', arreglo: 'aditamento', otro: 'otro' }
export const tipoDeFamilia = f => TIPO_DE_FAMILIA[f] ?? 'otro'

export const VARIANTES = {
  sin_adaptaciones: 'Sin adaptaciones',
  con_adaptaciones: 'Con adaptaciones',
  horma_inversa: 'Horma inversa sin adaptaciones',
  horma_inversa_adaptaciones: 'Horma inversa con adaptaciones',
  estandar: 'Precio estándar',
  medidas_especiales: 'Medidas especiales',
}
export const etiquetaVariante = v => VARIANTES[v] ?? String(v ?? '').replace(/_/g, ' ')
export const UNIDADES = { pieza: 'pieza', centimetro: 'centímetro', gramo: 'gramo', par: 'par' }
/** Concepto abierto: descripción y monto los pone la sucursal / el propietario. */
export const CASO_ABIERTO = 'Caso especial (descripción y monto abiertos)'

const num = v => (v === null || v === undefined || v === '' ? null : Number(v))
const activas = tarifas => (tarifas ?? []).filter(t => t && t.activa !== false)

/** «22 – 25.5» */
export const rangoTalla = t => (num(t.talla_desde) == null ? '' : `${num(t.talla_desde)} – ${num(t.talla_hasta)}`)
/** ¿La talla cae en el rango de la tarifa? Una tarifa sin rango acepta cualquier talla. */
export const tallaEnRango = (t, talla) => num(t.talla_desde) == null || (num(talla) != null && num(talla) >= num(t.talla_desde) && num(talla) <= num(t.talla_hasta))

/** Familias con al menos una tarifa vigente, en el orden de la hoja de precios. */
export function familiasDisponibles(tarifas) {
  const hay = new Set(activas(tarifas).map(t => t.familia))
  return Object.keys(FAMILIAS).filter(f => hay.has(f))
}

/** Conceptos de una familia (sin repetir), en orden de captura. */
export function conceptosDe(tarifas, familia) {
  const vistos = new Set(), out = []
  for (const t of activas(tarifas).filter(x => x.familia === familia).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))) {
    if (!vistos.has(t.concepto)) { vistos.add(t.concepto); out.push(t.concepto) }
  }
  return out
}

/** ¿Este concepto se cotiza por talla? (hay tarifas con rango) */
export const pideTalla = (tarifas, familia, concepto) => activas(tarifas).some(t => t.familia === familia && t.concepto === concepto && num(t.talla_desde) != null)

/** Variantes que existen para ese concepto y talla (p. ej. «horma inversa» no existe de la talla 26 en adelante). */
export function variantesDe(tarifas, familia, concepto, talla) {
  const orden = Object.keys(VARIANTES)
  const vs = activas(tarifas).filter(t => t.familia === familia && t.concepto === concepto && t.variante && (num(t.talla_desde) == null || tallaEnRango(t, talla))).map(t => t.variante)
  return [...new Set(vs)].sort((a, b) => orden.indexOf(a) - orden.indexOf(b))
}

/** La tarifa exacta de la combinación elegida, o null si no existe (p. ej. horma inversa en talla 27). */
export function buscarTarifa(tarifas, { familia, concepto, variante = null, talla = null }) {
  return activas(tarifas).find(t => t.familia === familia && t.concepto === concepto && (t.variante ?? null) === (variante || null) && tallaEnRango(t, talla) && (num(t.talla_desde) == null || num(talla) != null)) ?? null
}

/** Precio por unidad de la tarifa; null = lo fija el propietario al aprobar. */
export const precioDeTarifa = t => (t && t.precio != null && t.precio !== '' ? redondear(Number(t.precio)) : null)
export const esCotizable = t => !t || precioDeTarifa(t) == null
export const importeTarifa = (t, cantidad) => (precioDeTarifa(t) == null ? null : redondear(precioDeTarifa(t) * (Number(cantidad) || 0)))

/** Texto de la partida: «Zapato o tenis ortopédico · talla 26 · Con adaptaciones». */
export function descripcionDe(t, { talla = null, cantidad = 1 } = {}) {
  if (!t) return ''
  const partes = [t.concepto]
  if (num(t.talla_desde) != null && talla != null && talla !== '') partes.push(`talla ${talla}`)
  if (t.variante) partes.push(etiquetaVariante(t.variante))
  if (t.unidad === 'centimetro') partes.push(`${Number(cantidad) || 0} cm`)
  return partes.join(' · ')
}

/** Orden de los renglones de la hoja de precios (talla ascendente, luego variante). */
export const ordenarTarifas = tarifas => [...(tarifas ?? [])].sort((a, b) =>
  Object.keys(FAMILIAS).indexOf(a.familia) - Object.keys(FAMILIAS).indexOf(b.familia) || (a.orden ?? 0) - (b.orden ?? 0)
  || (num(a.talla_desde) ?? 0) - (num(b.talla_desde) ?? 0) || Object.keys(VARIANTES).indexOf(a.variante) - Object.keys(VARIANTES).indexOf(b.variante))
