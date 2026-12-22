// Mensajería › Chat: conversaciones directas, grupos y canales. En escritorio lista + conversación; en celular una a la vez (?c=<id>).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, BellOff, Bell, Building2, Check, CheckCheck, CornerUpLeft, Megaphone, MessageSquare, Pencil, Pin, Plus, Send, Trash2, Users, X, Settings2 } from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../../components/ui/Modal'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import { useConfirmacion } from '../../components/ui/ConfirmDialog'
import { useApp } from '../../context/AppContext'
import { ROLES } from '../../lib/permisos'
import { fechaCorta, hora, fechaHora, zonaHoraria } from '../../lib/formato'
import { pedir, quitarArchivos, useDirectorio, useMensajeria, useRefrescar } from '../../lib/comunicacion/datos'
import { PUESTOS, conSeparadores, etiquetaDia, leidoPor, mensajeError, mezclarMensajes, normalizar, vistaPrevia } from '../../lib/comunicacion/reglas'
import { Archivos, Avatar, BotonAdjuntar, EnCaptura, Encabezado, ErrorCarga, SelectorPersonas, Texto, useAdjuntos } from '../../components/comunicacion/Piezas'

const ICONO = { grupo: Users, sucursal: Building2, rol: Users, todos: Megaphone }
const cuando = v => (etiquetaDia(v, zonaHoraria()) === 'Hoy' ? hora(v) : etiquetaDia(v, zonaHoraria()) === 'Ayer' ? 'Ayer' : fechaCorta(v))

export default function Chat() {
  const { perfil, soloLectura } = useApp()
  const [params, setParams] = useSearchParams()
  const abierto = params.get('c')
  const chats = useMensajeria(['chats'], 'com_conversaciones', {}, { refetchInterval: 8000, refetchOnWindowFocus: true })
  const [q, setQ] = useState(''); const [nuevo, setNuevo] = useState(false); const [saltar, setSaltar] = useState(null)
  const buscado = q.trim()
  const hallados = useMensajeria(['buscar', buscado], 'com_buscar', { p_texto: buscado }, { enabled: buscado.length >= 3 })
  const abrir = (id, mensaje) => { setSaltar(mensaje ?? null); setParams(id ? { c: id } : {}) }
  const lista = (chats.data ?? []).filter(c => !buscado || normalizar(c.titulo).includes(normalizar(buscado)))
  const actual = chats.data?.find(c => c.id === abierto)

  return (
    <div className="pagina">
      <Encabezado seccion="chat" acciones={!soloLectura && <button type="button" className="btn msj-btn" onClick={() => setNuevo(true)}><Plus size={14} /> Nueva conversación</button>} />
      <div className={`msj${abierto ? ' con-hilo' : ''}`}>
        <div className="msj-lista">
          <div className="msj-buscar"><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar personas o mensajes" aria-label="Buscar personas o mensajes" /></div>
          <div className="desliza">
            {chats.isLoading ? <LoadingSpinner /> : chats.error ? <ErrorCarga error={chats.error} reintentar={chats.refetch} /> : <>
              {lista.map(c => (
                <button type="button" key={c.id} className={`msj-fila${c.id === abierto ? ' on' : ''}${c.no_leidos ? ' nuevo' : ''}`} onClick={() => abrir(c.id)}>
                  <Avatar nombre={c.titulo} icono={ICONO[c.tipo]} />
                  <div>
                    <div className="l1"><b>{c.titulo}</b>{c.fijado && <Pin size={12} aria-label="Fijada" />}{c.silenciado && <BellOff size={12} aria-label="Silenciada" />}<small>{c.ultimo ? cuando(c.ultimo.en) : ''}</small></div>
                    <div className="l2"><span>{vistaPrevia(c.ultimo, perfil.id, c.tipo)}</span>{c.no_leidos > 0 && <span className="msj-num" aria-label={`${c.no_leidos} sin leer`}>{c.no_leidos}</span>}</div>
                  </div>
                </button>
              ))}
              {!lista.length && !buscado && <div className="msj-vacio"><p>Aún no tienes conversaciones.</p>{!soloLectura && <button type="button" className="btn o" onClick={() => setNuevo(true)}>Escribirle a alguien</button>}</div>}
              {hallados.data?.length > 0 && <div className="msj-dia" style={{ textAlign: 'center' }}>Mensajes</div>}
              {buscado.length >= 3 && hallados.data?.map(m => (
                <button type="button" key={m.id} className="msj-fila" onClick={() => abrir(m.hilo_id, m)}><div><div className="l1"><b>{m.autor}</b><small>{cuando(m.en)}</small></div><div className="l2"><span>{m.texto}</span></div></div></button>
              ))}
              {buscado && !lista.length && !hallados.data?.length && !hallados.isFetching && <div className="msj-vacio">Sin resultados para «{buscado}».</div>}
            </>}
          </div>
        </div>
        <div className="msj-hilo">
          {abierto ? (actual || chats.isLoading ? actual && <Hilo key={abierto} chat={actual} saltar={saltar} volver={() => abrir(null)} />
            : <div className="msj-vacio"><p>Esta conversación ya no está disponible.</p><button type="button" className="btn o" onClick={() => abrir(null)}>Ver mis conversaciones</button></div>)
            : <div className="msj-vacio" style={{ margin: 'auto' }}><MessageSquare size={36} style={{ opacity: .35 }} /><p>Elige una conversación para leerla.</p></div>}
        </div>
      </div>
      {nuevo && <Nueva cerrar={() => setNuevo(false)} abrir={async id => { setNuevo(false); await chats.refetch(); abrir(id) }} />}
    </div>
  )
}

