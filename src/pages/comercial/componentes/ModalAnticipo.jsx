// Formulario de ANTICIPO sobre un ticket (zapatos, plantillas…): cuánto deja el cliente, cómo paga y para cuándo queda el saldo.
// Solo captura; quien lo abre decide qué hacer con los datos (`onConfirmar`): Caja guarda el ticket como cuenta abierta y luego llama a la RPC anticipo_dejar_en_ticket.
import { useState } from 'react'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import { moneda } from '../../../lib/formato'
import { redondear } from '../../../lib/comercial/dinero'

const METODOS = [{ value: 'efectivo', label: 'Efectivo' }, { value: 'tarjeta', label: 'Tarjeta' }, { value: 'transferencia', label: 'Transferencia' }, { value: 'clip', label: 'Clip (terminal)' }]
const Fila = ({ k, v, fuerte }) => <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, ...(fuerte ? { fontWeight: 700, borderTop: '1px solid var(--border)', marginTop: 6, paddingTop: 6 } : {}) }}><span>{k}</span><span>{v}</span></div>
const aISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const enDias = n => { const d = new Date(); d.setDate(d.getDate() + n); return aISO(d) }

/** Motivo por el que el anticipo no es válido, o null. `pendiente` = lo que falta por pagar ANTES de este anticipo. */
export function motivoAnticipoInvalido({ monto, pendiente, fecha, metodo, recibido }) {
  const m = Number(monto)
  if (!(m > 0)) return 'Captura el monto del anticipo'
  if (m >= Number(pendiente) - 0.004) return 'El anticipo cubre todo el ticket: cóbralo completo con «Cobrar»'
  if (!fecha || fecha < aISO(new Date())) return 'Elige la fecha del siguiente pago (hoy o después)'
  if (metodo === 'efectivo' && recibido !== '' && Number(recibido) < m) return 'El efectivo recibido no cubre el anticipo'
  return null
}

export default function ModalAnticipo({ titulo = 'Dejar anticipo', cliente, total, abonado = 0, fechaSaldo, ocupado, onConfirmar, onClose }) {
  const pendiente = redondear(Number(total) - Number(abonado))
  const [monto, setMonto] = useState(String(redondear(pendiente / 2)))
  const [metodo, setMetodo] = useState('efectivo')
  const [recibido, setRecibido] = useState('')
  const [ref, setRef] = useState('')
  const [fecha, setFecha] = useState(fechaSaldo ? String(fechaSaldo).slice(0, 10) : enDias(15))
  const error = motivoAnticipoInvalido({ monto, pendiente, fecha, metodo, recibido })
  const m = Number(monto) || 0
  const cambio = Number(recibido) - m
  return (
    <Modal open onClose={onClose} size="sm" title={titulo} cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button>
        <button className="btn" disabled={ocupado || !!error} onClick={() => onConfirmar({ monto: m, metodo, fecha_saldo: fecha, referencia: ref || null, efectivo_recibido: metodo === 'efectivo' && recibido !== '' ? Number(recibido) : null })}>Cobrar anticipo {moneda(m)}</button></>}>
      <div className="card" style={{ marginBottom: 10 }}>
        {cliente && <div style={{ fontSize: 13, marginBottom: 4 }}><b>{cliente}</b></div>}
        <Fila k="Total del ticket" v={moneda(total)} />
        {Number(abonado) > 0 && <Fila k="Ya abonado" v={moneda(abonado)} />}
        <Fila k="Queda por pagar después de este anticipo" v={moneda(Math.max(pendiente - m, 0))} fuerte />
      </div>
      <FormField label="Monto del anticipo" type="number" min="0" step="0.01" value={monto} onChange={e => setMonto(e.target.value)} required hint={error ?? undefined} />
      <FormField label="Método de pago" as="select" value={metodo} onChange={e => setMetodo(e.target.value)} options={METODOS} />
      {metodo === 'efectivo'
        ? <FormField label="Efectivo recibido" type="number" min="0" step="0.01" value={recibido} onChange={e => setRecibido(e.target.value)} hint={recibido !== '' ? (cambio >= 0 ? `Cambio ${moneda(cambio)}` : 'No cubre el anticipo') : 'Opcional: para calcular el cambio'} />
        : <FormField label="Referencia / autorización" value={ref} onChange={e => setRef(e.target.value)} />}
      <FormField label="Fecha del siguiente pago (saldo)" type="date" value={fecha} min={aISO(new Date())} onChange={e => setFecha(e.target.value)} required />
      <div className="text-muted" style={{ fontSize: 12 }}>El ticket queda como cuenta por cobrar ligada al cliente, con sus características. Al entregar, el anticipo se aplica solo y se cobra la diferencia. El efectivo entra al corte del turno.</div>
    </Modal>
  )
}
