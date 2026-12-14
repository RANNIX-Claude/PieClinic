// Equivalencias entre sucursales: el mismo artículo que dos sucursales capturaron con ID distinto.
// Pasa sobre todo con lo que no trae código del proveedor («Producto sin código» genera un INT- distinto en cada
// sucursal) o con un código leído con un dígito distinto. Se comparan SOLO los productos que están en una sucursal
// y no en la otra, y se califica el parecido:
//   · nombre: palabras significativas (sin «de», «para», …), que coinciden si son iguales o comparten las
//     primeras letras (rodillera / rodilleras, elastica / elasticas); la primera palabra significativa debe coincidir
//   · precio: igual o muy cercano suma; muy distinto resta
//   · marca y modelo iguales suman; talla distinta (CH contra GDE) descarta: es otro producto
//   · código casi igual (uno o dos dígitos distintos) suma mucho; sin código del proveedor suma poco
// El sistema solo SUGIERE; una persona confirma y se fusionan con producto_fusionar.
import { normalizarTexto, estadoCodigo } from '../textoProducto.js'

const num = v => (v == null || v === '' ? null : Number(v))
const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'sin', 'y', 'en', 'por', 'a', 'al', 'pieza', 'piezas', 'pza', 'pzas', 'marca', 'clave', 'sat', 'modelo', 'id', 'prod'])
const TALLAS = new Set(['xch', 'ch', 'chico', 'chica', 'md', 'm', 'med', 'mediano', 'mediana', 'gde', 'g', 'grande', 'xg', 'xgde', 'xxg', 'eg', 'extra', 'unitalla', 'unica', 's', 'l', 'xl', 'xxl', 'xs'])
const LADOS = { izq: 'izq', izquierda: 'izq', izquierdo: 'izq', der: 'der', derecha: 'der', derecho: 'der' }
const NORM_TALLA = { chico: 'ch', chica: 'ch', s: 'ch', xs: 'xch', m: 'md', med: 'md', mediano: 'md', mediana: 'md', g: 'gde', gd: 'gde', grande: 'gde', l: 'gde', xl: 'xg', xgde: 'xg', eg: 'xg', xxl: 'xxg', xxgde: 'xxg', unica: 'unitalla', unitalla: 'unitalla' }

/** Talla del campo del producto en forma común (XXL = XXG, G = GDE, M = MD); vacío si no tiene o es «sin talla». */
export function tallaCampo(t) {
  const x = normalizarTexto(t).replace(/\s+/g, '')
  if (!x || x === 'sintalla' || x === 'na') return ''
  return NORM_TALLA[x] ?? x
}

/** Palabras significativas del nombre, en orden, y las tallas que menciona. */
export function palabras(nombre) {
  const ws = normalizarTexto(nombre).split(' ').filter(Boolean)
  const tallas = new Set(), lados = new Set(), sig = []
  for (const w of ws) {
    if (LADOS[w]) { lados.add(LADOS[w]); continue }
    if (TALLAS.has(w)) { tallas.add(NORM_TALLA[w] ?? w); continue }
    if (VACIAS.has(w) || /^\d+$/.test(w) || w.length < 2) continue
    sig.push(w)
  }
  return { sig, tallas, lados }
}

const raiz = w => w.slice(0, Math.max(4, Math.min(6, w.length - 1)))   // «rodilleras» y «rodillera» → «rodill»
const casan = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(raiz(b)) || b.startsWith(raiz(a))))

/** Parecido del nombre 0–1: palabras significativas que casan / las del nombre más largo. */
export function parecidoNombre(a, b) {
  const A = palabras(a), B = palabras(b)
  if (!A.sig.length || !B.sig.length) return { sim: 0, primera: false, tallaDistinta: false }
  const usadas = new Set()
  let n = 0
  for (const w of A.sig) {
    const j = B.sig.findIndex((v, i) => !usadas.has(i) && casan(w, v))
    if (j >= 0) { usadas.add(j); n++ }
  }
  const tallaDistinta = (A.tallas.size > 0 && B.tallas.size > 0 && ![...A.tallas].some(t => B.tallas.has(t)))
    || (A.lados.size > 0 && B.lados.size > 0 && ![...A.lados].some(t => B.lados.has(t)))   // izquierda contra derecha
  return { sim: n / Math.max(A.sig.length, B.sig.length), primera: casan(A.sig[0], B.sig[0]), tallaDistinta }
}

/** Posiciones en que difieren dos códigos numéricos del mismo largo (null si no se pueden comparar). */
export function posicionesDistintas(a, b) {
  const x = String(a ?? ''), y = String(b ?? '')
  if (!/^\d{6,}$/.test(x) || !/^\d{6,}$/.test(y) || x.length !== y.length) return null
  const pos = []
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) pos.push(i)
  return pos
}
/** Dígitos distintos entre dos códigos numéricos del mismo largo (null si no se pueden comparar). */
export const digitosDistintos = (a, b) => posicionesDistintas(a, b)?.length ?? null

