// Reglas de la hoja de captura del inventario inicial móvil (migración 395), compartidas por la app instalable (/inv/) y /app/inventario-movil.
//   · Producto NUEVO: paso 1 foto de frente, paso 2 foto de atrás, paso 3 validar datos. Obligatorios: fotos, nombre, talla («Sin talla» vale),
//     y piezas. El precio de venta YA NO es obligatorio (2026-12-13): si la etiqueta no se lee, se guarda «pendiente de precio». Opcionales: color, modelo, proveedor, medida (dato complementario) y descripción.
//   · Producto EXISTENTE: piezas y foto obligatorias; precio del anaquel opcional. Se muestran todos sus atributos para compararlos.
//   · Complemento de inventario (`h.directo`, migración 564): se aplica al instante, así que el precio es obligatorio, las piezas son enteras, el producto
//     sin clasificar pide categoría y la foto solo se exige si el producto todavía no tiene ninguna.
//   · Inconsistencias: lo que no cuadra (precio distinto, talla distinta a la que se leyó de la etiqueta, lo que la persona marca como
//     «no coincide») se avisa en la hoja; si sigue adelante, el registro queda marcado para que supervisión lo revise.
import { precioDifiere, validarCaptura } from './inventarioMovil.js'
import { estadoCodigo } from '../textoProducto.js'

export const SIN_TALLA = 'Sin talla'
export const TALLAS_RAPIDAS = [SIN_TALLA, 'CH', 'M', 'G', 'XG', 'Única']

/** Atributos de un producto existente, en el orden en que se muestran. */
export const ATRIBUTOS = [
  ['sku', 'SKU'], ['codigo_barras', 'Código'], ['tipo', 'Tipo'], ['linea', 'Línea'], ['fabricante', 'Fabricante (marca)'],
  ['modelo', 'Modelo'], ['talla', 'Talla'], ['color', 'Color'], ['medida', 'Medida'], ['proveedor', 'Proveedor'],
  ['descripcion', 'Descripción'], ['precio_propuesto', 'Precio propuesto'], ['contado_sucursal', 'Ya contado aquí'], ['alta', 'Dado de alta por'],
]
/** Lo que se puede marcar como «no coincide» en un producto existente. */
export const MARCABLES = [['nombre', 'Nombre'], ['talla', 'Talla'], ['color', 'Color'], ['modelo', 'Modelo'], ['fabricante', 'Fabricante (marca)'], ['codigo', 'Código'], ['otro', 'Otra cosa']]

const norm = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const EQUIV_TALLA = { chico: 'ch', chica: 'ch', s: 'ch', mediano: 'm', mediana: 'm', md: 'm', med: 'm', grande: 'g', l: 'g', gd: 'g', gde: 'g', xl: 'xg', unitalla: 'unica', universal: 'unica', u: 'unica' }
/** Talla normalizada para comparar («Mediana» = «M», «GDE» = «G», «Unitalla» = «Única»). */
export const tallaNormal = t => { const n = norm(t); return EQUIV_TALLA[n] ?? n }

/** Lo que falta para poder guardar (lista de textos; vacía = completo). */
export function faltantes(h) {
  const f = []
  if (h.nuevo) {
    if (!(h.archivo || h.fotoPath)) f.push('Paso 1: foto del frente')
    if (!(h.archivoAtras || h.fotoAtrasPath)) f.push('Paso 2: foto de atrás')
    if (!String(h.nombre ?? '').trim()) f.push('Nombre del producto')
    if (!String(h.talla ?? '').trim()) f.push(`Talla (o «${SIN_TALLA}»)`)
    if (!String(h.categoria ?? '').trim()) f.push('Categoría del producto')
  } else if (h.directo) {
    if (!(h.archivo || h.fotoPath || tieneFoto(h))) f.push('Foto del frente')
    if (sinClasificar(h) && !String(h.categoria ?? '').trim()) f.push('Categoría del producto')
  } else {
    if (!(h.archivo || h.fotoPath)) f.push('Foto del frente')
    if (!(h.archivoAtras || h.fotoAtrasPath)) f.push('Foto de atrás (etiqueta)')
  }
  if (h.cantidad === '' || h.cantidad == null || Number.isNaN(Number(h.cantidad)) || Number(h.cantidad) < 0) f.push('Piezas que hay')
  if (h.directo && !(Number(h.precio) > 0)) f.push('Precio de venta')
  return f
}

/** ¿El producto ya tiene alguna foto de frente (catálogo o inventario)? */
export const tieneFoto = h => !!(h.fotos?.frente || h.fotos?.catalogo?.length || h.fotos?.catalogo_principal)
/** Producto dado de alta en un conteo que nadie ha clasificado todavía. */
export const sinClasificar = h => h.estado === 'provisional' && ['', 'Por clasificar'].includes(String(h.lineaActual ?? '').trim())

/** Error de formato (cantidad o precio inválidos) o null. */
export function errorFormato(h) {
  if (h.directo && h.cantidad !== '' && h.cantidad != null && !Number.isInteger(Number(h.cantidad))) return 'Las piezas deben ser un número entero.'
  return validarCaptura({ cantidad: h.cantidad, precio: h.precio, foto: true, exigirFoto: false })
}

