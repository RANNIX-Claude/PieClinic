// Hoja de VALIDACIÓN FÍSICA del inventario: lo que dice el sistema en una sucursal, impreso como formato de trabajo para ir al piso, palomear y anotar
// la cantidad y el precio reales. Solo imprime: no cambia existencias ni precios. Sin DOM (node --test y scripts la usan igual que la pantalla).
import QRCode from 'qrcode'
import JsBarcode from 'jsbarcode'
import { esc } from '../exportarTabla.js'
import { codigoEtiqueta } from './etiquetas.js'

export const CRITERIOS_HOJA = Object.freeze({ linea: '', tipo: '', foto: '', orden: 'nombre', agrupar: 'tipo' })
export const FOTO = [['', 'Con y sin foto'], ['con', 'Solo con foto'], ['sin', 'Solo sin foto']]
export const ORDEN = [['nombre', 'Alfabético'], ['mayor', 'Precio: de mayor a menor'], ['menor', 'Precio: de menor a mayor']]
export const AGRUPAR = [['tipo', 'Tipo (bastones, sillas de ruedas…)'], ['linea', 'Línea'], ['', 'Sin agrupar']]
const CAMPO = { tipo: 'tipo_producto', linea: 'categoria' }
const SIN = { tipo: 'Sin tipo asignado', linea: 'Sin línea' }

const n = v => Number(v ?? 0) || 0
const limpio = v => String(v ?? '').replace(/\s+/g, ' ').trim()
const orden = (a, b) => limpio(a).localeCompare(limpio(b), 'es', { sensitivity: 'base', numeric: true })
const pesos = v => (v == null ? 'Sin precio' : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }))

/** Valores de una lista de filtro, sin repetir por mayúsculas ni acentos, en orden alfabético. */
export function valoresHoja(filas, campo) {
  const m = new Map()
  for (const f of filas) { const v = limpio(f[CAMPO[campo]]); if (v) m.set(v.toLocaleLowerCase('es'), m.get(v.toLocaleLowerCase('es')) ?? v) }
  return [...m.values()].sort(orden)
}

/** filas = [{ …producto, existencia, precio (null = sin precio), con_foto }] → [{ nombre, filas, piezas }] ya filtrado, ordenado y agrupado. */
export function gruposHoja(filas, criterios = {}) {
  const c = { ...CRITERIOS_HOJA, ...criterios }
  const igual = (v, x) => !x || orden(v, x) === 0
  const alfa = (a, b) => orden(a.nombre, b.nombre) || orden(a.sku, b.sku)
  const porPrecio = s => (a, b) => (a.precio == null) - (b.precio == null) || s * (n(a.precio) - n(b.precio)) || alfa(a, b)   // sin precio, al final
  const r = filas.filter(f => igual(f.categoria, c.linea) && igual(f.tipo_producto, c.tipo) && (!c.foto || !!f.con_foto === (c.foto === 'con')))
    .sort(c.orden === 'mayor' ? porPrecio(-1) : c.orden === 'menor' ? porPrecio(1) : alfa)
  const g = new Map()
  for (const f of r) {
    const nombre = c.agrupar ? limpio(f[CAMPO[c.agrupar]]) : ''
    const k = nombre.toLocaleLowerCase('es')
    if (!g.has(k)) g.set(k, { nombre: nombre || (c.agrupar ? SIN[c.agrupar] : ''), sinDato: !nombre, filas: [], piezas: 0 })
    g.get(k).filas.push(f); g.get(k).piezas += n(f.existencia)
  }
  return [...g.values()].sort((a, b) => a.sinDato - b.sinDato || orden(a.nombre, b.nombre))
}

export const textoCriteriosHoja = c => [c.linea && `Línea: ${c.linea}`, c.tipo && `Tipo: ${c.tipo}`, c.foto && FOTO.find(x => x[0] === c.foto)[1],
  `Orden: ${ORDEN.find(x => x[0] === c.orden)?.[1].toLowerCase()}`, c.agrupar && `Agrupado por ${c.agrupar === 'tipo' ? 'tipo' : 'línea'}`].filter(Boolean).join(' · ')

