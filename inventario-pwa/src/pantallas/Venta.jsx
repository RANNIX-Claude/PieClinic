// Venta: foto de la NOTA a mano + foto del TICKET del sistema + sus totales. Si no cuadran o falta una foto queda «por revisar». No descuenta existencia (eso lo hace Caja).
import { useState } from 'react'
import { rpc } from '../../../src/lib/api.js'
import { subirFotoMovil } from '../../../src/lib/plataforma/fotoInventarioMovil.js'
import { compararNotaTicket } from '../../../src/lib/plataforma/inventarioMovil.js'

const vacio = { folio: '', montoNota: '', montoTicket: '', comentario: '', nota: null, ticket: null }
const Foto = ({ titulo, archivo, onFile }) => (
  <label className="btn o" style={{ flex: 1, cursor: 'pointer', margin: 0 }}>{archivo ? `✓ ${titulo}` : `📸 ${titulo}`}
    <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f) }} /></label>)

export default function Venta() {
  const [f, setF] = useState(vacio)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState(null)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const estado = compararNotaTicket({ montoNota: f.montoNota, montoTicket: f.montoTicket, notaFoto: f.nota, ticketFoto: f.ticket })
  const enviar = async () => {
    if (!f.nota && !f.ticket) return setAviso({ tipo: 'rojo', texto: 'Manda al menos una foto.' })
    setOcupado(true); setAviso(null)
    try {
      const c = await rpc('invm_contexto'); if (c.error) throw new Error(c.error.message)
      const { org, sede } = c.data
      const nota = f.nota ? await subirFotoMovil(f.nota, { org, sede, carpeta: 'ventas' }) : null
      const ticket = f.ticket ? await subirFotoMovil(f.ticket, { org, sede, carpeta: 'ventas' }) : null
      const r = await rpc('invm_venta_reportar', { p_folio: f.folio, p_monto_nota: f.montoNota === '' ? null : Number(f.montoNota), p_monto_ticket: f.montoTicket === '' ? null : Number(f.montoTicket), p_nota_foto: nota, p_ticket_foto: ticket, p_comentario: f.comentario })
      if (r.error) throw new Error(r.error.message)
      setAviso({ tipo: 'ok', texto: r.data?.estado === 'por_revisar' ? 'Enviado. Quedó por revisar.' : 'Enviado.' }); setF(vacio)
    } catch (e) { setAviso({ tipo: 'rojo', texto: e.message || 'No se pudo enviar. Revisa tu conexión.' }) }
    setOcupado(false)
  }
  return (<>
    <h2>Reportar venta</h2>
    <p className="hint">Foto de la nota a mano y del ticket del sistema.</p>
    {aviso && <div className={`aviso ${aviso.tipo}`} role="status">{aviso.texto}</div>}
    <div className="card">
      <label>Folio del ticket</label><input value={f.folio} onChange={set('folio')} aria-label="Folio" />
      <div className="fila" style={{ marginTop: 6 }}>
        <div style={{ flex: 1 }}><label>Total nota $</label><input value={f.montoNota} onChange={set('montoNota')} inputMode="decimal" aria-label="Total de la nota" /></div>
        <div style={{ flex: 1 }}><label>Total ticket $</label><input value={f.montoTicket} onChange={set('montoTicket')} inputMode="decimal" aria-label="Total del ticket" /></div>
      </div>
      <div className="fila" style={{ marginTop: 12 }}>
        <Foto titulo="Nota" archivo={f.nota} onFile={x => setF({ ...f, nota: x })} />
        <Foto titulo="Ticket" archivo={f.ticket} onFile={x => setF({ ...f, ticket: x })} />
      </div>
      <label>Comentario (opcional)</label><input value={f.comentario} onChange={set('comentario')} aria-label="Comentario" />
      {(f.nota || f.ticket) && <div className={`aviso ${estado === 'cuadra' ? 'ok' : ''}`} style={{ marginTop: 10 }}>
        {estado === 'cuadra' ? 'Nota y ticket cuadran.' : estado === 'diferencia' ? 'Los totales no coinciden: se manda como «por revisar».' : 'Falta una foto o un total: se manda como «por revisar».'}</div>}
      <button className="btn bloque" style={{ marginTop: 12 }} disabled={ocupado} onClick={enviar}>{ocupado ? 'Enviando…' : 'Enviar'}</button>
    </div>
  </>)
}