const fmt = n => (Number(n) > 0 ? `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—')

/**
 * Inconsistencias de la captura: [{ campo, mensaje, esperado?, capturado? }].
 * `lectura` = lo que se leyó de las fotos (producto nuevo): { talla, precios: [{monto}] }.
 */
export function inconsistencias(h, lectura = null) {
  const r = []
  if (!h.nuevo) {
    // Sin precio de venta en el sistema NO es inconsistencia: el precio del anaquel es la propuesta que falta (Administración la aprueba).
    if (Number(h.precioLista) > 0 && h.precio !== '' && h.precio != null && precioDifiere(h.precio, h.precioLista))
      r.push({ campo: 'precio', mensaje: h.directo ? `El precio de venta cambiará de ${fmt(h.precioLista)} a ${fmt(h.precio)} en TODAS las sucursales.` : `El precio del anaquel (${fmt(h.precio)}) no coincide con el del sistema (${fmt(h.precioLista)}).`, esperado: String(h.precioLista), capturado: String(h.precio) })
    const ex = Number(h.existenciaSistema)
    if (h.directo ? ex !== 0 && Number(h.cantidad) !== ex : !h.ciego && h.existenciaSistema != null && Number.isFinite(ex) && Number(h.cantidad) >= 0 && Math.abs(Number(h.cantidad) - ex) >= Math.max(5, ex * 0.5))
      r.push({ campo: 'cantidad', mensaje: h.directo ? `En esta sucursal hay ${ex} registradas y quedarán ${Number(h.cantidad)}.` : `Contaste ${Number(h.cantidad)} y el sistema tiene ${ex}: revisa que no falte o sobre un anaquel.`, esperado: String(ex), capturado: String(h.cantidad) })
  } else if (lectura) {
    const lt = lectura.talla
    if (lt && h.talla && tallaNormal(h.talla) !== tallaNormal(SIN_TALLA) && tallaNormal(lt) !== tallaNormal(h.talla))
      r.push({ campo: 'talla', mensaje: `La talla que capturas (${h.talla}) no coincide con la que se leyó en la etiqueta (${lt}).`, esperado: lt, capturado: h.talla })
    if (lt && tallaNormal(h.talla) === tallaNormal(SIN_TALLA))
      r.push({ campo: 'talla', mensaje: `Marcaste «${SIN_TALLA}» pero en la etiqueta se leyó la talla ${lt}.`, esperado: lt, capturado: h.talla })
    const leidos = (lectura.precios ?? []).map(p => Number(p.monto)).filter(n => n > 0)
    if (leidos.length && Number(h.precio) > 0 && !leidos.some(p => !precioDifiere(h.precio, p)))
      r.push({ campo: 'precio', mensaje: `El precio que capturas (${fmt(h.precio)}) no coincide con el de la etiqueta (${leidos.map(fmt).join(' o ')}).`, esperado: String(leidos[0]), capturado: String(h.precio) })
  }
  for (const m of h.marcas ?? []) {
    const etiqueta = (MARCABLES.find(([k]) => k === m.campo) ?? [m.campo, m.campo])[1]
    r.push({ campo: m.campo, mensaje: `${etiqueta}: no coincide con el producto en la mano${m.nota ? ` — ${m.nota}` : ''}.`, esperado: m.esperado ?? undefined, capturado: m.nota || undefined })
  }
  return r
}

/**
 * Marcas de REVISIÓN de un producto nuevo (no piden confirmación; viajan con la captura y se ven en la matriz y en el saneamiento):
 *  · precio_pendiente: sin precio (no se leyó o la lectura fue dudosa) → el producto queda «pendiente de precio» y Caja no lo vende
 *  · codigo: código numérico que no cumple EAN-13 ni UPC-A («código por confirmar»), o códigos distintos entre fotos
 *  · nombre_original: el nombre venía en inglés (se guarda como referencia)
 */
export function marcasRevision(h) {
  if (!h?.nuevo) return []
  const r = [...(h.revision ?? [])].filter(m => !(m.campo === 'precio_pendiente' && Number(h.precio) > 0))
  if (!(Number(h.precio) > 0) && !r.some(m => m.campo === 'precio_pendiente')) r.push({ campo: 'precio_pendiente', mensaje: 'Precio pendiente de revisión: no se capturó precio de la etiqueta.' })
  const ec = estadoCodigo(h.codigo)
  if (ec.estado === 'por_confirmar' && !r.some(m => m.campo === 'codigo')) r.push({ campo: 'codigo', mensaje: `Código por confirmar: ${h.codigo} no cumple EAN-13 ni UPC-A (dígito de control).`, capturado: String(h.codigo) })
  if (h.nombreOriginal && !r.some(m => m.campo === 'nombre_original')) r.push({ campo: 'nombre_original', mensaje: 'Nombre traducido del inglés.', capturado: h.nombreOriginal })
  return r
}

/** Productividad por hora para dibujar: [{ hora: '8–9', n, sucursal, pct }] */
export function horasDeProductividad(p) {
  const horas = p?.horas ?? []
  const max = Math.max(1, ...horas.map(h => Math.max(Number(h.n) || 0, Number(h.sucursal) || 0)))
  return horas.map(h => ({ hora: `${h.hora}–${Number(h.hora) + 1}`, n: Number(h.n) || 0, sucursal: Number(h.sucursal) || 0, pct: Math.round(((Number(h.n) || 0) / max) * 100), pctSucursal: Math.round(((Number(h.sucursal) || 0) / max) * 100) }))
}

/** Ritmo de una persona: piezas por hora trabajada (de su primera a su última captura, mínimo una hora). */
export function ritmo(persona) {
  const ini = new Date(persona.primera).getTime(), fin = new Date(persona.ultima).getTime()
  const horas = Math.max(1, (fin - ini) / 3600000)
  return Math.round((Number(persona.total) || 0) / horas)
}
