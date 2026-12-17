// Altas y cambios de usuarios de una clínica (pantalla 44; clon de admin-usuarios.js de IRP adaptado al esquema multi-clínica).
// Quien llama debe ser Administrador activo de SU clínica; todo se limita a perfiles de esa organización.
// invitar / reenviar → RPC invitacion_crear (token de un solo uso, hash en BD) y devuelve el enlace; el envío por correo queda pendiente (sin proveedor de correo).
// cambiar_rol / cambiar_sedes / activar / desactivar → actualiza perfiles con la service_role, después de validar la organización del objetivo.
// crear / editar_datos / eliminar → SOLO el Superadministrador (rannix_staff): alta directa con contraseña (sin invitación ni correo), datos personales y baja definitiva.
// Variables (solo servidor): SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
import { randomInt } from 'node:crypto'
import { json, identificar, leerCuerpo, rpc, rest, entorno, origenSitio } from './_lib/comun.js'

const ROLES = ['administrador', 'podologo', 'operario', 'encargado', 'supervisor', 'inventarista']
const FUNCIONES = ['caja', 'recepcion_mercancia', 'podologia', 'encargado', 'fotos_catalogo']   // perfiles.funciones (073; fotos_catalogo: 374)
const SOLO_SUPERADMIN = ['crear', 'editar_datos', 'eliminar']
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
/** Contraseña temporal legible (sin 0/O/1/l/I) para entregarla una sola vez. */
const claveTemporal = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from({ length: 12 }, () => a[randomInt(a.length)]).join('') }

