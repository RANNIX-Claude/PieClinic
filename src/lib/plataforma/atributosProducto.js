// Validación de atributos del producto contra su descripción (talla, color y marca), sin IA: reglas repetibles.
// Lee lo que dice el nombre («RODILLERA ELÁSTICA CHICA NEGRA MARCA: SC SUPER CONFORT») y lo compara con lo capturado en los
// campos. Cada atributo queda en uno de estos estados:
//   ok        el campo dice lo mismo que la descripción
//   formato   es lo mismo pero escrito distinto (G → GD, XXL → XXG, MEDIPAR → Medipar): se sugiere la forma del catálogo
//   falta     la descripción lo dice y el campo está vacío
//   distinta  la descripción dice una cosa y el campo otra (CHICA en el nombre y MD en la talla)
//   ambigua   la descripción menciona más de un valor (CH/MD): lo decide una persona
//   sin_dato  la descripción no lo dice: no hay nada que validar
// La pantalla es «Revisión de atributos» (/productos/atributos).
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const palabras = s => norm(s).replace(/[^a-z0-9.]+/g, ' ').trim().split(' ').filter(Boolean)

// ───────────── talla ─────────────
// Valor del catálogo (talla_producto, migración 422) para cada forma de escribirla.
const TALLA = {
  xch: 'XCH', xs: 'XCH', extrachica: 'XCH', extrachico: 'XCH',
  ch: 'CH', chica: 'CH', chico: 'CH', s: 'CH', small: 'CH', pequena: 'CH', pequeno: 'CH',
  md: 'MD', m: 'MD', med: 'MD', mediana: 'MD', mediano: 'MD', medium: 'MD',
  gd: 'GD', g: 'GD', gde: 'GD', grande: 'GD', l: 'GD', large: 'GD',
  xg: 'XG', xl: 'XG', xgd: 'XG', xgde: 'XG', extragrande: 'XG',
  xxg: 'XXG', xxl: 'XXG', '2xl': 'XXG', xxgde: 'XXG', '2xg': 'XXG',
  unitalla: 'Única', unica: 'Única', unico: 'Única', uni: 'Única', universal: 'Única',
  'sin talla': 'Sin talla', sintalla: 'Sin talla',
}
// Palabras que solo cuentan como talla si van solas (no «m» de metros tras un número, ni «g» de gramos).
const CORTAS = new Set(['s', 'm', 'g', 'l'])

/** Forma de catálogo de una talla escrita a mano («G» → «GD», «XXL» → «XXG»); null si no se reconoce. */
export function tallaCanonica(t) {
  const x = norm(String(t ?? '').split('·')[0]).replace(/[\s.-]+/g, '')   // «Única · 12*24»: la talla es lo de antes del punto
  if (!x) return null
  if (TALLA[x]) return TALLA[x]
  if (/^(2[2-9]|30)(\.5)?$/.test(x)) return x   // calzado
  return null
}

/** Tallas que menciona la descripción, en forma de catálogo (sin repetir). */
// Lo que va entre paréntesis o corchetes con «clave», «Id_Prod» o «P/S» es la clave SAT, no descripción («Clave P/S 42241806»).
const sinClaves = n => String(n ?? '').replace(/[([][^)\]]*(clave|id_?prod|p\/s|sat)[^)\]]*[)\]]/gi, ' ').replace(/\bclave\s*(p\/s|sat)?\s*:?\s*\d+/gi, ' ')
export function tallasEnTexto(nombre) {
  const ws = palabras(sinClaves(nombre)), out = new Set()
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], antes = ws[i - 1] ?? '', despues = ws[i + 1] ?? ''
    if (w === 'extra' && (despues === 'grande' || despues === 'chica' || despues === 'chico')) { out.add(despues === 'grande' ? 'XG' : 'XCH'); i++; continue }
    if ((w === 'talla' || w === 'no' || w === 'num' || w === 'numero') && /^(2[2-9]|30)(\.5)?$/.test(despues)) { out.add(despues); i++; continue }
    if (CORTAS.has(w) && (/\d$/.test(antes) || (i < ws.length - 1 && antes !== 'talla'))) continue   // una sola letra (S, M, G, L) solo vale al final o tras «talla»: no «500 g» ni «P/S»
    if ((w === 'unico' || w === 'grande' || w === 'chico') && antes === 'pie') continue   // «pie grande», «pie único»: nombre de la plantilla, no talla
    const t = TALLA[w]
    if (t && t !== 'Sin talla') out.add(t)
  }
  // «CH/MD» llega como dos palabras: queda ambigua (dos valores)
  return [...out]
}