function Hilo({ chat, volver, saltar }) {
  const { perfil } = useApp()
  const refrescar = useRefrescar(); const { confirmar, dialogo } = useConfirmacion()
  const { data, error, refetch, isLoading } = useMensajeria(['hilo', chat.id], 'com_leer', { p_hilo: chat.id }, { refetchInterval: 3000, refetchOnWindowFocus: true, staleTime: 0 })
  const [antes, setAntes] = useState({ lista: [], hayMas: null }); const [cargando, setCargando] = useState(false)
  const [camino, setCamino] = useState([])
  const [texto, setTexto] = useState(() => sessionStorage.getItem(`pf-chat-${chat.id}`) ?? ''); const [cita, setCita] = useState(null); const [editando, setEditando] = useState(null)
  const [info, setInfo] = useState(false); const [resaltado, setResaltado] = useState(null)
  const adj = useAdjuntos(`chat/${chat.id}`)
  const caja = useRef(null); const area = useRef(null); const alFinal = useRef(true); const alturaPrevia = useRef(null)
  const miembros = data?.miembros ?? []
  const todos = useMemo(() => mezclarMensajes(antes.lista, data?.mensajes ?? [], camino), [antes.lista, data, camino])
  const vista = useMemo(() => conSeparadores(todos, zonaHoraria()), [todos])
  const ultimo = data?.mensajes.at(-1)
  const hayMas = antes.hayMas ?? data?.hay_mas

  useEffect(() => { sessionStorage.setItem(`pf-chat-${chat.id}`, editando ? '' : texto) }, [texto, editando, chat.id])
  // al llegar mensajes: baja solo si la persona ya estaba al final; al traer anteriores, conserva la posición
  useLayoutEffect(() => {
    const c = caja.current; if (!c) return
    if (alturaPrevia.current != null) { c.scrollTop = c.scrollHeight - alturaPrevia.current; alturaPrevia.current = null } else if (alFinal.current) c.scrollTop = c.scrollHeight
  }, [todos.length, data])
  // marca leído lo que está a la vista (pestaña visible)
  const hasta = ultimo?.en
  useEffect(() => {
    if (!hasta) return
    const marcar = () => { if (document.visibilityState === 'visible' && new Date(miembros.find(m => m.id === perfil.id)?.leido_hasta ?? 0) < new Date(hasta)) pedir('com_marcar_leido', { p_hilo: chat.id, p_hasta: hasta }).then(() => refrescar('chats', 'pendientes'), () => {}) }
    marcar(); document.addEventListener('visibilitychange', marcar); return () => document.removeEventListener('visibilitychange', marcar)
  }, [hasta, chat.id])   // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { const a = area.current; if (a) { a.style.height = 'auto'; a.style.height = `${Math.min(a.scrollHeight + 2, 160)}px` } }, [texto])

  const primero = () => mezclarMensajes(antes.lista, data?.mensajes ?? [])[0]
  async function masAntiguos() {
    if (!primero() || cargando) return
    setCargando(true)
    try {
      const r = await pedir('com_leer', { p_hilo: chat.id, p_antes: primero().en })
      alturaPrevia.current = caja.current.scrollHeight - caja.current.scrollTop
      setAntes(a => ({ lista: [...r.mensajes, ...a.lista], hayMas: r.hay_mas }))
    } catch (e) { toast.error(mensajeError(e)) } finally { setCargando(false) }
  }
  const irA = id => { const el = document.getElementById(`m-${id}`); if (!el) return toast('Ese mensaje es más antiguo: usa «Ver mensajes anteriores».'); alFinal.current = false; el.scrollIntoView({ block: 'center' }); setResaltado(id); setTimeout(() => setResaltado(null), 2500) }
  // desde la búsqueda: trae 200 mensajes hasta el elegido y lo resalta
  const saltado = useRef(null)
  useEffect(() => {
    if (!saltar || !data || saltado.current === saltar.id) return
    saltado.current = saltar.id; alFinal.current = false
    const cargar = data.mensajes.some(m => m.id === saltar.id) ? Promise.resolve() : (async () => {
      let lista = [], hay = data.hay_mas, tope = data.mensajes[0]?.en
      for (let i = 0; i < 15 && hay && !lista.some(m => m.id === saltar.id); i++) { const r = await pedir('com_leer', { p_hilo: chat.id, p_antes: tope, p_limite: 200 }); lista = [...r.mensajes, ...lista]; hay = r.hay_mas; tope = r.mensajes[0]?.en }
      setAntes({ lista, hayMas: hay })
    })()
    cargar.then(() => setTimeout(() => irA(saltar.id), 80), e => toast.error(mensajeError(e)))
  }, [saltar, data])   // eslint-disable-line react-hooks/exhaustive-deps

  async function mandar(m) {
    setCamino(c => [...c.filter(x => x.id !== m.id), { ...m, estado: 'enviando' }])
    try {
      await pedir('com_enviar', { p_hilo: chat.id, p_id: m.id, p_texto: m.texto, p_adjuntos: m.adjuntos, p_responde_a: m.responde_a?.id ?? null })
      await refetch(); setCamino(c => c.filter(x => x.id !== m.id)); refrescar('chats')
    } catch (e) { setCamino(c => c.map(x => (x.id === m.id ? { ...x, estado: 'error' } : x))); toast.error(mensajeError(e)) }
  }
  async function enviar() {
    const t = texto.trim()
    if (editando) {
      try { await pedir('com_editar', { p_mensaje: editando.id, p_texto: t }); setEditando(null); setTexto(''); setAntes(a => ({ ...a, lista: a.lista.map(m => (m.id === editando.id ? { ...m, texto: t, editado_en: new Date().toISOString() } : m)) })); refetch() } catch (e) { toast.error(mensajeError(e)) }
      return
    }
    if ((!t && !adj.lista.length) || adj.subiendo) return
    alFinal.current = true
    mandar({ id: crypto.randomUUID(), autor_id: perfil.id, mio: true, texto: t, adjuntos: adj.lista, en: new Date().toISOString(), responde_a: cita && { id: cita.id, autor: cita.autor, texto: cita.texto.slice(0, 160), adjuntos: cita.adjuntos.length } })
    setTexto(''); setCita(null); adj.vaciar(); area.current?.focus()
  }
  async function eliminar(m) {
    if (!await confirmar({ titulo: 'Eliminar mensaje', mensaje: 'Se borra para todos y no se puede recuperar. Quedará la marca «Mensaje eliminado».', textoConfirmar: 'Eliminar', peligro: true })) return
    try {
      const a = await pedir('com_eliminar', { p_mensaje: m.id }); if (m.mio) quitarArchivos((a ?? []).map(x => x.path))
      setAntes(x => ({ ...x, lista: x.lista.map(y => (y.id === m.id ? { ...y, texto: '', adjuntos: [], eliminado: true } : y)) })); refetch(); refrescar('chats')
    } catch (e) { toast.error(mensajeError(e)) }
  }
  const editable = m => m.mio && !m.eliminado && !m.estado && Date.now() - new Date(m.en) < 15 * 6e4
  const bloqueo = data?.bloqueo ?? chat.bloqueo
  const preferir = async cambio => { try { await pedir('com_preferencias', { p_hilo: chat.id, ...cambio }); refrescar('chats', 'pendientes') } catch (e) { toast.error(mensajeError(e)) } }

  return <>
    <div className="msj-cab">
      <button type="button" className="msj-ico msj-volver" onClick={volver} aria-label="Volver a las conversaciones"><ArrowLeft size={19} /></button>
      <Avatar nombre={chat.titulo} icono={ICONO[chat.tipo]} />
      <div><b>{chat.titulo}</b><small>{chat.tipo === 'directo' ? ROLES[chat.otro_rol] ?? '' : `${chat.miembros} personas${chat.solo_avisos ? ' · solo avisos' : ''}`}</small></div>
      <button type="button" className={`msj-ico${chat.fijado ? ' on' : ''}`} onClick={() => preferir({ p_fijado: !chat.fijado })} aria-label={chat.fijado ? 'Quitar de arriba' : 'Fijar arriba'} title={chat.fijado ? 'Quitar de arriba' : 'Fijar arriba'}><Pin size={17} /></button>
      <button type="button" className={`msj-ico${chat.silenciado ? ' on' : ''}`} onClick={() => preferir({ p_silenciado: !chat.silenciado })} aria-label={chat.silenciado ? 'Activar avisos' : 'Silenciar avisos'} title={chat.silenciado ? 'Activar avisos' : 'Silenciar avisos'}>{chat.silenciado ? <BellOff size={17} /> : <Bell size={17} />}</button>
      {chat.tipo !== 'directo' && <button type="button" className="msj-ico" onClick={() => setInfo(true)} aria-label="Personas y opciones" title="Personas y opciones"><Settings2 size={17} /></button>}
    </div>
    <div className="desliza msj-mensajes" ref={caja} onScroll={e => { const c = e.currentTarget; alFinal.current = c.scrollHeight - c.scrollTop - c.clientHeight < 60 }}>
      {isLoading ? <LoadingSpinner /> : error && !data ? <ErrorCarga error={error} reintentar={refetch} /> : <>
        {hayMas && <button type="button" className="btn o sm" style={{ alignSelf: 'center' }} disabled={cargando} onClick={masAntiguos}>{cargando ? 'Cargando…' : 'Ver mensajes anteriores'}</button>}
        {!vista.length && <div className="msj-vacio" style={{ margin: 'auto' }}>Aún no hay mensajes. Escribe el primero.</div>}
        {vista.map(m => {
          const leyeron = m.mio && !m.estado && !m.eliminado ? leidoPor(m, miembros) : []
          const completo = leyeron.length > 0 && leyeron.length >= miembros.filter(p => p.id !== perfil.id).length
          return (
            <div key={m.id} style={{ display: 'contents' }}>
              {m.dia && <div className="msj-dia">{m.dia}</div>}
              <div id={`m-${m.id}`} className={`msj-globo${m.mio ? ' mio' : ''}${m.seguido ? ' seguido' : ''}${m.eliminado ? ' eliminado' : ''}${resaltado === m.id ? ' resaltado' : ''}`}>
                {!m.mio && !m.seguido && chat.tipo !== 'directo' && <div className="quien">{m.autor}</div>}
                <div className="cuerpo">
                  {m.responde_a && !m.eliminado && <button type="button" className="msj-cita" onClick={() => irA(m.responde_a.id)}><b>{m.responde_a.autor}</b>{m.responde_a.eliminado ? 'Mensaje eliminado' : m.responde_a.texto || 'Archivo'}</button>}
                  {m.eliminado ? 'Mensaje eliminado' : <><Texto>{m.texto}</Texto><Archivos lista={m.adjuntos} /></>}
                </div>
                <div className="pie">
                  {!m.eliminado && !m.estado && <span className="acc">
                    {!bloqueo && <button type="button" onClick={() => { setCita(m); setEditando(null); area.current?.focus() }} aria-label="Responder" title="Responder"><CornerUpLeft size={14} /></button>}
                    {!bloqueo && editable(m) && <button type="button" onClick={() => { setEditando(m); setCita(null); setTexto(m.texto); area.current?.focus() }} aria-label="Editar" title="Editar (15 minutos)"><Pencil size={13} /></button>}
                    {!bloqueo && (m.mio || chat.administro) && <button type="button" onClick={() => eliminar(m)} aria-label="Eliminar" title="Eliminar"><Trash2 size={13} /></button>}
                  </span>}
                  {m.estado === 'error' ? <><span style={{ color: 'var(--red)' }}>No se envió</span><button type="button" onClick={() => mandar(m)}><u>Reintentar</u></button><button type="button" onClick={() => { setCamino(c => c.filter(x => x.id !== m.id)); quitarArchivos(m.adjuntos.map(a => a.path)) }}><u>Descartar</u></button></>
                    : <span title={fechaHora(m.en)}>{m.editado_en && !m.eliminado ? 'editado · ' : ''}{m.estado ? 'Enviando…' : hora(m.en)}</span>}
                  {m.mio && !m.estado && !m.eliminado && <span title={leyeron.length ? `Leído por ${leyeron.map(p => p.nombre).join(', ')}` : 'Enviado'} style={{ color: completo ? 'var(--accent)' : undefined, display: 'inline-flex', gap: 2 }}>{leyeron.length ? <CheckCheck size={14} aria-label="Leído" /> : <Check size={14} aria-label="Enviado" />}{chat.tipo !== 'directo' && leyeron.length > 0 && leyeron.length}</span>}
                </div>
              </div>
            </div>
          )
        })}
      </>}
    </div>
    {bloqueo ? <div className="msj-aviso">{bloqueo}</div> : (
      <div className="msj-redactar">
        {(cita || editando) && <div className="msj-citando"><span>{editando ? 'Editando tu mensaje' : <>Respondes a <b>{cita.mio ? 'ti' : cita.autor}</b>: {cita.texto || 'Archivo'}</>}</span><button type="button" className="msj-ico" onClick={() => { setCita(null); if (editando) { setEditando(null); setTexto('') } }} aria-label="Cancelar"><X size={15} /></button></div>}
        <EnCaptura adj={adj} />
        <div className="renglon">
          {!editando && <BotonAdjuntar adj={adj} className="msj-ico" />}
          <textarea ref={area} rows={1} value={texto} maxLength={5000} placeholder="Escribe un mensaje" aria-label="Escribe un mensaje" onPaste={adj.alPegar} onChange={e => setTexto(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); enviar() } if (e.key === 'Escape' && editando) { setEditando(null); setTexto('') } }} />
          <button type="button" className="btn" onClick={enviar} disabled={adj.subiendo || (!texto.trim() && !adj.lista.length)} aria-label={editando ? 'Guardar cambio' : 'Enviar'}>{editando ? 'Guardar' : <Send size={16} />}</button>
        </div>
      </div>
    )}
    {info && <Opciones chat={chat} miembros={miembros} cerrar={() => setInfo(false)} salir={() => { setInfo(false); volver(); refrescar('chats', 'pendientes') }} refrescar={() => { refetch(); refrescar('chats') }} />}
    {dialogo}
  </>
}

