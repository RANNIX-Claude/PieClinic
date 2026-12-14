// Parte pura de los catálogos de la clínica (sin red): constantes, respaldo y opciones del combo. Ver catalogosClinica.js.
export const CAT_TALLA = 'talla_producto'
export const CAT_COLOR = 'color_producto'
export const CAT_ZONA = 'zona_cuerpo'   // migración 434
/** Respaldo si el catálogo aún no existe en la base (antes de la 407) o no hay señal la primera vez. */
export const RESPALDO = {
  [CAT_TALLA]: ['Sin talla', 'XCH', 'CH', 'MD', 'GD', 'XG', 'XXG', 'Única'].map(n => ({ nombre: n })),
  [CAT_ZONA]: ['Cabeza y cuello', 'Hombro', 'Brazo y codo', 'Muñeca y mano', 'Columna y espalda', 'Tórax y abdomen', 'Cadera y muslo', 'Rodilla', 'Pierna y tobillo', 'Pie', 'Movilidad y traslado', 'Equipo y diagnóstico', 'Varias zonas / general'].map(n => ({ nombre: n })),
  [CAT_COLOR]: ['Negro', 'Blanco', 'Beige', 'Piel', 'Gris', 'Azul', 'Azul marino', 'Rojo', 'Rosa', 'Morado', 'Verde', 'Café', 'Multicolor'].map(n => ({ nombre: n })),
}

const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

/**
 * Opciones del combo: los valores del catálogo (etiqueta «CH · Chica» si hay descripción) y, si el valor actual no está
 * en el catálogo (dato viejo capturado a mano), se agrega al principio marcado «(fuera de catálogo)» para no perderlo.
 */
export function opcionesCombo(lista, actual) {
  const ops = (lista ?? []).map(v => ({ value: v.nombre, label: v.descripcion && norm(v.descripcion) !== norm(v.nombre) ? `${v.nombre} · ${v.descripcion}` : v.nombre }))
  const a = String(actual ?? '').trim()
  if (a && !ops.some(o => norm(o.value) === norm(a))) ops.unshift({ value: a, label: `${a} (fuera de catálogo)` })
  return ops
}
/** El valor del catálogo que corresponde a lo escrito (sin importar mayúsculas ni acentos), o null. */
export function valorDelCatalogo(lista, texto) {
  const t = norm(texto)
  return t ? (lista ?? []).find(v => norm(v.nombre) === t)?.nombre ?? null : null
}

