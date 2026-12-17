// Asistente operativo de inventario: entiende frases en español y las convierte en una INTENCIÓN con parámetros.
// Dos intérpretes producen exactamente la misma forma { intencion, params }:
//   · Claude (netlify/functions/ia-operativo.js) cuando hay llave de Anthropic: entiende frases libres y varias órdenes a la vez;
//   · este intérprete local, determinista, que funciona siempre (sin llave, sin red) y es el respaldo si la IA falla.
// Nada aquí toca la base: resolver productos/sucursales, previsualizar y ejecutar vive en asistenteOperativoDatos.js.
// Lógica pura (con pruebas en asistenteOperativo.test.mjs).
// Para el Superadministrador además: crear/editar registros (clientes, proveedores, notas de ticket) y dar de alta o cambiar usuarios
// (superadminRegistros.js; migración 480 y función usuarios-admin).
import { ENTIDADES, interpretarRegistros, partirNombre, rolDe, entidadDe, campoDe, normalizarValor } from './superadminRegistros.js'

/** Intenciones que escriben en la base (siempre piden confirmación) y las que solo consultan. */
export const ACCIONES = ['cambiar_precio', 'fijar_existencia', 'alta_producto', 'fijar_minmax', 'editar_producto', 'editar_registro', 'crear_registro', 'crear_usuario', 'cambiar_usuario']
export const CONSULTAS = ['consultar_existencia', 'consultar_precio', 'ficha_producto', 'contar', 'listar_inventario', 'ver_movimientos',
  'quien_modifico', 'responsable_sucursal', 'valor_inventario', 'historial_asistente', 'buscar_registro', 'ayuda']
export const esAccion = i => ACCIONES.includes(i)

/** Minúsculas, sin acentos (ñ → n, igual que productos.nombre_normalizado), solo letras, números y espacios. */
export const normalizar = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9$%.,\s-]+/g, ' ').replace(/\s+/g, ' ').trim()
const plano = s => normalizar(s).replace(/[$%.,-]+/g, ' ').replace(/\s+/g, ' ').trim()

// ───────────────────────────── números (cifras y palabras) ─────────────────────────────
const UNIDADES = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13,
  catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 }
const DECENAS = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 }
const CENTENAS = { cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500,
  seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900 }
const PALABRA_NUM = new Set([...Object.keys(UNIDADES), ...Object.keys(DECENAS), ...Object.keys(CENTENAS), 'mil', 'y'])

/** «trescientos cincuenta» → 350; «mil doscientos» → 1200; null si no es número. */
export function palabrasANumero(txt) {
  const ps = plano(txt).split(' ').filter(Boolean)
  if (!ps.length || ps.some(p => !PALABRA_NUM.has(p)) || ps[0] === 'y') return null
  let total = 0, actual = 0, alguno = false
  for (const p of ps) {
    if (p === 'y') continue
    if (p === 'mil') { total += (actual || 1) * 1000; actual = 0; alguno = true; continue }
    actual += UNIDADES[p] ?? DECENAS[p] ?? CENTENAS[p]; alguno = true
  }
  return alguno ? total + actual : null
}

/** Convierte las cifras escritas con palabras a dígitos dentro del texto («pon cinco piezas» → «pon 5 piezas»). «un/una» sueltos se quedan (son artículos). */
export function numerosEnTexto(txt) {
  const ps = String(txt).split(/(\s+)/)
  const out = []
  for (let i = 0; i < ps.length; i++) {
    const w = plano(ps[i])
    if (!PALABRA_NUM.has(w) || w === 'y') { out.push(ps[i]); continue }
    let j = i, ult = i
    while (j < ps.length && (ps[j].trim() === '' || PALABRA_NUM.has(plano(ps[j])))) { if (ps[j].trim() !== '' && plano(ps[j]) !== 'y') ult = j; j++ }
    const frag = ps.slice(i, ult + 1).join('')
    const n = palabrasANumero(frag)
    if (n == null || ['un', 'una', 'uno'].includes(plano(frag))) { out.push(ps[i]); continue }
    out.push(String(n)); i = ult
  }
  return out.join('')
}

