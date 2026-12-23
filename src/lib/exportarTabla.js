// Exportación común de tablas (grids): Excel, CSV y PDF del UNIVERSO FILTRADO (todas las páginas, no solo la visible).
// Excel con exceljs (carga bajo demanda), CSV UTF-8 con BOM (Excel lo abre con acentos) y PDF por impresión del navegador
// (iframe oculto → «Guardar como PDF»), con encabezado de la clínica, título, criterios, fecha y número de registros.
// La bitácora la registra quien llama (MenuExportar), para que esta lógica se pruebe sin base de datos.

export const FORMATOS = [
  { id: 'xlsx', etiqueta: 'Excel (.xlsx)' },
  { id: 'csv', etiqueta: 'CSV (.csv)' },
  { id: 'pdf', etiqueta: 'PDF (imprimir)' },
]

const limpio = v => (v == null ? '' : typeof v === 'boolean' ? (v ? 'Sí' : 'No') : v instanceof Date ? v : typeof v === 'object' ? '' : v)
const texto = v => { const x = limpio(v); return x instanceof Date ? x.toISOString().slice(0, 10) : String(x) }
const fechaArchivo = () => new Date().toISOString().slice(0, 10)
export const nombreArchivo = s => (String(s || 'datos').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'datos')

/** CSV RFC 4180 con BOM. */
export function aCSV(columnas, filas) {
  const celda = v => { const s = texto(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return '﻿' + [columnas, ...filas].map(r => r.map(celda).join(',')).join('\r\n')
}

function descargar(blob, archivo) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = archivo
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const esc = s => texto(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const numMx = v => (typeof v === 'number' ? v.toLocaleString('es-MX', { maximumFractionDigits: 2 }) : texto(v))

const pesos = v => v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })

/** HTML de la hoja imprimible (se prueba sin navegador). moneda: [bool] por columna; totales: [número|null] por columna, renglón final. */
export function htmlPdf({ titulo, columnas, filas, moneda = [], totales, criterios, organizacion, sede, usuario, logo }) {
  const horizontal = columnas.length > 6
  const meta = [organizacion, sede, `${filas.length} registro${filas.length === 1 ? '' : 's'}`, new Date().toLocaleString('es-MX'), usuario && `por ${usuario}`].filter(Boolean).join(' · ')
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
@page { size: ${horizontal ? 'letter landscape' : 'letter'}; margin: 12mm 10mm; }
body { font: 10px/1.35 Arial, Helvetica, sans-serif; color: #000; margin: 0; }
header { display: flex; align-items: center; gap: 10px; border-bottom: 2px solid #7B5EA7; padding-bottom: 6px; margin-bottom: 6px; }
header img { height: 34px; }
h1 { font-size: 15px; margin: 0; } .meta { color: #444; font-size: 9px; } .crit { font-size: 9px; margin: 0 0 6px; color: #222; }
table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; }
th { background: #F2EEFA; text-align: left; font-size: 9px; } th, td { border: 1px solid #ccc; padding: 3px 4px; vertical-align: top; }
td.n { text-align: right; white-space: nowrap; } tr { page-break-inside: avoid; }
.t td { font-weight: bold; background: #F7F5FB; }
</style></head><body><header>${logo ? `<img src="${esc(logo)}" alt="">` : ''}<div><h1>${esc(titulo)}</h1><div class="meta">${esc(meta)}</div></div></header>
${criterios ? `<p class="crit"><b>Criterios:</b> ${esc(criterios)}</p>` : ''}
<table><thead><tr>${columnas.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
${filas.map(r => `<tr>${r.map((v, i) => `<td${typeof v === 'number' ? ' class="n"' : ''}>${esc(moneda[i] && typeof v === 'number' ? pesos(v) : numMx(v))}</td>`).join('')}</tr>`).join('\n')}
${totales ? `<tr class="t">${totales.map((v, i) => `<td${v == null ? '' : ' class="n"'}>${v == null ? (i ? '' : 'Total') : esc(numMx(v))}</td>`).join('')}</tr>\n` : ''}</tbody></table></body></html>`
}

function imprimirHtml(html) {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  Object.assign(f.style, { position: 'fixed', right: 0, bottom: 0, width: 0, height: 0, border: 0 })
  document.body.appendChild(f)
  const d = f.contentDocument
  d.open(); d.write(html); d.close()
  const lanzar = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60_000) }
  const img = d.querySelector('img')
  if (img && !img.complete) { img.onload = img.onerror = lanzar } else setTimeout(lanzar, 50)
}

/**
 * formato: 'xlsx' | 'csv' | 'pdf'
 * datos: { titulo, nombre?, columnas: [etiquetas], filas: [[valores]], criterios?, organizacion?, sede?, usuario?, logo?, entidad? }
 */
export async function exportarTabla(formato, datos) {
  const { titulo = 'Datos', columnas, filas } = datos
  const base = `${nombreArchivo(datos.nombre || titulo)}_${fechaArchivo()}`
  if (formato === 'csv') {
    descargar(new Blob([aCSV(columnas, filas)], { type: 'text/csv;charset=utf-8' }), `${base}.csv`)
  } else if (formato === 'pdf') {
    imprimirHtml(htmlPdf(datos))
  } else {
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(String(titulo).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Datos', { views: [{ state: 'frozen', ySplit: 1 }] })
    ws.addRow(columnas)
    ws.getRow(1).font = { bold: true }
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2EEFA' } }
    filas.forEach(r => ws.addRow(r.map(limpio)))
    if (columnas.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } }
    columnas.forEach((c, i) => {
      const largo = Math.max(String(c).length, ...filas.slice(0, 200).map(r => texto(r[i]).length))
      ws.getColumn(i + 1).width = Math.min(50, Math.max(10, largo + 2))
    })
    const info = wb.addWorksheet('Criterios')
    ;[['Reporte', titulo], ['Clínica', datos.organizacion ?? ''], ['Sucursal', datos.sede ?? ''], ['Criterios', criterios || 'sin filtros'],
      ['Registros', filas.length], ['Generado', new Date().toLocaleString('es-MX')], ['Por', datos.usuario ?? '']].forEach(r => info.addRow(r))
    info.getColumn(1).font = { bold: true }; info.getColumn(1).width = 14; info.getColumn(2).width = 70
    const buf = await wb.xlsx.writeBuffer()
    descargar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${base}.xlsx`)
  }
}

/** Lee una <table> del DOM (para las tablas propias de cada pantalla): omite columnas sin encabezado (acciones). */
export function leerTablaDom(tabla) {
  const filaEnc = tabla.tHead?.rows[tabla.tHead.rows.length - 1] ?? tabla.rows[0]
  if (!filaEnc) return { columnas: [], filas: [] }
  const enc = [...filaEnc.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim()) // textContent: sin el text-transform del estilo
  const usar = enc.map((t, i) => (t ? i : -1)).filter(i => i >= 0)
  const cuerpo = tabla.tBodies.length ? [...tabla.tBodies].flatMap(b => [...b.rows]) : [...tabla.rows].slice(1)
  const num = s => (/^-?\$?\s?[\d,]+(\.\d+)?\s?%?$/.test(s) && /\d/.test(s) ? Number(s.replace(/[$,%\s]/g, '')) : s)
  const filas = cuerpo.filter(r => r.cells.length >= usar.length && r.offsetParent !== null)
    .map(r => usar.map(i => num((r.cells[i]?.innerText ?? '').trim().replace(/\s*\n\s*/g, ' '))))
  return { columnas: usar.map(i => enc[i]), filas }
}
