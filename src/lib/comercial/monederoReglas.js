// Reglas puras (sin red) de las devoluciones desde el ticket y del monedero (migraciones 360-361). El SERVIDOR hace cumplir todo (monto prorrateado, tope del
// supervisor, clave, reparto al monedero, kardex, caja); aquí solo se previsualiza el reparto y se explica qué falta. Mantener idéntico a `devolver_ticket` (361).
import { redondear, suma } from './dinero.js'

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

export const DESTINOS_DEVOLUCION = [
  ['monedero', 'Monedero del cliente', 'Se abona a su saldo a favor; lo usa en cualquier sucursal.'],
  ['efectivo', 'Efectivo', 'Sale de la caja de tu turno como devolución.'],
  ['tarjeta', 'Tarjeta', 'Queda pendiente de reembolso: Administración lo confirma.'],
]
export const etiquetaDestino = d => DESTINOS_DEVOLUCION.find(x => x[0] === d)?.[1] ?? d

export const TIPOS_MOVIMIENTO_MONEDERO = { abono_devolucion: 'Abono por devolución', cargo_pago: 'Pago en caja', reversa_pago: 'Reversa por cancelación' }

/** Monto de devolver `cantidad` de una línea: prorrateo; si es lo último que queda, lo que resta del importe (así nunca sobra ni falta un centavo). */
export function montoDevolucion(linea, cantidad) {
  const cant = num(cantidad), vendida = num(linea.cantidad), devuelta = num(linea.devuelta)
  if (cant <= 0 || vendida <= 0) return 0
  if (devuelta + cant >= vendida) return redondear(num(linea.importe) - num(linea.devuelto_monto))
  return redondear(num(linea.importe) * cant / vendida)
}

/** sel = { [linea_id]: { cantidad, reingresa } } → renglones elegidos con su monto, y el total. */
export function seleccionDevolucion(lineas, sel) {
  const items = []
  for (const l of lineas ?? []) {
    const s = sel?.[l.linea_id]
    const cantidad = num(s?.cantidad)
    if (!s || cantidad <= 0) continue
    items.push({ linea_id: l.linea_id, descripcion: l.descripcion, cantidad, reingresa: !!s.reingresa && l.es_producto, monto: montoDevolucion(l, cantidad) })
  }
  return { items, total: redondear(suma(items.map(i => i.monto))) }
}

/** Lo que se manda al servidor. */
export const payloadLineas = items => items.map(i => ({ linea_id: i.linea_id, cantidad: i.cantidad, reingresa: i.reingresa }))

/**
 * Reparto estimado (igual que el servidor): lo que se pagó con monedero regresa al monedero en proporción, sin pasar de lo que aún no se ha regresado;
 * el resto va al destino elegido. Si el destino elegido es el monedero, todo va al monedero.
 */
export function repartoDevolucion({ total, ventaTotal, pagadoMonedero = 0, devueltoMonedero = 0, destino }) {
  const t = redondear(num(total))
  let monedero = 0
  if (destino === 'monedero') monedero = t
  else if (num(pagadoMonedero) > 0 && num(ventaTotal) > 0) monedero = Math.min(t, Math.max(0, redondear(num(pagadoMonedero) - num(devueltoMonedero))), redondear(t * num(pagadoMonedero) / num(ventaTotal)))
  monedero = redondear(monedero)
  const reembolso = redondear(t - monedero)
  return { monedero, reembolso, destinoFinal: reembolso === 0 ? 'monedero' : destino }
}

/** ¿Hace falta la clave de un supervisor/dueño? (administrador solo; supervisor hasta su tope; los demás siempre) */
export function requiereClave({ rol, total, topeSupervisor = 0 }) {
  if (rol === 'administrador') return false
  if (rol === 'supervisor' && num(total) <= num(topeSupervisor) + 0.005) return false
  return true
}

/** Texto del primer problema antes de enviar, o null. */
export function validarDevolucion({ items, destino, motivo, sinCliente = false, repartoMonedero = 0, necesitaClave = false, autorizador = '', pin = '' }) {
  if (!items?.length) return 'Elige qué se devuelve (marca la línea y las piezas)'
  if (!String(motivo ?? '').trim()) return 'El motivo es obligatorio'
  if (!['monedero', 'efectivo', 'tarjeta'].includes(destino)) return 'Elige el destino de la devolución'
  if (sinCliente && (destino === 'monedero' || num(repartoMonedero) > 0)) return 'El ticket no tiene cliente: sin cliente no hay monedero. Elige efectivo o tarjeta'
  if (necesitaClave && (!autorizador || String(pin).length < 4)) return 'Falta la clave (PIN) de quien autoriza'
  return null
}

/** Pago con monedero en Caja: no puede pasar del saldo. */
export const montoMaximoMonedero = (saldo, totalPendiente) => Math.max(0, redondear(Math.min(num(saldo), num(totalPendiente))))
