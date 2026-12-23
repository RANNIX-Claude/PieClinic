// Criterios de consulta del Catálogo de productos: afinan el universo de productos combinando texto, línea, marca, color,
// talla, estatus, existencia y precio. Lógica pura (sin React) para poder probarla con node --test.
//
// Las listas de opciones son EN CASCADA: cada lista solo ofrece los valores que existen dentro de lo que dejan los demás
// criterios (con su conteo), para que nunca se pueda armar una combinación que de antemano no tiene productos.

export const CRITERIOS_VACIOS = Object.freeze({
  texto: '', tipo: '', zona: '', proveedor: '', departamento: '', linea: '', marca: '', color: '', talla: '',
  estatus: 'activos',      // activos (todo menos pausado) | activo | sin_existencia | provisional | pausado | '' (todos)
  existencia: '',          // '' | con | sin | sede (con existencia en la sucursal activa)
  precio: '',              // '' | con | sin (precio de lista)
  precioMin: '', precioMax: '',
  precioSede: '',          // '' | si | no
  compra: '',              // '' | si (comprado en alguna nota o factura) | no (nunca comprado) — comprasProducto.js
  nota: '',                // id de la nota o factura de compra (compras_documentos)
})

/** Nombre corto de cada criterio para los chips de «criterios aplicados». */
export const ETIQUETAS = {
  texto: 'Texto', tipo: 'Tipo de producto', zona: 'Zona del cuerpo', proveedor: 'Proveedor', departamento: 'Departamento', linea: 'Línea', marca: 'Fabricante (marca)', color: 'Color', talla: 'Talla', estatus: 'Estatus',
  existencia: 'Existencia', precio: 'Precio de lista', precioMin: 'Precio desde', precioMax: 'Precio hasta', precioSede: 'Precio por sucursal',
  compra: 'Compras', nota: 'Nota de compra',
}
export const OPC_ESTATUS = [['activos', 'Activos (sin pausados)'], ['activo', 'Solo activos'], ['sin_existencia', 'Marcados sin existencia'], ['provisional', 'Provisionales'], ['pausado', 'Pausados'], ['', 'Todos']]
export const OPC_EXISTENCIA = [['', 'Existencia: toda'], ['con', 'Con existencia'], ['sin', 'Sin existencia (0)'], ['sede', 'Con existencia en mi sucursal']]
export const OPC_PRECIO = [['', 'Precio: todos'], ['con', 'Con precio de lista'], ['sin', 'Sin precio de lista']]
export const OPC_COMPRA = [['', 'Compras: todos'], ['si', 'Comprados (en nota o factura)'], ['no', 'Nunca comprados']]
export const OPC_PRECIO_SEDE = [['', 'Precio por sucursal: todos'], ['si', 'Con precio por sucursal'], ['no', 'Sin precio por sucursal']]

const CAMPOS_TEXTO = ['tipo_producto', 'nombre', 'sku', 'codigo_barras', 'clave_alterna', 'modelo', 'marca', 'color', 'talla', 'categoria', 'presentacion', 'folio']

/** Minúsculas y sin acentos, para comparar «Férulas» con «ferulas». */
export const plano = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const igual = (a, b) => plano(a) === plano(b)
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v))

/**
 * ¿El producto cumple los criterios?
 * ctx: { precio(p) → precio de venta vigente, existencia(p) → total, existenciaSede(p) → en la sucursal activa,
 *        proveedores(p) → [proveedor actual] (quien se lo vende hoy a la clínica: el de la compra más reciente),
 *        departamento(p) → nombre del departamento }
 * Fabricante y proveedor son cosas distintas: la MARCA es el fabricante (origen); el PROVEEDOR es el mayorista que lo vende.
 * omitir: nombre de un criterio que no se evalúa (para calcular las opciones en cascada de esa lista).
 */
