// Registro de un inventarista por la LIGA de su sucursal (pública: el token de la liga es la credencial).
//   GET  ?liga=<token>                                  → { data: { sede } }  (para saludar en la pantalla; nada más)
//   POST { liga, nombre, telefono, email, password }    → crea la cuenta en auth.users y el perfil INACTIVO con rol inventarista (invm_liga_consumir).
// Administración lo aprueba después (invm_usuario_resolver). La contraseña viaja solo por HTTPS a esta función y no se guarda.
import { json, leerCuerpo, rpc, entorno } from './_lib/comun.js'

export default async req => {
  const { url, service } = entorno()
  if (!url || !service) return json(503, { error: 'El servidor no está configurado (faltan variables de entorno).' })
  const admin = { url, llave: service, token: service }

  if (req.method === 'GET') {
    const liga = new URL(req.url).searchParams.get('liga') || ''
    if (liga.length < 20) return json(400, { error: 'Liga inválida' })
    const r = await rpc(admin, 'invm_liga_ver', { p_token: liga })
    if (!r.ok || !r.data) return json(410, { error: 'La liga no es válida o venció. Pide otra a Administración.' })
    return json(200, { data: r.data })
  }
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const b = await leerCuerpo(req)
  if (!b || typeof b.liga !== 'string' || b.liga.length < 20) return json(400, { error: 'Liga inválida' })
  const nombre = String(b.nombre ?? '').trim()
  const email = String(b.email ?? '').trim().toLowerCase()
  if (nombre.length < 2) return json(400, { error: 'Escribe tu nombre' })
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: 'Escribe un correo válido' })
  if (typeof b.password !== 'string' || b.password.length < 10) return json(400, { error: 'La contraseña debe tener al menos 10 caracteres' })

  const v = await rpc(admin, 'invm_liga_ver', { p_token: b.liga })
  if (!v.ok || !v.data) return json(410, { error: 'La liga no es válida o venció. Pide otra a Administración.' })

  const c = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST', headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: b.password, email_confirm: true }),
  })
  const u = await c.json().catch(() => ({}))
  if (!c.ok || !u.id) return json(409, { error: /already|registered|exists/i.test(JSON.stringify(u)) ? 'Ese correo ya tiene una cuenta.' : 'No se pudo crear la cuenta.' })

  const r = await rpc(admin, 'invm_liga_consumir', { p_token: b.liga, p_user_id: u.id, p_nombre: nombre, p_telefono: String(b.telefono ?? '').trim() || null, p_email: email })
  if (!r.ok) {   // sin cuenta huérfana
    await fetch(`${url}/auth/v1/admin/users/${u.id}`, { method: 'DELETE', headers: { apikey: service, Authorization: `Bearer ${service}` } })
    return json(409, { error: r.error || 'No se pudo completar el alta' })
  }
  return json(200, { data: { sede: v.data.sede, pendiente: true } })
}
