// «Actualización de sucursales»: PWA instalable para contar el inventario de la sucursal desde el celular.
// Opciones por usuario: inventarista y quien lo pruebe → Contar y Venta; administrador/supervisor → además Avance (todas las sucursales, solo lectura).
// Instalar: Android/Chrome muestra «Instalar» (aviso propio) y iPhone requiere Compartir → «Agregar a pantalla de inicio» (se explica en pantalla).
import { useEffect, useState } from 'react'
import { quienSoy, entrar, salir, contexto } from './sesion'
import { registrarServiceWorker } from './registro'
import Contar from './pantallas/Contar'
import Venta from './pantallas/Venta'
import Avance from './pantallas/Avance'

const esIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent)
const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

function useEnLinea() {
  const [v, setV] = useState(navigator.onLine !== false)
  useEffect(() => { const a = () => setV(true), b = () => setV(false); window.addEventListener('online', a); window.addEventListener('offline', b); return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) } }, [])
  return v
}
function useInstalar() {
  const [evento, setEvento] = useState(null)
  const [oculto, setOculto] = useState(() => localStorage.getItem('pf-inv-instalar-oculto') === '1')
  useEffect(() => { const f = e => { e.preventDefault(); setEvento(e) }; window.addEventListener('beforeinstallprompt', f); return () => window.removeEventListener('beforeinstallprompt', f) }, [])
  const ocultar = () => { localStorage.setItem('pf-inv-instalar-oculto', '1'); setOculto(true) }
  const instalar = async () => { if (!evento) return; evento.prompt(); await evento.userChoice.catch(() => {}); setEvento(null) }
  const mostrar = !instalada() && !oculto && (evento || esIOS())
  return { mostrar, ios: esIOS() && !evento, instalar, ocultar }
}

function Acceso({ onListo, enLinea, pendiente }) {
  const [correo, setCorreo] = useState(''), [clave, setClave] = useState('')
  const [error, setError] = useState(null), [ocupado, setOcupado] = useState(false)
  const enviar = async e => {
    e.preventDefault(); setOcupado(true); setError(null)
    try { await entrar(correo, clave); await onListo() } catch (er) { setError(er.message) } finally { setOcupado(false) }
  }
  return (
    <div className="app" style={{ justifyContent: 'center', padding: 18 }}>
      <div style={{ textAlign: 'center', marginBottom: 14 }}><img src="/inv/icons/piefirme-192.png" alt="" width="72" height="72" style={{ borderRadius: 16 }} /><h1 style={{ marginTop: 8 }}>Actualización de sucursales</h1></div>
      {pendiente && <div className="aviso info" data-testid="pendiente">Tu cuenta ({pendiente}) está <b>pendiente de aprobación</b>. Cuando Administración la apruebe, entra de nuevo.</div>}
      {!enLinea && <div className="aviso">Sin señal: para entrar hace falta conexión.</div>}
      {error && <div className="aviso rojo" role="alert">{error}</div>}
      <form onSubmit={enviar} className="card">
        <label htmlFor="c">Correo</label><input id="c" type="email" autoComplete="username" value={correo} onChange={e => setCorreo(e.target.value)} />
        <label htmlFor="p">Contraseña</label><input id="p" type="password" autoComplete="current-password" value={clave} onChange={e => setClave(e.target.value)} />
        <button className="btn bloque" style={{ marginTop: 12 }} disabled={ocupado || !correo || !clave || !enLinea}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <p className="hint" style={{ textAlign: 'center' }}>¿Sin cuenta? Pide a Administración la liga de tu sucursal para registrarte.</p>
    </div>
  )
}

export default function App() {
  const [estado, setEstado] = useState({ cargando: true })
  const [nueva, setNueva] = useState(null)
  const [tab, setTab] = useState('contar')
  const enLinea = useEnLinea()
  const inst = useInstalar()
  useEffect(() => { registrarServiceWorker({ alHayNueva: aplicar => setNueva(() => aplicar) }) }, [])
  const cargar = async () => {
    const q = await quienSoy().catch(() => null)
    if (!q) return setEstado({ cargando: false, sesion: null })
    if (q.pendiente) { await salir(); return setEstado({ cargando: false, sesion: null, pendiente: q.email }) }
    setEstado({ cargando: false, sesion: q })
  }
  useEffect(() => { cargar() }, [])   // eslint-disable-line react-hooks/exhaustive-deps

  if (estado.cargando) return <div className="app" style={{ justifyContent: 'center', textAlign: 'center' }}>Abriendo…</div>
  if (!estado.sesion) return <Acceso onListo={cargar} enLinea={enLinea} pendiente={estado.pendiente} />

  const s = estado.sesion
  const revisa = ['administrador', 'supervisor'].includes(s.rol)
  const TABS = [['contar', 'Contar', '📷'], ['venta', 'Venta', '🧾'], ...(revisa ? [['avance', 'Avance', '📊']] : [])]
  return (
    <div className="app" style={{ '--ntabs': TABS.length }}>
      <div className="top">
        <div className="sp"><b>{s.nombre}</b><small>Actualización de sucursales</small></div>
        <span className={`punto ${enLinea ? '' : 'off'}`} title={enLinea ? 'Con señal' : 'Sin señal'} />
        <button className="btn sm" style={{ background: 'rgba(255,255,255,.2)', minHeight: 40 }} onClick={async () => { await salir(); setEstado({ cargando: false, sesion: null }) }}>Salir</button>
      </div>
      {nueva && <div className="aviso info" style={{ margin: 0, borderRadius: 0 }}>Hay una versión nueva. <button className="btn sm" style={{ minHeight: 36 }} onClick={nueva}>Actualizar</button></div>}
      {!enLinea && <div className="aviso" style={{ margin: 0, borderRadius: 0 }}>Sin señal. Lo que guardes necesita conexión; vuelve a intentar cuando regrese.</div>}
      <main>
        {inst.mostrar && (
          <div className="instalar" data-testid="instalar">
            {inst.ios ? <>Para tener esta app en tu pantalla: toca <b>Compartir</b> y luego <b>«Agregar a pantalla de inicio»</b>.</>
              : <>Instala esta app en tu celular para abrirla como cualquier otra. <button className="btn sm" style={{ minHeight: 40, marginLeft: 6 }} onClick={inst.instalar}>Instalar</button></>}
            <button className="btn sm o" style={{ minHeight: 36, marginLeft: 6 }} onClick={inst.ocultar}>Ahora no</button>
          </div>)}
        {tab === 'contar' && <Contar />}
        {tab === 'venta' && <Venta />}
        {tab === 'avance' && revisa && <Avance />}
      </main>
      <nav className="tabs" aria-label="Pantallas">
        {TABS.map(([k, n, i]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><span style={{ fontSize: 20 }}>{i}</span>{n}</button>)}
      </nav>
    </div>
  )
}