/** «$1,250.50», «1250», «450 pesos» → número. */
export function aNumero(s) {
  if (s == null) return null
  const t = String(s).replace(/\$/g, '').replace(/\s/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
const NUM = String.raw`\$?\s?\d[\d,]*(?:\.\d+)?`

// ───────────────────────────── sucursales ─────────────────────────────
/** Palabras que se repiten en 3 o más sucursales («pie», «clinic») y no sirven para distinguirlas. */
function palabrasComunes(sedes) {
  const cuenta = new Map()
  for (const s of sedes) for (const p of new Set(plano(s.nombre).split(' '))) cuenta.set(p, (cuenta.get(p) ?? 0) + 1)
  return new Set([...cuenta].filter(([, n]) => n >= 3).map(([p]) => p))
}

/**
 * Busca en la frase la mención de una sucursal. Devuelve { sedes: [coincidencias], texto: lo que se encontró, todas: bool }.
 * Gana la mención más larga («pie clinic sendero» sobre «sendero»); si varias empatan, todas quedan como candidatas.
 */
export function detectarSucursal(frase, sedes = []) {
  const f = ` ${plano(frase)} `
  if (/\b(todas las sucursales|todas las sedes|en todas|cada sucursal|por sucursal|cada sede)\b/.test(f)) return { sedes: [], texto: null, todas: true }
  const comunes = palabrasComunes(sedes)
  // Gana la mención más larga; a igual largo, la sede cuyo nombre completo es exactamente lo escrito
  // («Centenario» elige «Centenario» antes que «Pie Clinic Centenario»).
  let mejor = { largo: 0, exacta: false, sedes: [], texto: null }
  for (const s of sedes) {
    const completo = plano(s.nombre)
    const corto = completo.split(' ').filter(p => !comunes.has(p)).join(' ')
    const variantes = [completo, corto, s.clave && plano(s.clave), s.codigo_corto && `sucursal ${plano(s.codigo_corto)}`].filter(v => v && v.length >= 3)
    for (const v of variantes) {
      if (!f.includes(` ${v} `)) continue
      const exacta = v === completo
      if (v.length > mejor.largo || (v.length === mejor.largo && exacta && !mejor.exacta)) mejor = { largo: v.length, exacta, sedes: [s], texto: v }
      else if (v.length === mejor.largo && exacta === mejor.exacta && !mejor.sedes.includes(s)) mejor.sedes.push(s)
    }
  }
  return { sedes: mejor.sedes, texto: mejor.texto, todas: false }
}

const LETRA_FLEXIBLE = { a: '[aáà]', e: '[eéè]', i: '[iíì]', o: '[oóò]', u: '[uúüù]', n: '[nñ]' }
/** Quita de la frase la mención de la sucursal y la preposición que la introduce («en la sucursal Sendero»). */
export function quitarSucursal(frase, texto) {
  if (!texto) return frase
  const pat = texto.split(' ').map(p => p.split('').map(ch => LETRA_FLEXIBLE[ch] ?? ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')).join(String.raw`[\s.,-]+`)
  const re = new RegExp(String.raw`(?:\s*,?\s*\b(?:en|de|para|a|al)\s+(?:la\s+|el\s+)?(?:sucursal|sede|tienda|cl[ií]nica)?\s*)?\b${pat}\b`, 'i')
  return frase.replace(re, ' ').replace(/\s+/g, ' ').trim()
}

// ───────────────────────────── limpieza del texto del producto ─────────────────────────────
const ARTICULOS = /^(?:(?:el|la|los|las|del|de|al|a|un|una|unos|unas|lo|le|les|producto|productos|art[ií]culos?|pieza|piezas)\s+)+/i
export function limpiarProducto(s) {
  let t = String(s ?? '').replace(/[¿?¡!"“”]/g, ' ').replace(/\s+/g, ' ').trim()
  let antes
  do {
    antes = t
    t = t.replace(ARTICULOS, '').replace(/[\s,.;:]+$/g, '').replace(/^[\s,.;:]+/g, '').trim()
    t = t.replace(/\s+(?:en|de|por|para|a|y|que|hay|tiene|tenemos|con)$/i, '').trim()
  } while (t !== antes)
  return t
}

// ───────────────────────────── intérprete local ─────────────────────────────
const V_CAMBIO = String.raw`(?:cambia(?:r|le)?|c[aá]mbia(?:le)?|pon(?:le|er|ga)?|p[oó]n(?:le)?|actualiza(?:r)?|modifica(?:r)?|fija(?:r)?|sube(?:le)?|s[uú]bele|subir|baja(?:le)?|b[aá]jale|bajar|ajusta(?:r|le)?|deja(?:r|le)?|establece|asigna(?:le)?|corrige)`
const UNIDAD = String.raw`(?:piezas?|pzas?\.?|unidades?|uds?\.?|cajas?|pares?|paquetes?)`
const sinMarcasPregunta = s => s.replace(/[¿?¡!]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Interpreta una frase. sedes = [{ id, nombre, clave, codigo_corto }].
 * Devuelve { intencion, params, sucursal: { sedes, texto, todas } } o { intencion: 'desconocida' }.
 * params.producto es TEXTO (se resuelve después contra el catálogo); params.sede_id se llena si la sucursal es inequívoca.
 */
export function interpretarLocal(fraseOriginal, sedes = []) {
  const original = sinMarcasPregunta(numerosEnTexto(String(fraseOriginal ?? '')))
  if (!original) return { intencion: 'desconocida' }
  const suc = detectarSucursal(original, sedes)
  let frase = quitarSucursal(original, suc.texto)
  if (suc.todas) frase = frase.replace(/\s*\b(?:en\s+|de\s+|para\s+)?(?:todas\s+las\s+(?:sucursales|sedes)|cada\s+(?:sucursal|sede)|por\s+sucursal|todas)\b/gi, ' ').replace(/\s+/g, ' ').trim()
  const f = frase.toLowerCase()
  const n = normalizar(f)
  const conSucursal = (intencion, params) => {
    const p = { ...params }
    if (suc.sedes.length === 1) p.sede_id = suc.sedes[0].id
    if (suc.sedes.length) p.sucursal = suc.sedes.length === 1 ? suc.sedes[0].nombre : suc.texto
    if (suc.todas) p.todas = true
    return { intencion, params: p, sucursal: suc }
  }
  const num = re => { const r = f.match(re); return r ? aNumero(r[1]) : null }
  const hayCambio = new RegExp(String.raw`(?:^|\s)${V_CAMBIO}\b`, 'i').test(f)
  let m

  // ── ayuda e historial
  if (/^(ayuda|help|que puedes hacer|que sabes hacer|como te uso|que haces|instrucciones)\b/.test(n)) return { intencion: 'ayuda', params: {} }
  if (/\b(que (has|hiciste|se ha|se han) (cambiado|hecho|modificado)|historial del asistente|operaciones del asistente|ultimos cambios|que cambios (hiciste|se hicieron))\b/.test(n)) return conSucursal('historial_asistente', {})

  // ── registros (clientes, proveedores, tickets) y usuarios: antes que el alta de producto, que también dice «da de alta»
  const reg = interpretarRegistros(frase, suc)
  if (reg) return { ...reg, sucursal: suc }

  // ── alta de producto / habilitar en sucursal
  const reAlta = /\b(?:da(?:r)?(?:le)?\s+de\s+alta|d[eé]\s+de\s+alta|alta\s+(?:de|del|al)|registra(?:r)?\s+(?:el\s+|un\s+)?(?:nuevo\s+)?producto|agrega(?:r)?\s+(?:el\s+|un\s+)?(?:nuevo\s+)?producto|crea(?:r)?\s+(?:el\s+|un\s+)?(?:nuevo\s+)?producto|nuevo\s+producto|habilita(?:r)?|incorpora(?:r)?)\b/i
  if (reAlta.test(f)) {
    const p = {}
    p.precio = num(new RegExp(String.raw`\b(?:precio(?:\s+de\s+venta)?|a|por|vale|cuesta)\s*(?:de|es|:|=)?\s*(${NUM})(?![\d,.]*\s*${UNIDAD})(?!\s*%)`, 'i')) ?? num(/(\$\s?\d[\d,]*(?:\.\d+)?)/)
    p.costo = num(new RegExp(String.raw`\bcosto\s*(?:de|es|:|=)?\s*(${NUM})`, 'i'))
    p.existencia = num(new RegExp(String.raw`(\d[\d,]*)\s*${UNIDAD}`, 'i')) ?? num(/\b(?:existencia|inventario|stock)\s*(?:de|inicial|:|=)?\s*(\d[\d,]*)/i)
    p.minimo = num(/\bm[ií]nimo\s*(?:de|es|:|=)?\s*(\d[\d,]*)/i)
    p.maximo = num(/\bm[aá]ximo\s*(?:de|es|:|=)?\s*(\d[\d,]*)/i)
    const FIN = String.raw`(?=\s*(?:,|;|$|\s+(?:marca|fabricante|categor[ií]a|l[ií]nea|c[oó]digo|sku|precio|costo|con|a\s+\$?\d|por\s+\$?\d|y\s|m[ií]nimo|m[aá]ximo|talla|color|modelo|\d+\s*${UNIDAD})))`
    const campo = nombre => { const r = frase.match(new RegExp(String.raw`\b${nombre}\s*(?:es|:|=|de)?\s+([^,;]+?)${FIN}`, 'i')); return r ? r[1].trim() : null }
    p.categoria = campo(String.raw`(?:categor[ií]a|l[ií]nea|departamento)`)
    p.marca = campo('(?:marca|fabricante)')
    p.talla = campo('talla'); p.color = campo('color'); p.modelo = campo('modelo')
    const cod = frase.match(/\b(?:c[oó]digo(?:\s+de\s+barras)?|sku|clave)\s*(?:es|:|=)?\s*([A-Za-z0-9][A-Za-z0-9-]{2,})/i)
    p.codigo = cod ? cod[1] : null
    const resto = frase.replace(reAlta, '§').split('§').slice(1).join(' ')
    const corte = new RegExp(String.raw`\s*(?:,|;|\bcon\b|\bprecio\b|\bcosto\b|\bmarca\b|\bfabricante\b|\bcategor[ií]a\b|\bl[ií]nea\b|\bdepartamento\b|\bc[oó]digo\b|\bsku\b|\bclave\b|\btalla\b|\bcolor\b|\bmodelo\b|\bm[ií]nimo\b|\bm[aá]ximo\b|\bexistencia\b|\bstock\b|\ba\s+\$?\s?\d|\$|\bpor\s+\$?\s?\d|\by\s+\d|\b\d[\d,]*\s*${UNIDAD})`, 'i')
    p.nombre = limpiarProducto(resto.split(corte)[0])
    for (const k of Object.keys(p)) if (p[k] == null || p[k] === '') delete p[k]
    return conSucursal('alta_producto', p)
  }

  // ── pausar / activar
  m = f.match(/^\s*(pausa(?:r)?|desactiva(?:r)?|suspende(?:r)?|da(?:r)?\s+de\s+baja|reactiva(?:r)?|activa(?:r)?)\s+(.+)$/i)
  if (m) return conSucursal('editar_producto', { producto: limpiarProducto(m[2]), cambios: { estado: /^(activa|reactiva)/i.test(m[1]) ? 'activo' : 'pausado' } })

  // ── editar un campo de la ficha
  const CAMPOS = { marca: 'marca', fabricante: 'marca', categoria: 'categoria', linea: 'categoria', departamento: 'categoria', nombre: 'nombre', modelo: 'modelo', color: 'color', talla: 'talla', presentacion: 'presentacion', 'codigo de barras': 'codigo_barras', codigo: 'codigo_barras', 'clave alterna': 'clave_alterna', descripcion: 'descripcion_web' }
  m = f.match(new RegExp(String.raw`^\s*(?:${V_CAMBIO}|renombra(?:r)?)\s+(?:la\s+|el\s+|su\s+)?(marca|fabricante|categor[ií]a|l[ií]nea|departamento|nombre|modelo|color|talla|presentaci[oó]n|c[oó]digo(?:\s+de\s+barras)?|clave\s+alterna|descripci[oó]n)\s+(?:de|del|a|al|de\s+la)\s+(.+)\s+(?:a|por|como|en|=|:)\s+(.+?)\s*$`, 'i'))
  if (m) {
    const campo = CAMPOS[plano(m[1])] ?? 'nombre'
    const valor = frase.slice(frase.length - m[3].length).trim().replace(/^["“]|["”]$/g, '')
    return conSucursal('editar_producto', { producto: limpiarProducto(m[2]), cambios: { [campo]: valor } })
  }
  m = f.match(/^\s*renombra(?:r)?\s+(?:el\s+producto\s+|la\s+|el\s+)?(.+)\s+(?:como|a|por)\s+(.+?)\s*$/i)
  if (m) return conSucursal('editar_producto', { producto: limpiarProducto(m[1]), cambios: { nombre: frase.slice(frase.length - m[2].length).trim() } })

  // ── mínimo y máximo
  if (/\bm[ií]nimo\b|\bm[aá]ximo\b/i.test(f) && /\d/.test(f) && !/\b(bajo|debajo|abajo)\s+(del?\s+|el\s+)?m[ií]nimo\b/i.test(f)) {
    const minimo = num(/m[ií]nimo\s*(?:de|en|a|es|:|=)?\s*(\d[\d,]*)/i)
    const maximo = num(/m[aá]ximo\s*(?:de|en|a|es|:|=)?\s*(\d[\d,]*)/i)
    let prod
    m = f.match(/^\s*(?:el|la)\s+m[ií]nimo\s+(?:de|del)\s+(.+?)\s+(?:es|son|=|:|queda\s+en)\s+/i)
    if (m) prod = m[1]
    else {
      prod = f.replace(/\b(?:el|un|su)?\s*m[ií]nimo\s*(?:de|en|a|es|:|=)?\s*\d[\d,]*/i, ' ').replace(/\b(?:el|un|su)?\s*m[aá]ximo\s*(?:de|en|a|es|:|=)?\s*\d[\d,]*/i, ' ')
        .replace(new RegExp(String.raw`^\s*${V_CAMBIO}\b`, 'i'), ' ').replace(/^\s*(?:y|e)\b/i, ' ').replace(/^\s*(?:y\s+)?(?:a|al|de|del|para)\b/i, ' ')
    }
    return conSucursal('fijar_minmax', { producto: limpiarProducto(prod), ...(minimo != null && { minimo }), ...(maximo != null && { maximo }) })
  }

  // ── precio
  const pct = f.match(/(sube|s[uú]bele|aumenta|incrementa|baja|b[aá]jale|reduce|descuenta)\s+(?:un\s+)?(\d+(?:\.\d+)?)\s*(?:%|por\s*ciento)/i)
  if (/\bprecio\b/i.test(f) && pct) {
    const signo = /^(baja|b[aá]jale|reduce|descuenta)/i.test(pct[1]) ? -1 : 1
    const prod = f.replace(pct[0], ' ').replace(/\b(?:al|el)?\s*precio\s*(?:de|del|a|al)?\b/i, ' ')
    return conSucursal('cambiar_precio', { producto: limpiarProducto(prod), porcentaje: signo * Number(pct[2]) })
  }
  m = f.match(new RegExp(String.raw`\bprecio\s+(?:de\s+)?(${NUM})\s*(?:pesos)?\s+(?:a|al|para|a\s+la)\s+(.+)$`, 'i'))
  if (m && hayCambio) return conSucursal('cambiar_precio', { producto: limpiarProducto(m[2]), precio: aNumero(m[1]) })
  if (/\bprecio\b/i.test(f) && hayCambio && /\d/.test(f)) {
    const pm = f.match(new RegExp(String.raw`(?:\s(?:a|en|por|=|:|de)\s*|\s)(${NUM})\s*(?:pesos|mxn|m\.?n\.?)?\s*$`, 'i'))
    const precio = pm ? aNumero(pm[1]) : null
    let prod = pm ? f.slice(0, pm.index) : f
    prod = prod.replace(new RegExp(String.raw`^\s*${V_CAMBIO}\b`, 'i'), ' ').replace(/\b(?:el|su|un\s+nuevo)?\s*precio(?:\s+de\s+venta)?\b/i, ' ')
    return conSucursal('cambiar_precio', { producto: limpiarProducto(prod), ...(precio != null && { precio }) })
  }
  m = f.match(new RegExp(String.raw`^\s*(?:el\s+)?(?:nuevo\s+)?precio\s+(?:de|del|de\s+la)\s+(.+?)\s+(?:es|ahora\s+es|queda\s+en|ser[aá]|debe\s+ser|=|:)\s+(${NUM})`, 'i'))
  if (m) return conSucursal('cambiar_precio', { producto: limpiarProducto(m[1]), precio: aNumero(m[2]) })
  if (/\bprecio\b/i.test(f) && hayCambio) return conSucursal('cambiar_precio', { producto: limpiarProducto(f.replace(new RegExp(String.raw`^\s*${V_CAMBIO}\b`, 'i'), ' ').replace(/\b(?:el|su)?\s*precio\b/i, ' ')) })

  // ── existencia: sumar / restar / fijar
  m = f.match(new RegExp(String.raw`^\s*(?:agrega(?:r|le)?|a[ñn]ade(?:le)?|suma(?:r|le)?|aumenta(?:r|le)?|ingresa(?:r|ron)?|entraron|llegaron|recibimos|recib[ií]|mete(?:le)?|carga(?:le)?)\s+(\d[\d,]*)\s*${UNIDAD}?\s*(?:m[aá]s\s+)?(?:de|del|al|a|a\s+la)?\s*(.+)$`, 'i'))
  if (m) return conSucursal('fijar_existencia', { producto: limpiarProducto(m[2]), cantidad: aNumero(m[1]), modo: 'sumar' })
  m = f.match(new RegExp(String.raw`^\s*(?:resta(?:r|le)?|r[eé]stale|quita(?:r|le)?|qu[ií]tale|descuenta(?:r|le)?|desc[uú]entale|salieron|saca(?:r|le)?|s[aá]cale|baja(?:r|le)?|b[aá]jale|se\s+(?:vendieron|rompieron|perdieron))\s+(\d[\d,]*)\s*${UNIDAD}?\s*(?:de|del|al|a|a\s+la)?\s*(.+)$`, 'i'))
  if (m) return conSucursal('fijar_existencia', { producto: limpiarProducto(m[2]), cantidad: aNumero(m[1]), modo: 'restar' })
  m = f.match(/(?:la\s+)?(?:existencia|inventario|stock)\s+(?:de|del|de\s+la)\s+(.+?)\s+(?:a|en|es|son|ahora\s+es|queda\s+en|=|:)\s+(\d[\d,]*)/i)
  if (m) return conSucursal('fijar_existencia', { producto: limpiarProducto(m[1]), cantidad: aNumero(m[2]), modo: 'fijar' })
  m = f.match(new RegExp(String.raw`^\s*(?:${V_CAMBIO}|registra(?:r)?|captura(?:r)?)\s+(?:la\s+existencia\s+(?:de|del)\s+|el\s+inventario\s+(?:de|del)\s+)?(.+?)\s+(?:en|a|con)\s+(\d[\d,]*)\s*${UNIDAD}?\s*$`, 'i'))
  if (m && (/existencia|inventario|stock/i.test(f) || new RegExp(UNIDAD, 'i').test(f))) return conSucursal('fijar_existencia', { producto: limpiarProducto(m[1]), cantidad: aNumero(m[2]), modo: 'fijar' })
  m = f.match(new RegExp(String.raw`^\s*(?:${V_CAMBIO}|registra(?:r)?|captura(?:r)?|son|hay|quedan|tenemos|tiene|existen)\s+(\d[\d,]*)\s*${UNIDAD}?\s*(?:de|del|en)?\s*(?:existencia\s+(?:de|del)\s+)?(.+)$`, 'i'))
  if (m) return conSucursal('fijar_existencia', { producto: limpiarProducto(m[2]), cantidad: aNumero(m[1]), modo: 'fijar' })

  // ── consultas
  if (/\bqui[eé]n\s+es\s+(?:el\s+|la\s+)?(?:responsable|encargad[oa]|gerente|jef[ea])\b/i.test(f) || /\b(?:responsable|encargad[oa])\s+de\s+(?:la\s+)?(?:sucursal|sede)\b/i.test(f))
    return conSucursal('responsable_sucursal', {})
  m = f.match(/\bqui[eé]n\s+(?:cambi[oó]|modific[oó]|movi[oó]|ajust[oó]|actualiz[oó]|puso|subi[oó]|baj[oó]|dio\s+de\s+alta|toc[oó])\s+(?:el\s+precio\s+|la\s+existencia\s+|el\s+inventario\s+)?(?:de|del|a|al)?\s*(.+)$/i)
  if (m) return conSucursal('quien_modifico', { producto: limpiarProducto(m[1]) })
  if (/\bvalor\s+(?:del|de\s+mi|total\s+del)?\s*inventario\b|\bcu[aá]nto\s+(?:vale|tengo\s+en)\s+(?:el\s+|mi\s+)?inventario\b|\bcu[aá]nto\s+dinero\s+(?:tengo|hay)\s+en\s+(?:producto|mercanc[ií]a|inventario)/i.test(f))
    return conSucursal('valor_inventario', {})
  const cuenta = /\bcu[aá]nt[oa]s\b/i.test(f)
  if (/\b(?:sin\s+existencia|agotad[oa]s|en\s+cero|sin\s+piezas|se\s+acabaron)\b/i.test(f)) return cuenta ? conSucursal('contar', { que: 'sin_existencia' }) : conSucursal('listar_inventario', { filtro: 'sin_existencia' })
  if (/\b(?:bajo|debajo|abajo)\s+(?:del?\s+|el\s+)?m[ií]nimo\b|\bpor\s+surtir\b|\bhay\s+que\s+(?:comprar|pedir|surtir)\b|\breabastecer\b|\bfaltantes?\b/i.test(f)) return cuenta ? conSucursal('contar', { que: 'bajo_minimo' }) : conSucursal('listar_inventario', { filtro: 'bajo_minimo' })
  if (/\bnegativ[oa]s?\b/i.test(f)) return conSucursal('listar_inventario', { filtro: 'negativos' })
  m = f.match(/\bcu[aá]nt[oa]s\s+(productos|art[ií]culos|registros|claves|skus?|c[oó]digos|sucursales|sedes|movimientos|l[ií]neas|categor[ií]as|marcas)\b(.*)$/i)
  if (m) {
    const que = { productos: 'productos', articulos: 'productos', registros: 'productos', claves: 'productos', sku: 'productos', skus: 'productos', codigos: 'productos', sucursales: 'sucursales', sedes: 'sucursales', movimientos: 'movimientos', lineas: 'categorias', categorias: 'categorias', marcas: 'marcas' }[plano(m[1])]
    const filtroTxt = limpiarProducto(m[2].replace(/\b(?:hay|tengo|tenemos|tiene|existen|registrados|dados\s+de\s+alta|en\s+el\s+cat[aá]logo|en\s+total|activos|la\s+sucursal|sucursal)\b/gi, ' ').replace(/^\s*(?:de|con|que\s+digan|que\s+sean)\b/i, ' '))
    return conSucursal('contar', { que, ...(filtroTxt && que === 'productos' && { texto: filtroTxt }) })
  }
  if (/\b(?:movimientos|kardex|entradas\s+y\s+salidas)\b/i.test(f)) {
    const prod = limpiarProducto(f.replace(/.*\b(?:movimientos|kardex|entradas\s+y\s+salidas)\b/i, '').replace(/^\s*(?:de|del|de\s+la)\b/i, ' '))
    return conSucursal('ver_movimientos', prod ? { producto: prod } : {})
  }
  if (/\b(?:precio|cu[aá]nto\s+(?:cuesta|vale|sale|cobramos|cobran)|a\s+c[oó]mo\s+(?:est[aá]|sale|se\s+vende|lo\s+damos|damos))\b/i.test(f)) {
    const prod = f.replace(/.*?\b(?:precio\s+(?:de\s+venta\s+)?(?:de|del|de\s+la|tiene)?|cu[aá]nto\s+(?:cuesta|vale|sale|cobramos(?:\s+por)?|cobran(?:\s+por)?)|a\s+c[oó]mo\s+(?:est[aá]|sale|se\s+vende|lo\s+damos|damos))(?=\s|$)/i, ' ').replace(/\b(?:actual|vigente|hoy|ahora)\b/gi, ' ')
    return conSucursal('consultar_precio', { producto: limpiarProducto(prod) })
  }
  if (/\b(?:cu[aá]nt[oa]s?|existencia|existencias|inventario|stock|hay|quedan|tenemos|tienen|disponibles?)\b/i.test(f)) {
    const prod = f.replace(/\b(?:cu[aá]nt[oa]s?|piezas|pzas|unidades|existencias?|inventario|stock|hay|quedan|tenemos|tienen|tiene|disponibles?|dime|me\s+dices|quiero\s+saber|ver|mu[eé]strame|muestra|consulta(?:r)?|tengo|cu[aá]l\s+es|todas)\b/gi, ' ')
    const limpio = limpiarProducto(prod)
    return limpio ? conSucursal('consultar_existencia', { producto: limpio }) : conSucursal('listar_inventario', { filtro: 'todos' })
  }
  m = f.match(/^\s*(?:busca(?:r|me)?|encuentra(?:me)?|dime\s+(?:cu[aá]l|qu[eé]|qui[eé]n)\s+es|qu[eé]\s+es|qui[eé]n\s+es|informaci[oó]n\s+(?:de|del|sobre)|datos\s+(?:de|del)|ficha\s+(?:de|del)|mu[eé]strame|ens[eé][nñ]ame|ver|consulta(?:r)?)\s+(.+)$/i)
  if (m) return conSucursal('ficha_producto', { producto: limpiarProducto(m[1]) })
  return { intencion: 'desconocida', sucursal: suc }
}

// ───────────────────────────── validación y descripción ─────────────────────────────
/** Qué falta para poder ejecutar. Devuelve el nombre del primer dato faltante o null. */
export function faltante({ intencion, params = {} }) {
  const p = params
  switch (intencion) {
    case 'cambiar_precio': return !p.producto_id && !p.producto ? 'producto' : (p.precio == null && p.porcentaje == null ? 'precio' : null)
    case 'fijar_existencia': return !p.producto_id && !p.producto ? 'producto' : (p.cantidad == null ? 'cantidad' : (!p.sede_id ? 'sucursal' : null))
    case 'fijar_minmax': return !p.producto_id && !p.producto ? 'producto' : (p.minimo == null && p.maximo == null ? 'minimo' : (!p.sede_id ? 'sucursal' : null))
    case 'alta_producto': return !p.producto_id && !p.nombre ? 'nombre' : (!p.sede_id ? 'sucursal' : null)
    case 'editar_producto': return !p.producto_id && !p.producto ? 'producto' : (!p.cambios || !Object.keys(p.cambios).length ? 'cambios' : null)
    case 'editar_registro': return !p.entidad ? 'entidad' : (!p.registro_id && !p.registro ? 'registro' : (!p.cambios || !Object.keys(p.cambios).length ? 'cambios' : null))
    case 'crear_registro': return !p.entidad ? 'entidad' : (!p.valores?.nombre ? 'nombre' : null)
    case 'crear_usuario': return !p.nombre ? 'nombre' : (!p.email ? 'email' : (!p.rol ? 'rol' : null))
    case 'cambiar_usuario': return !p.usuario_id && !p.usuario ? 'usuario' : (!p.cambios || !Object.keys(p.cambios).length ? 'cambios' : null)
    case 'buscar_registro': return !p.entidad ? 'entidad' : (!p.texto ? 'registro' : null)
    case 'consultar_existencia': case 'consultar_precio': case 'ficha_producto': case 'quien_modifico': return !p.producto_id && !p.producto ? 'producto' : null
    default: return null
  }
}

export const PREGUNTA_FALTANTE = {
  producto: '¿De qué producto? Escribe su nombre, SKU o código de barras.',
  precio: '¿Cuál es el nuevo precio (con IVA incluido)?',
  cantidad: '¿Cuántas piezas?',
  sucursal: '¿En qué sucursal?',
  minimo: '¿Qué mínimo o máximo le pongo?',
  nombre: '¿Cómo se llama el producto nuevo?',
  cambios: '¿Qué dato de la ficha cambio y a qué valor?',
  categoria: '¿En qué línea o categoría va el producto nuevo?',
  entidad: '¿De qué tipo de registro hablas: cliente, proveedor o ticket?',
  registro: '¿Cuál? Escribe el nombre, el teléfono o el folio.',
  email: '¿Cuál es su correo? Será su usuario de acceso.',
  rol: '¿Qué rol tendrá: administrador, podólogo, operario, encargado, supervisor o inventarista?',
  usuario: '¿De qué usuario hablas? Escribe su nombre o correo.',
}

/** Completa una intención pendiente con la respuesta del usuario a la pregunta del dato faltante. */
export function completarConRespuesta(intento, dato, respuesta, sedes = []) {
  const r = numerosEnTexto(String(respuesta ?? '').trim())
  const p = { ...intento.params }
  const nm = r.match(new RegExp(NUM))
  const n = nm ? aNumero(nm[0]) : null
  if (dato === 'precio' && n != null) p.precio = n
  else if (dato === 'cantidad' && n != null) p.cantidad = n
  else if (dato === 'minimo' && n != null) {
    const mn = r.match(/m[ií]nimo\D*(\d+)/i), mx = r.match(/m[aá]ximo\D*(\d+)/i)
    if (mn || mx) { if (mn) p.minimo = Number(mn[1]); if (mx) p.maximo = Number(mx[1]) } else p.minimo = n
  } else if (dato === 'sucursal') {
    const s = detectarSucursal(` ${r} `, sedes)
    if (s.sedes.length !== 1) return { intento: { ...intento, params: p }, sedesCandidatas: s.sedes }
    p.sede_id = s.sedes[0].id; p.sucursal = s.sedes[0].nombre
  } else if (dato === 'producto') { p.producto = limpiarProducto(r); delete p.producto_id }
  else if (dato === 'nombre' && intento.intencion === 'crear_registro') p.valores = { ...p.valores, ...(p.entidad === 'paciente' ? partirNombre(r) : { nombre: r }) }
  else if (dato === 'nombre' && intento.intencion === 'crear_usuario') p.nombre = r
  else if (dato === 'email') { const c = r.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/); if (!c) return null; p.email = c[0].toLowerCase() }
  else if (dato === 'rol') { const x = rolDe(r); if (!x) return null; p.rol = x }
  else if (dato === 'entidad') { const x = entidadDe(r); if (!x) return null; p.entidad = x }
  else if (dato === 'cambios' && intento.intencion === 'editar_registro') {
    const mm = r.match(/^(.+?)\s*(?:\ba\b|=|:|\bpor\b|\bcomo\b)\s+(.+)$/i); const col = mm && campoDe(p.entidad, mm[1])
    if (!col) return null
    p.cambios = { [col]: normalizarValor(col, mm[2]) }; delete p.campo_desconocido
  }
  else if (dato === 'nombre') p.nombre = limpiarProducto(r)
  else if (dato === 'categoria') p.categoria = r
  else return null
  return { intento: { ...intento, params: p } }
}

const dinero = v => (v == null ? '—' : `$${Number(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const pzas = v => `${Number(v ?? 0).toLocaleString('es-MX')} pza${Number(v) === 1 ? '' : 's'}`
export const formato = { dinero, pzas }

/** Texto de la propuesta para la tarjeta de confirmación. `ctx` trae lo leído de la base (antes). */
export function describirPropuesta({ intencion, params: p }, ctx = {}) {
  const prod = ctx.producto?.nombre ?? p.producto ?? p.nombre
  const det = ctx.producto ? [ctx.producto.sku, ctx.producto.talla, ctx.producto.color].filter(Boolean).join(' · ') : ''
  const etiqueta = det ? `${prod} (${det})` : prod
  const suc = ctx.sede?.nombre ?? p.sucursal
  switch (intencion) {
    case 'cambiar_precio': return { titulo: 'Cambiar precio', lineas: [`Producto: ${etiqueta}`, `Precio ${suc ? `en ${suc}` : 'de lista (todas las sucursales)'}: ${dinero(ctx.precioAntes)} → ${dinero(ctx.precioNuevo ?? p.precio)}${p.porcentaje != null ? ` (${p.porcentaje > 0 ? '+' : ''}${p.porcentaje} %)` : ''}`, 'Queda como nueva versión de precio; la anterior pasa al histórico.'] }
    case 'fijar_existencia': {
      const antes = Number(ctx.existenciaAntes ?? 0)
      const despues = p.modo === 'sumar' ? antes + p.cantidad : p.modo === 'restar' ? antes - p.cantidad : p.cantidad
      return { titulo: p.modo === 'sumar' ? 'Sumar existencia' : p.modo === 'restar' ? 'Restar existencia' : 'Fijar existencia', lineas: [`Producto: ${etiqueta}`, `Sucursal: ${suc}`, `Existencia: ${pzas(antes)} → ${pzas(despues)} (${despues - antes >= 0 ? '+' : ''}${despues - antes})`, 'Se registra como ajuste en el kardex, con tu nombre y esta frase.'], despues }
    }
    case 'fijar_minmax': return { titulo: 'Mínimo y máximo', lineas: [`Producto: ${etiqueta}`, `Sucursal: ${suc}`, p.minimo != null ? `Mínimo: ${ctx.minimoAntes ?? 0} → ${p.minimo}` : null, p.maximo != null ? `Máximo: ${ctx.maximoAntes ?? '—'} → ${p.maximo}` : null].filter(Boolean) }
    case 'alta_producto': return ctx.producto
      ? { titulo: 'Dar de alta en sucursal', lineas: [`Producto existente: ${etiqueta}`, `Sucursal: ${suc}${ctx.yaEnSucursal ? ' (ya estaba; solo se actualiza)' : ''}`, `Existencia inicial: ${pzas(p.existencia ?? 0)}${ctx.yaEnSucursal && p.existencia ? ' (se suma a la actual)' : ''}`, p.minimo != null ? `Mínimo: ${p.minimo}` : null, p.maximo != null ? `Máximo: ${p.maximo}` : null].filter(Boolean) }
      : { titulo: 'Producto nuevo', lineas: [`Nombre: ${p.nombre}`, `Línea / categoría: ${p.categoria ?? '— (falta)'}`, `Precio de venta: ${dinero(p.precio)}`, p.costo != null ? `Costo: ${dinero(p.costo)}` : null, p.marca ? `Marca: ${p.marca}` : null, [p.modelo && `Modelo: ${p.modelo}`, p.color && `Color: ${p.color}`, p.talla && `Talla: ${p.talla}`].filter(Boolean).join(' · ') || null, `Código: ${p.codigo ?? 'se genera uno interno (EAN-13)'}`, `Sucursal: ${suc} · existencia inicial ${pzas(p.existencia ?? 0)}`].filter(Boolean) }
    case 'editar_producto': return { titulo: 'Editar ficha del producto', lineas: [`Producto: ${etiqueta}`, ...Object.entries(p.cambios ?? {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${ctx.producto?.[k] ?? '—'} → ${v}`)] }
    case 'editar_registro': {
      const ent = ENTIDADES[p.entidad]
      return { titulo: `Cambiar datos del ${ent?.etiqueta ?? 'registro'}`, lineas: [`${ent?.etiqueta ? ent.etiqueta[0].toUpperCase() + ent.etiqueta.slice(1) : 'Registro'}: ${ctx.registro?.etiqueta ?? p.registro}`,
        ...Object.entries(p.cambios ?? {}).map(([k, v]) => `${ent?.campos?.[k]?.etiqueta ?? k}: ${ctx.registro?.datos?.[k] ?? '—'} → ${v === '' || v == null ? '(vacío)' : v}`),
        p.entidad === 'ticket' ? 'Solo la nota: el total, el estado y los pagos de un ticket no se cambian.' : null].filter(Boolean) }
    }
    case 'crear_registro': {
      const ent = ENTIDADES[p.entidad]
      return { titulo: `Crear ${ent?.etiqueta ?? 'registro'}`, lineas: [...Object.entries(p.valores ?? {}).filter(([, v]) => v).map(([k, v]) => `${ent?.campos?.[k]?.etiqueta ?? k}: ${v}`),
        p.entidad === 'paciente' ? `Sucursal de registro: ${ctx.sede?.nombre ?? 'la primera a tu alcance'}` : null,
        p.entidad === 'paciente' && !(p.valores?.apellido_paterno && p.valores?.telefono_celular && p.valores?.fecha_nacimiento) ? 'Queda como alta rápida: faltarán datos para la primera consulta.' : null].filter(Boolean) }
    }
    case 'crear_usuario': return { titulo: 'Crear usuario', lineas: [`Nombre: ${[p.nombre, p.apellidos].filter(Boolean).join(' ')}`, `Correo (su usuario): ${p.email}`, `Rol: ${p.rol}`,
      `Sucursales: ${ctx.sedesTexto ?? 'todas'}`, p.telefono ? `Teléfono: ${p.telefono}` : null, 'Se crea con una contraseña temporal que te muestro al terminar (no se envía por correo).'].filter(Boolean) }
    case 'cambiar_usuario': {
      const c = p.cambios ?? {}; const u = ctx.usuario ?? {}
      return { titulo: 'Cambiar usuario', lineas: [`Usuario: ${[u.nombre, u.apellidos].filter(Boolean).join(' ') || p.usuario}${u.email ? ` (${u.email})` : ''}`,
        c.rol != null ? `Rol: ${u.rol ?? '—'} → ${c.rol}` : null, c.activo != null ? `Estado: ${u.activo === false ? 'inactivo' : 'activo'} → ${c.activo ? 'activo' : 'inactivo'}` : null,
        c.nombre != null ? `Nombre: ${u.nombre ?? '—'} → ${c.nombre}` : null, c.apellidos != null ? `Apellidos: ${u.apellidos ?? '—'} → ${c.apellidos}` : null,
        c.telefono != null ? `Teléfono: ${u.telefono ?? '—'} → ${c.telefono}` : null, c.email != null ? `Correo de acceso: ${u.email ?? '—'} → ${c.email}` : null,
        ctx.sedesTexto != null ? `Sucursales: ${ctx.sedesAntes ?? '—'} → ${ctx.sedesTexto}` : null,
        c.restablecer_clave ? 'Se genera una contraseña nueva y se muestra al terminar; la anterior deja de servir.' : null].filter(Boolean) }
    }
    default: return { titulo: intencion, lineas: [] }
  }
}

export const AYUDA = `Puedo operar el inventario con frases como estas (siempre te muestro el cambio y espero tu confirmación):
• Precio: «cambia el precio de la faja dorsolumbar a 450» · «sube 10 % el precio de las medias de compresión» · «el precio de FA1 en Sendero es 480»
• Existencia: «pon 12 piezas de faja dorsolumbar en Centenario» · «agrega 5 rodilleras en Chalco» · «resta 2 de FA1 en Galerías»
• Alta: «da de alta el producto Plantilla gel, talla 26, línea Ortopedia, marca Medipar, precio 320, 5 piezas en Sendero» · «habilita FA1 en Chalco con 3 piezas»
• Mínimos: «pon mínimo 3 y máximo 10 a la faja dorsolumbar en Centenario»
• Ficha: «cambia la marca de FA1 a Tynor» · «pausa el producto FA1»
• Clientes, proveedores y tickets (Superadministrador): «cambia el teléfono del cliente Ana López a 5512345678» · «agrega el cliente Juan Pérez, celular 5511223344, correo juan@correo.com» · «agrega el proveedor Calzado Sano» · «ponle esta nota al ticket CEN-TKT-000123: pidió factura» · «busca al cliente Ana»
• Usuarios (Superadministrador): «da de alta al usuario Laura Ríos, correo laura@clinica.com, como operario en Sendero» · «cambia el rol de Laura Ríos a supervisor» · «desactiva al usuario Laura Ríos» · «restablece la contraseña de Laura Ríos»
• Consultas: «¿cuántas fajas dorsolumbar hay en Chalco?» · «existencia de FA1 en todas las sucursales» · «¿cuánto cuesta la faja dorsolumbar?» · «¿cuántos productos hay en Centenario?» · «productos sin existencia en Chalco» · «¿qué está bajo el mínimo?» · «movimientos de FA1» · «¿quién cambió el precio de FA1?» · «¿quién es el responsable de Sendero?» · «valor del inventario» · «¿qué cambios hiciste?»`
