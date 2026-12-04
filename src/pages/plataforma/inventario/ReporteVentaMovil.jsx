// Reporte de venta desde el móvil: foto de la NOTA a mano + foto del TICKET del sistema + sus montos. Si no cuadran (o falta una foto) queda «por revisar».
// No descuenta existencia: eso lo hace Caja con el ticket; esto es el respaldo para conciliar la nota manual contra el sistema.
import { useState } from 'react'
import toast from 'react-hot-toast'
import { ImagePlus, CheckCircle2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { rpc } from '../../../lib/api'
import { subirFotoMovil } from '../../../lib/plataforma/fotoInventarioMovil'
import { compararNotaTicket } from '../../../lib/plataforma/inventarioMovil'
import PageHeader from '../../../components/ui/PageHeader'
import { msgError } from './comun'

const GRANDE = { minHeight: 52, fontSize: 17 }
const vacio = { folio: '', montoNota: '', montoTicket: '', comentario: '', nota: null, ticket: null }

function Foto({ titulo, archivo, onFile }) {
  return (
    <label className="btn ghost" style={{ ...GRANDE, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer', flex: 1 }}>
      {archivo ? <CheckCircle2 size={20} color="var(--green)" /> : <ImagePlus size={20} />} {archivo ? `${titulo} ✓` : titulo}
      <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f) }} />
    </label>
  )
}

export default function ReporteVentaMovil() {
  const [f, setF] = useState(vacio)
  const [ocupado, setOcupado] = useState(false)
  const [ultimo, setUltimo] = useState(null)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const estado = compararNotaTicket({ montoNota: f.montoNota, montoTicket: f.montoTicket, notaFoto: f.nota, ticketFoto: f.ticket })

  const enviar = async () => {
    if (!f.nota && !f.ticket) return toast.error('Manda al menos una foto.')
    setOcupado(true)
    try {
      const c = await rpc('invm_contexto'); if (c.error) throw new Error(msgError(c.error))
      const { org, sede } = c.data
      const nota = f.nota ? await subirFotoMovil(f.nota, { org, sede, carpeta: 'ventas' }) : null
      const ticket = f.ticket ? await subirFotoMovil(f.ticket, { org, sede, carpeta: 'ventas' }) : null
      const r = await rpc('invm_venta_reportar', { p_folio: f.folio, p_monto_nota: f.montoNota === '' ? null : Number(f.montoNota), p_monto_ticket: f.montoTicket === '' ? null : Number(f.montoTicket), p_nota_foto: nota, p_ticket_foto: ticket, p_comentario: f.comentario })
      if (r.error) throw new Error(msgError(r.error))
      setUltimo(r.data?.estado); setF(vacio); toast.success(r.data?.estado === 'por_revisar' ? 'Enviado · quedó por revisar' : 'Enviado')
    } catch (e) { toast.error(e.message || 'No se pudo enviar. Revisa tu conexión.') }
    setOcupado(false)
  }

  return (
    <div className="pagina">
      <PageHeader titulo="Reportar venta" subtitulo="Foto de la nota a mano y del ticket del sistema" acciones={<Link className="btn ghost" to="/inventario-movil">Volver a contar</Link>} />
      <div className="card" style={{ display: 'grid', gap: 12 }}>
        <input value={f.folio} onChange={set('folio')} placeholder="Folio del ticket" aria-label="Folio" style={{ ...GRANDE, padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 8 }} />
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={f.montoNota} onChange={set('montoNota')} inputMode="decimal" placeholder="Total nota $" aria-label="Total de la nota" style={{ ...GRANDE, flex: 1, minWidth: 0, padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 8 }} />
          <input value={f.montoTicket} onChange={set('montoTicket')} inputMode="decimal" placeholder="Total ticket $" aria-label="Total del ticket" style={{ ...GRANDE, flex: 1, minWidth: 0, padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 8 }} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Foto titulo="Foto de la nota" archivo={f.nota} onFile={x => setF({ ...f, nota: x })} />
          <Foto titulo="Foto del ticket" archivo={f.ticket} onFile={x => setF({ ...f, ticket: x })} />
        </div>
        <input value={f.comentario} onChange={set('comentario')} placeholder="Comentario (opcional)" aria-label="Comentario" style={{ ...GRANDE, padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 8 }} />
        {(f.nota || f.ticket) && <div style={{ fontSize: 12.5, color: estado === 'cuadra' ? 'var(--green)' : 'var(--bd-a-fg)' }}>
          {estado === 'cuadra' ? 'Nota y ticket cuadran.' : estado === 'diferencia' ? 'Los totales no coinciden: se manda como «por revisar».' : 'Falta una foto o un total: se manda como «por revisar».'}</div>}
        <button className="btn" disabled={ocupado} onClick={enviar} style={{ ...GRANDE, fontWeight: 800 }}>{ocupado ? 'Enviando…' : 'Enviar'}</button>
        {ultimo && <div role="status" style={{ fontSize: 13, color: 'var(--green)' }}>Último envío: {ultimo === 'por_revisar' ? 'por revisar' : 'reportado'}.</div>}
      </div>
    </div>
  )
}
