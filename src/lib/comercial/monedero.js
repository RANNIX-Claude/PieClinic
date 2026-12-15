// Devoluciones desde el ticket y monedero del cliente (migraciones 360-361): acceso a datos por RPC. Las reglas puras viven en monederoReglas.js.
import { rpc } from '../api'

export * from './monederoReglas'

// ── RPC ───────────────────────────────────────────────────────────────────────────
export const lineasDevolucion = ventaId => rpc('devolucion_lineas', { p_venta: ventaId })
export const devolverTicket = ({ ventaId, lineas, destino, motivo, autorizadorId = null, pin = null }) =>
  rpc('devolver_ticket', { p_venta: ventaId, p_lineas: lineas, p_destino: destino, p_motivo: motivo, p_autorizador: autorizadorId, p_pin: pin })
// Ticket cobrado como «cliente general»: se le liga un cliente registrado para poder abonarle al monedero (452). Solo si el ticket no tiene cliente.
export const ligarClienteTicket = (ventaId, pacienteId, motivo) => rpc('venta_cliente_asignar', { p_venta: ventaId, p_paciente: pacienteId, p_motivo: motivo })
export const marcarReembolsada = (devolucionId, referencia = null) => rpc('devolucion_marcar_reembolsada', { p_devolucion: devolucionId, p_referencia: referencia })
export const saldoMonedero = pacienteId => rpc('monedero_saldo', { p_paciente: pacienteId })