/** QR en SVG (con su margen blanco). '' si no se puede representar. */
export function svgQr(valor) {
  try {
    const { size, data } = QRCode.create(valor, { errorCorrectionLevel: 'M' }).modules
    let d = ''
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y * size + x]) { let w = 1; while (x + w < size && data[y * size + x + w]) w++; d += `M${x} ${y}h${w}v1h-${w}z`; x += w }
    return `<svg class="qr" viewBox="-2 -2 ${size + 4} ${size + 4}" shape-rendering="crispEdges"><path d="${d}"/></svg>`
  } catch { return '' }
}
/** Código de barras en SVG, sin el número (va aparte, en letra chica). '' si no se puede representar. */
export function svgBarras({ valor, formato }) {
  try {
    const o = {}
    JsBarcode(o, valor, { format: formato })
    const bits = o.encodings.map(e => e.data).join('')
    let d = ''
    for (let x = 0; x < bits.length; x++) if (bits[x] === '1') { let w = 1; while (bits[x + w] === '1') w++; d += `M${x} 0h${w}v10h-${w}z`; x += w }
    return `<svg class="cb" viewBox="-8 0 ${bits.length + 16} 10" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="${d}"/></svg>`
  } catch { return '' }
}

const ESTILO = `@page { size: letter landscape; margin: 9mm 9mm 11mm; @bottom-right { content: "Hoja " counter(page) " de " counter(pages); font: 8pt Arial, sans-serif; } }
* { box-sizing: border-box; } body { font: 9pt/1.25 Arial, Helvetica, sans-serif; color: #000; margin: 0; background: #fff; }
header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #7B5EA7; padding-bottom: 6px; } header img { height: 48px; }
h1 { font-size: 15pt; margin: 0; } .meta { font-size: 8.5pt; color: #333; }
.sede { font-size: 11pt; font-weight: bold; } .firma { display: flex; gap: 18px; margin: 9px 0 7px; font-size: 9pt; } .firma span { flex: 1; border-bottom: 1px solid #000; padding-bottom: 2px; white-space: nowrap; }
.como { font-size: 8.5pt; margin: 0 0 6px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; } thead { display: table-header-group; } tr { break-inside: avoid; }
th { background: #EDE7F6; font-size: 8pt; padding: 3px; border: 1px solid #777; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
td { border: 1px solid #999; padding: 2px 4px; height: 15mm; vertical-align: middle; } .hoy { text-align: left; font-weight: normal; background: #fff; border: 0; font-size: 8pt; }
.grupo td { height: auto; background: #F3F0F8; font-weight: bold; font-size: 10pt; padding: 4px 6px; -webkit-print-color-adjust: exact; print-color-adjust: exact; } .grupo { break-after: avoid; }
.qr { display: block; width: 13.5mm; height: 13.5mm; margin: 0 auto; } .cb { display: block; width: 100%; height: 8mm; } .num { font-size: 11pt; font-weight: bold; text-align: center; line-height: 1.1; overflow-wrap: anywhere; }
.nom { font-weight: bold; font-size: 8.5pt; line-height: 1.15; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; } .var { font-size: 9.5pt; } .otro { font-size: 7.5pt; font-weight: normal; }
.c { text-align: center; } .ex { text-align: center; font-size: 13pt; font-weight: bold; } .pr { text-align: right; font-size: 10pt; white-space: nowrap; }
.ok i { display: block; width: 6mm; height: 6mm; border: 1.5px solid #000; margin: 0 auto; } .esc { vertical-align: bottom; } .esc i { display: block; border-bottom: 1px solid #555; margin: 0 2px 2.5mm; }
.obs i { display: block; border-bottom: 1px solid #999; height: 5.5mm; margin: 0 2px; } h2 { font-size: 11pt; margin: 14px 0 4px; break-after: avoid; }`
const COLS = [['OK', 11], ['QR', 17], ['Código de barras', 50], ['Producto', 0], ['Existencia sistema', 18], ['Precio sistema', 23], ['Cantidad real', 21], ['Precio real', 25], ['Observaciones', 42]]
const HUECOS = '<td class="esc"><i></i></td><td class="esc"><i></i></td><td class="obs"><i></i><i></i></td>'

