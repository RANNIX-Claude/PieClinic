// Sesión de la PWA «Actualización de sucursales»: correo y contraseña (una vez; el teléfono conserva la sesión renovable). Llave propia pf-inv-auth:
// no pisa la sesión de escritorio (/app/) ni la de Auditoría (/aud/). Quién eres y qué ves lo decide la base (rol + funciones invm_*), no esta pantalla.
import { supabase } from '../../src/lib/supabase.js'
import { rpc } from '../../src/lib/api.js'

export async function entrar(correo, clave) {
  const { error } = await supabase.auth.signInWithPassword({ email: correo.trim().toLowerCase(), password: clave })
  if (error) throw new Error(/invalid|credentials/i.test(error.message) ? 'Correo o contraseña incorrectos. Si ya te registraste, Administración debe aprobar tu cuenta.' : error.message)
}
export const salir = () => supabase.auth.signOut()

/** Quién soy: { usuario, rol, nombre } o { pendiente: true }. El perfil inactivo no se puede leer: se interpreta como «pendiente de aprobación». */
export async function quienSoy() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return null
  const { data: p } = await supabase.from('perfiles').select('rol,nombre,activo').eq('id', session.user.id).maybeSingle()
  if (!p || p.activo === false) return { pendiente: true, email: session.user.email }
  return { usuario: session.user, rol: p.rol, nombre: p.nombre }
}

/** Contexto de captura: sucursal, conteo abierto, zona. Devuelve { error } con el motivo si todavía no puede contar. */
export async function contexto() {
  const r = await rpc('invm_contexto')
  return r.error ? { error: r.error.message } : { ctx: r.data }
}
