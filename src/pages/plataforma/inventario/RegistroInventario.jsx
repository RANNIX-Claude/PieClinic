// Pública (sin sesión): destino de la LIGA de una sucursal. La persona deja nombre, teléfono, correo y contraseña; la función servidor
// `invm-registro` crea la cuenta INACTIVA y Administración la aprueba. El token de la liga es la credencial (no se guarda en el navegador).
import { useEffect, useState } from 'react'
import { MarcoAcceso, estiloEtiqueta, estiloInput } from '../../Login'

export default function RegistroInventario() {
  const liga = new URLSearchParams(window.location.search).get('liga') ?? ''
  const [sede, setSede] = useState(null)
  const [f, setF] = useState({ nombre: '', telefono: '', email: '', p1: '', p2: '' })
  const [error, setError] = useState('')
  const [listo, setListo] = useState(false)
  const [cargando, setCargando] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })

  useEffect(() => {
    if (!liga) return
    fetch(`/.netlify/functions/invm-registro?liga=${encodeURIComponent(liga)}`).then(r => r.json().then(j => ({ ok: r.ok, j })))
      .then(({ ok, j }) => (ok ? setSede(j.data?.sede) : setError(j.error || 'La liga no es válida.')))
      .catch(() => setError('No se pudo contactar al servidor. Revisa tu conexión.'))
  }, [liga])

  async function enviar(e) {
    e.preventDefault(); setError('')
    if (f.p1.length < 10) return setError('Usa al menos 10 caracteres en la contraseña.')
    if (f.p1 !== f.p2) return setError('Las contraseñas no coinciden.')
    setCargando(true)
    try {
      const r = await fetch('/.netlify/functions/invm-registro', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liga, nombre: f.nombre, telefono: f.telefono, email: f.email, password: f.p1 }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j.error) setError(j.error || 'No se pudo crear tu cuenta. Intenta de nuevo.')
      else setListo(true)
    } catch { setError('No se pudo contactar al servidor. Revisa tu conexión.') }
    setCargando(false)
  }

  return (
    <MarcoAcceso>
      <h1 style={{ textAlign: 'center', fontSize: 22, fontWeight: 800 }}>Inventario de tu sucursal</h1>
      <p style={{ textAlign: 'center', color: 'var(--muted)', margin: '2px 0 22px' }}>{sede ? `Registro para ${sede}` : 'Registro de personal que cuenta el inventario'}</p>
      {!liga ? (
        <div role="alert" style={{ background: 'var(--bd-a-bg)', color: 'var(--bd-a-fg)', borderRadius: 8, padding: '12px 14px', fontSize: 13 }}>El enlace está incompleto. Pide la liga de nuevo a Administración.</div>
      ) : listo ? (
        <div role="status" style={{ background: 'var(--bd-v-bg)', color: 'var(--green)', borderRadius: 8, padding: '12px 14px', fontSize: 13 }}>
          Listo. Tu cuenta quedó <b>pendiente de aprobación</b>: Administración la revisa y te avisa. Después instala la app <b>Actualización de sucursales</b> abriendo <a href="/inv/" style={{ fontWeight: 700 }}>este enlace</a> en tu celular y entra con tu correo y contraseña.
        </div>
      ) : (
        <form onSubmit={enviar}>
          <label htmlFor="ri-n" style={estiloEtiqueta}>Nombre completo</label>
          <input id="ri-n" value={f.nombre} onChange={set('nombre')} style={estiloInput} autoComplete="name" required />
          <label htmlFor="ri-t" style={estiloEtiqueta}>Teléfono (WhatsApp)</label>
          <input id="ri-t" type="tel" value={f.telefono} onChange={set('telefono')} style={estiloInput} autoComplete="tel" />
          <label htmlFor="ri-e" style={estiloEtiqueta}>Correo</label>
          <input id="ri-e" type="email" value={f.email} onChange={set('email')} style={estiloInput} autoComplete="email" required />
          <label htmlFor="ri-p1" style={estiloEtiqueta}>Contraseña (mínimo 10 caracteres)</label>
          <input id="ri-p1" type="password" autoComplete="new-password" value={f.p1} onChange={set('p1')} style={estiloInput} required />
          <label htmlFor="ri-p2" style={estiloEtiqueta}>Repite la contraseña</label>
          <input id="ri-p2" type="password" autoComplete="new-password" value={f.p2} onChange={set('p2')} style={estiloInput} required />
          {error && <div role="alert" style={{ background: 'var(--bd-r-bg)', color: 'var(--red)', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, marginBottom: 12 }}>{error}</div>}
          <button className="btn" type="submit" disabled={cargando || !sede} style={{ width: '100%', padding: 11, fontSize: 14 }}>{cargando ? 'Enviando…' : 'Solicitar acceso'}</button>
        </form>
      )}
      {!sede && error && !listo && <div role="alert" style={{ marginTop: 12, color: 'var(--red)', fontSize: 12.5 }}>{error}</div>}
    </MarcoAcceso>
  )
}
