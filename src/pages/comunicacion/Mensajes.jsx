// Mensajería › Mensajes internos: con asunto, destinatarios y copia, borradores, archivos y acuse de lectura. No salen de la clínica.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, ArrowLeft, Mail, Paperclip, PenSquare, Star, Trash2, MailOpen } from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../../components/ui/Modal'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import { useConfirmacion } from '../../components/ui/ConfirmDialog'
import { useApp } from '../../context/AppContext'
import { fechaCorta, fechaHora, hora, zonaHoraria } from '../../lib/formato'
import { pedir, quitarArchivos, useDirectorio, useMensajeria, useRefrescar } from '../../lib/comunicacion/datos'
import { etiquetaDia, gruposDestino, mensajeError, prepararRespuesta } from '../../lib/comunicacion/reglas'
import { Archivos, Avatar, BotonAdjuntar, EnCaptura, Encabezado, ErrorCarga, SelectorPersonas, Texto, useAdjuntos } from '../../components/comunicacion/Piezas'

const CARPETAS = [['entrada', 'Recibidos'], ['destacados', 'Destacados'], ['enviados', 'Enviados'], ['borradores', 'Borradores'], ['archivados', 'Archivados'], ['papelera', 'Papelera']]
const VACIO = { entrada: 'No tienes mensajes.', destacados: 'Marca con la estrella los que quieras tener a la mano.', enviados: 'Aún no has enviado mensajes.', borradores: 'No tienes borradores.', archivados: 'No has archivado mensajes.', papelera: 'La papelera está vacía.' }

