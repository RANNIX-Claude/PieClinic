/**
 * Sucursal activa: la elegida en el encabezado si la persona tiene acceso a ella. Quien solo tiene UNA sucursal trabaja siempre en esa
 * (el encabezado se la muestra fija, sin selector). null = todas mis sucursales.
 */
export function resolverSedeActiva(elegida, sedes) {
  const lista = sedes ?? []
  if (lista.length === 1) return lista[0].id
  return elegida && lista.some(s => s.id === elegida) ? elegida : null
}