function Nueva({ cerrar, abrir }) {
  const { rol, sedes } = useApp(); const gente = useDirectorio()
  const [tipo, setTipo] = useState('directo'); const [quien, setQuien] = useState([]); const [nombre, setNombre] = useState(''); const [avisos, setAvisos] = useState(false)
  const [canal, setCanal] = useState('todos'); const [ocupado, setOcupado] = useState(false)
  const opciones = [['directo', 'Una persona'], ...(['administrador', 'supervisor', 'encargado'].includes(rol) ? [['grupo', 'Un grupo']] : []), ...(rol === 'administrador' ? [['canal', 'Un canal']] : [])]
  const listo = tipo === 'directo' ? quien.length === 1 : tipo === 'grupo' ? quien.length > 1 && nombre.trim().length > 1 : true
  async function crear() {
    setOcupado(true)
    try {
      const [t, v] = canal.split(':')
      const id = tipo === 'directo' ? await pedir('com_directo', { p_perfil: quien[0] })
        : tipo === 'grupo' ? await pedir('com_grupo_crear', { p_nombre: nombre, p_miembros: quien, p_solo_avisos: avisos })
          : await pedir('com_canal_crear', { p_tipo: t, p_sede: t === 'sucursal' ? v : null, p_rol: t === 'rol' ? v : null, p_solo_avisos: avisos })
      abrir(id)
    } catch (e) { toast.error(mensajeError(e)); setOcupado(false) }
  }
  return (
    <Modal open onClose={cerrar} title="Nueva conversación" size="sm" footer={<><button type="button" className="btn o" onClick={cerrar}>Cancelar</button><button type="button" className="btn" disabled={!listo || ocupado} onClick={crear}>{tipo === 'directo' ? 'Abrir chat' : tipo === 'grupo' ? 'Crear grupo' : 'Crear canal'}</button></>}>
      <div style={{ display: 'grid', gap: 14, minHeight: 260, alignContent: 'start' }}>
        {opciones.length > 1 && <div className="msj-carpetas" style={{ padding: 0, border: 0 }}>{opciones.map(([k, n]) => <button type="button" key={k} className={tipo === k ? 'on' : ''} onClick={() => { setTipo(k); setQuien([]) }}>{n}</button>)}</div>}
        {tipo === 'grupo' && <div className="field"><label className="req" htmlFor="msj-nom">Nombre del grupo</label><input id="msj-nom" value={nombre} maxLength={80} onChange={e => setNombre(e.target.value)} /></div>}
        {tipo !== 'canal' && <div className="field"><label className="req">{tipo === 'grupo' ? 'Personas (al menos dos)' : '¿Con quién?'}</label>
          {gente.error ? <ErrorCarga error={gente.error} reintentar={gente.refetch} /> : <SelectorPersonas personas={gente.data ?? []} valor={quien} onChange={setQuien} etiqueta="Personas" uno={tipo === 'directo'} />}</div>}
        {tipo === 'canal' && <div className="field"><label htmlFor="msj-can">Canal para</label><select id="msj-can" value={canal} onChange={e => setCanal(e.target.value)}>
          <option value="todos">Toda la clínica</option>
          <optgroup label="Por sucursal">{sedes.map(s => <option key={s.id} value={`sucursal:${s.id}`}>{s.nombre}</option>)}</optgroup>
          <optgroup label="Por puesto">{Object.entries(PUESTOS).map(([k, n]) => <option key={k} value={`rol:${k}`}>{n}</option>)}</optgroup>
        </select><small style={{ color: 'var(--muted)' }}>Las personas entran y salen solas según su sucursal y puesto.</small></div>}
        {tipo !== 'directo' && <label style={{ display: 'flex', gap: 8, fontSize: 13, alignItems: 'center' }}><input type="checkbox" checked={avisos} onChange={e => setAvisos(e.target.checked)} />Solo avisos: escribe quien lo administra</label>}
      </div>
    </Modal>
  )
}

