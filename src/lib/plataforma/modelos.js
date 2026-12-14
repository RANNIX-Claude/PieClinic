// Gran producto (modelo) con variantes de COLOR y TALLA: lógica pura (sin red) del alta, de la consulta y de la matriz colores × tallas.
// Espeja las funciones SQL de la migración 332 (abreviaturas y SKU) para que la vista previa del alta muestre EXACTAMENTE lo que la base va a crear.
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const SIN_ACENTO = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u', ñ: 'n' }
const sinAcento = t => String(t ?? '').toLowerCase().replace(/[áéíóúüñ]/g, c => SIN_ACENTO[c])

/** Texto libre → valor limpio (sin espacios dobles); null si queda vacío. */
export const limpiarValor = t => { const v = String(t ?? '').trim().replace(/\s+/g, ' '); return v === '' ? null : v }

/** Abreviatura para el SKU: sin acentos ni símbolos, en mayúsculas (largo opcional). */
export const abrevVariante = (t, largo) => { const x = sinAcento(t).replace(/[^a-z0-9]/g, ''); return (largo ? x.slice(0, largo) : x).toUpperCase() }

/** SKU de una variante: MODELO-COL-TALLA (el color a 3 letras; la talla completa, con «.» → «-»). */
export const skuVariante = (codigo, color, talla) => [
  abrevVariante(codigo), abrevVariante(color, 3), sinAcento(talla).replace(/[^a-z0-9.]/g, '').toUpperCase().replace(/\./g, '-'),
].filter(Boolean).join('-')

/** Nombre de la variante tal como lo guarda la base: «Modelo · Color · Talla». */
export const nombreVariante = (nombre, color, talla) => [nombre, color, talla].filter(x => x != null && x !== '').join(' · ')

const ORDEN_LETRAS = ['UNICA', 'ÚNICA', 'XXS', 'XS', 'CH', 'S', 'M', 'G', 'L', 'XG', 'XL', 'XXG', 'XXL', 'XXXL']
/** Orden natural de tallas: letras en su escala (CH, M, G, XG…) y números de menor a mayor (26 antes que 26.5 y que 27). */
export function compararTallas(a, b) {
  const A = String(a ?? '').toUpperCase(), B = String(b ?? '').toUpperCase()
  const na = Number(A.replace(',', '.')), nb = Number(B.replace(',', '.'))
  const aNum = A !== '' && Number.isFinite(na), bNum = B !== '' && Number.isFinite(nb)
  if (aNum && bNum) return na - nb
  if (aNum !== bNum) return aNum ? 1 : -1          // letras primero, números después
  const ia = ORDEN_LETRAS.indexOf(A), ib = ORDEN_LETRAS.indexOf(B)
  if (ia >= 0 && ib >= 0) return ia - ib
  if (ia >= 0 !== ib >= 0) return ia >= 0 ? -1 : 1
  return A.localeCompare(B, 'es')
}
export const ordenarTallas = lista => [...lista].sort(compararTallas)

/** Quita repetidos sin distinguir mayúsculas y respeta la primera escritura. */
export function unicos(lista) {
  const vistos = new Set(), salida = []
  for (const x of lista) { const v = limpiarValor(x); if (v && !vistos.has(v.toLowerCase())) { vistos.add(v.toLowerCase()); salida.push(v) } }
  return salida
}

/**
 * Combinaciones color × talla de un modelo según sus ejes, con el SKU propuesto. Evita repetir SKU dentro del lote y contra `existentes` (Set de SKU en mayúsculas).
 * Devuelve [{ color, talla, sku, clave }] ordenadas por color (en el orden dado) y talla (natural).
 */
export function generarVariantes({ codigo, ejeColor, ejeTalla, colores = [], tallas = [], existentes = new Set() }) {
  const cols = ejeColor ? unicos(colores) : [null]
  const tals = ejeTalla ? ordenarTallas(unicos(tallas)) : [null]
  const usados = new Set([...existentes].map(s => String(s).toUpperCase()))
  const salida = []
  for (const color of cols) for (const talla of tals) {
    const base = skuVariante(codigo, color, talla); let sku = base, n = 1
    while (usados.has(sku.toUpperCase())) { n += 1; sku = `${base}-${n}` }
    usados.add(sku.toUpperCase())
    salida.push({ color, talla, sku, clave: `${(color ?? '').toLowerCase()}|${(talla ?? '').toLowerCase()}` })
  }
  return salida
}

/** Valida el alta de un modelo antes de mandarla: devuelve la lista de problemas (vacía = lista para guardar). */
export function validarAlta({ codigo, nombre, ejeColor, ejeTalla, precioBase }, variantes) {
  const e = []
  if (!limpiarValor(codigo)) e.push('Falta el ID del modelo.')
  if (!limpiarValor(nombre)) e.push('Falta el nombre del modelo.')
  if (!ejeColor && !ejeTalla) e.push('Elige al menos un eje de variante: color, talla o ambos.')
  if (precioBase !== '' && precioBase != null && !(num(precioBase) >= 0)) e.push('El precio base no es válido.')
  if (!variantes.length) e.push('No hay variantes por crear: agrega al menos un color o una talla.')
  const skus = new Map()
  for (const v of variantes) {
    const s = String(v.sku ?? '').trim().toUpperCase()
    if (!s) e.push(`Falta el SKU de ${[v.color, v.talla].filter(Boolean).join(' / ')}.`)
    else if (skus.has(s)) e.push(`El SKU ${v.sku} está repetido.`)
    skus.set(s, true)
    if (v.precio !== '' && v.precio != null && !(num(v.precio) >= 0)) e.push(`El precio de ${v.sku} no es válido.`)
  }
  return e
}

