// Búsqueda de cliente por nombre completo, teléfono o expediente. El servidor solo sabe buscar UNA frase en cada columna, así que «Laura Méndez Ruiz»
// no encontraba a nadie (ninguna columna contiene la frase entera) y la cajera daba de alta un duplicado, con lo que el monedero quedaba partido.
// Aquí: se pide al servidor la palabra más larga y se filtra en el navegador que estén TODAS las palabras (sin acentos ni mayúsculas).
/** ¿Lo escrito es un folio de monedero? «MON-000012», «mon 12» (453). */
export const pareceFolioMonedero = t => /^\s*mon[\s-]*\d+\s*$/i.test(String(t ?? ''))

const norm = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export const palabrasBusqueda = texto => norm(texto).replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter(Boolean)

/**
 * La palabra que se manda al servidor. El servidor NO ignora acentos, así que se prefiere la más larga SIN acentos tal como se escribió («Laura Méndez Ruiz»
 * → «Laura»); si todas llevan acento, va la más larga como se escribió. Los dígitos de un teléfono se juntan («55 1234 5601» → «5512345601»).
 */
export function terminoServidor(texto) {
  const p = palabrasBusqueda(texto)
  if (p.length && p.every(w => /^\d+$/.test(w))) return p.join('')
  const crudas = String(texto ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const largo = xs => [...xs].sort((a, b) => b.length - a.length)[0] ?? ''
  return largo(crudas.filter(w => norm(w) === w.toLowerCase())) || largo(crudas)
}

/** ¿El cliente tiene todas las palabras escritas (en nombre, apellidos, teléfono o expediente)? */
export function coincideCliente(c, texto) {
  const p = palabrasBusqueda(texto)
  if (!p.length) return true
  const hay = norm([c.nombre_completo, c.nombre, c.apellido_paterno, c.apellido_materno, c.numero_expediente].filter(Boolean).join(' '))
  const tel = String(c.telefono_celular ?? '').replace(/\D/g, '')
  if (p.every(w => /^\d+$/.test(w))) return tel.includes(p.join('')) || p.every(w => hay.includes(w))
  return p.every(w => hay.includes(w) || (/^\d+$/.test(w) && tel.includes(w)))
}