export function cumple(p, c, ctx = {}, omitir = null) {
  const usa = k => k !== omitir && c[k] !== '' && c[k] != null
  if (usa('texto')) {
    const hay = plano(CAMPOS_TEXTO.map(k => p[k]).join(' '))
    // Todas las palabras deben aparecer, en cualquier campo y en cualquier orden: «rodi uni» encuentra «Rodillera … UNIVERSAL».
    if (!plano(c.texto).split(/\s+/).filter(Boolean).every(w => hay.includes(w))) return false
  }
  if (usa('proveedor') && !(ctx.proveedores?.(p) ?? []).some(v => igual(v, c.proveedor))) return false
  if (usa('departamento') && !igual(ctx.departamento?.(p), c.departamento)) return false
  for (const [k, col] of [['tipo', 'tipo_producto'], ['zona', 'zona_cuerpo'], ['linea', 'categoria'], ['marca', 'marca'], ['color', 'color'], ['talla', 'talla']])
    if (usa(k) && !igual(p[col], c[k])) return false
  if (usa('estatus')) {
    if (c.estatus === 'activos' ? p.estado === 'pausado' : p.estado !== c.estatus) return false
  }
  const ex = Number(ctx.existencia?.(p) ?? 0)
  if (usa('existencia')) {
    if (c.existencia === 'con' && !(ex > 0)) return false
    if (c.existencia === 'sin' && ex > 0) return false
    if (c.existencia === 'sede' && !(Number(ctx.existenciaSede?.(p) ?? 0) > 0)) return false
  }
  const precio = Number(ctx.precio?.(p) ?? p.precio_lista ?? 0)
  if (usa('precio')) {
    if (c.precio === 'con' && !(Number(p.precio_lista) > 0)) return false
    if (c.precio === 'sin' && Number(p.precio_lista) > 0) return false
  }
  const min = usa('precioMin') ? num(c.precioMin) : null
  const max = usa('precioMax') ? num(c.precioMax) : null
  if (min != null && !(precio >= min)) return false
  if (max != null && !(precio <= max)) return false
  if (usa('precioSede') && !!p.precio_por_sede !== (c.precioSede === 'si')) return false
  if (usa('compra') && (ctx.compras?.(p)?.length > 0) !== (c.compra === 'si')) return false
  if (usa('nota') && !(ctx.compras?.(p) ?? []).some(n => n.documento_id === c.nota)) return false
  return true
}

export const filtrar = (filas, c, ctx) => filas.filter(p => cumple(p, c, ctx))

/**
 * Búsqueda rápida (campo de arriba de la tabla): parte del nombre, código de barras, SKU o modelo. Todas las palabras deben aparecer,
 * sin importar acentos, orden ni plural («rodilleras» encuentra «Rodillera»). Primero sale el código exacto, luego lo que empieza
 * con lo escrito y después el resto; dentro de cada grupo se conserva el orden recibido.
 * inicio = las palabras cuentan solo desde su principio («anda» → «andadera», no «bandas»); los códigos, por cualquier parte. Si así no hay nada, busca como siempre.
 */
const CAMPOS_RAPIDA = ['nombre', 'modelo', 'sku', 'codigo_barras', 'clave_alterna', 'tipo_producto', 'color', 'talla', 'marca']
const CODIGOS_RAPIDA = ['sku', 'codigo_barras', 'clave_alterna', 'modelo']
const formasPalabra = w => [w, ...(w.length > 5 && /[a-z]s$/.test(w) ? [w.slice(0, -1)] : []), ...(w.length > 6 && /[a-z]es$/.test(w) ? [w.slice(0, -2)] : [])]
const suelto = t => t.replace(/[^a-z0-9]+/g, ' ').trim()
export function busquedaRapida(filas, texto, { inicio = false } = {}) {
  const t = plano(texto)
  if (!t) return filas
  const palabras = t.split(/\s+/).map(formasPalabra)
  const grupos = [[], [], []]
  for (const p of filas) {
    const hay = plano(CAMPOS_RAPIDA.map(k => p[k]).join(' '))
    const enPalabra = inicio ? ` ${suelto(hay)}` : ''
    if (!palabras.every(fs => fs.some(f => (inicio && !/\d/.test(f) ? enPalabra.includes(` ${suelto(f)}`) : hay.includes(f))))) continue
    const cods = CODIGOS_RAPIDA.map(k => plano(p[k])).filter(Boolean)
    const nombre = plano(p.nombre)
    grupos[cods.includes(t) ? 0 : cods.some(c => c.startsWith(t)) || palabras[0].some(f => nombre.startsWith(f)) ? 1 : 2].push(p)
  }
  const r = grupos.flat()
  return inicio && !r.length ? busquedaRapida(filas, texto) : r
}

/** Opciones en cascada de una lista (tipo | proveedor | departamento | linea | marca | color | talla): [{ valor, n }] ordenadas alfabéticamente. */
export function opcionesCascada(filas, c, ctx, criterio) {
  const col = { tipo: 'tipo_producto', zona: 'zona_cuerpo', linea: 'categoria', marca: 'marca', color: 'color', talla: 'talla' }[criterio]
  const valores = criterio === 'proveedor' ? p => ctx.proveedores?.(p) ?? [] : criterio === 'departamento' ? p => [ctx.departamento?.(p)] : p => [p[col]]
  const cuenta = new Map()
  for (const p of filas) {
    if (!cumple(p, c, ctx, criterio)) continue
    for (const v0 of new Set(valores(p).map(v => String(v ?? '').trim()).filter(Boolean))) {
      const k = plano(v0)
      const e = cuenta.get(k)
      if (e) e.n++
      else cuenta.set(k, { valor: v0, n: 1 })
    }
  }
  // El valor elegido siempre se ofrece (con 0 si ya no hay), para que la lista no lo «pierda».
  if (c[criterio] && !cuenta.has(plano(c[criterio]))) cuenta.set(plano(c[criterio]), { valor: c[criterio], n: 0 })
  return [...cuenta.values()].sort((a, b) => a.valor.localeCompare(b.valor, 'es'))
}