/**
 * Agrupa las filas de `modelo_existencias` (una por variante × sucursal; sede_id nulo = variante sin sucursal) por MODELO.
 * → [{ clave, modelo_id, codigo, nombre, marca, categoria, sedes:[{id,nombre}], variantes:[{ producto_id, sku, codigo_barras, color, talla, precio, hereda, porSede:{sede:existencia}, minimos:{}, maximos:{}, ubicaciones:{} }] }]
 */
export function agruparModelos(filas) {
  const grupos = new Map()
  for (const r of filas) {
    const clave = r.modelo_id ?? `p:${r.producto_id}`
    if (!grupos.has(clave)) grupos.set(clave, { clave, modelo_id: r.modelo_id ?? null, codigo: r.modelo_codigo, nombre: r.modelo_nombre, marca: r.marca, categoria: r.categoria, variantes: new Map(), sedes: new Map() })
    const g = grupos.get(clave)
    if (!g.variantes.has(r.producto_id)) g.variantes.set(r.producto_id, { producto_id: r.producto_id, sku: r.sku, codigo_barras: r.codigo_barras, color: r.color, talla: r.talla, nombre: r.nombre, precio: r.precio_lista == null ? null : num(r.precio_lista), hereda: !!r.precio_hereda, porSede: {}, minimos: {}, maximos: {}, ubicaciones: {} })
    if (r.sede_id) {
      const v = g.variantes.get(r.producto_id)
      v.porSede[r.sede_id] = num(r.existencia); v.minimos[r.sede_id] = num(r.minimo); v.maximos[r.sede_id] = r.maximo == null ? null : num(r.maximo); v.ubicaciones[r.sede_id] = r.ubicacion ?? ''
      g.sedes.set(r.sede_id, { id: r.sede_id, nombre: r.sede_nombre })
    }
  }
  return [...grupos.values()].map(g => ({
    ...g, sedes: [...g.sedes.values()].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es')),
    variantes: [...g.variantes.values()].sort((a, b) => String(a.color ?? '').localeCompare(String(b.color ?? ''), 'es') || compararTallas(a.talla, b.talla) || String(a.sku).localeCompare(String(b.sku))),
  }))
}

export const totalVariante = (v, sedeId) => (sedeId ? num(v.porSede[sedeId]) : Object.values(v.porSede).reduce((a, b) => a + b, 0))

/** Filtra las variantes de un modelo por color, talla y sucursal (la sucursal deja solo las variantes que se manejan ahí). */
export function filtrarVariantes(variantes, { color = '', talla = '', sedeId = '', soloConExistencia = false } = {}) {
  return variantes.filter(v => (!color || v.color === color) && (!talla || v.talla === talla)
    && (!sedeId || sedeId in v.porSede) && (!soloConExistencia || totalVariante(v, sedeId) > 0))
}

/**
 * Matriz colores × tallas de un modelo: celdas con la existencia por sucursal y total. `sedeId` limita a una sucursal.
 * → { colores:[], tallas:[], celda(color, talla) → variante|undefined, totalColor(color), totalTalla(talla), total }
 */
export function matrizColorTalla(variantes, sedeId = '') {
  const colores = [...new Set(variantes.map(v => v.color ?? ''))]
  const tallas = ordenarTallas([...new Set(variantes.map(v => v.talla ?? ''))])
  const mapa = new Map(variantes.map(v => [`${v.color ?? ''}|${v.talla ?? ''}`, v]))
  const celda = (c, t) => mapa.get(`${c ?? ''}|${t ?? ''}`)
  const t = v => (v ? totalVariante(v, sedeId) : 0)
  return {
    colores, tallas, celda,
    totalColor: c => tallas.reduce((a, x) => a + t(celda(c, x)), 0),
    totalTalla: x => colores.reduce((a, c) => a + t(celda(c, x)), 0),
    total: variantes.reduce((a, v) => a + t(v), 0),
  }
}

/** «Negro 26: 3 en Centenario + 7 en Valle de Chalco» (solo las sucursales con existencia; «sin existencia» si no hay). */
export function textoExistencia(v, sedes) {
  const partes = sedes.filter(s => num(v.porSede[s.id]) > 0).map(s => `${num(v.porSede[s.id])} en ${s.nombre}`)
  const etiqueta = [v.color, v.talla].filter(Boolean).join(' ') || v.sku
  return `${etiqueta}: ${partes.length ? partes.join(' + ') : 'sin existencia'}`
}

/** Rango de precios de un modelo para mostrarlo en la lista («$1,200», «$1,150 – $1,300» o null). */
export function rangoPrecios(variantes) {
  const p = variantes.map(v => v.precio).filter(x => x != null && x > 0)
  return p.length ? { min: Math.min(...p), max: Math.max(...p) } : null
}