export default function Mensajes() {
  const { soloLectura } = useApp()
  const [params, setParams] = useSearchParams(); const abierto = params.get('m')
  const carpeta = CARPETAS.some(c => c[0] === params.get('v')) ? params.get('v') : 'entrada'
  const [q, setQ] = useState(''); const [cuantos, setCuantos] = useState(50); const [redactar, setRedactar] = useState(null)
  const refrescar = useRefrescar()
  const lista = useMensajeria(['correos', carpeta, q.trim(), cuantos], 'correo_lista', { p_carpeta: carpeta, p_buscar: q.trim() || null, p_limite: cuantos }, { refetchInterval: 20000, placeholderData: (d, c) => (c?.queryKey[3] === carpeta ? d : undefined) })
  const ir = (v, m) => setParams({ ...(v !== 'entrada' && { v }), ...(m && { m }) })
  const alCambiar = () => refrescar('correos', 'pendientes')
  async function abrir(f) {
    if (carpeta !== 'borradores') return ir(carpeta, f.id)
    try { const [b] = await pedir('correo_abrir', { p_id: f.id }); setRedactar({ id: b.id, para: b.borrador_para?.para ?? [], cc: b.borrador_para?.cc ?? [], asunto: b.asunto === '(sin asunto)' ? '' : b.asunto, cuerpo: b.cuerpo, adjuntos: b.adjuntos, respuestaA: b.respuesta_a_id }) } catch (e) { toast.error(mensajeError(e)) }
  }
  return (
    <div className="pagina">
      <Encabezado seccion="mensajes" acciones={!soloLectura && <button type="button" className="btn msj-btn" onClick={() => setRedactar({})}><PenSquare size={14} /> Redactar</button>} />
      <div className={`msj${abierto ? ' con-hilo' : ''}`}>
        <div className="msj-lista" style={{ width: undefined, flexBasis: 370 }}>
          <div className="msj-carpetas">{CARPETAS.map(([k, n]) => <button type="button" key={k} className={k === carpeta ? 'on' : ''} onClick={() => { setCuantos(50); ir(k) }}>{n}</button>)}</div>
          <div className="msj-buscar"><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por persona, asunto o texto" aria-label="Buscar mensajes" /></div>
          <div className="desliza">
            {lista.isLoading ? <LoadingSpinner /> : lista.error ? <ErrorCarga error={lista.error} reintentar={lista.refetch} /> : <>
              {lista.data.filas.map(f => (
                <button type="button" key={f.id} className={`msj-fila${f.id === abierto ? ' on' : ''}${f.no_leido ? ' nuevo' : ''}`} onClick={() => abrir(f)}>
                  <div>
                    <div className="l1"><b>{f.persona}</b>{f.destacado && <Star size={12} fill="currentColor" aria-label="Destacado" />}{f.adjuntos > 0 && <Paperclip size={12} aria-label="Con archivos" />}<small>{etiquetaDia(f.en, zonaHoraria()) === 'Hoy' ? hora(f.en) : fechaCorta(f.en)}</small></div>
                    <div style={{ fontSize: 13, fontWeight: f.no_leido ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.asunto}</div>
                    <div className="l2"><span>{f.extracto}</span>{carpeta === 'enviados' && <small style={{ color: 'var(--muted)', fontSize: 11 }}>{f.leidos}/{f.destinatarios} leído</small>}{f.no_leido && <span className="msj-num" aria-label="Sin leer">1</span>}</div>
                  </div>
                </button>
              ))}
              {!lista.data.filas.length && <div className="msj-vacio">{q.trim() ? `Sin resultados para «${q.trim()}».` : VACIO[carpeta]}</div>}
              {lista.data.hay_mas && cuantos < 100 && <div style={{ textAlign: 'center', padding: 12 }}><button type="button" className="btn o sm" onClick={() => setCuantos(100)}>Ver más</button></div>}
              {lista.data.hay_mas && cuantos >= 100 && <div className="msj-vacio">Se muestran los 100 más recientes. Usa la búsqueda para encontrar otros.</div>}
            </>}
          </div>
        </div>
        <div className="msj-hilo">
          {abierto ? <Abierto key={abierto} id={abierto} volver={() => ir(carpeta)} alCambiar={alCambiar} redactar={soloLectura ? null : setRedactar} />
            : <div className="msj-vacio" style={{ margin: 'auto' }}><Mail size={36} style={{ opacity: .35 }} /><p>Elige un mensaje para leerlo.</p></div>}
        </div>
      </div>
      {redactar && <Redactar inicial={redactar} cerrar={() => setRedactar(null)} alCambiar={alCambiar} />}
    </div>
  )
}

function Abierto({ id, volver, alCambiar, redactar }) {
  const { perfil } = useApp()
  const c = useMensajeria(['correo', id], 'correo_abrir', { p_id: id }, { queryFn: async () => { const r = await pedir('correo_abrir', { p_id: id }); alCambiar(); return r }, staleTime: 0 })
  if (c.isLoading) return <LoadingSpinner />
  if (c.error) return <ErrorCarga error={c.error} reintentar={c.refetch} />
  const m = c.data.find(x => x.id === id) ?? c.data.at(-1); const ultimo = c.data.at(-1); const mios = c.data.filter(x => x.mi_estado).map(x => x.id); const e = m.mi_estado
  const marcar = async (accion, texto, cierra) => { try { await pedir('correo_marcar', { p_ids: ['destacar', 'no_destacar'].includes(accion) ? [m.id] : mios, p_accion: accion }); alCambiar(); if (texto) toast.success(texto); cierra ? volver() : c.refetch() } catch (x) { toast.error(mensajeError(x)) } }
  const responder = modo => redactar(prepararRespuesta(ultimo, modo, perfil.id, fechaHora(ultimo.en)))
  return <>
    <div className="msj-cab">
      <button type="button" className="msj-ico msj-volver" onClick={volver} aria-label="Volver a la lista"><ArrowLeft size={19} /></button>
      <div><b>{m.asunto}</b></div>
      {e && <>
        <button type="button" className={`msj-ico${e.destacado ? ' on' : ''}`} onClick={() => marcar(e.destacado ? 'no_destacar' : 'destacar')} aria-label={e.destacado ? 'Quitar estrella' : 'Destacar'} title={e.destacado ? 'Quitar estrella' : 'Destacar'}><Star size={17} fill={e.destacado ? 'currentColor' : 'none'} /></button>
        <button type="button" className="msj-ico" onClick={() => marcar('no_leido', 'Marcado como no leído', true)} aria-label="Marcar como no leído" title="Marcar como no leído"><MailOpen size={17} /></button>
        {!e.eliminado && <button type="button" className="msj-ico" onClick={() => marcar(e.archivado ? 'desarchivar' : 'archivar', e.archivado ? 'De vuelta en Recibidos' : 'Archivado', true)} aria-label={e.archivado ? 'Regresar a Recibidos' : 'Archivar'} title={e.archivado ? 'Regresar a Recibidos' : 'Archivar'}>{e.archivado ? <ArchiveRestore size={17} /> : <Archive size={17} />}</button>}
        {e.eliminado ? <button type="button" className="btn o sm" onClick={() => marcar('restaurar', 'Restaurado', true)}>Restaurar</button>
          : <button type="button" className="msj-ico" onClick={() => marcar('eliminar', 'Enviado a la papelera', true)} aria-label="Enviar a la papelera" title="Enviar a la papelera"><Trash2 size={17} /></button>}
      </>}
    </div>
    <div className="desliza">
      {c.data.map(x => {
        const para = x.destinatarios.filter(d => d.tipo === 'para').map(d => d.nombre), cc = x.destinatarios.filter(d => d.tipo === 'cc').map(d => d.nombre), leyeron = x.destinatarios.filter(d => d.leido_en)
        const corto = l => (l.length > 6 ? `${l.slice(0, 6).join(', ')} y ${l.length - 6} más` : l.join(', '))
        return (
          <article key={x.id} className="msj-carta">
            <div className="de"><Avatar nombre={x.de} /><div><b>{x.mio ? 'Tú' : x.de}</b><small>Para: {corto(para)}{cc.length > 0 && ` · Copia: ${corto(cc)}`}</small></div><small style={{ color: 'var(--muted)', fontSize: 12 }}>{fechaHora(x.en)}</small></div>
            <div className="cuerpo"><Texto>{x.cuerpo}</Texto></div>
            <Archivos lista={x.adjuntos} />
            {x.mio && <details className="msj-acuse"><summary>Leído por {leyeron.length} de {x.destinatarios.length}</summary><ul>{x.destinatarios.map(d => <li key={d.id}>{d.nombre}: {d.leido_en ? fechaHora(d.leido_en) : 'sin leer'}</li>)}</ul></details>}
          </article>
        )
      })}
      {redactar && <div className="msj-acciones" style={{ padding: 16 }}>
        <button type="button" className="btn" onClick={() => responder('responder')}>Responder</button>
        {ultimo.destinatarios.length > 1 && <button type="button" className="btn o" onClick={() => responder('todos')}>Responder a todos</button>}
        <button type="button" className="btn o" onClick={() => responder('reenviar')}>Reenviar</button>
      </div>}
    </div>
  </>
}

function Redactar({ inicial, cerrar, alCambiar }) {
  const { rol, sedes, perfil } = useApp(); const gente = useDirectorio(); const { confirmar, dialogo } = useConfirmacion()
  const [id] = useState(() => inicial.id ?? crypto.randomUUID())
  const [para, setPara] = useState(inicial.para ?? []); const [cc, setCc] = useState(inicial.cc ?? []); const [verCc, setVerCc] = useState(!!inicial.cc?.length)
  const [asunto, setAsunto] = useState(inicial.asunto ?? ''); const [cuerpo, setCuerpo] = useState(inicial.cuerpo ?? ''); const [ocupado, setOcupado] = useState(false)
  const adj = useAdjuntos(`correo/${perfil.id}`, inicial.adjuntos ?? [])
  const opciones = [...gruposDestino(rol, sedes), ...(gente.data ?? [])]
  const conAlgo = para.length || cc.length || asunto.trim() || cuerpo.trim() || adj.lista.length
  async function guardar(borrador) {
    setOcupado(true)
    try {
      await pedir('correo_guardar', { p_id: id, p_para: para, p_cc: cc, p_asunto: asunto, p_cuerpo: cuerpo, p_adjuntos: adj.lista, p_respuesta_a: inicial.respuestaA ?? null, p_borrador: borrador })
      toast.success(borrador ? 'Borrador guardado' : 'Mensaje enviado'); alCambiar(); cerrar()
    } catch (e) { toast.error(mensajeError(e)); setOcupado(false) }
  }
  async function descartar() {
    if (conAlgo && !await confirmar({ titulo: 'Descartar mensaje', mensaje: 'Se pierde lo que escribiste.', textoConfirmar: 'Descartar', peligro: true })) return
    try { if (inicial.id) await pedir('correo_marcar', { p_ids: [id], p_accion: 'descartar' }); quitarArchivos(adj.lista.map(a => a.path)); alCambiar(); cerrar() } catch (e) { toast.error(mensajeError(e)) }
  }
  return (
    <Modal open onClose={() => (ocupado ? null : conAlgo ? guardar(true) : cerrar())} title={inicial.respuestaA ? 'Responder' : 'Mensaje nuevo'} cerrarAlClicFuera={false}
      footer={<><button type="button" className="btn ghost" disabled={ocupado} onClick={descartar}>Descartar</button><button type="button" className="btn o" disabled={ocupado || adj.subiendo || !conAlgo} onClick={() => guardar(true)}>Guardar borrador</button>
        <button type="button" className="btn" disabled={ocupado || adj.subiendo || !para.length || !asunto.trim() || (!cuerpo.trim() && !adj.lista.length)} onClick={() => guardar(false)}>{ocupado ? 'Guardando…' : 'Enviar'}</button></>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <div className="field"><label className="req">Para</label><SelectorPersonas personas={opciones} valor={para} onChange={setPara} etiqueta="Para" /></div>
        {verCc ? <div className="field"><label>Copia</label><SelectorPersonas personas={opciones} valor={cc} onChange={setCc} etiqueta="Copia" /></div> : <button type="button" className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setVerCc(true)}>Agregar copia</button>}
        <div className="field"><label className="req" htmlFor="msj-as">Asunto</label><input id="msj-as" value={asunto} maxLength={300} onChange={e => setAsunto(e.target.value)} /></div>
        <div className="field"><label className="req" htmlFor="msj-cu">Mensaje</label><textarea id="msj-cu" rows={9} maxLength={50000} value={cuerpo} onPaste={adj.alPegar} onChange={e => setCuerpo(e.target.value)} /></div>
        <div><BotonAdjuntar adj={adj}> Adjuntar archivo</BotonAdjuntar><EnCaptura adj={adj} /></div>
      </div>
      {dialogo}
    </Modal>
  )
}