/** Métricas del universo filtrado (para la franja de cifras bajo los criterios). */
export function metricas(filas, ctx = {}) {
  const m = { productos: filas.length, conExistencia: 0, sinExistencia: 0, piezas: 0, sinPrecio: 0, valorVenta: 0 }
  for (const p of filas) {
    const ex = Number(ctx.existencia?.(p) ?? 0)
    if (ex > 0) { m.conExistencia++; m.piezas += ex; m.valorVenta += ex * Number(ctx.precio?.(p) ?? p.precio_lista ?? 0) } else m.sinExistencia++
    if (!(Number(p.precio_lista) > 0)) m.sinPrecio++
  }
  return m
}

/** Criterios distintos de los de omisión, como [clave, valor] (para chips y para saber si hay algo que limpiar). */
export const aplicados = c => Object.entries(c).filter(([k, v]) => String(v ?? '') !== String(CRITERIOS_VACIOS[k] ?? ''))

/** Lee los criterios de la URL (?q=&linea=&marca=…). Acepta los parámetros viejos ?categoria= (Líneas de producto). */
export function desdeURL(sp) {
  const c = { ...CRITERIOS_VACIOS }
  const mapa = { q: 'texto', tipo: 'tipo', zona: 'zona', proveedor: 'proveedor', depto: 'departamento', linea: 'linea', categoria: 'linea', marca: 'marca', color: 'color', talla: 'talla', estatus: 'estatus', existencia: 'existencia', precio: 'precio', pmin: 'precioMin', pmax: 'precioMax', psede: 'precioSede', compra: 'compra', nota: 'nota' }
  for (const [param, k] of Object.entries(mapa)) { const v = sp.get(param); if (v != null) c[k] = v }
  return c
}

/** Escribe los criterios en la URL (solo los distintos de omisión), para poder compartir o regresar a la consulta. */
export function aURL(c) {
  const inv = { texto: 'q', tipo: 'tipo', zona: 'zona', proveedor: 'proveedor', departamento: 'depto', linea: 'linea', marca: 'marca', color: 'color', talla: 'talla', estatus: 'estatus', existencia: 'existencia', precio: 'precio', precioMin: 'pmin', precioMax: 'pmax', precioSede: 'psede', compra: 'compra', nota: 'nota' }
  const o = {}
  for (const [k, v] of aplicados(c)) o[inv[k]] = v
  return o
}

/**
 * Tipo de producto sugerido por el NOMBRE (y modelo/línea) del producto, con las palabras clave de cada tipo activo.
 * Una palabra clave coincide al inicio de una palabra («faja» encuentra «FAJA SACRO…», no «desfajada»). En los nombres el sustantivo va
 * primero («RODILLERA deportiva de compresión», «CORRECTOR de postura»), así que gana la coincidencia que aparece MÁS AL PRINCIPIO del nombre;
 * si empatan, la más larga (más específica: «bota walker» antes que «bota») y luego el tipo con menor orden. Devuelve { tipo, palabra } o null.
 */
export function sugerirTipo(p, tipos) {
  const txt = ' ' + plano([p.nombre, p.modelo, p.categoria].filter(Boolean).join(' ')).replace(/[^a-z0-9ñ]+/g, ' ') + ' '
  let mejor = null
  for (const t of tipos) {
    if (t.activo === false) continue
    for (const kw0 of t.palabras_clave ?? []) {
      const kw = plano(kw0).replace(/[^a-z0-9ñ]+/g, ' ').trim()
      if (!kw) continue
      // palabra completa (se admite plural: faja → fajas, collarin → collarines); «media» ya no atrapa «mediano»
      const m = new RegExp(` ${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)? `).exec(txt)
      const pos = m ? m.index : -1
      if (pos < 0) continue
      const gana = !mejor || pos < mejor.pos || (pos === mejor.pos && (kw.length > mejor.palabra.length || (kw.length === mejor.palabra.length && (t.orden ?? 0) < (mejor.tipo.orden ?? 0))))
      if (gana) mejor = { tipo: t, palabra: kw, pos }
    }
  }
  return mejor && { tipo: mejor.tipo, palabra: mejor.palabra }
}
