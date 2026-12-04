// Importación de productos desde Excel/CSV (grupo PRODUCTOS, solo propietario y Superadministrador).
// Dos modos, ambos con la misma llave: el ID del producto (= SKU del catálogo; también se acepta el id interno uuid).
//   · Catálogo: da de alta los productos nuevos y actualiza los existentes (solo las columnas que vengan con valor). Cada producto nuevo queda con
//     un código de barras ÚNICO: el del archivo si lo trae (se valida que no esté repetido) y, si no, se le genera un código interno EAN-13.
//   · Precios: actualiza el precio de venta (lista, con IVA incluido) de productos que ya existen. El precio anterior queda en el histórico.
// Funciones puras: leen filas ya convertidas a objetos (columna → valor) y devuelven un PLAN que la pantalla muestra antes de aplicar.
import { digitoEan13 } from '../ocrProducto.js'

export const sinAcentos = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
const norm = s => sinAcentos(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const t = v => (v == null ? '' : String(v).trim())
const uuid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)

// Encabezados aceptados (ya normalizados) por campo.
const SINONIMOS = {
  id: ['id', 'id producto', 'id del producto', 'id interno', 'sku', 'clave', 'codigo interno', 'clave producto'],
  nombre: ['nombre', 'nombre del producto', 'descripcion', 'producto', 'articulo'],
  codigo_barras: ['codigo de barras', 'codigo barras', 'cod barras', 'codigo de barra', 'ean', 'ean13', 'upc', 'cb', 'codigo'],
  categoria: ['categoria', 'linea', 'familia'],
  marca: ['marca'],
  modelo: ['modelo'],
  color: ['color'],
  talla: ['talla', 'medida'],
  presentacion: ['presentacion'],
  iva: ['iva', 'tasa iva', 'tipo iva'],
  precio: ['precio', 'precio de venta', 'precio venta', 'nuevo precio', 'precio lista', 'precio publico', 'precio al publico', 'pv'],
}
export const CAMPOS = Object.keys(SINONIMOS)

/** { campo: nombreDeColumnaEnElArchivo } según los encabezados. Si dos columnas encajan con el mismo campo gana la primera. */
export function mapearColumnas(columnas) {
  const mapa = {}
  for (const col of columnas) {
    const n = norm(col)
    for (const [campo, lista] of Object.entries(SINONIMOS)) if (!mapa[campo] && lista.includes(n)) { mapa[campo] = col; break }
  }
  return mapa
}

/** «$1,234.50», «1.234,50», «  99 » → número; null si no es número. */
export function leerMonto(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = t(v).replace(/[$\s]|mxn|pesos/gi, '')
  if (!s) return null
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')   // 1.234,50
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.')                                // 99,5
  else s = s.replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null
}

const IVA = { '16': '16', '16%': '16', '0.16': '16', exento: 'exento', 'tasa 0': 'tasa0', tasa0: 'tasa0', '0': 'tasa0', '0%': 'tasa0' }
export const leerIva = v => { const s = t(v).toLowerCase(); return s === '' ? null : (IVA[sinAcentos(s)] ?? undefined) }   // null = vacío, undefined = inválido

export const ean13Valido = c => /^\d{13}$/.test(c) && Number(c[12]) === digitoEan13(c.slice(0, 12))
export const ean8Valido = c => /^\d{8}$/.test(c) && ((10 - ([...c.slice(0, 7)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0) % 10)) % 10) === Number(c[7])
/** Código interno EAN-13 (empieza con 2, igual que Conteo inicial). */
export function generarCodigoInterno(n) {
  const cuerpo = `2${String(n).padStart(11, '0').slice(-11)}`
  return cuerpo + digitoEan13(cuerpo)
}

const clave = s => t(s).toLowerCase()
const mismoTexto = (a, b) => t(a) === t(b)

function leerFila(f, mapa) {
  const g = campo => (mapa[campo] ? t(f[mapa[campo]]) : '')
  return Object.fromEntries(CAMPOS.map(c => [c, g(c)]))
}

function indexar(productos) {
  const porSku = new Map(), porId = new Map(), codigos = new Map()
  for (const p of productos) {
    porSku.set(clave(p.sku), p); porId.set(p.id, p)
    if (p.codigo_barras) codigos.set(clave(p.codigo_barras), p)
  }
  return { porSku, porId, codigos }
}
const buscar = (ix, id) => (uuid(id) ? ix.porId.get(id.toLowerCase()) : null) ?? ix.porSku.get(clave(id)) ?? null