// ───────────── color ─────────────
const COLOR = {
  negro: 'Negro', negra: 'Negro', black: 'Negro',
  blanco: 'Blanco', blanca: 'Blanco', white: 'Blanco',
  beige: 'Beige', piel: 'Piel', natural: 'Piel', crema: 'Crema',
  gris: 'Gris', grey: 'Gris', gray: 'Gris', plata: 'Gris',
  azul: 'Azul', marino: 'Azul marino', rojo: 'Rojo', roja: 'Rojo', vino: 'Vino', guinda: 'Vino',
  rosa: 'Rosa', rosado: 'Rosa', rosada: 'Rosa', morado: 'Morado', morada: 'Morado', lila: 'Morado',
  verde: 'Verde', amarillo: 'Amarillo', amarilla: 'Amarillo', naranja: 'Naranja', cafe: 'Café', marron: 'Café', chocolate: 'Café',
  multicolor: 'Multicolor',
}
/** Forma de catálogo de un color escrito a mano, o null. */
export function colorCanonico(c) {
  const ws = palabras(c)
  if (!ws.length) return null
  if (ws.includes('marino')) return 'Azul marino'
  if (ws.join(' ') === 'sin color') return 'Sin color'
  return COLOR[ws[0]] ?? null
}
/** Colores que menciona la descripción, en forma de catálogo. */
export function coloresEnTexto(nombre) {
  const ws = palabras(sinClaves(nombre)), out = new Set()
  for (let i = 0; i < ws.length; i++) {
    if (ws[i] === 'azul' && ws[i + 1] === 'marino') { out.add('Azul marino'); i++; continue }
    if (ws[i] === 'piel' && i === 0) continue                 // «Piel de…» al inicio no es color
    const c = COLOR[ws[i]]
    if (c && !(c === 'Azul marino' && out.has('Azul marino'))) out.add(c)
  }
  return [...out]
}

// ───────────── marca ─────────────
const distancia = (a, b) => {   // Levenshtein (para TECHNO / TECHONO)
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)])
  for (let j = 1; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[m][n]
}
const llaveMarca = s => norm(s).replace(/[^a-z0-9]/g, '')

/**
 * Marcas del catálogo agrupadas: la forma que más se usa es la buena («Medipar» 618 contra «MEDIPAR» 384).
 * Las que difieren en una letra (TECHNO / TECHONO) se juntan con la más usada.
 * → { lista: [{ nombre, n }], canonica(m) → nombre de la marca buena o null }
 */
export function marcasDelCatalogo(productos) {
  const cuenta = new Map()
  for (const p of productos ?? []) { const m = String(p.marca ?? '').trim(); if (m) cuenta.set(m, (cuenta.get(m) ?? 0) + 1) }
  const grupos = new Map()   // llave -> { forma más usada, n }
  for (const [m, n] of cuenta) {
    const k = llaveMarca(m)
    if (!k) continue
    const g = grupos.get(k) ?? { nombre: m, n: 0, formas: new Map() }
    g.n += n; g.formas.set(m, n)
    if (n > (g.formas.get(g.nombre) ?? 0)) g.nombre = m
    grupos.set(k, g)
  }
  const ks = [...grupos.keys()].sort((a, b) => grupos.get(b).n - grupos.get(a).n)
  const alias = new Map()
  for (const k of ks) {
    if (alias.has(k)) continue
    alias.set(k, k)
    for (const o of ks) if (!alias.has(o) && k.length >= 5 && o.length >= 5 && distancia(k, o) === 1 && grupos.get(o).n < grupos.get(k).n) alias.set(o, k)
  }
  const lista = ks.filter(k => alias.get(k) === k).map(k => ({ nombre: grupos.get(k).nombre, n: [...alias.entries()].filter(([, v]) => v === k).reduce((t, [o]) => t + grupos.get(o).n, 0) }))
  const canonica = m => { const k = llaveMarca(m); if (!k) return null; const a = alias.get(k); return a ? grupos.get(a).nombre : null }
  return { lista, canonica, llaves: ks.filter(k => alias.get(k) === k && k.length >= 3) , grupos, alias }
}

