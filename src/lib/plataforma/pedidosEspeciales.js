// Pedidos especiales (zapatos, plantillas y aditamentos a nombre de un cliente): reglas puras que comparte la pantalla y las pruebas.
// La autoridad real es la base (migraciones 320-322: triggers de transición, RPC con comprobación de rol y RLS); esto solo decide qué
// se muestra y evita pedirle al usuario acciones que la base va a rechazar. Debe coincidir con piefirme_app.pedido_bi().
import { redondear } from '../comercial/dinero.js'

export const ESTADOS = {
  solicitado: 'Por aprobar', aprobado: 'Aprobado · por abonar', autorizado: 'Abono cubierto · listo para pedir', enviado_proveedor: 'Enviado al proveedor', aceptado: 'Aceptado por el proveedor',
  en_transito: 'En tránsito', recibido: 'Recibido en la sucursal', entregado: 'Entregado', en_espera: 'En espera', cancelado: 'Cancelado',
}
/** Etapas del camino feliz, en orden (columnas del tablero). */
export const ETAPAS = ['solicitado', 'aprobado', 'autorizado', 'enviado_proveedor', 'aceptado', 'en_transito', 'recibido', 'entregado']
export const ETAPAS_TABLERO = [...ETAPAS.slice(0, 7), 'en_espera']
export const FINALES = ['entregado', 'cancelado']
export const TIPOS_ITEM = { zapato: 'Zapato', plantilla: 'Plantilla', aditamento: 'Aditamento', otro: 'Otro' }
export const PCT_ANTICIPO_DEFECTO = 50
export const CANALES = { whatsapp_simulado: 'WhatsApp (simulado)', copiado_manual: 'Copiado al grupo' }
export const AVISO_MENSAJERIA = 'Simulado: se copia al grupo de WhatsApp del proveedor.'

export const TRANSICIONES = {
  solicitado: ['aprobado', 'en_espera', 'cancelado'],
  aprobado: ['autorizado', 'en_espera', 'cancelado'],
  autorizado: ['enviado_proveedor', 'en_espera', 'cancelado'],
  enviado_proveedor: ['aceptado', 'en_espera', 'cancelado'],
  aceptado: ['en_transito', 'recibido', 'en_espera', 'cancelado'],
  en_transito: ['recibido', 'en_espera', 'cancelado'],
  recibido: ['entregado'],
  en_espera: ['solicitado', 'cancelado'],
  entregado: [], cancelado: [],
}
export const puedeTransitar = (de, a) => (TRANSICIONES[de] ?? []).includes(a)

/** Anticipo y saldo de un importe: $2,000 al 50 % → $1,000 y $1,000. Nunca más que el total. */
export function desglosarAnticipo(total, pct = PCT_ANTICIPO_DEFECTO) {
  const t = redondear(Number(total) || 0)
  const p = Math.min(100, Math.max(0, Number(pct)))
  const anticipo = Math.min(t, redondear(t * p / 100))
  return { total: t, pct: p, anticipo, saldo: redondear(t - anticipo) }
}
export const importeLinea = l => redondear((Number(l.cantidad) || 0) * (Number(l.precio_unitario) || 0))

/** Una nota con varias partidas se separa en UN pedido por proveedor. Devuelve [{ proveedor_id, lineas, total }] y el total de la nota (sin anticipo: el pago llega después de la aprobación). */
export function agruparPorProveedor(lineas) {
  const grupos = new Map()
  for (const l of lineas) { if (!grupos.has(l.proveedor_id)) grupos.set(l.proveedor_id, []); grupos.get(l.proveedor_id).push(l) }
  const pedidos = [...grupos].map(([proveedor_id, ls]) => ({ proveedor_id, lineas: ls, total: redondear(ls.reduce((s, l) => s + importeLinea(l), 0)) }))
  return { pedidos, total: redondear(pedidos.reduce((s, p) => s + p.total, 0)) }
}

/** Anticipo mínimo que libera el pedido al proveedor: el total si el producto «liquida al 100 %»; el indicado por el propietario; o el % del proveedor/parámetro. */
export function anticipoMinimo({ total, pct = PCT_ANTICIPO_DEFECTO, liquida100 = false, fijado = null }) {
  const t = redondear(Number(total) || 0)
  if (liquida100) return t
  if (fijado != null && fijado !== '') return Math.min(t, Math.max(0, redondear(Number(fijado) || 0)))
  return desglosarAnticipo(t, pct).anticipo
}