/**
 * Plan de importación de CATÁLOGO.
 * filas: objetos columna→valor del archivo; columnas: encabezados; existentes: productos del catálogo [{id, sku, nombre, codigo_barras, categoria, marca, modelo, color, talla, presentacion, iva_tipo, precio}]
 * Devuelve { mapa, faltan, filas: [{ n, id, accion: 'crear'|'actualizar'|'sin_cambios'|'error', datos, cambios, precio:{actual,nuevo}|null, generado, avisos, error }], resumen }
 */
export function planearCatalogo(filas, columnas, existentes) {
  const mapa = mapearColumnas(columnas)
  const faltan = ['id'].filter(c => !mapa[c])
  if (faltan.length) return { mapa, faltan, filas: [], resumen: resumir([]) }
  const ix = indexar(existentes)
  const idsVistos = new Set(), codigosArchivo = new Map()
  const usados = new Set([...ix.codigos.keys()])
  let semilla = Date.now()
  const nuevoCodigo = () => { let c; do { c = generarCodigoInterno(semilla++); } while (usados.has(c)); return c }
  const salida = []
  filas.forEach((f, i) => {
    const n = i + 2, r = leerFila(f, mapa), id = r.id
    const fila = { n, id, accion: 'error', datos: null, cambios: [], precio: null, generado: false, avisos: [], error: null }
    salida.push(fila)
    if (!id) return void (fila.error = 'Falta el ID del producto')
    if (idsVistos.has(clave(id))) return void (fila.error = `El ID ${id} está repetido en el archivo (fila anterior)`)
    idsVistos.add(clave(id))
    const iva = leerIva(r.iva)
    if (iva === undefined) return void (fila.error = `IVA «${r.iva}» no válido (16, exento o tasa 0)`)
    let precio = null
    if (r.precio !== '') { precio = leerMonto(r.precio); if (precio == null || precio < 0) return void (fila.error = `Precio «${r.precio}» no válido`) }
    const actual = buscar(ix, id)
    // código de barras: único en el catálogo y en el archivo
    let cb = r.codigo_barras.replace(/\s+/g, '')
    if (cb) {
      const dueno = ix.codigos.get(clave(cb))
      if (dueno && (!actual || dueno.id !== actual.id)) return void (fila.error = `El código de barras ${cb} ya lo tiene el producto ${dueno.sku}`)
      if (codigosArchivo.has(clave(cb)) && codigosArchivo.get(clave(cb)) !== clave(id)) return void (fila.error = `El código de barras ${cb} está repetido en el archivo`)
      if (/^\d+$/.test(cb) && [8, 12, 13].includes(cb.length) && cb.length !== 12 && !(cb.length === 13 ? ean13Valido(cb) : ean8Valido(cb))) fila.avisos.push(`El dígito verificador de ${cb} no cuadra: revise que esté bien capturado`)
    }
    if (!actual) {
      if (!r.nombre) return void (fila.error = 'Producto nuevo sin nombre')
      if (!cb) { cb = nuevoCodigo(); fila.generado = true; fila.avisos.push(`Sin código de barras: se genera el código interno ${cb}`) }
      usados.add(clave(cb)); codigosArchivo.set(clave(cb), clave(id))
      fila.accion = 'crear'
      fila.datos = { sku: id, nombre: r.nombre, codigo_barras: cb, categoria: r.categoria || 'General', marca: r.marca || null, modelo: r.modelo || null, color: r.color || null, talla: r.talla || null, presentacion: r.presentacion || null, iva_tipo: iva ?? '16' }
      fila.precio = precio != null ? { actual: null, nuevo: precio } : null
      if (precio == null) fila.avisos.push('Sin precio: el producto queda sin precio de venta')
      return
    }
    // existente: solo cambia lo que viene con valor y es distinto
    fila.accion = 'sin_cambios'; fila.datos = { id: actual.id, sku: actual.sku }
    const cambio = {}
    const poner = (campo, nuevo, etiqueta) => { if (nuevo !== '' && nuevo != null && !mismoTexto(actual[campo], nuevo)) { cambio[campo] = nuevo; fila.cambios.push(`${etiqueta}: ${t(actual[campo]) || '—'} → ${nuevo}`) } }
    poner('nombre', r.nombre, 'Nombre'); poner('categoria', r.categoria, 'Categoría'); poner('marca', r.marca, 'Marca'); poner('modelo', r.modelo, 'Modelo')
    poner('color', r.color, 'Color'); poner('talla', r.talla, 'Talla'); poner('presentacion', r.presentacion, 'Presentación')
    if (cb && !mismoTexto(actual.codigo_barras, cb)) { cambio.codigo_barras = cb; codigosArchivo.set(clave(cb), clave(id)); fila.cambios.push(`Código de barras: ${actual.codigo_barras || '—'} → ${cb}`) }
    if (iva && iva !== actual.iva_tipo) { cambio.iva_tipo = iva; fila.cambios.push(`IVA: ${actual.iva_tipo} → ${iva}`) }
    fila.datos.cambio = cambio
    if (precio != null && Number(actual.precio ?? -1) !== precio) { fila.precio = { actual: actual.precio ?? null, nuevo: precio }; fila.cambios.push(`Precio: ${actual.precio != null ? actual.precio : '—'} → ${precio}`) }
    if (fila.cambios.length) fila.accion = 'actualizar'
  })
  return { mapa, faltan, filas: salida, resumen: resumir(salida) }
}

