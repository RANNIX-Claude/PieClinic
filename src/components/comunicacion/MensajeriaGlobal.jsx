// Lo que Mensajería pone en toda la app: botón con pendientes en el encabezado, avisos al llegar algo nuevo y la ventana «Reportar pantalla con falla».
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Camera, MessageSquare } from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../ui/Modal'
import { useApp } from '../../context/AppContext'
import { useMenu } from '../layout/Sidebar'
import { pedir, usePendientes, useRefrescar } from '../../lib/comunicacion/datos'
import { avisosNuevos, mensajeError, pantallaDeRuta } from '../../lib/comunicacion/reglas'
import { BotonAdjuntar, EnCaptura, useAdjuntos } from './Piezas'

const useHayMensajeria = () => useMenu().some(g => g.items.some(i => i.path.startsWith('/mensajeria')))

export function BotonMensajeria() {
  const ir = useNavigate(); const { data } = usePendientes()
  if (!useHayMensajeria()) return null
  const n = (data?.chat ?? 0) + (data?.mensajes ?? 0) + (data?.fallas ?? 0)
  const destino = data?.chat || !n ? 'chat' : data.mensajes ? 'mensajes' : 'fallas'
  return <button type="button" className="msj-boton" onClick={() => ir(`/mensajeria/${destino}`)} aria-label={n ? `Mensajería, ${n} sin leer` : 'Mensajería'} title="Mensajería"><MessageSquare size={16} />{n > 0 && <i>{n > 99 ? '99+' : n}</i>}</button>
}

export default function MensajeriaGlobal() {
  const { data } = usePendientes(); const ir = useNavigate(); const lugar = useLocation(); const hay = useHayMensajeria()
  const previo = useRef(null); const [reporte, setReporte] = useState(null)
  useEffect(() => {
    if (!data) return
    for (const a of avisosNuevos(previo.current, data)) {
      if (!hay) break
      if (a.tipo === 'chat' && lugar.pathname === '/mensajeria/chat' && lugar.search.includes(a.hilo_id)) continue
      const url = a.tipo === 'chat' ? `/mensajeria/chat?c=${a.hilo_id}` : a.tipo === 'mensajes' ? `/mensajeria/mensajes?m=${a.id}` : `/mensajeria/fallas?f=${a.id}`
      const titulo = a.tipo === 'chat' ? (a.canal ? `${a.autor} en ${a.canal}` : a.autor) : a.tipo === 'mensajes' ? `Mensaje de ${a.autor}` : `${a.autor} reportó una pantalla con falla`
      toast(t => <button type="button" onClick={() => { toast.dismiss(t.id); ir(url) }} style={{ background: 'none', border: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}><b>{titulo}</b><br />{a.texto || 'Envió un archivo'}</button>, { id: `msj-${a.id}`, icon: null, duration: 6000 })
    }
    previo.current = data
  }, [data])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = e => setReporte({ ...e.detail, rutaActual: window.location.pathname.slice(import.meta.env.BASE_URL.length - 1) || '/' }); window.addEventListener('pf:reportar-falla', f); return () => window.removeEventListener('pf:reportar-falla', f) }, [])
  return reporte && <ReportarFalla {...reporte} cerrar={() => setReporte(null)} ver={id => ir(`/mensajeria/fallas?f=${id}`)} />
}

const espera = ms => new Promise(r => setTimeout(r, ms))
function ReportarFalla({ rutaActual, sinRuta, detalle, cerrar, ver }) {
  const { perfil, sedeActivaId, soloLectura } = useApp(); const grupos = useMenu(); const refrescar = useRefrescar()
  const opciones = grupos.flatMap(g => g.items.map(i => ({ path: i.path, label: i.label })))
  const inicial = sinRuta ? null : pantallaDeRuta(rutaActual, opciones)
  const [id] = useState(() => crypto.randomUUID()); const [pantalla, setPantalla] = useState(sinRuta ? '' : inicial?.label ?? document.title.split(' · ')[0])
  const [texto, setTexto] = useState(''); const [ocupado, setOcupado] = useState(false); const [oculto, setOculto] = useState(false)
  const adj = useAdjuntos(`falla/${perfil.id}`)
  const puedeCapturar = !sinRuta && !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent)
  async function capturar() {
    let flujo
    try {
      flujo = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true })
      setOculto(true)
      const v = document.createElement('video'); v.srcObject = flujo; v.muted = true; await v.play(); await espera(500)
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0)
      const blob = await new Promise(r => c.toBlob(r, 'image/png'))
      await adj.agregar([new File([blob], 'captura.png', { type: 'image/png' })])
    } catch (e) { if (e.name !== 'NotAllowedError') toast.error('No se pudo tomar la captura. Adjunta una foto o pégala con Ctrl + V.') } finally { flujo?.getTracks().forEach(t => t.stop()); setOculto(false) }
  }
  async function enviar() {
    setOcupado(true)
    try {
      const elegida = opciones.find(o => o.label === pantalla.trim())
      const ruta = !sinRuta && (!elegida || elegida.path === inicial?.path) ? rutaActual : elegida?.path ?? null
      const r = await pedir('falla_reportar', { p_id: id, p_pantalla: pantalla, p_ruta: ruta, p_descripcion: texto, p_adjuntos: adj.lista, p_sede: sedeActivaId || null,
        p_dispositivo: `${window.innerWidth}×${window.innerHeight} · ${navigator.userAgent}`.slice(0, 200), p_version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : null, p_detalle: detalle ?? null })
      refrescar('fallas'); toast.success(`Falla ${r.folio} publicada para toda la clínica`); cerrar(); ver(r.id)
    } catch (e) { toast.error(mensajeError(e)); setOcupado(false) }
  }
  return (
    <Modal open={!oculto} onClose={() => !ocupado && cerrar()} title="Reportar pantalla con falla" size="sm" cerrarAlClicFuera={false}
      footer={<><button type="button" className="btn o" onClick={cerrar} disabled={ocupado}>Cancelar</button><button type="button" className="btn" disabled={ocupado || soloLectura || adj.subiendo || !pantalla.trim() || !texto.trim()} onClick={enviar}>{ocupado ? 'Publicando…' : 'Publicar para todos'}</button></>}>
      <div style={{ display: 'grid', gap: 12 }} onPaste={adj.alPegar}>
        <div className="field"><label className="req" htmlFor="fal-p">Pantalla que falla</label><input id="fal-p" list="fal-pantallas" value={pantalla} maxLength={160} placeholder="Ej. Caja" onChange={e => setPantalla(e.target.value)} /><datalist id="fal-pantallas">{[...new Set(opciones.map(o => o.label))].map(l => <option key={l} value={l} />)}</datalist></div>
        <div className="field"><label className="req" htmlFor="fal-d">Qué está pasando</label><textarea id="fal-d" rows={4} maxLength={3000} value={texto} placeholder="Qué hacías y qué salió mal" onChange={e => setTexto(e.target.value)} /></div>
        <div className="msj-acciones">{puedeCapturar && <button type="button" className="btn o msj-btn" onClick={capturar} disabled={adj.subiendo}><Camera size={15} /> Tomar captura</button>}<BotonAdjuntar adj={adj}> Adjuntar captura</BotonAdjuntar></div>
        <EnCaptura adj={adj} />
        <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>La verá toda la clínica. Revisa que la captura no muestre datos de pacientes.</p>
      </div>
    </Modal>
  )
}
