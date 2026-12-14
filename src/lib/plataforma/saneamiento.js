// Matriz de productos por sucursal, posibles duplicados y reporte de saneamiento del catálogo (pedido del dueño, 2026-12-13; migración 430).
// Lógica pura sobre los renglones de inv_matriz_productos (un renglón por producto; `sedes` = lo capturado en cada sucursal).
// Regla de negocio: el precio es del PRODUCTO, no de la sucursal. Dos precios distintos del mismo producto son SIEMPRE un error de captura.
import { normalizarTexto, erroresOrtografia, limpiarNombre, idioma, estadoCodigo, sugerirCodigo } from '../textoProducto.js'

const num = v => (v == null || v === '' ? null : Number(v))

/** Precios distintos (> 0) capturados por las sucursales, ordenados. */
export const preciosSucursal = f => [...new Set((f.sedes ?? []).map(s => num(s.precio)).filter(p => p > 0))].sort((a, b) => a - b)

/** Discrepancia de precio entre sucursales: { min, max, dif, pct } o null si coinciden. */
export function discrepancia(f) {
  const p = preciosSucursal(f)
  if (p.length < 2) return null
  const min = p[0], max = p[p.length - 1]
  return { min, max, dif: Math.round((max - min) * 100) / 100, pct: Math.round(((max - min) / min) * 1000) / 10, precios: p }
}

/** Precio de referencia del producto: el del catálogo; si no hay, el único capturado; si hay varios, el más frecuente. */
export function precioReferencia(f) {
  if (num(f.precio_catalogo) > 0) return num(f.precio_catalogo)
  const p = (f.sedes ?? []).map(s => num(s.precio)).filter(x => x > 0)
  if (!p.length) return null
  const cuenta = new Map(); for (const x of p) cuenta.set(x, (cuenta.get(x) ?? 0) + 1)
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
}

/** ¿Tiene foto? (alguna captura con foto o imagen en el catálogo) */
export const tieneFoto = f => !!f.imagen_catalogo || (f.sedes ?? []).some(s => s.foto || s.foto_atras)
/** Pendiente de precio: sin precio de catálogo y sin precio capturado en ninguna sucursal (lo decide la base: precio_pendiente). */
export const pendientePrecio = f => f.precio_pendiente === true || (!(num(f.precio_catalogo) > 0) && !preciosSucursal(f).length)
/** Grupo para comparar precios: el tipo de producto o, si no tiene, la línea. */
export const grupoPrecio = f => f.tipo_producto || (f.categoria && f.categoria !== 'Por clasificar' ? f.categoria : null)

const mediana = xs => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

/** Mediana de precio por grupo (tipo o línea), solo con grupos de 3 o más productos con precio. */
export function estadisticasPrecio(filas) {
  const g = new Map()
  for (const f of filas ?? []) { const k = grupoPrecio(f), p = precioReferencia(f); if (k && p > 0) { if (!g.has(k)) g.set(k, []); g.get(k).push(p) } }
  return new Map([...g.entries()].filter(([, v]) => v.length >= 3).map(([k, v]) => [k, { mediana: mediana(v), n: v.length }]))
}

/**
 * ¿El precio es sospechoso? (amarillo, NO bloquea). Devuelve { motivo, mediana } o null.
 *  · menor a $50 en un grupo cuya mediana es de cientos
 *  · fuera del rango razonable del grupo: menos de un tercio o más del triple de la mediana
 *  · igual al número del modelo (el error de la muñequera: «WT-025» capturado como $25)
 */
export function precioSospechoso(f, stats) {
  const p = precioReferencia(f)
  if (!(p > 0)) return null
  const dig = String(f.modelo ?? '').match(/\d+/g)?.map(Number) ?? []
  if (dig.includes(p)) return { motivo: `El precio ($${p}) es el número del modelo ${f.modelo}`, mediana: null }
  const s = stats?.get(grupoPrecio(f))
  if (!s) return null
  if (p < 50 && s.mediana >= 200) return { motivo: `$${p} es menor a $50 y en «${grupoPrecio(f)}» la mediana es $${Math.round(s.mediana)}`, mediana: s.mediana }
  if (p < s.mediana / 3) return { motivo: `Muy por debajo de su grupo «${grupoPrecio(f)}» (mediana $${Math.round(s.mediana)})`, mediana: s.mediana }
  if (p > s.mediana * 3) return { motivo: `Muy por encima de su grupo «${grupoPrecio(f)}» (mediana $${Math.round(s.mediana)})`, mediana: s.mediana }
  return null
}

/** Palabras frecuentes del propio catálogo (≥ 3 apariciones): también cuentan como correctas al revisar ortografía. */
export function vocabularioCatalogo(nombres, minimo = 3) {
  const c = new Map()
  for (const n of nombres ?? []) for (const w of new Set(normalizarTexto(n).split(' '))) if (w.length >= 4 && !/\d/.test(w)) c.set(w, (c.get(w) ?? 0) + 1)
  return new Set([...c.entries()].filter(([, k]) => k >= minimo).map(([w]) => w))
}

