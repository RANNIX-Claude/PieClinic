// Diferencia de capturas de precio (inventario inicial): de las filas de invm_levantamiento saca las que traen una diferencia de PRECIO
// y dice contra qué fue: la etiqueta leída de la foto (OCR) o el precio del sistema (catálogo).
import { inconsistenciasDe } from './inventarioMovil.js'

export const TIPO_DIFERENCIA = { etiqueta: 'Contra la etiqueta (foto)', sistema: 'Contra el precio del sistema' }

const numero = v => { const n = Number(v); return v == null || v === '' || Number.isNaN(n) ? null : n }

/** Precios que leyó el OCR en la etiqueta: el primero viene en «esperado»; el mensaje puede traer más («$100.00 o $20.00 o …»). */
export function preciosLeidos(inc) {
  const texto = String(inc?.mensaje ?? '').split('de la etiqueta')[1] ?? ''
  const lista = [...texto.matchAll(/\$\s?([\d,]+(?:\.\d+)?)/g)].map(m => Number(m[1].replace(/,/g, ''))).filter(n => !Number.isNaN(n))
  const primero = numero(inc?.esperado)
  const todos = primero != null && !lista.includes(primero) ? [primero, ...lista] : lista
  return todos.length ? todos : (primero != null ? [primero] : [])
}

/** Una fila por captura con diferencia de precio: { ...captura, tipo, capturado, esperado, leidos }. */
export function diferenciasDePrecio(lista) {
  const out = []
  for (const x of lista ?? []) {
    const inc = inconsistenciasDe(x.inconsistencias).find(i => i.campo === 'precio')
    if (!inc) continue
    const tipo = /del sistema/i.test(inc.mensaje) ? 'sistema' : 'etiqueta'
    out.push({ ...x, tipo, capturado: numero(inc.capturado) ?? numero(x.precio_observado), esperado: numero(inc.esperado), leidos: tipo === 'etiqueta' ? preciosLeidos(inc) : [], mensaje: inc.mensaje })
  }
  return out
}

/** Medida del producto en texto («12 × 30 cm»), o null. */
export function medidaTexto(x) {
  const a = numero(x?.medida_ancho), h = numero(x?.medida_alto)
  if (a == null && h == null) return null
  return `${[a, h].filter(v => v != null).join(' × ')} cm`
}

/** Qué se revisa en la tarjeta (segunda columna): precio, talla, color, medida; lo demás (modelo, fabricante, código…) va en «otro». */
export const DATOS_TARJETA = ['precio', 'talla', 'color', 'medida']

/** Una fila por captura que no cuadra con su foto en CUALQUIER dato:
 *  { ...captura, tipos: Set('precio_etiqueta'|'precio_sistema'|'talla'|'color'|'otro'), dif: { campo → [{capturado, esperado, mensaje}] },
 *    tipoPrecio ('etiqueta'|'sistema'|null), capturado, esperado, leidos } («tipo» queda libre: es el tipo de producto). */
export function diferenciasDeCaptura(lista) {
  const out = []
  for (const x of lista ?? []) {
    const incs = inconsistenciasDe(x.inconsistencias)
    if (!incs.length) continue
    const dif = {}, tipos = new Set()
    for (const i of incs) {
      const campo = ['precio', 'talla', 'color', 'medida', 'codigo'].includes(i.campo) ? i.campo : 'otro'
      if (!dif[campo]) dif[campo] = []
      dif[campo].push(i)
      tipos.add(campo === 'precio' ? (/del sistema/i.test(i.mensaje) ? 'precio_sistema' : 'precio_etiqueta') : campo === 'medida' || campo === 'codigo' ? 'otro' : campo)
    }
    const p = (dif.precio ?? [])[0]
    const tipoPrecio = p ? (/del sistema/i.test(p.mensaje) ? 'sistema' : 'etiqueta') : null
    out.push({ ...x, dif, tipos, tipoPrecio, capturado: numero(p?.capturado) ?? numero(x.precio_observado), esperado: numero(p?.esperado),
      leidos: tipoPrecio === 'etiqueta' ? preciosLeidos(p) : [] })
  }
  return out
}

export const QUE_REVISAR = { precio_etiqueta: 'Precio contra la etiqueta (foto)', precio_sistema: 'Precio contra el sistema', talla: 'Talla', color: 'Color', otro: 'Otro dato (modelo, fabricante, código…)' }

/** Filtro de la cuadrícula: sucursal, qué revisar ('' o una llave de QUE_REVISAR) y texto (producto, SKU, código o persona). */
export function filtrarDiferencias(filas, { sede = '', tipo = '', q = '' } = {}) {
  const t = String(q ?? '').trim().toLowerCase()
  return (filas ?? []).filter(x => (!sede || x.sede_id === sede)
    && (!tipo || (x.tipos ? x.tipos.has(tipo) : x.tipo === tipo))
    && (!t || [x.producto, x.sku, x.codigo, x.persona].some(v => String(v ?? '').toLowerCase().includes(t))))
}

/** Precio válido para guardar: número mayor que cero (acepta «1,400» y «$1400»). null si no sirve. */
export function precioValido(v) {
  const n = Number(String(v ?? '').replace(/[$\s,]/g, ''))
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}

/** Quita la diferencia de precio de las capturas del mismo producto (lo que hace la base al guardar), para refrescar sin recargar. */
export function quitarDiferenciaPrecio(lista, productoId, precio) {
  return (lista ?? []).map(x => {
    if (x.producto_id !== productoId) return x
    const incs = inconsistenciasDe(x.inconsistencias).filter(i => i.campo !== 'precio')
    return { ...x, precio_observado: precio, inconsistencias: incs, con_inconsistencia: incs.length > 0 }
  })
}

/** Opciones limpias para un combo (talla, color…): solo valores que se repiten al menos `min` veces en el catálogo y no traen basura
 *  de la foto (paréntesis, «·», «precio», «pieza»), ordenados del más usado al menos usado. El valor actual siempre se puede escribir a mano. */
export function opcionesFrecuentes(valores, min = 3) {
  const cuenta = new Map()
  for (const v of valores ?? []) {
    const t = String(v ?? '').trim()
    if (!t || /[()·*]|precio|pieza|\bpz\b/i.test(t)) continue
    cuenta.set(t, (cuenta.get(t) ?? 0) + 1)
  }
  return [...cuenta].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([v]) => v)
}

/** Código leído de la foto: solo letras y números (quita espacios y guiones que mete el lector). */
export const limpiarCodigo = v => String(v ?? '').replace(/[^0-9A-Za-z]/g, '')