const sinCodigoProveedor = f => { const c = String(f.codigo ?? ''); return !c || /^(PROV-)?INT-/i.test(c) || /^(PROV-)?INT-/i.test(String(f.sku ?? '')) || c.startsWith('2') && c.length === 13 }
const precioEn = (f, sede) => { const s = (f.sedes ?? []).find(x => x.sede_id === sede); return num(s?.precio) > 0 ? num(s.precio) : num(f.precio_catalogo) > 0 ? num(f.precio_catalogo) : null }

/** Califica la pareja (a en sedeA, b en sedeB). → { puntos, motivos } o null si no se parecen. */
export function calificar(a, b, sedeA, sedeB) {
  const { sim, primera, tallaDistinta } = parecidoNombre(a.nombre, b.nombre)
  const ta = tallaCampo(a.talla), tb = tallaCampo(b.talla)
  if (tallaDistinta || (ta && tb && ta !== tb)) return null
  if (!primera || sim < 0.5) return null
  const motivos = []
  let p = Math.round(sim * 60)
  motivos.push(`Nombre ${Math.round(sim * 100)} % parecido`)
  const pos = posicionesDistintas(a.codigo, b.codigo), dig = pos?.length ?? null
  const ambosValidos = a.codigo && b.codigo && a.codigo !== b.codigo && estadoCodigo(a.codigo, a.sku).estado === 'valido' && estadoCodigo(b.codigo, b.sku).estado === 'valido'
  if (ambosValidos) {
    // Dos códigos de proveedor válidos y distintos son, en principio, dos productos. Si solo cambian los últimos dígitos son
    // variantes consecutivas del mismo fabricante (talla, lado, color): no se proponen. Si cambian pocos dígitos a mitad del
    // código puede ser una mala lectura de la foto que por casualidad cuadra con el dígito verificador: se propone para revisar.
    if (pos && pos.every(i => i >= String(a.codigo).length - 3)) return null
    if (dig == null || dig > 3) return null
    p += 15; motivos.push(`Códigos válidos que difieren en ${dig} dígitos a mitad del código: posible mala lectura, revisar la foto`)
  } else {
    if (dig != null && dig <= 2) { p += 25; motivos.push(`Código casi igual (${dig} dígito${dig === 1 ? '' : 's'} distinto${dig === 1 ? '' : 's'}): posible mala lectura`) }
    const sa = sinCodigoProveedor(a), sb = sinCodigoProveedor(b)
    if (sa || sb) { p += 10; motivos.push(sa && sb ? 'Ninguno trae código del proveedor' : 'Uno no trae código del proveedor') }
    else if (estadoCodigo(a.codigo, a.sku).estado !== 'valido' || estadoCodigo(b.codigo, b.sku).estado !== 'valido') { p += 5; motivos.push('Un código no pasa la verificación: pudo leerse mal') }
  }
  const pa = precioEn(a, sedeA), pb = precioEn(b, sedeB)
  if (pa && pb) {
    const dif = Math.abs(pa - pb) / Math.max(pa, pb)
    if (dif === 0) { p += 20; motivos.push('Mismo precio') }
    else if (dif <= 0.1) { p += 12; motivos.push('Precio casi igual') }
    else if (dif <= 0.25) { p += 4; motivos.push('Precio parecido') }
    else if (dif > 0.5) { p -= 15; motivos.push('Precio muy distinto') }
  }
  const ma = normalizarTexto(a.marca), mb = normalizarTexto(b.marca)
  if (ma && mb) { if (ma === mb) { p += 8; motivos.push('Misma marca') } else p -= 8 }
  const moa = normalizarTexto(a.modelo), mob = normalizarTexto(b.modelo)
  if (moa && mob && moa === mob) { p += 15; motivos.push('Mismo modelo') }
  return { puntos: Math.max(0, Math.min(100, p)), motivos }
}

/**
 * Parejas probables entre lo que solo tiene la sucursal A y lo que solo tiene la B.
 * → [{ a, b, puntos, motivos, mejor }] ordenado de más a menos parecido; `mejor` = es la mejor pareja de ambos lados.
 */
export function equivalenciasSucursales(filas, sedeA, sedeB, { umbral = 50 } = {}) {
  const en = (f, s) => (f.sedes ?? []).some(x => x.sede_id === s)
  const vivos = (filas ?? []).filter(f => f.estado !== 'pausado')
  const soloA = vivos.filter(f => en(f, sedeA) && !en(f, sedeB))
  const soloB = vivos.filter(f => en(f, sedeB) && !en(f, sedeA))
  const pares = []
  for (const a of soloA) for (const b of soloB) {
    const c = calificar(a, b, sedeA, sedeB)
    if (c && c.puntos >= umbral) pares.push({ a, b, ...c })
  }
  pares.sort((x, y) => y.puntos - x.puntos || String(x.a.nombre).localeCompare(String(y.a.nombre), 'es'))
  // asignación uno a uno (voraz): la mejor pareja de cada producto
  const ocupA = new Set(), ocupB = new Set()
  for (const p of pares) {
    p.mejor = !ocupA.has(p.a.id) && !ocupB.has(p.b.id)
    if (p.mejor) { ocupA.add(p.a.id); ocupB.add(p.b.id) }
  }
  return pares
}
