// Búsqueda de tickets por nombre del cliente o por folio (Caja › Tickets del día): para devolver o consultar una compra sin saber qué día fue.
import { palabrasBusqueda, coincideCliente } from './buscarCliente.js'

const VARIANTES = { a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]' }

/** Un folio lleva números; un nombre no. */
export const pareceFolioTicket = texto => /\d/.test(String(texto ?? ''))
const limpiarFolio = t => String(t ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '')

/** Con menos de 2 letras (o números) no se busca. */
export const busquedaValida = texto => palabrasBusqueda(texto).join('').length >= 2

/**
 * Filtros para `leer('prp_ventas')`. El servidor no ignora acentos, así que «mendez» se manda como m[eé]nd[eé]z: encuentra a Méndez y a Mendez.
 * Se manda la palabra más larga; las demás se revisan en el navegador con `coincideTicket`.
 */
export function filtrosTicket(texto) {
  if (pareceFolioTicket(texto)) return { folio: { ilike: `%${limpiarFolio(texto)}%` } }
  const larga = [...palabrasBusqueda(texto)].sort((a, b) => b.length - a.length)[0] ?? ''
  return { paciente_nombre: { regexIMatch: larga.replace(/[aeioun]/g, c => VARIANTES[c]) } }
}

export const coincideTicket = (v, texto) => pareceFolioTicket(texto)
  ? limpiarFolio(v.folio).includes(limpiarFolio(texto))
  : coincideCliente({ nombre_completo: v.paciente_nombre }, texto)