/**
 * Plan de ACTUALIZACIÓN DE PRECIOS DE VENTA. La llave es el ID del producto; un ID que no existe NO crea nada (es error).
 * Devuelve { mapa, faltan, filas: [{ n, id, nombre, productoId, accion: 'actualizar'|'sin_cambios'|'error', actual, nuevo, variacion, avisos, error }], resumen }
 */
export function planearPrecios(filas, columnas, existentes, { maxVariacion = 0.5 } = {}) {
  const mapa = mapearColumnas(columnas)
  const faltan = ['id', 'precio'].filter(c => !mapa[c])
  if (faltan.length) return { mapa, faltan, filas: [], resumen: resumir([]) }
  const ix = indexar(existentes)
  const vistos = new Set(), salida = []
  filas.forEach((f, i) => {
    const n = i + 2, r = leerFila(f, mapa), id = r.id
    const fila = { n, id, nombre: null, productoId: null, accion: 'error', actual: null, nuevo: null, variacion: null, avisos: [], error: null }
    salida.push(fila)
    if (!id) return void (fila.error = 'Falta el ID del producto')
    if (vistos.has(clave(id))) return void (fila.error = `El ID ${id} está repetido en el archivo`)
    vistos.add(clave(id))
    const p = buscar(ix, id)
    if (!p) return void (fila.error = 'El ID no existe en el catálogo (no se crea nada)')
    fila.nombre = p.nombre; fila.productoId = p.id; fila.actual = p.precio ?? null
    const nuevo = leerMonto(r.precio)
    if (nuevo == null || nuevo < 0) return void (fila.error = r.precio === '' ? 'Falta el precio' : `Precio «${r.precio}» no válido`)
    fila.nuevo = nuevo
    if (fila.actual != null && Number(fila.actual) === nuevo) return void (fila.accion = 'sin_cambios')
    if (nuevo === 0) fila.avisos.push('Precio en cero')
    if (fila.actual > 0) {
      fila.variacion = (nuevo - fila.actual) / fila.actual
      if (Math.abs(fila.variacion) > maxVariacion) fila.avisos.push(`Cambio de ${Math.round(fila.variacion * 100)} %: revise que no sea un error de captura`)
    }
    fila.accion = 'actualizar'
  })
  return { mapa, faltan, filas: salida, resumen: resumir(salida) }
}

function resumir(filas) {
  const c = a => filas.filter(f => f.accion === a).length
  return { total: filas.length, crear: c('crear'), actualizar: c('actualizar'), sin_cambios: c('sin_cambios'), errores: c('error'), avisos: filas.filter(f => f.avisos?.length).length }
}

/** Fecha desde la que rige un precio nuevo: hoy, o el día siguiente a la versión abierta si esa ya empieza hoy o después (la BD no admite traslapes). */
export function fechaNuevoPrecio(abierta, hoy = new Date().toISOString().slice(0, 10)) {
  if (!abierta?.vigente_desde || abierta.vigente_desde < hoy) return hoy
  const d = new Date(abierta.vigente_desde + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** Plantillas descargables (encabezados + una fila de ejemplo). */
export const PLANTILLA_CATALOGO = {
  columnas: ['ID producto', 'Nombre', 'Código de barras', 'Categoría', 'Marca', 'Modelo', 'Color', 'Talla', 'Precio de venta'],
  ejemplo: ['TY-9100-M', 'Rodillera ligamentos Tynor', '7502249000011', 'Ortopedia', 'Tynor', '9100', 'Beige', 'M', 485],
}
export const PLANTILLA_PRECIOS = { columnas: ['ID producto', 'Precio de venta'], ejemplo: ['TY-9100-M', 499] }
