// Piezas compartidas de Mensajería: encabezado con las tres secciones, archivos adjuntos, texto con enlaces y selector de personas.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText, Paperclip, X } from 'lucide-react'
import toast from 'react-hot-toast'
import PageHeader from '../ui/PageHeader'
import Tabs from '../ui/Tabs'
import { useApp } from '../../context/AppContext'
import { ROLES } from '../../lib/permisos'
import { iniciales } from '../../lib/formato'
import { usePendientes, useUrlArchivo, subirAdjunto, quitarArchivos } from '../../lib/comunicacion/datos'
import { ACEPTA, MAX_ADJUNTOS, normalizar, partirEnlaces, tamano, mensajeError } from '../../lib/comunicacion/reglas'
import './comunicacion.css'

export function Encabezado({ seccion, acciones }) {
  const ir = useNavigate(); const { data: p } = usePendientes()
  return (
    <PageHeader titulo="Mensajería" acciones={acciones}><div className="msj-tabs">
      <Tabs value={seccion} onChange={id => ir(`/mensajeria/${id}`)} items={[
        { id: 'chat', label: 'Chat', badge: p?.chat || null }, { id: 'mensajes', label: 'Mensajes internos', badge: p?.mensajes || null }, { id: 'fallas', label: 'Pantallas con falla', badge: p?.fallas || null },
      ]} />
    </div></PageHeader>
  )
}

export const Avatar = ({ nombre, icono: Icono }) => <span className="msj-avatar" aria-hidden="true">{Icono ? <Icono size={17} /> : iniciales(nombre)}</span>
export const Texto = ({ children }) => partirEnlaces(children).map((x, i) => (x.url ? <a key={i} href={x.url} target="_blank" rel="noopener noreferrer">{x.t}</a> : <span key={i}>{x.t}</span>))
export const ErrorCarga = ({ error, reintentar }) => <div className="msj-vacio"><p>{mensajeError(error)}</p><button type="button" className="btn o" onClick={reintentar}>Reintentar</button></div>

function Archivo({ a }) {
  const url = useUrlArchivo(a.path)
  if (url === null) return <span className="msj-archivo">Archivo no disponible</span>
  if (a.mime?.startsWith('image/')) return <a className="msj-img" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${a.nombre}`}>{url ? <img src={url} alt={a.nombre} loading="lazy" /> : <span>Cargando imagen…</span>}</a>
  return <a className="msj-archivo" href={url} target="_blank" rel="noopener noreferrer"><FileText size={16} /><span>{a.nombre}</span><small>{tamano(a.bytes)}</small></a>
}
export const Archivos = ({ lista }) => (lista?.length ? <div className="msj-archivos">{lista.map(a => <Archivo key={a.path} a={a} />)}</div> : null)

/** Adjuntos en captura: { lista, subiendo, agregar(files), quitar(path), vaciar(), poner(lista) }. */
export function useAdjuntos(carpeta, inicial = []) {
  const { organizacion } = useApp()
  const [lista, setLista] = useState(inicial); const [subiendo, setSubiendo] = useState(0)
  const n = useRef(0); n.current = lista.length
  async function agregar(archivos) {
    let elegidos = [...archivos]
    if (n.current + elegidos.length > MAX_ADJUNTOS) { toast.error(`Hasta ${MAX_ADJUNTOS} archivos por mensaje`); elegidos = elegidos.slice(0, Math.max(0, MAX_ADJUNTOS - n.current)) }
    setSubiendo(s => s + elegidos.length)
    for (const f of elegidos) {
      try { const a = await subirAdjunto(organizacion.id, carpeta, f); setLista(l => [...l, a]) } catch (e) { toast.error(mensajeError(e)) } finally { setSubiendo(s => s - 1) }
    }
  }
  const quitar = path => { setLista(l => l.filter(a => a.path !== path)); quitarArchivos([path]) }
  const alPegar = e => { const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { e.preventDefault(); agregar(f) } }
  return { lista, subiendo: subiendo > 0, agregar, quitar, alPegar, vaciar: () => setLista([]), poner: setLista }
}
export function BotonAdjuntar({ adj, children, disabled, className = 'btn o msj-btn' }) {
  const ref = useRef(null)
  return <>
    <input ref={ref} type="file" multiple accept={ACEPTA} hidden onChange={e => { adj.agregar(e.target.files); e.target.value = '' }} />
    <button type="button" className={className} disabled={disabled || adj.subiendo} onClick={() => ref.current.click()} aria-label="Adjuntar archivo" title="Adjuntar archivo"><Paperclip size={16} />{children}</button>
  </>
}
export const EnCaptura = ({ adj }) => (adj.lista.length > 0 || adj.subiendo) && (
  <div className="msj-captura">
    {adj.lista.map(a => <span key={a.path}>{a.nombre}<button type="button" onClick={() => adj.quitar(a.path)} aria-label={`Quitar ${a.nombre}`}><X size={13} /></button></span>)}
    {adj.subiendo && <em>Subiendo…</em>}
  </div>
)

/** Selector con búsqueda. personas: directorio (y grupos). valor: ids. */
export function SelectorPersonas({ personas, valor, onChange, etiqueta, uno }) {
  const [q, setQ] = useState(''); const [abierto, setAbierto] = useState(false); const caja = useRef(null)
  useEffect(() => { const f = e => { if (!caja.current?.contains(e.target)) setAbierto(false) }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f) }, [])
  const nq = normalizar(q)
  const hay = personas.filter(p => !valor.includes(p.id) && (!nq || normalizar(`${p.nombre} ${ROLES[p.rol] ?? ''}`).includes(nq)))
  const elegir = id => { onChange(uno ? [id] : [...valor, id]); setQ(''); if (uno) setAbierto(false) }
  return (
    <div className="msj-selector" ref={caja}>
      <div className="msj-fichas">
        {valor.map(id => { const p = personas.find(x => x.id === id); return <span key={id}>{p?.nombre ?? 'Persona no disponible'}<button type="button" onClick={() => onChange(valor.filter(x => x !== id))} aria-label={`Quitar ${p?.nombre ?? ''}`}><X size={13} /></button></span> })}
        <input value={q} aria-label={etiqueta} placeholder={valor.length ? '' : 'Escribe un nombre o puesto'} onFocus={() => setAbierto(true)} onChange={e => { setQ(e.target.value); setAbierto(true) }}
          onKeyDown={e => { if (e.key === 'Enter' && hay[0] && nq) { e.preventDefault(); elegir(hay[0].id) } if (e.key === 'Backspace' && !q && valor.length) onChange(valor.slice(0, -1)); if (e.key === 'Tab') setAbierto(false) }} />
      </div>
      {abierto && <div className="msj-opciones">
        {hay.slice(0, 60).map(p => <button type="button" key={p.id} onClick={() => elegir(p.id)}><b>{p.nombre}</b><small>{p.grupo ? 'Grupo' : ROLES[p.rol] ?? p.rol}</small></button>)}
        {!hay.length && <p>Nadie coincide con esa búsqueda.</p>}
      </div>}
    </div>
  )
}