/** Marca que menciona la descripción («MARCA: SC SUPER CONFORT», o el nombre de una marca conocida). */
export function marcaEnTexto(nombre, marcas) {
  if (!nombre || !marcas) return null
  const t = ` ${palabras(nombre).join(' ')} `   // por palabra completa: «Rehab» no es «rehabilitación»
  let mejor = null
  for (const k of marcas.llaves) {
    const g = marcas.grupos.get(k)
    const formas = [...g.formas.keys()].map(f => ` ${palabras(f).join(' ')} `)
    if (k.length >= 4 && formas.some(f => f.trim() && t.includes(f)) && (!mejor || k.length > mejor.length)) mejor = k
  }
  return mejor ? marcas.grupos.get(mejor).nombre : null
}

// ───────────── validación ─────────────
function estado(actual, enTexto, canonicoDe) {
  const a = String(actual ?? '').trim(), c0 = a ? canonicoDe(a) : null
  const ac = c0 && a.startsWith(`${c0} ·`) ? a : c0   // «Única · 12*24» ya está en forma de catálogo (con su medida)
  if (c0 && ac === a && enTexto.length === 1 && enTexto[0] === c0) return { estado: 'ok', sugerida: null, actual: a }
  if (enTexto.length > 1) {
    const partes = a.split(/\s*\/\s*/).map(x => canonicoDe(x) ?? x)
    if (partes.length === enTexto.length && enTexto.every(t => partes.includes(t))) return { estado: 'ok', sugerida: null, actual: a }   // «CH/MD» en los dos lados
  }
  if (enTexto.length > 1) return { estado: 'ambigua', sugerida: null, opciones: enTexto, actual: a }
  const t = enTexto[0] ?? null
  if (!t) return ac && ac !== a ? { estado: 'formato', sugerida: ac, actual: a } : { estado: 'sin_dato', sugerida: null, actual: a }
  if (!a) return { estado: 'falta', sugerida: t, actual: a }
  if ((ac ?? a) === t) return ac && ac !== a ? { estado: 'formato', sugerida: ac, actual: a } : { estado: 'ok', sugerida: null, actual: a }
  return { estado: 'distinta', sugerida: t, actual: a }
}

/** Valida talla, color y marca de un producto contra su descripción. */
export function validarAtributos(p, marcas) {
  const marcaTxt = marcaEnTexto(p.nombre, marcas)
  return {
    talla: estado(p.talla, tallasEnTexto(p.nombre), tallaCanonica),
    color: estado(p.color, coloresEnTexto(p.nombre), colorCanonico),
    marca: estado(p.marca, marcaTxt ? [marcaTxt] : [], m => marcas?.canonica(m) ?? null),
  }
}

export const ESTADOS = {
  ok: { texto: 'Correcto', color: '#15803d', fondo: '#f0fdf4' },
  formato: { texto: 'Escrito distinto', color: '#1d4ed8', fondo: '#eff6ff' },
  falta: { texto: 'Falta', color: '#b45309', fondo: '#fffbeb' },
  distinta: { texto: 'No coincide', color: '#b91c1c', fondo: '#fef2f2' },
  ambigua: { texto: 'Dos valores', color: '#7c3aed', fondo: '#f5f3ff' },
  sin_dato: { texto: '', color: 'var(--muted)', fondo: undefined },
}
/** Peor estado de los tres atributos (para filtrar y ordenar). */
export function resumen(v) {
  const orden = ['distinta', 'ambigua', 'falta', 'formato', 'ok', 'sin_dato']
  return orden.find(e => [v.talla, v.color, v.marca, v.zona].some(x => x?.estado === e)) ?? 'sin_dato'
}
