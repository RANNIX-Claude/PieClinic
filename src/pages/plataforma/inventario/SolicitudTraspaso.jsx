// Tarjeta «Solicitar traspaso»: las piezas elegidas en la consulta de inventario, qué sucursal las surte y para cuándo. La sucursal que surte la ve en
// Traspasos, imprime la cédula, empaca y envía. lineas = [{ producto_id, cantidad, v: { sku, nombre, color, talla, porSede: { sede_id: piezas } } }]
import { useState } from 'react'
import toast from 'react-hot-toast'
import { Send } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { hoyISO } from '../../../lib/formato'
import { qty } from './comun'

export default function SolicitudTraspaso({ lineas, sedes, sedesRed = [], sedeActivaId, onLimpiar, onListo }) {
  const [destino, setDestino] = useState(sedeActivaId ?? (sedes.length === 1 ? sedes[0].id : ''))
  const [origen, setOrigen] = useState('')
  const [fecha, setFecha] = useState('')
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  // origen sugerido: la sucursal (distinta al destino) con más piezas de lo pedido
  const candidatos = (sedesRed.length ? sedesRed : sedes).filter(s => s.id !== destino)
  const piezasEn = sid => lineas.reduce((a, l) => a + Math.min(l.v.porSede[sid] ?? 0, l.cantidad), 0)
  const sugerido = [...candidatos].sort((a, b) => piezasEn(b.id) - piezasEn(a.id))[0]?.id ?? ''
  const origenEf = origen || sugerido
  const faltantes = lineas.filter(l => (l.v.porSede[origenEf] ?? 0) < l.cantidad)
  const invalido = !destino || !origenEf || !fecha || fecha < hoyISO()

  const enviar = async () => {
    if (invalido) return toast.error('Elige quién surte y para cuándo lo necesitas')
    setOcupado(true)
    const r = await rpc('traspaso_solicitar', { p_origen: origenEf, p_destino: destino, p_fecha_requerida: fecha, p_lineas: lineas.map(l => ({ producto_id: l.producto_id, cantidad: l.cantidad })), p_nota: nota || null })
    setOcupado(false)
    if (r.error) return toast.error(r.error.message || 'No se pudo enviar la solicitud')
    onListo()
  }
  return (
    <div className="card" style={{ position: 'sticky', bottom: 8, border: '1px solid var(--accent)' }}>
      <h3 style={{ marginBottom: 8 }}>Solicitar traspaso · {lineas.length} producto{lineas.length === 1 ? '' : 's'}, {qty(lineas.reduce((a, l) => a + l.cantidad, 0))} pzas</h3>
      <div className="tabla-wrap" style={{ marginBottom: 8 }}><table><tbody>
        {lineas.map(l => <tr key={l.producto_id}><td>{l.v.sku}</td><td>{[l.v.color, l.v.talla].filter(Boolean).join(' · ') || l.v.nombre}</td><td style={{ textAlign: 'right' }}><b>{qty(l.cantidad)}</b></td>
          <td style={{ textAlign: 'right', color: (l.v.porSede[origenEf] ?? 0) < l.cantidad ? 'var(--red)' : 'var(--muted)', fontSize: 12 }}>{origenEf ? `hay ${qty(l.v.porSede[origenEf] ?? 0)} en el origen` : ''}</td></tr>)}
      </tbody></table></div>
      <div className="toolbar" style={{ gap: 10, flexWrap: 'wrap' }}>
        {!sedeActivaId && sedes.length !== 1 && <label style={{ fontSize: 13 }}>La necesita<br /><select value={destino} onChange={e => setDestino(e.target.value)}><option value="">Elige sucursal…</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>}
        <label style={{ fontSize: 13 }}>Que surta<br /><select value={origenEf} onChange={e => setOrigen(e.target.value)}>{candidatos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
        <label style={{ fontSize: 13 }}>Para cuándo lo necesito<br /><input type="date" min={hoyISO()} value={fecha} onChange={e => setFecha(e.target.value)} /></label>
        <label style={{ fontSize: 13, flex: 1, minWidth: 200 }}>Nota (opcional)<br /><input style={{ width: '100%' }} value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej. cliente espera en sucursal" /></label>
      </div>
      {faltantes.length > 0 && <div style={{ color: 'var(--gold)', fontSize: 13, marginTop: 6 }}>El origen elegido no tiene todo lo pedido ({faltantes.map(l => l.v.sku).join(', ')}). Puedes enviar la solicitud: la sucursal decide cuánto surte.</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button className="btn" disabled={ocupado || invalido} onClick={enviar}><Send size={14} /> {ocupado ? 'Enviando…' : 'Enviar solicitud'}</button>
        <button className="btn o" disabled={ocupado} onClick={onLimpiar}>Quitar selección</button>
      </div>
    </div>
  )
}