export default async req => {
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })
  const { url, anon, service } = entorno()
  if (!service) return json(503, { error: 'SUPABASE_SERVICE_ROLE_KEY no configurada en el servidor' })
  const quien = await identificar(req)
  if (quien.error) return json(quien.status, { error: quien.error })
  const { perfil } = quien
  if (!perfil?.activo || perfil.rol !== 'administrador') return json(403, { error: 'Solo el Administrador de la clínica gestiona usuarios' })
  const b = await leerCuerpo(req)
  if (!b) return json(400, { error: 'JSON inválido' })
  const org = perfil.organizacion_id
  const admin = { url, llave: service, token: service }

  // la clínica no puede estar suspendida (solo lectura)
  const o = await rest(admin, 'GET', `/rest/v1/organizaciones?id=eq.${org}&select=estado`)
  if (['suspendida', 'baja'].includes(o.data?.[0]?.estado)) return json(403, { error: 'La clínica está en modo solo lectura' })

  const sedesValidas = async sedes => {
    if (!sedes?.length) return true
    const ids = sedes.map(s => String(s)).filter(s => /^[0-9a-f-]{36}$/i.test(s))
    if (ids.length !== sedes.length) return false
    const r = await rest(admin, 'GET', `/rest/v1/sedes?organizacion_id=eq.${org}&id=in.(${ids.join(',')})&select=id`)
    return Array.isArray(r.data) && r.data.length === ids.length
  }

  if (SOLO_SUPERADMIN.includes(b.accion) && !quien.rannix) return json(403, { error: 'Solo el Superadministrador puede dar de alta, editar los datos o eliminar usuarios' })
  const authAdmin = (metodo, id, cuerpo) => fetch(`${url}/auth/v1/admin/users${id ? `/${id}` : ''}`, { method: metodo, headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
  const msgAuth = async r => { const t = await r.text(); try { const j = JSON.parse(t); return j.msg || j.message || j.error_description || t } catch { return t } }
  const texto = (v, max = 120) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

  // Alta directa: crea la cuenta con contraseña (correo ya confirmado, sin enviar nada) y su perfil en la clínica del Superadministrador.
  if (b.accion === 'crear') {
    const email = texto(b.email, 200)?.toLowerCase()
    const nombre = texto(b.nombre)
    if (!email || !EMAIL.test(email)) return json(400, { error: 'Correo inválido' })
    if (!nombre) return json(400, { error: 'Falta el nombre' })
    if (!ROLES.includes(b.rol)) return json(400, { error: 'Rol inválido' })
    const sedes = Array.isArray(b.sedes) ? [...new Set(b.sedes.map(String))] : []
    if (!(await sedesValidas(sedes))) return json(400, { error: 'Alguna sede no pertenece a la clínica' })
    if (b.rol === 'inventarista' && sedes.length !== 1) return json(400, { error: 'El inventarista necesita exactamente una sucursal' })
    const funciones = Array.isArray(b.funciones) ? [...new Set(b.funciones.map(String))] : []
    if (funciones.some(x => !FUNCIONES.includes(x))) return json(400, { error: 'Función inválida' })
    const generada = typeof b.clave !== 'string' || !b.clave
    const clave = generada ? claveTemporal() : b.clave
    if (clave.length < 6 || clave.length > 72) return json(400, { error: 'La contraseña debe tener entre 6 y 72 caracteres' })
    const yaHay = await rest(admin, 'GET', `/rest/v1/perfiles?email=ilike.${encodeURIComponent(email)}&select=id`)
    if (Array.isArray(yaHay.data) && yaHay.data.length) return json(409, { error: 'Ya existe un usuario con ese correo' })
    const c = await authAdmin('POST', null, { email, password: clave, email_confirm: true })
    if (!c.ok) { const m = await msgAuth(c); return json(409, { error: /already|registered|exists/i.test(m) ? 'Ese correo ya tiene una cuenta' : `No se pudo crear la cuenta: ${m}` }) }
    const nuevo = await c.json()
    const p = await rest(admin, 'POST', '/rest/v1/perfiles', { id: nuevo.id, organizacion_id: org, rol: b.rol, nombre, apellidos: texto(b.apellidos), email, telefono: texto(b.telefono, 30), sedes, funciones, activo: true })
    if (!p.ok) { await authAdmin('DELETE', nuevo.id); return json(400, { error: `No se pudo crear el perfil: ${p.error}` }) }
    await rpc(quien.ctx, 'registrar_bitacora', { p_accion: 'crear', p_entidad: 'perfiles', p_entidad_id: nuevo.id, p_detalle: { via: 'usuarios-admin', accion: 'crear', email, rol: b.rol, sedes, clave_generada: generada }, p_sede: null })
    await rest(admin, 'POST', '/rest/v1/sa_operaciones', { organizacion_id: org, usuario_id: perfil.id, entidad: 'usuario', accion: 'usuario_crear', registro_id: nuevo.id, etiqueta: `${nombre} <${email}>`, frase: texto(b.frase, 500), despues: { email, rol: b.rol, sedes, funciones } })
    return json(200, { data: { id: nuevo.id, email, nombre, rol: b.rol, ...(generada ? { clave } : {}) } })
  }

  if (b.accion === 'invitar' || b.accion === 'reenviar') {
    if (!ROLES.includes(b.rol) && b.accion === 'invitar') return json(400, { error: 'Rol inválido' })
    if (b.accion === 'reenviar') {
      // revoca la pendiente anterior y crea otra con los mismos datos (el token en claro solo existe al crearlo)
      const prev = await rest(admin, 'GET', `/rest/v1/invitaciones?id=eq.${encodeURIComponent(b.invitacion_id)}&organizacion_id=eq.${org}&select=id,email,nombre,rol,sedes,estado`)
      const inv = prev.data?.[0]
      if (!inv) return json(404, { error: 'Invitación no encontrada' })
      await rpc(quien.ctx, 'invitacion_revocar', { p_invitacion: inv.id })
      b.email = inv.email; b.nombre = inv.nombre; b.rol = inv.rol; b.sedes = inv.sedes
    }
    if (!(await sedesValidas(b.sedes))) return json(400, { error: 'Alguna sede no pertenece a la clínica' })
    const r = await rpc(quien.ctx, 'invitacion_crear', { p_email: b.email, p_rol: b.rol, p_sedes: b.sedes ?? [], p_nombre: b.nombre ?? null })
    if (!r.ok) return json(400, { error: r.error })
    return json(200, { data: { ...r.data, enlace: `${origenSitio(req)}/app/aceptar-invitacion?token=${encodeURIComponent(r.data.token)}`, correo_enviado: false } })
  }

  // acciones sobre un usuario existente de la MISMA clínica
  const objetivo = await rest(admin, 'GET', `/rest/v1/perfiles?id=eq.${encodeURIComponent(b.usuario_id)}&organizacion_id=eq.${org}&select=id,rol,activo`)
  // Si la consulta misma falla (llave de servicio incorrecta, esquema sin permisos…) se dice la causa real, no un «no encontrado» engañoso
  if (!objetivo.ok) return json(502, { error: `No se pudo consultar el usuario en la base (${objetivo.status}): ${objetivo.error}. Revisa SUPABASE_SERVICE_ROLE_KEY y los permisos del esquema ${process.env.DB_SCHEMA || process.env.VITE_DB_SCHEMA || 'piefirme'}.` })
  const u = objetivo.data?.[0]
  if (!u) return json(404, { error: 'Usuario no encontrado en tu clínica' })
  const eliminaAdmin = (cambio) => cambio && u.rol === 'administrador' && u.activo
  const otrosAdmins = async () => {
    const r = await rest(admin, 'GET', `/rest/v1/perfiles?organizacion_id=eq.${org}&rol=eq.administrador&activo=eq.true&id=neq.${u.id}&select=id`)
    return Array.isArray(r.data) ? r.data.length : 0
  }
  // Datos personales (nombre, apellidos, teléfono, cédula, correo). Cambiar el correo cambia también el de acceso.
  if (b.accion === 'editar_datos') {
    const cambios = {}
    if ('nombre' in b) { cambios.nombre = texto(b.nombre); if (!cambios.nombre) return json(400, { error: 'El nombre no puede quedar vacío' }) }
    if ('apellidos' in b) cambios.apellidos = texto(b.apellidos)
    if ('telefono' in b) cambios.telefono = texto(b.telefono, 30)
    if ('cedula' in b) cambios.cedula = texto(b.cedula, 30)
    if ('email' in b) {
      const email = texto(b.email, 200)?.toLowerCase()
      if (!email || !EMAIL.test(email)) return json(400, { error: 'Correo inválido' })
      const dup = await rest(admin, 'GET', `/rest/v1/perfiles?email=ilike.${encodeURIComponent(email)}&id=neq.${u.id}&select=id`)
      if (Array.isArray(dup.data) && dup.data.length) return json(409, { error: 'Ese correo ya lo usa otro usuario' })
      const r = await authAdmin('PUT', u.id, { email, email_confirm: true })
      if (!r.ok) return json(400, { error: `No se pudo cambiar el correo de acceso: ${await msgAuth(r)}` })
      cambios.email = email
    }
    if (!Object.keys(cambios).length) return json(400, { error: 'No hay cambios' })
    const r = await rest(admin, 'PATCH', `/rest/v1/perfiles?id=eq.${u.id}&organizacion_id=eq.${org}`, cambios)
    if (!r.ok) return json(400, { error: r.error })
    await rpc(quien.ctx, 'registrar_bitacora', { p_accion: 'actualizar', p_entidad: 'perfiles', p_entidad_id: u.id, p_detalle: { via: 'usuarios-admin', accion: 'editar_datos', ...cambios }, p_sede: null })
    await rest(admin, 'POST', '/rest/v1/sa_operaciones', { organizacion_id: org, usuario_id: perfil.id, entidad: 'usuario', accion: 'usuario_editar', registro_id: u.id, etiqueta: cambios.nombre ?? cambios.email ?? null, frase: texto(b.frase, 500), despues: cambios })
    return json(200, { data: r.data?.[0] ?? null })
  }
  // Baja definitiva: borra la cuenta y su perfil. Si ya tiene historial (ventas, bitácora…) la base lo impide: entonces se desactiva.
  if (b.accion === 'eliminar') {
    if (u.id === perfil.id) return json(409, { error: 'No puedes eliminar tu propia cuenta' })
    if (u.rol === 'administrador' && u.activo && !(await otrosAdmins())) return json(409, { error: 'La clínica debe conservar al menos un Administrador activo' })
    const antes = await rest(admin, 'GET', `/rest/v1/perfiles?id=eq.${u.id}&select=nombre,email,rol`)
    const r = await authAdmin('DELETE', u.id)
    if (!r.ok) return json(409, { error: `No se pudo eliminar (probablemente ya tiene historial). Desactívalo en su lugar. Detalle: ${await msgAuth(r)}` })
    const quedo = await rest(admin, 'GET', `/rest/v1/perfiles?id=eq.${u.id}&select=id`)
    if (Array.isArray(quedo.data) && quedo.data.length) return json(409, { error: 'La cuenta se borró pero su perfil tiene historial y se conserva; desactívalo.' })
    await rpc(quien.ctx, 'registrar_bitacora', { p_accion: 'eliminar', p_entidad: 'perfiles', p_entidad_id: u.id, p_detalle: { via: 'usuarios-admin', accion: 'eliminar', ...(antes.data?.[0] ?? {}) }, p_sede: null })
    await rest(admin, 'POST', '/rest/v1/sa_operaciones', { organizacion_id: org, usuario_id: perfil.id, entidad: 'usuario', accion: 'usuario_eliminar', registro_id: u.id, etiqueta: antes.data?.[0]?.email ?? null, frase: texto(b.frase, 500), antes: antes.data?.[0] ?? null })
    return json(200, { data: { ok: true } })
  }
  // Restablecer la contraseña de un usuario de la clínica (cuentas con correo ficticio, que no pueden recibir el correo de recuperación).
  // Solo el Administrador de la clínica; la contraseña nueva nunca se guarda en la bitácora.
  if (b.accion === 'restablecer_clave') {
    const clave = typeof b.clave === 'string' ? b.clave : ''
    if (clave.length < 6 || clave.length > 72) return json(400, { error: 'La contraseña debe tener entre 6 y 72 caracteres' })
    const r = await fetch(`${url}/auth/v1/admin/users/${u.id}`, { method: 'PUT', headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: clave }) })
    if (!r.ok) { const t = await r.text(); let m = t; try { m = JSON.parse(t).msg || JSON.parse(t).message || t } catch { /* texto plano */ } return json(400, { error: `No se pudo cambiar la contraseña: ${m}` }) }
    await rpc(quien.ctx, 'registrar_bitacora', { p_accion: 'actualizar', p_entidad: 'perfiles', p_entidad_id: u.id, p_detalle: { via: 'usuarios-admin', accion: 'restablecer_clave' }, p_sede: null })
    return json(200, { data: { ok: true } })
  }
  let cambios
  if (b.accion === 'cambiar_rol') { if (!ROLES.includes(b.rol)) return json(400, { error: 'Rol inválido' }); cambios = { rol: b.rol }; if (b.rol !== 'administrador' && eliminaAdmin(true) && !(await otrosAdmins())) return json(409, { error: 'La clínica debe conservar al menos un Administrador activo' }) }
  else if (b.accion === 'cambiar_sedes') { if (!(await sedesValidas(b.sedes))) return json(400, { error: 'Alguna sede no pertenece a la clínica' }); cambios = { sedes: b.sedes ?? [] } }
  else if (b.accion === 'cambiar_funciones') {
    const f = Array.isArray(b.funciones) ? [...new Set(b.funciones.map(String))] : null
    if (!f || f.some(x => !FUNCIONES.includes(x))) return json(400, { error: 'Función inválida' })
    cambios = { funciones: f }
  }
  else if (b.accion === 'activar') cambios = { activo: true }
  else if (b.accion === 'desactivar') {
    if (u.id === perfil.id) return json(409, { error: 'No puedes desactivar tu propia cuenta' })
    if (eliminaAdmin(true) && !(await otrosAdmins())) return json(409, { error: 'La clínica debe conservar al menos un Administrador activo' })
    cambios = { activo: false }
  } else return json(400, { error: 'Acción no permitida' })

  const r = await rest(admin, 'PATCH', `/rest/v1/perfiles?id=eq.${u.id}&organizacion_id=eq.${org}`, cambios)
  if (!r.ok) return json(400, { error: r.error })
  await rpc(quien.ctx, 'registrar_bitacora', { p_accion: 'actualizar', p_entidad: 'perfiles', p_entidad_id: u.id, p_detalle: { via: 'usuarios-admin', accion: b.accion, ...cambios }, p_sede: null })
  return json(200, { data: r.data?.[0] ?? null })
}