/** Problemas del nombre: ortografía, todo en mayúsculas, en inglés. → { problemas: [texto], sugerencia } o null */
export function revisarNombre(nombre, { extra } = {}) {
  const n = String(nombre ?? '').trim()
  if (!n) return null
  const problemas = []
  const errores = erroresOrtografia(n, { extra })
  if (errores.length) problemas.push(`Ortografía: ${errores.map(e => `«${e.palabra}» → «${e.sugerencia}»`).join(', ')}`)
  const letras = n.replace(/[^\p{L}]/gu, '')
  if (letras.length >= 6 && letras === letras.toUpperCase()) problemas.push('Todo en MAYÚSCULAS')
  if (idioma(n) < 0) problemas.push('En inglés')
  if (!problemas.length) return null
  const l = limpiarNombre(n, { extra })
  return { problemas, sugerencia: l.nombre !== n ? l.nombre : null, original: l.original }
}

// ───────────────────────────── duplicados ─────────────────────────────
const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'sin', 'y', 'en', 'por', 'talla', 'pieza', 'piezas', 'pza', 'pzas', 'unitalla'])
const fichas = t => new Set(normalizarTexto(t).split(' ').filter(w => w && !VACIAS.has(w)))
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i) }
const sinCodigoConfiable = f => ['interno', 'sin_codigo', 'por_confirmar'].includes(f.codigo_estado ?? estadoCodigo(f.codigo, f.sku).estado)
const skuProveedor = f => !!f.sku && !/^(PROV-)?INT-/i.test(String(f.sku)) && !/-FUS-/i.test(String(f.sku))
/** ¿Dos códigos son el mismo con un dígito perdido al inicio? (502276687471 y 7502276687471) */
export const codigoCasiIgual = (a, b) => { const x = String(a ?? ''), y = String(b ?? ''); return !!x && !!y && x !== y && /^\d+$/.test(x + y) && (x.endsWith(y) || y.endsWith(x)) && Math.abs(x.length - y.length) === 1 }

/**
 * Posibles duplicados (NO se unifican solos: una persona confirma).
 *  · Mismo código = mismo producto: eso ya lo hace la matriz (un renglón por código).
 *  · Sin código confiable (interno, sin código o por confirmar): similitud del nombre normalizado + misma marca + mismo modelo.
 *  · Códigos casi iguales (uno perdió el primer dígito).
 * → [{ a, b, puntos (0-100), motivos: [texto] }] ordenados del más probable al menos.
 */
export function posiblesDuplicados(filas, { umbral = 60 } = {}) {
  const fs_ = (filas ?? []).filter(f => f.estado !== 'pausado').map(f => ({ f, t: fichas(f.nombre), m: normalizarTexto(f.marca), mo: normalizarTexto(f.modelo), ta: normalizarTexto(f.talla) }))
  const salida = []
  for (let i = 0; i < fs_.length; i++) for (let j = i + 1; j < fs_.length; j++) {
    const A = fs_[i], B = fs_[j]
    if (A.f.codigo && A.f.codigo === B.f.codigo) continue
    const casi = codigoCasiIgual(A.f.codigo, B.f.codigo)
    if (!casi && !sinCodigoConfiable(A.f) && !sinCodigoConfiable(B.f)) continue
    if (!casi && skuProveedor(A.f) && skuProveedor(B.f) && normalizarTexto(A.f.sku) !== normalizarTexto(B.f.sku)) continue   // SKU de proveedor distinto (CAM-INF / CAM-GDE) = variante distinta
    if (A.ta && B.ta && A.ta !== B.ta && A.ta !== 'sin talla' && B.ta !== 'sin talla') continue   // distinta talla = distinto producto
    const sim = jaccard(A.t, B.t)
    const motivos = []
    let p = Math.round(sim * 70)
    if (sim >= 0.5) motivos.push(`Nombre parecido (${Math.round(sim * 100)} %)`)
    if (A.m && A.m === B.m) { p += 15; motivos.push('Misma marca') }
    if (A.mo && A.mo === B.mo) { p += 20; motivos.push('Mismo modelo') }
    if (casi) { p = Math.max(p, 90); motivos.push('El código de uno es el del otro sin el primer dígito') }
    if (p >= umbral && (sim >= 0.5 || casi || (A.mo && A.mo === B.mo))) salida.push({ a: A.f, b: B.f, puntos: Math.min(100, p), motivos })
  }
  return salida.sort((x, y) => y.puntos - x.puntos)
}

