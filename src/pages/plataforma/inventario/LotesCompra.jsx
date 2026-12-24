// Lote y vencimiento de un renglón de compra: campos para capturar (uno o varios lotes) y ventana para corregirlos en una compra ya registrada.
import { useState } from 'react'
import { CalendarClock, Plus, Trash2 } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { fecha } from '../../../lib/formato'
import { faltaEnLotes, limpiarLotes, loteVacio } from '../../../lib/plataforma/lotesCompra'
import Modal from '../../../components/ui/Modal'
import { useAccion, qty } from './comun'

export function CampoLotes({ value, onChange, cantidad, producto }) {
  const ls = value?.length ? value : [loteVacio()]
  const poner = (i, c) => onChange(ls.map((l, n) => (n === i ? { ...l, ...c } : l)))
  const falta = faltaEnLotes(value, cantidad, producto)
  const varios = ls.length > 1
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {ls.map((l, i) => (
        <div key={i} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input aria-label={`Lote ${i + 1}`} placeholder={producto?.maneja_lote ? 'Lote *' : 'Lote'} value={l.numero_lote ?? ''} onChange={e => poner(i, { numero_lote: e.target.value })} style={{ width: 110 }} />
          <input aria-label={`Vencimiento ${i + 1}`} title="Fecha de vencimiento" type="date" value={l.caducidad ?? ''} onChange={e => poner(i, { caducidad: e.target.value })} style={{ width: 140 }} />
          {varios && <input aria-label={`Piezas del lote ${i + 1}`} placeholder="Pzas" inputMode="decimal" value={l.cantidad ?? ''} onChange={e => poner(i, { cantidad: e.target.value })} style={{ width: 60, textAlign: 'right' }} />}
          {varios && <button type="button" className="btn o sm" title="Quitar lote" onClick={() => onChange(ls.filter((_, n) => n !== i))}><Trash2 size={11} /></button>}
          {i === ls.length - 1 && <button type="button" className="btn o sm" title="Llegó en más de un lote" onClick={() => onChange([...ls, loteVacio()])}><Plus size={11} /></button>}
        </div>))}
      {falta && <div style={{ fontSize: 11, color: 'var(--red)' }}>{falta}</div>}
    </div>
  )
}

/** Celda de tabla: lotes con su vencimiento, o el botón para capturarlos. */
export function CeldaLotes({ lotes, onEditar }) {
  return (
    <div style={{ fontSize: 12.5 }}>
      {(lotes ?? []).map(l => <div key={l.id} style={{ whiteSpace: 'nowrap' }}><b>{l.numero_lote ?? 'Sin número'}</b>{l.caducidad ? ` · vence ${fecha(l.caducidad)}` : ''} · {qty(l.cantidad)} pza(s)</div>)}
      {onEditar && <button type="button" className="btn o sm" onClick={e => { e.stopPropagation(); onEditar() }}><CalendarClock size={12} /> {lotes?.length ? 'Corregir' : 'Poner lote y vencimiento'}</button>}
    </div>)
}

export function ModalLotes({ renglon, producto, lotes, onClose }) {
  const { correr, ocupado } = useAccion()
  const [ls, setLs] = useState(() => (lotes ?? []).map(l => ({ numero_lote: l.numero_lote ?? '', caducidad: l.caducidad ?? '', cantidad: String(Number(l.cantidad)) })))
  const falta = faltaEnLotes(ls, renglon.cantidad, producto)
  const guardar = async () => {
    const r = await correr(() => rpc('compra_renglon_lotes_fijar', { p_renglon: renglon.id, p_lotes: limpiarLotes(ls, renglon.cantidad) }), 'Lotes guardados')
    if (r !== false) onClose()
  }
  return (
    <Modal open onClose={onClose} title="Lote y fecha de vencimiento" cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado || !!falta} onClick={guardar}>Guardar</button></>}>
      <p style={{ marginTop: 0 }}><b>{producto?.nombre ?? renglon.descripcion}</b> · {qty(renglon.cantidad)} pieza(s) compradas</p>
      <CampoLotes value={ls} onChange={setLs} cantidad={renglon.cantidad} producto={producto} />
      <p style={{ fontSize: 12, color: 'var(--muted)' }}>No cambia las existencias. Si llegó en varios lotes, agrega uno por uno con sus piezas.</p>
    </Modal>)
}
