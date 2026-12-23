// «Agregar artículo» de Caja: listas cerradas, parecidos del catálogo y qué falta para guardar. Lógica pura, sin React. (migración 561)
import { plano } from './criteriosProductos.js'

const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'sin', 'en', 'por', 'una', 'uno', 'y', 'o', 'a'])
const raiz = w => (w.length > 5 && /[^aeiou]es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w)
const palabras = t => plano(t).split(/[^a-z0-9ñ]+/).filter(w => w.length > 1 && !VACIAS.has(w)).map(raiz)

/** Valores distintos de un campo del catálogo para un combo. Si uno está escrito de varias formas (MEDIPAR / Medipar), sale una vez: la más usada. */
export function valoresDe(productos, campo, omitir = []) {
  const fuera = new Set(omitir.map(plano)), m = new Map()
  for (const p of productos ?? []) {
    const v = String(p[campo] ?? '').trim(), k = plano(v)
    if (!k || fuera.has(k)) continue
    if (!m.has(k)) m.set(k, {})
    m.get(k)[v] = (m.get(k)[v] ?? 0) + 1
  }
  return [...m.values()].map(f => Object.entries(f).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))[0][0]).sort((a, b) => a.localeCompare(b, 'es'))
}

/**
 * Productos del catálogo parecidos a lo que se está dando de alta: { filas, total }. Primero el del código exacto; luego los que comparten al menos
 * 6 de cada 10 palabras del nombre escrito (sin importar orden, acentos ni plural), de más a menos parecido y, si empatan, antes los que hay aquí.
 */
export function parecidosAlta(productos, { nombre = '', codigo = '' } = {}, existencia = () => null, max = 5) {
  const cod = plano(codigo), buscadas = [...new Set(palabras(nombre))]
  const exactos = [], otros = []
  const conNombre = buscadas.join('').length >= 4
  for (const p of productos ?? []) {
    if (cod && [p.codigo_barras, p.sku, p.clave_alterna].some(c => plano(c) === cod)) { exactos.push(p); continue }
    if (!conNombre) continue
    const suyas = palabras([p.nombre, p.modelo, p.marca, p.talla, p.color].filter(Boolean).join(' '))
    // la última palabra puede ir a medias mientras se escribe
    const comunes = buscadas.filter((b, i) => suyas.some(s => s === b || (b.length > 2 && s.startsWith(b) && (i === buscadas.length - 1 || b.length > 4)))).length
    const grado = comunes / buscadas.length
    if (comunes && grado >= 0.6) otros.push({ p, grado, sobra: suyas.length - comunes, aqui: Number(existencia(p) ?? 0) > 0 ? 0 : 1 })
  }
  otros.sort((a, b) => b.grado - a.grado || a.aqui - b.aqui || a.sobra - b.sobra)
  const todos = [...exactos, ...otros.map(x => x.p)]
  return { filas: todos.slice(0, max), total: todos.length, exacto: exactos.length > 0 }
}

/** Lo que falta para guardar, o null. SIN_TIPO = «no está en la lista»: se acepta, y Administración lo clasifica después. */
export const SIN_TIPO = 'sin_tipo'
export function faltaAltaCaja(f, existente = false) {
  if (!existente) {
    if (!String(f.nombre ?? '').trim()) return 'Escribe el nombre'
    if (!f.tipo) return 'Elige el tipo de producto'
    if (!f.categoria) return 'Elige la línea'
    if (!(Number(f.precio) > 0)) return 'Falta el precio de venta'
  }
  const n = Number(f.piezas)
  return Number.isInteger(n) && n >= 1 ? null : 'Indica cuántas piezas hay (entero, 1 o más)'
}
