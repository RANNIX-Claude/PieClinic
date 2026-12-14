// Permiso de fotografías del catálogo (migración 374): Administración o quien tenga la función «fotos_catalogo» en su perfil.
// La autoridad real es el RLS (piefirme_app.puede_fotos_catalogo); esto solo decide qué se muestra.
import { useApp } from '../../context/AppContext'

export const puedeFotos = (perfil, rol, soloLectura) => !soloLectura && (rol === 'administrador' || (perfil?.funciones ?? []).includes('fotos_catalogo'))

export function usePuedeFotos() {
  const { perfil, rol, soloLectura } = useApp()
  return puedeFotos(perfil, rol, soloLectura)
}

/** Normaliza lo que se pega como URL: recorta, quita espacios y acepta solo http/https. Devuelve null si no es una liga. */
export function limpiarUrl(texto) {
  const t = String(texto ?? '').trim().replace(/\s+/g, '')
  if (!/^https?:\/\/[^/]+\.[^/]+/i.test(t) || t.length > 2000) return null
  try { return new URL(t).toString() } catch { return null }
}
