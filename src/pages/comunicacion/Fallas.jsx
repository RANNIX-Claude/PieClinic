// Mensajería › Pantallas con falla: las reporta cualquier usuario, las ven todos y todos comentan. Administración o quien reportó cambia el estado.
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, MessageSquare, MonitorX, Send, Users } from 'lucide-react'
import toast from 'react-hot-toast'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import { useConfirmacion } from '../../components/ui/ConfirmDialog'
import { useApp } from '../../context/AppContext'
import { useMenu } from '../../components/layout/Sidebar'
import { fechaHora } from '../../lib/formato'
import { abrirReporteFalla, pedir, useMensajeria, useRefrescar } from '../../lib/comunicacion/datos'
import { ESTADOS_FALLA, mensajeError, pantallaDeRuta } from '../../lib/comunicacion/reglas'
import { Archivos, Avatar, BotonAdjuntar, EnCaptura, Encabezado, ErrorCarga, Texto, useAdjuntos } from '../../components/comunicacion/Piezas'

const Estado = ({ e }) => <span className={`bd ${ESTADOS_FALLA[e].clase}`}>{ESTADOS_FALLA[e].texto}</span>

export default function Fallas() {
  const { soloLectura } = useApp(); const [params, setParams] = useSearchParams(); const abierta = params.get('f'); const estado = params.get('e') === 'resuelta' ? 'resuelta' : 'pendientes'
  const refrescar = useRefrescar()
  const lista = useMensajeria(['fallas', estado], 'falla_lista', { p_estado: estado }, { refetchInterval: 15000 })
  const ir = (e, f) => setParams({ ...(e !== 'pendientes' && { e }), ...(f && { f }) })
  const firma = lista.data?.map(f => f.id).join()
  useEffect(() => { if (firma != null && estado === 'pendientes') pedir('falla_vista').then(() => refrescar('pendientes'), () => {}) }, [firma, estado])   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pagina">
      <Encabezado seccion="fallas" acciones={!soloLectura && <button type="button" className="btn msj-btn" onClick={() => abrirReporteFalla({ sinRuta: true })}><MonitorX size={14} /> Reportar pantalla</button>} />
      <div className={`msj${abierta ? ' con-hilo' : ''}`}>
        <div className="msj-lista">
          <div className="msj-carpetas">{[['pendientes', 'Sin resolver'], ['resuelta', 'Resueltas']].map(([k, n]) => <button type="button" key={k} className={k === estado ? 'on' : ''} onClick={() => ir(k)}>{n}</button>)}</div>
          <div className="desliza">
            {lista.isLoading ? <LoadingSpinner /> : lista.error ? <ErrorCarga error={lista.error} reintentar={lista.refetch} /> : lista.data.length ? lista.data.map(f => (
              <button type="button" key={f.id} className={`msj-fila${f.id === abierta ? ' on' : ''}${f.nueva ? ' nuevo' : ''}`} onClick={() => ir(estado, f.id)}>
                <div>
                  <div className="l1"><b>{f.pantalla}</b><Estado e={f.estado} /></div>
                  <div className="l2"><span>{f.descripcion}</span></div>
                  <div className="l1" style={{ marginTop: 3 }}><small style={{ flex: 1 }}>{f.autor}{f.sucursal ? ` · ${f.sucursal}` : ''} · {fechaHora(f.en)}</small><Users size={12} aria-label="Personas afectadas" /><small>{f.afectados}</small><MessageSquare size={12} aria-label="Comentarios" /><small>{f.comentarios}</small></div>
                </div>
              </button>
            )) : <div className="msj-vacio"><p>{estado === 'resuelta' ? 'Aún no hay fallas resueltas.' : 'Ninguna pantalla reportada con falla.'}</p></div>}
          </div>
        </div>
        <div className="msj-hilo">{abierta ? <Falla key={abierta} id={abierta} volver={() => ir(estado)} /> : <div className="msj-vacio" style={{ margin: 'auto' }}><MonitorX size={36} style={{ opacity: .35 }} /><p>Elige una falla para ver su captura y los comentarios.</p></div>}</div>
      </div>
    </div>
  )
}

