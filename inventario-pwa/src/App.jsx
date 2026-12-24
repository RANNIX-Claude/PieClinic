// «Actualización de sucursales»: PWA instalable para contar el inventario de la sucursal desde el celular.
// Opciones por usuario: inventarista y quien lo pruebe → Contar y Venta; administrador/supervisor → además Avance (todas las sucursales, solo lectura);
// administrador → además Agregar (complemento de inventario, se aplica al instante).
// Instalar: Android/Chrome muestra «Instalar» (aviso propio) y iPhone requiere Compartir → «Agregar a pantalla de inicio» (se explica en pantalla).
import { useEffect, useState } from 'react'
import { quienSoy, entrar, salir, contexto } from './sesion'
import { registrarServiceWorker } from './registro'
import Contar from './pantallas/Contar'
import Venta from './pantallas/Venta'
import Avance from './pantallas/Avance'
import Complemento from '../../src/components/inventarioMovil/Complemento.jsx'
import Productividad from '../../src/components/inventarioMovil/Productividad.jsx'

const esIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent)
const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

function useEnLinea() {
  const [v, setV] = useState(navigator.onLine !== false)
  useEffect(() => { const a = () => setV(true), b = () => setV(false); window.addEventListener('online', a); window.addEventListener('offline', b); return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) } }, [])
  return v
}
const esMovil = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
function useInstalar() {
  const [evento, setEvento] = useState(null)
  const [listo, setListo] = useState(instalada())
  // «Ahora no» vale solo para esta apertura: la próxima vez que abran la app vuelve a pedir que la instalen.
  const [omitido, setOmitido] = useState(() => sessionStorage.getItem('pf-inv-instalar-omitido') === '1')
  useEffect(() => {
    const f = e => { e.preventDefault(); setEvento(e) }
    const ok = () => { setListo(true); setEvento(null) }
    window.addEventListener('beforeinstallprompt', f); window.addEventListener('appinstalled', ok)
    return () => { window.removeEventListener('beforeinstallprompt', f); window.removeEventListener('appinstalled', ok) }
  }, [])
  const omitir = () => { sessionStorage.setItem('pf-inv-instalar-omitido', '1'); setOmitido(true) }
  const instalar = async () => { if (!evento) return; evento.prompt(); const r = await evento.userChoice.catch(() => null); setEvento(null); if (r?.outcome === 'accepted') setListo(true) }
  return { pedir: esMovil() && !listo && !omitido, hayEvento: !!evento, ios: esIOS(), instalar, omitir }
}

// Pantalla completa al abrir en el navegador del celular: pide instalar la app para que quede como ícono en el escritorio del teléfono.
function PedirInstalar({ inst }) {
  return (
    <div className="app" style={{ justifyContent: 'center', padding: 22, textAlign: 'center' }} data-testid="pedir-instalar">
      <img src="/inv/icons/piefirme-192.png" alt="" width="96" height="96" style={{ borderRadius: 22, margin: '0 auto' }} />
      <h1 style={{ marginTop: 12 }}>Actualización de sucursales</h1>
      <p style={{ fontSize: 16, margin: '6px 0 16px' }}>Instala la app en tu teléfono: quedará un <b>ícono en tu pantalla de inicio</b> y se abre como cualquier otra app.</p>
      {inst.hayEvento && <button className="btn bloque" style={{ fontSize: 18, minHeight: 54 }} onClick={inst.instalar}>Instalar en mi teléfono</button>}
      {!inst.hayEvento && inst.ios && (
        <div className="card" style={{ textAlign: 'left', fontSize: 15 }}>
          <b>En iPhone (Safari):</b>
          <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.6 }}>
            <li>Toca el botón <b>Compartir</b> (el cuadro con la flecha ↑, abajo).</li>
            <li>Baja y toca <b>«Agregar a pantalla de inicio»</b>.</li>
            <li>Toca <b>Agregar</b>. Abre la app desde el ícono nuevo.</li>
          </ol>
          <small className="hint">Si abriste esta liga desde WhatsApp u otra app, ábrela en <b>Safari</b>: ahí sí aparece esa opción.</small>
        </div>)}
      {!inst.hayEvento && !inst.ios && (
        <div className="card" style={{ textAlign: 'left', fontSize: 15 }}>
          <b>En Android (Chrome):</b>
          <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.6 }}>
            <li>Toca el menú <b>⋮</b> (arriba a la derecha).</li>
            <li>Elige <b>«Instalar aplicación»</b> o <b>«Agregar a la pantalla de inicio»</b>.</li>
            <li>Confirma. Abre la app desde el ícono nuevo.</li>
          </ol>
          <small className="hint">Si abriste esta liga desde WhatsApp, ábrela en <b>Chrome</b> (menú ⋮ → «Abrir en Chrome»).</small>
        </div>)}
      <button className="btn sm o" style={{ minHeight: 44, marginTop: 14 }} onClick={inst.omitir}>Continuar sin instalar</button>
    </div>
  )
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

  if (inst.pedir) return <PedirInstalar inst={inst} />
  if (estado.cargando) return <div className="app" style={{ justifyContent: 'center', textAlign: 'center' }}>Abriendo…</div>
  if (!estado.sesion) return <Acceso onListo={cargar} enLinea={enLinea} pendiente={estado.pendiente} />

  const s = estado.sesion
  const revisa = ['administrador', 'supervisor'].includes(s.rol)
  const TABS = [['contar', 'Contar', '📷'], ['ritmo', 'Mi ritmo', '⏱'], ['venta', 'Venta', '🧾'], ...(revisa ? [['avance', 'Avance', '📊']] : []), ...(s.rol === 'administrador' ? [['complemento', 'Agregar', '➕']] : [])]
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
        {tab === 'contar' && <Contar />}
        {tab === 'venta' && <Venta />}
        {tab === 'ritmo' && <><h2>{revisa ? 'Productividad' : 'Mi ritmo de captura'}</h2><Productividad /></>}
        {tab === 'avance' && revisa && <Avance />}
        {tab === 'complemento' && s.rol === 'administrador' && <Complemento conTitulo />}
      </main>
      <nav className="tabs" aria-label="Pantallas">
        {TABS.map(([k, n, i]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><span style={{ fontSize: 20 }}>{i}</span>{n}</button>)}
      </nav>
    </div>
  )
}