/** Documento completo, listo para imprimir o guardar como PDF. grupos = gruposHoja(…). */
export function htmlHojaValidacion({ grupos, sede, organizacion, criterios, logo, fecha = new Date(), enBlanco = 8 }) {
  const productos = grupos.reduce((t, g) => t + g.filas.length, 0), piezas = grupos.reduce((t, g) => t + g.piezas, 0)
  const cuando = fecha.toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City' })
  const cab = `<colgroup>${COLS.map(([, w]) => `<col${w ? ` style="width:${w}mm"` : ''}>`).join('')}</colgroup><thead><tr><th class="hoy" colspan="${COLS.length}">Validación física de inventario · ${esc(sede)} · ${esc(cuando)}</th></tr><tr>${COLS.map(([t]) => `<th>${t}</th>`).join('')}</tr></thead>`
  const fila = p => {
    const c = codigoEtiqueta(p)
    const variante = [['Modelo', p.modelo], ['Color', p.color], ['Talla', p.talla]].filter(x => limpio(x[1])).map(([k, v]) => `${k} <b>${esc(limpio(v))}</b>`).join(' · ')
    return `<tr><td class="ok"><i></i></td><td>${c.valor ? svgQr(c.valor) : ''}</td><td>${c.valor ? svgBarras(c) : ''}<div class="num">${esc(c.valor || 'Sin código')}${p.sku && p.sku !== c.valor ? `<div class="otro">SKU ${esc(p.sku)}</div>` : ''}</div></td>
<td><div class="nom">${esc(limpio(p.nombre))}</div><div class="var">${variante}</div></td><td class="ex">${n(p.existencia).toLocaleString('es-MX')}</td><td class="pr">${esc(pesos(p.precio))}</td>${HUECOS}</tr>`
  }
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Validacion fisica ${esc(sede)}</title><style>${ESTILO}</style></head><body>
<header>${logo ? `<img src="${esc(logo)}" alt="">` : ''}<div><h1>Validación física de inventario</h1><div class="sede">${esc(sede)} · ${esc(cuando)}</div><div class="meta">${esc([organizacion, `${productos.toLocaleString('es-MX')} productos`, `${piezas.toLocaleString('es-MX')} piezas según el sistema`].filter(Boolean).join(' · '))}</div><div class="meta">${esc(criterios ?? '')}</div></div></header>
<div class="firma"><span>Revisó:</span><span>Fecha y hora:</span><span>Firma:</span></div>
<p class="como">Si la cantidad y el precio coinciden, palomea «OK». Si no, anota lo que hay en el piso en «Cantidad real» y «Precio real».</p>
<table>${cab}<tbody>${grupos.map(g => `${g.nombre ? `<tr class="grupo"><td colspan="${COLS.length}">${esc(g.nombre)} · ${g.filas.length} producto${g.filas.length === 1 ? '' : 's'} · ${g.piezas.toLocaleString('es-MX')} pieza${g.piezas === 1 ? '' : 's'}</td></tr>` : ''}${g.filas.map(fila).join('\n')}`).join('\n')}</tbody></table>
${enBlanco ? `<h2>Productos que están en el piso y no aparecen en la lista</h2><table><colgroup><col style="width:52mm"><col><col style="width:21mm"><col style="width:25mm"><col style="width:48mm"></colgroup><thead><tr><th>Código</th><th>Producto, modelo, color y talla</th><th>Cantidad real</th><th>Precio real</th><th>Observaciones</th></tr></thead><tbody>${'<tr><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(enBlanco)}</tbody></table>` : ''}
</body></html>`
}