function Falla({ id, volver }) {
  const { perfil, soloLectura } = useApp(); const refrescar = useRefrescar(); const { confirmar, dialogo } = useConfirmacion()
  const c = useMensajeria(['falla', id], 'falla_abrir', { p_id: id }, { refetchInterval: 8000 }); const f = c.data
  const menu = useMenu().flatMap(g => g.items)
  const [texto, setTexto] = useState(''); const [ocupado, setOcupado] = useState(false); const adj = useAdjuntos(`falla/${perfil.id}`)
  const hacer = async (fn, args, bien) => { setOcupado(true); try { await pedir(fn, args); bien?.(); await c.refetch(); refrescar('fallas', 'pendientes') } catch (e) { toast.error(mensajeError(e)) } finally { setOcupado(false) } }
  if (c.isLoading) return <LoadingSpinner />
  if (c.error && !f) return <ErrorCarga error={c.error} reintentar={c.refetch} />
  const cambiar = async estado => {
    const nota = estado === 'resuelta' ? await confirmar({ titulo: 'Marcar como resuelta', mensaje: 'Todos verán cómo quedó.', textoConfirmar: 'Marcar resuelta', pedirMotivo: true }) : null
    if (estado === 'resuelta' && !nota) return
    hacer('falla_estado', { p_falla: id, p_estado: estado, p_nota: nota })
  }
  return <>
    <div className="msj-cab">
      <button type="button" className="msj-ico msj-volver" onClick={volver} aria-label="Volver a la lista"><ArrowLeft size={19} /></button>
      <div><b>{f.pantalla}</b><small>Falla {f.folio} · {f.autor}{f.sucursal ? ` · ${f.sucursal}` : ''} · {fechaHora(f.en)}</small></div><Estado e={f.estado} />
    </div>
    <div className="desliza msj-carta" style={{ border: 0 }}>
      <div className="msj-falla"><Texto>{f.descripcion}</Texto></div>
      <Archivos lista={f.adjuntos} />
      {f.solucion && <div className="msj-falla"><b>Cómo quedó:</b> {f.solucion}</div>}
      <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0' }}>Les pasa a {f.afectados.length}: {f.afectados.slice(0, 8).join(', ')}{f.afectados.length > 8 ? '…' : ''}</p>
      <div className="msj-acciones">
        {f.estado !== 'resuelta' && !soloLectura && <button type="button" className="btn o" disabled={ocupado} onClick={() => hacer('falla_me_afecta', { p_falla: id, p_si: !f.me_afecta })}>{f.me_afecta ? 'Ya no me pasa' : 'A mí también me pasa'}</button>}
        {f.puede_cambiar && f.estado === 'abierta' && <button type="button" className="btn o" disabled={ocupado} onClick={() => cambiar('en_revision')}>Poner en revisión</button>}
        {f.puede_cambiar && f.estado !== 'resuelta' && <button type="button" className="btn" disabled={ocupado} onClick={() => cambiar('resuelta')}>Marcar resuelta</button>}
        {f.puede_cambiar && f.estado === 'resuelta' && <button type="button" className="btn o" disabled={ocupado} onClick={() => cambiar('abierta')}>Volver a abrir</button>}
        {pantallaDeRuta(f.ruta, menu) && <Link className="btn ghost" to={f.ruta}>Ir a la pantalla</Link>}
      </div>
      {(f.dispositivo || f.version || f.detalle) && <details className="msj-acuse" style={{ marginTop: 12 }}><summary>Datos técnicos</summary><p style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{[f.version && `Versión ${f.version}`, f.dispositivo, f.ruta, f.detalle].filter(Boolean).join('\n')}</p></details>}
      <h3 style={{ fontSize: 13.5, margin: '18px 0 8px' }}>Comentarios</h3>
      {!f.comentarios.length && <p style={{ color: 'var(--muted)', fontSize: 13 }}>Nadie ha comentado todavía.</p>}
      {f.comentarios.map(x => (
        <div key={x.id} style={{ display: 'flex', gap: 10, marginBottom: 12 }}><Avatar nombre={x.autor} /><div style={{ minWidth: 0, flex: 1, fontSize: 13.5 }}><b>{x.mio ? 'Tú' : x.autor}</b> <small style={{ color: 'var(--muted)' }}>{fechaHora(x.en)}</small>
          {x.cambio_estado && <div style={{ margin: '3px 0' }}>Cambió el estado a <Estado e={x.cambio_estado} /></div>}<div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><Texto>{x.texto}</Texto></div><Archivos lista={x.adjuntos} /></div></div>
      ))}
    </div>
    {!soloLectura && <div className="msj-redactar"><EnCaptura adj={adj} /><div className="renglon"><BotonAdjuntar adj={adj} className="msj-ico" />
      <textarea rows={2} maxLength={3000} value={texto} placeholder="Escribe un comentario" aria-label="Escribe un comentario" onPaste={adj.alPegar} onChange={e => setTexto(e.target.value)} />
      <button type="button" className="btn" aria-label="Comentar" disabled={ocupado || adj.subiendo || (!texto.trim() && !adj.lista.length)} onClick={() => hacer('falla_comentar', { p_falla: id, p_id: crypto.randomUUID(), p_texto: texto, p_adjuntos: adj.lista }, () => { setTexto(''); adj.vaciar() })}><Send size={16} /></button></div></div>}
    {dialogo}
  </>
}