/** Cuál conservar al fusionar: el que tiene código válido, luego precio de catálogo, luego más sucursales, luego el más antiguo. */
export function sugerirConservar(a, b) {
  const pts = f => (estadoCodigo(f.codigo, f.sku).estado === 'valido' ? 8 : 0) + (num(f.precio_catalogo) > 0 ? 4 : 0) + (f.estado === 'activo' ? 2 : 0) + (f.sedes?.length ?? 0) * 0.1
  const pa = pts(a), pb = pts(b)
  if (pa !== pb) return pa > pb ? a : b
  return String(a.creado_en ?? '') <= String(b.creado_en ?? '') ? a : b
}

// ───────────────────────────── reporte de saneamiento ─────────────────────────────
/**
 * Reporte único sobre lo ya capturado, sin volver a capturar nada.
 * → { sinPrecio, precioSospechoso, sinFoto, codigos, nombres, discrepancias, duplicados, resumen }
 *   cada sección es una lista de { f (renglón de la matriz), detalle, sugerencia? }
 */
export function reporteSaneamiento(filas, { vocabulario } = {}) {
  const fl = (filas ?? []).filter(f => f.estado !== 'pausado')
  const stats = estadisticasPrecio(fl)
  const extra = vocabulario ?? vocabularioCatalogo(fl.map(f => f.nombre))
  // hermanos de un código: los válidos de la misma marca (o, sin marca, todos los válidos)
  const validos = fl.filter(f => estadoCodigo(f.codigo, f.sku).estado === 'valido')
  const porMarca = new Map(); for (const f of validos) { const k = normalizarTexto(f.marca) || '·'; if (!porMarca.has(k)) porMarca.set(k, []); porMarca.get(k).push(f.codigo) }
  const todos = validos.map(f => f.codigo)
  const r = { sinPrecio: [], precioSospechoso: [], sinFoto: [], codigos: [], nombres: [], discrepancias: [] }
  for (const f of fl) {
    if (pendientePrecio(f)) r.sinPrecio.push({ f, detalle: 'Sin precio de catálogo ni precio capturado' })
    const sos = precioSospechoso(f, stats)
    if (sos) r.precioSospechoso.push({ f, detalle: sos.motivo, precio: precioReferencia(f) })
    if (!tieneFoto(f)) r.sinFoto.push({ f, detalle: 'Capturado sin fotografía: no se puede verificar nombre ni precio' })
    const ec = estadoCodigo(f.codigo, f.sku)
    if (ec.estado === 'por_confirmar') {
      const herm = porMarca.get(normalizarTexto(f.marca) || '·') ?? todos
      const s = sugerirCodigo(f.codigo, herm.length ? herm : todos) ?? sugerirCodigo(f.codigo, todos)
      r.codigos.push({ f, detalle: `${ec.tipo}: no cumple EAN-13 ni UPC-A`, sugerencia: s?.sugerencia ?? null, motivo: s?.motivo ?? 'Sin corrección segura: confirmar con la caja' })
    }
    const nom = revisarNombre(f.nombre, { extra })
    if (nom) r.nombres.push({ f, detalle: nom.problemas.join(' · '), sugerencia: nom.sugerencia })
    const d = discrepancia(f)
    if (d) r.discrepancias.push({ f, detalle: `Precios ${d.precios.map(p => `$${p}`).join(' / ')} · diferencia $${d.dif} (${d.pct} %)`, ...d })
  }
  const duplicados = posiblesDuplicados(fl)
  return { ...r, duplicados, resumen: { productos: fl.length, sinPrecio: r.sinPrecio.length, precioSospechoso: r.precioSospechoso.length, sinFoto: r.sinFoto.length, codigos: r.codigos.length, nombres: r.nombres.length, discrepancias: r.discrepancias.length, duplicados: duplicados.length } }
}

// ───────────────────────────── filtros de la matriz ─────────────────────────────
/** Filtra la matriz: { discrepancia, pendiente, sinFoto, categoria, sede, capturo, texto } */
export function filtrarMatriz(filas, q = {}) {
  const t = normalizarTexto(q.texto)
  return (filas ?? []).filter(f => {
    if (q.discrepancia && !discrepancia(f)) return false
    if (q.pendiente && !pendientePrecio(f)) return false
    if (q.sinFoto && tieneFoto(f)) return false
    if (q.categoria && (grupoPrecio(f) ?? 'Sin clasificar') !== q.categoria) return false
    if (q.sede && !(f.sedes ?? []).some(s => s.sede_id === q.sede)) return false
    if (q.capturo && f.creado_por !== q.capturo && !(f.sedes ?? []).some(s => s.capturo === q.capturo)) return false
    if (t && !`${f.nombre_normalizado ?? normalizarTexto(f.nombre)} ${f.codigo ?? ''} ${f.sku ?? ''} ${normalizarTexto(f.marca)} ${normalizarTexto(f.modelo)} ${f.folio ?? ''}`.includes(t)) return false
    return true
  })
}