function Opciones({ chat, miembros, cerrar, salir, refrescar }) {
  const { perfil, soloLectura } = useApp(); const gente = useDirectorio(); const { confirmar, dialogo } = useConfirmacion()
  const [nombre, setNombre] = useState(chat.titulo); const [avisos, setAvisos] = useState(chat.solo_avisos); const [agregar, setAgregar] = useState([]); const [ocupado, setOcupado] = useState(false)
  const edita = chat.administro && !soloLectura; const grupo = chat.tipo === 'grupo'
  const hacer = async (f, bien) => { setOcupado(true); try { await f(); bien?.() } catch (e) { toast.error(mensajeError(e)) } finally { setOcupado(false) } }
  const guardar = () => hacer(() => pedir('com_grupo_editar', { p_hilo: chat.id, p_nombre: nombre, p_solo_avisos: avisos, p_agregar: agregar }), () => { toast.success('Cambios guardados'); refrescar(); cerrar() })
  const quitar = async m => { if (await confirmar({ titulo: 'Quitar del grupo', mensaje: `${m.nombre} dejará de ver esta conversación.`, textoConfirmar: 'Quitar', peligro: true })) hacer(() => pedir('com_grupo_editar', { p_hilo: chat.id, p_quitar: [m.id] }), refrescar) }
  const terminar = async (fn, titulo, mensaje) => { if (await confirmar({ titulo, mensaje, textoConfirmar: titulo, peligro: true })) hacer(() => pedir(fn, { p_hilo: chat.id }), salir) }
  return (
    <Modal open onClose={cerrar} title={chat.titulo} size="sm" footer={edita && <button type="button" className="btn" disabled={ocupado} onClick={guardar}>Guardar cambios</button>}>
      <div style={{ display: 'grid', gap: 14 }}>
        {edita && <>
          <div className="field"><label htmlFor="msj-n2">Nombre</label><input id="msj-n2" value={nombre} maxLength={80} onChange={e => setNombre(e.target.value)} /></div>
          <label style={{ display: 'flex', gap: 8, fontSize: 13, alignItems: 'center' }}><input type="checkbox" checked={avisos} onChange={e => setAvisos(e.target.checked)} />Solo avisos: escribe quien lo administra</label>
          {grupo && <div className="field"><label>Agregar personas</label><SelectorPersonas personas={(gente.data ?? []).filter(p => !miembros.some(m => m.id === p.id))} valor={agregar} onChange={setAgregar} etiqueta="Agregar personas" /></div>}
        </>}
        <div><b style={{ fontSize: 13 }}>{miembros.length} personas</b>
          {miembros.map(m => <div key={m.id} className="msj-fila" style={{ cursor: 'default', padding: '7px 0' }}><Avatar nombre={m.nombre} /><div><div className="l1"><b>{m.nombre}{m.id === perfil.id ? ' (tú)' : ''}</b></div><div className="l2"><span>{ROLES[m.rol] ?? m.rol}{m.admin ? ' · administra' : ''}</span></div></div>
            {edita && grupo && m.id !== perfil.id && <button type="button" className="msj-ico" disabled={ocupado} onClick={() => quitar(m)} aria-label={`Quitar a ${m.nombre}`}><X size={15} /></button>}</div>)}
        </div>
        {!soloLectura && <div className="msj-acciones">
          {grupo && <button type="button" className="btn o" disabled={ocupado} onClick={() => terminar('com_salir', 'Salir del grupo', 'Dejarás de recibir sus mensajes.')}>Salir del grupo</button>}
          {edita && <button type="button" className="btn o" style={{ color: 'var(--red)' }} disabled={ocupado} onClick={() => terminar('com_archivar', grupo ? 'Cerrar grupo' : 'Cerrar canal', 'Dejará de verse para todas las personas.')}>{grupo ? 'Cerrar grupo' : 'Cerrar canal'}</button>}
        </div>}
      </div>
      {dialogo}
    </Modal>
  )
}