/** Situación de un pedido tras un abono: lo abonado, lo que falta y si ya cubre el mínimo para pedirlo al proveedor. */
export function situacionAbonos({ total, abonado = 0, minimo = 0 }) {
  const t = redondear(Number(total) || 0), a = redondear(Number(abonado) || 0), m = redondear(Number(minimo) || 0)
  return { total: t, abonado: a, pendiente: redondear(Math.max(t - a, 0)), minimo: m, faltaParaLiberar: redondear(Math.max(m - a, 0)), liberado: a >= m - 0.004, liquidado: a >= t - 0.004 }
}
/** ¿Se puede registrar este abono? Devuelve el motivo del rechazo o null. */
export function motivoAbonoInvalido({ monto, pendiente }) {
  const m = Number(monto)
  if (!(m > 0)) return 'Captura el monto del abono'
  if (m > Number(pendiente) + 0.004) return `El abono supera lo que falta por pagar (${pendiente})`
  return null
}

/** Acciones que puede ver el usuario en un pedido según su estado y rol (la base vuelve a comprobar todo). */
export function accionesDisponibles({ estado, rol, esSolicitante = false, saldo = 1 }) {
  const admin = rol === 'administrador', caja = admin || ['recepcion', 'operario', 'encargado'].includes(rol)
  const abonar = caja && Number(saldo) > 0
  const a = []
  switch (estado) {
    case 'solicitado':
      if (admin) a.push('aprobar', 'rechazar')
      if (admin || esSolicitante) a.push('cancelar')
      break
    case 'aprobado': if (abonar) a.push('abonar'); if (admin) a.push('rechazar', 'cancelar'); break
    case 'autorizado': if (caja) a.push('enviar'); if (abonar) a.push('abonar'); if (admin) a.push('cancelar'); break
    case 'enviado_proveedor': if (caja) a.push('registrar_aceptacion', 'proveedor_rechaza'); if (abonar) a.push('abonar'); if (admin) a.push('cancelar'); break
    case 'aceptado': if (caja) a.push('registrar_transito', 'recibir'); if (abonar) a.push('abonar'); if (admin) a.push('cancelar'); break
    case 'en_transito': if (caja) a.push('recibir'); if (abonar) a.push('abonar'); if (admin) a.push('cancelar'); break
    case 'recibido': if (caja) a.push('entregar'); if (abonar) a.push('abonar'); break
    case 'en_espera': if (caja) a.push('reanudar'); if (admin) a.push('cancelar'); break
    default: break
  }
  return a
}

/** Semáforo de retraso (mismo criterio que la vista prp_pedidos_especiales). */
export function semaforo({ estado, fecha_prometida, fecha_acordada, plazo_saldo }, hoy) {
  if (['entregado', 'cancelado', 'en_espera'].includes(estado)) return null
  const limite = estado === 'recibido' ? plazo_saldo : (fecha_acordada ?? fecha_prometida)
  if (!limite) return 'verde'
  const dias = Math.round((new Date(limite + 'T00:00:00Z') - new Date(hoy + 'T00:00:00Z')) / 86400000)
  return dias < 0 ? 'rojo' : dias <= 2 ? 'ambar' : 'verde'
}
export const SEMAFORO = { rojo: { texto: 'Atrasado', variante: 'r' }, ambar: { texto: 'Por vencer', variante: 'a' }, verde: { texto: 'A tiempo', variante: 'v' } }

/** Iniciales para hablar de un cliente con el proveedor sin dar datos personales: «María González Ramírez» → «M.G.R.». */
export const inicialesCliente = (...partes) => partes.filter(p => p && String(p).trim()).map(p => String(p).trim()[0].toLocaleUpperCase('es') + '.').join('')

/** Los costos nunca llegan a recepción ni podología: la base ya los manda en null; esto lo asegura también en la pantalla. */
export const puedeVerCostos = rol => rol === 'administrador' || rol === 'supervisor'
export function sinCostos(fila, rol) {
  if (puedeVerCostos(rol)) return fila
  const { costo_estimado, costo_unitario, costo_total, partidas_sin_costo, ...resto } = fila
  return resto
}

/** Texto de la petición al proveedor (vista previa; el texto que se registra lo arma la base con piefirme_app.pedido_mensaje_texto). */
export function mensajeProveedor({ folio, notaFolio, iniciales, sede, fechaRequerida, lineas }) {
  const f = d => { const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}/${m}/${y}` }
  const partidas = lineas.map((l, i) => {
    const car = (l.caracteristicas ?? []).map(c => c.frase).filter(Boolean).join('; ')
    return `${i + 1}. ${Number(l.cantidad)} × ${l.descripcion} [${l.tipo_item}]${car ? `\n   Características: ${car}` : ''}`
  }).join('\n')
  return `Pedido especial ${folio}\nNota del cliente: ${notaFolio} (cliente ${iniciales || 's/i'})\nEntrega en sucursal: ${sede}\nFecha requerida: ${f(fechaRequerida)}\n\nPartidas:\n${partidas}\n\nFavor de confirmar si lo aceptan, la fecha de entrega y la guía o referencia del envío.`
}
