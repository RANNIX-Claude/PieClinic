/**
 * Sucursal activa: la elegida en el encabezado si la persona tiene acceso a ella. Quien solo tiene UNA sucursal trabaja siempre en esa
 * (el encabezado se la muestra fija, sin selector). null = todas mis sucursales.
 */
export function resolverSedeActiva(elegida, sedes) {
  const lista = sedes ?? []
  if (lista.length === 1) return lista[0].id
  return elegida && lista.some(s => s.id === elegida) ? elegida : null
}

/**
 * De qué sucursales son las piezas que ve la persona, para no decir «todas» a quien la base solo le entrega las suyas (RLS `puede_sede`).
 * `sedes` = las accesibles; `asignadas` = perfil.sedes (vacío = todas); `elegida` = nombre de la sucursal a la que se limitó la consulta.
 */
export function alcanceExistencia(sedes, asignadas, elegida) {
  if (elegida) return `solo en ${elegida}`
  const lista = sedes ?? []
  if (lista.length === 1) return `solo en ${lista[0].nombre}`
  return asignadas?.length ? `en tus ${lista.length} sucursales` : 'en todas las sucursales'
}
