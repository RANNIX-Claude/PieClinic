// KIT TRACE › Buscar por folio: estado actual de un kit y todo su historial de lecturas (quién, cuándo, dónde, aceptada o rechazada).
// También sirve para ver los kits de un lote (?lote=EXT-27-L014) o los que están en un estado.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Search } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { leer, rpc } from '../../../lib/api'
import { fechaHora } from '../../../lib/formato'
import { ESTADOS_KIT, recorridoKit, etiquetaEstadoKit } from '../../../lib/plataforma/kitTrace'
import { EstadoKit, useCargar, msgError } from './comun'

const ACCION = { armado: 'Armado', envio: 'Envío', retiro_envio: 'Retiro de la remisión', recepcion: 'Recepción', uso: 'Uso en cubículo', caja: 'En caja', retiro_caja: 'Retiro de caja', cobro: 'Cobro', cobro_cancelado: 'Cobro cancelado', arqueo: 'Arqueo', etiquetas: 'Etiquetas' }

export default function KitBuscar() {
  const [sp, setSp] = useSearchParams()
  const [texto, setTexto] = useState(sp.get('lote') ?? sp.get('folio') ?? '')
  const [estado, setEstado] = useState('')
  const [elegido, setElegido] = useState(null)
  const filtro = texto.trim().toUpperCase()
  const lista = useCargar(() => leer('prp_kits', { sedeCol: false, buscar: filtro ? { columnas: ['folio'], texto: filtro } : undefined, filtros: { estado }, orden: [{ columna: 'folio', asc: true }], limite: 100 }), [filtro, estado])
  useEffect(() => { setSp(filtro ? { folio: filtro } : {}, { replace: true }) }, [filtro]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pagina">
      <PageHeader titulo="Kit Trace · Buscar por folio" subtitulo="Dónde está un kit y todo lo que se ha leído de él." />
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 10 }}>
        <label style={{ fontSize: 12 }}>Folio o lote<br /><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Search size={14} aria-hidden /><input value={texto} onChange={e => setTexto(e.target.value)} placeholder="EXT-27-L014-0037" style={{ width: 260, fontFamily: 'monospace' }} aria-label="Folio del kit" /></span></label>
        <label style={{ fontSize: 12 }}>Estado<br /><select value={estado} onChange={e => setEstado(e.target.value)} aria-label="Estado del kit"><option value="">Todos</option>{ESTADOS_KIT.map(e => <option key={e} value={e}>{etiquetaEstadoKit(e)}</option>)}</select></label>
      </div>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="card" style={{ overflowX: 'auto' }}>
          {lista.cargando ? <LoadingSpinner /> : lista.error ? <div style={{ color: 'var(--red)' }}>{msgError(lista.error)}</div> : !lista.data?.length ? <div style={{ color: 'var(--muted)' }}>No hay kits con ese folio.</div>
            : <table className="tabla" style={{ width: '100%' }}><thead><tr><th>Folio</th><th>Estado</th><th>Dónde</th></tr></thead>
              <tbody>{lista.data.map(k => <tr key={k.id} onClick={() => setElegido(k)} style={{ cursor: 'pointer', background: elegido?.id === k.id ? 'var(--bg-sel, #eef6ff)' : undefined }} data-testid="kit-fila">
                <td style={{ fontFamily: 'monospace' }}>{k.folio}</td><td><EstadoKit estado={k.estado} />{k.no_localizado_desde && <span className="bd r" style={{ marginLeft: 4 }}>sin localizar</span>}</td><td>{k.sucursal}</td></tr>)}</tbody></table>}
        </div>
        {elegido ? <Ficha k={elegido} /> : <div className="card" style={{ color: 'var(--muted)' }}>Elige un kit para ver su historial.</div>}
      </div>
    </div>
  )
}

function Ficha({ k }) {
  const h = useCargar(async () => { const r = await rpc('kit_historial', { p_kit: k.id }); if (r.error) toast.error(msgError(r.error)); return r }, [k.id])
  return (
    <div className="card" data-testid="kit-ficha">
      <h3 style={{ margin: '0 0 4px', fontFamily: 'monospace' }}>{k.folio}</h3>
      <div style={{ fontSize: 13, marginBottom: 8 }}>{k.tipo} · {k.servicio} · lote {k.lote}{k.remision ? ` · remisión ${k.remision}` : ''}</div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 10, flexWrap: 'wrap' }}>
        {recorridoKit(k.estado).map(p => <span key={p.estado} className="bd" style={{ background: p.hecho ? `color-mix(in srgb, ${p.color} 16%, transparent)` : 'transparent', color: p.hecho ? p.color : 'var(--muted)', border: p.actual ? `2px solid ${p.color}` : '1px solid var(--border)', fontWeight: p.actual ? 700 : 400 }}>{p.label}</span>)}
      </div>
      <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
        {k.paciente ? `Paciente: ${k.paciente}. ` : ''}{k.usado_en ? `Usado ${fechaHora(k.usado_en)}${k.usado_por_nombre ? ` por ${k.usado_por_nombre}` : ''}. ` : ''}{k.ticket ? `Ticket ${k.ticket}${k.cobrado_en ? ` cobrado ${fechaHora(k.cobrado_en)}` : ''}.` : ''}
      </div>
      {h.cargando ? <LoadingSpinner /> : h.error ? <div style={{ color: 'var(--red)' }}>{msgError(h.error)}</div> : (
        <table className="tabla" style={{ width: '100%' }}><thead><tr><th>Cuándo</th><th>Qué</th><th>Quién</th><th>Dónde</th></tr></thead>
          <tbody>{(h.data?.lecturas ?? []).map((l, i) => <tr key={i} style={l.resultado === 'rechazada' ? { color: 'var(--red)' } : undefined}>
            <td style={{ whiteSpace: 'nowrap' }}>{fechaHora(l.en)}</td>
            <td>{ACCION[l.accion] ?? l.accion}{l.resultado === 'rechazada' ? ` · RECHAZADA${l.motivo ? `: ${l.motivo}` : ''}` : l.despues && l.despues !== l.antes ? ` → ${etiquetaEstadoKit(l.despues)}` : ''}</td>
            <td>{l.usuario ?? '—'}</td><td>{l.sede ?? '—'}</td></tr>)}</tbody></table>)}
    </div>
  )
}
