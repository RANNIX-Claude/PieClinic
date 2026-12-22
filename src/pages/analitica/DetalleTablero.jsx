// Detalle de operaciones de los Tableros (estilo «Corte del día — Detalle de operaciones» de IwolPark): tabla con filtros, exportación a CSV y ficha del registro.
// Se usa al final de cada pestaña y también dentro de la ventana que se abre al hacer clic en una barra, fila, rebanada o celda de las gráficas.
// Los filtros viajan como texto «campo:valor;campo:~texto» (~ = contiene). Los datos vienen de la RPC tablero_detalle (migración 503).
import { useEffect, useMemo, useState } from 'react'
import { rpc } from '../../lib/api'
import Modal from '../../components/ui/Modal'
import { dia, ent, fcorta, mon, num, sumar } from '../../components/ui/GraficasTablero'

export const TIPO_DETALLE = { inicial: 'captura', inventario: 'inventario', ventas: 'ventas', servicios: 'servicios', ingresos: 'ingresos', compras: 'compras' }
const corto = s => String(s ?? '').replace(/^Pie Clinic\s*/i, '').replace(' (matriz)', '')
const TIPOS_MOV = { compra: 'Compra', conteo: 'Conteo / ajuste', venta: 'Venta', traspaso_entrada: 'Traspaso entrada', traspaso_salida: 'Traspaso salida' }
const NOM = { rubro: 'Rubro', vendedor: 'Vendió', servicio: 'Servicio', atendio: 'Atendió', linea: 'Línea', d: 'Fecha', h: 'Hora', sede: 'Sucursal', tipo: 'Tipo', persona: 'Persona', metodo: 'Método', estado: 'Estado', proveedor: 'Proveedor', categoria: 'Línea', metodos: 'Pago', tipos: 'Concepto', conceptos: 'Contiene', folio: 'Folio' }

export const parseF = s => Object.fromEntries(String(s || '').split(';').filter(Boolean).map(p => { const i = p.indexOf(':'); return [p.slice(0, i), p.slice(i + 1)] }))
export const strF = o => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}:${v}`).join(';')
const valor = (r, k) => (k === 'd' ? dia(r.d) : r[k])
const aplica = (rows, f, q) => {
  const txt = q.trim().toLowerCase()
  return rows.filter(r => Object.entries(f).every(([k, v]) => {
    const x = valor(r, k)
    if (v.startsWith('!')) return !v.slice(1).split(',').includes(String(x ?? ''))
    if (v.startsWith('^')) return String(x ?? '').startsWith(v.slice(1))
    return v.startsWith('~') ? String(x ?? '').toLowerCase().includes(v.slice(1).toLowerCase()) : String(x ?? '') === v
  }) && (!txt || [r.folio, r.producto, r.codigo, r.conceptos, r.persona, r.proveedor, r.sede, r.nota, r.servicio, r.atendio, r.linea].some(t => String(t ?? '').toLowerCase().includes(txt))))
}
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const rotulo = (k, v) => (v.startsWith('!') ? 'otros métodos' : v === '^' ? 'todo el período' : v.startsWith('^') ? `${MESES[+v.slice(6, 8) - 1] ?? ''} ${v.slice(1, 5)}` : v.startsWith('~') ? v.slice(1) : k === 'd' ? fcorta(v) : k === 'h' ? `${v}:00` : k === 'sede' ? corto(v) : k === 'tipo' ? (TIPOS_MOV[v] || v) : v)

// Columnas por concepto. fmt devuelve el texto/elemento; cls = clase de la celda.
const COLS = {
  captura: [['d', 'Fecha', r => fcorta(r.d)], ['hora', 'Hora', r => r.hora], ['sede', 'Sucursal', r => corto(r.sede)], ['folio', 'Conteo', r => r.folio, 'fo'], ['persona', 'Persona', r => r.persona], ['producto', 'Producto', r => r.producto],
    ['codigo', 'Código', r => r.codigo], ['cantidad', 'Cant.', r => ent(r.cantidad), 'r'], ['precio', 'Precio visto', r => (r.precio != null ? mon(r.precio) : '—'), 'r'], ['metodo', 'Método', r => (r.metodo === 'camara' ? 'Cámara' : 'Manual')]],
  inventario: [['sede', 'Sucursal', r => corto(r.sede)], ['producto', 'Producto', r => r.producto], ['codigo', 'Código', r => r.codigo], ['linea', 'Línea', r => r.linea], ['tipo', 'Tipo', r => r.tipo], ['proveedor', 'Proveedor', r => r.proveedor],
    ['piezas', 'Piezas', r => ent(r.piezas), 'r'], ['precio', 'Precio venta', r => mon(r.precio), 'r'], ['valor_venta', 'Valor venta', r => mon(r.valor_venta), 'r im'], ['costo', 'Costo', r => (r.costo != null ? mon(r.costo) : '—'), 'r'], ['valor_costo', 'Valor compra', r => (r.valor_costo != null ? mon(r.valor_costo) : '—'), 'r']],
  servicios: [['d', 'Fecha', r => fcorta(r.d)], ['folio', 'Nota', r => r.folio, 'fo'], ['sede', 'Sucursal', r => corto(r.sede)], ['servicio', 'Servicio', r => r.servicio], ['categoria', 'Categoría', r => r.categoria], ['atendio', 'Atendió', r => r.atendio],
    ['cantidad', 'Cant.', r => ent(r.cantidad), 'r'], ['precio', 'Precio', r => mon(r.precio), 'r'], ['importe', 'Importe', r => mon(r.importe), 'r im']],
  ventas: [['d', 'Fecha', r => fcorta(r.d)], ['hora', 'Hora', r => r.hora], ['folio', 'Folio', r => r.folio, 'fo'], ['sede', 'Sucursal', r => corto(r.sede)], ['persona', 'Cajero', r => r.persona], ['estado', 'Estado', r => <span className="tb-tt">{({ cobrada: 'Cobrada', por_cobrar: 'Por cobrar', cuenta_abierta: 'Abierta' })[r.estado] || r.estado}</span>],
    ['metodos', 'Pago', r => r.metodos || '—'], ['conceptos', 'Conceptos', r => r.conceptos, 'cn'], ['total', 'Importe', r => mon(r.total), 'r im']],
  ingresos: [['d', 'Fecha', r => fcorta(r.d)], ['folio', 'Nota', r => r.folio, 'fo'], ['sede', 'Sucursal', r => corto(r.sede)], ['tipo', 'Tipo', r => r.tipo], ['rubro', 'Rubro', r => r.rubro], ['concepto', 'Concepto', r => r.concepto, 'cn'],
    ['metodo', 'Forma de pago', r => <span className="tb-tt">{r.metodo}</span>], ['atendio', 'Atendió', r => r.atendio], ['vendedor', 'Vendió', r => r.vendedor], ['monto', 'Ingreso', r => mon(r.monto), 'r im']],
  compras: [['d', 'Fecha factura', r => fcorta(r.d)], ['folio', 'Folio', r => r.folio || '—', 'fo'], ['sede', 'Sucursal', r => corto(r.sede)], ['proveedor', 'Proveedor', r => r.proveedor], ['renglones', 'Renglones', r => ent(r.renglones), 'r'], ['piezas', 'Piezas', r => ent(r.piezas), 'r'], ['conceptos', 'Conceptos', r => r.conceptos, 'cn'],
    ['subtotal', 'Subtotal', r => mon(r.subtotal), 'r'], ['iva', 'IVA', r => mon(r.iva), 'r'], ['total', 'Total', r => mon(r.total), 'r im']],
}
const FILTROS = { captura: ['sede', 'persona', 'metodo'], inventario: ['sede', 'linea', 'tipo', 'proveedor'], ventas: ['sede', 'estado', 'persona', 'metodos'], servicios: ['sede', 'servicio', 'categoria', 'atendio'], ingresos: ['sede', 'tipo', 'rubro', 'metodo', 'atendio', 'vendedor'], compras: ['sede', 'proveedor'] }
const TITULO = { captura: 'Detalle de capturas', ingresos: 'Detalle de ingresos (dinero recibido por renglón y forma de pago)', inventario: 'Detalle del inventario (existencias)', servicios: 'Detalle de servicios prestados', ventas: 'Detalle de tickets emitidos', compras: 'Detalle de compras' }

/** Carga el detalle del concepto activo y lo mantiene al día. */
// El detalle de ingresos reparte cada pago entre sus renglones y es pesado: se pide solo para períodos de hasta ~3 meses.
const demasiadoLargo = (tipo, desde, hasta) => tipo === 'ingresos' && (!desde || !hasta || (new Date(hasta) - new Date(desde)) / 864e5 > 92)

export function useDetalle(tipo0, desde, hasta, sede) {
  const limitado = demasiadoLargo(tipo0, desde, hasta)
  const tipo = limitado ? null : tipo0
  const [est0, setEst] = useState({ cargando: true, error: null, data: null })
  const est = limitado ? { cargando: false, error: null, data: null, limitado: true } : est0
  const cargar = async () => {
    if (!tipo) return
    const { data, error } = await rpc('tablero_detalle', { p_tipo: tipo, p_desde: desde, p_hasta: hasta, p_sede: sede || null, p_limite: 5000 })
    setEst({ cargando: false, error: error ? (error.message || String(error)) : null, data: error ? null : data })
  }
  useEffect(() => { if (!tipo) return; setEst(e => ({ ...e, cargando: true })); cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t) }, [tipo, desde, hasta, sede])   // eslint-disable-line react-hooks/exhaustive-deps
  return est
}

function csv(tipo, rows) {
  const cols = COLS[tipo].filter(c => !['costo', 'valor_costo'].includes(c[0]) || rows.some(r => r.costo != null))
  const raw = (r, k) => (k === 'd' ? dia(r.d) : k === 'metodo' ? r.metodo : r[k] ?? '')
  const esc = v => `"${String(v).replace(/"/g, '""')}"`
  const t = [cols.map(c => esc(c[1])).join(','), ...rows.map(r => cols.map(c => esc(raw(r, c[0]))).join(','))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + t], { type: 'text/csv;charset=utf-8' }))
  a.download = `tablero_${tipo}_${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

function Ficha({ tipo, r }) {
  const campos = COLS[tipo].filter(c => c[0] !== 'conceptos').map(c => [c[1], c[2](r)])
  const lin = r.lineas ?? []
  return <>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: '8px 20px', marginBottom: 14 }}>
      {campos.map(([l, v]) => <div key={l}><div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em', color: 'var(--mu)', textTransform: 'uppercase' }}>{l}</div><div style={{ fontSize: 13.5 }}>{v}</div></div>)}
      {r.nota && <div style={{ gridColumn: '1/-1' }}><div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--mu)' }}>NOTA</div>{r.nota}</div>}
    </div>
    {lin.length > 0 && <div className="tb-sc"><table className="tb-tabla"><thead><tr><th>Concepto</th>{tipo === 'ventas' && <th>Tipo</th>}<th className="r">Cant.</th><th className="r">Precio</th><th className="r">Importe</th></tr></thead>
      <tbody>{lin.map((l, i) => <tr key={i} style={{ cursor: 'default' }}><td>{l.descripcion}</td>{tipo === 'ventas' && <td>{l.tipo}</td>}<td className="r">{ent(l.cantidad)}</td><td className="r">{mon(l.precio)}</td><td className="r im">{mon(l.importe)}</td></tr>)}</tbody></table></div>}
  </>
}

/** Tabla con filtros. inicial = filtros de partida (texto «campo:valor;…»); en la ventana de clic se muestra encabezado con Volver. */
export function PanelDetalle({ tipo, det, inicial = '', alto = 460 }) {
  const [f, setF] = useState(() => parseF(inicial))
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [tope, setTope] = useState(100)
  useEffect(() => { setF(parseF(inicial)); setTope(100) }, [inicial])
  const filas = det?.data?.filas ?? []
  const vis = useMemo(() => aplica(filas, f, q), [filas, f, q])
  const opc = k => [...new Set(filas.map(r => valor(r, k)).filter(x => x != null && x !== ''))].sort()
  const totales = tipo === 'ventas' ? [`${ent(vis.length)} tickets emitidos`, mon(sumar(vis, r => r.total))]
    : tipo === 'ingresos' ? [`${ent(vis.length)} registros`, mon(sumar(vis, r => r.monto))]
    : tipo === 'servicios' ? [`${ent(sumar(vis, r => r.cantidad))} servicios`, mon(sumar(vis, r => r.importe))]
      : tipo === 'inventario' ? [`${ent(vis.length)} artículos`, `${ent(sumar(vis, r => r.piezas))} piezas`, `${mon(sumar(vis, r => r.valor_venta), 0)} a precio de venta`, ...(vis.some(r => r.valor_costo != null) ? [`${mon(sumar(vis, r => r.valor_costo), 0)} a precio de compra`] : [])]
      : tipo === 'compras' ? [`${ent(vis.length)} documentos`, `${ent(sumar(vis, r => r.piezas))} piezas`, mon(sumar(vis, r => r.total))]
        : [`${ent(vis.length)} capturas`, `${ent(sumar(vis, r => r.cantidad))} piezas`]
  const cols = COLS[tipo].filter(c => !['costo', 'valor_costo'].includes(c[0]) || filas.some(r => r.costo != null))
  const ponF = (k, v) => setF(o => { const n = { ...o }; if (v === '') delete n[k]; else n[k] = v; return n })
  if (det?.limitado) return <div className="tb-vacio">El detalle de ingresos se muestra para períodos de hasta 3 meses: elige un mes o una semana en el filtro de período. Los totales de arriba sí cubren todo el período.</div>
  if (det?.cargando && !det.data) return <div className="tb-vacio">Cargando detalle…</div>
  if (det?.error) return <div className="tb-vacio" style={{ color: 'var(--rj)' }}>{det.error}</div>
  if (sel) return <><button className="tb-btnmo sec" onClick={() => setSel(null)} style={{ marginBottom: 12 }}>← Volver</button><Ficha tipo={tipo} r={sel} /></>
  return <>
    <div className="tb-res">{totales.map((t, i) => <b key={i}>{t}</b>)}{det?.data?.truncado && <span style={{ color: 'var(--rj)' }}>Se muestran los 5,000 más recientes de {ent(det.data.total)}: acota el período.</span>}</div>
    <div className="tb-filtros">
      {FILTROS[tipo].map(k => <select key={k} aria-label={NOM[k]} value={f[k] && !f[k].startsWith('~') ? f[k] : ''} onChange={e => ponF(k, e.target.value)}>
        <option value="">{NOM[k]}: todos</option>{opc(k).map(v => <option key={v} value={v}>{k === 'sede' ? corto(v) : v}</option>)}
      </select>)}
      <input type="search" placeholder="Buscar folio, producto, persona…" value={q} onChange={e => setQ(e.target.value)} style={{ minWidth: 230 }} />
      {Object.entries(f).filter(([k, v]) => !FILTROS[tipo].includes(k) || v.startsWith('~')).map(([k, v]) => <span className="tb-chip" key={k}>{NOM[k] || k}: {rotulo(k, v)}<button aria-label="Quitar filtro" onClick={() => ponF(k, '')}>×</button></span>)}
      {(Object.keys(f).length > 0 || q) && <button className="tb-btnmo sec" onClick={() => { setF({}); setQ('') }}>Limpiar</button>}
      <div style={{ flex: 1 }} />
      <button className="tb-btnmo" onClick={() => csv(tipo, vis)} disabled={!vis.length}>⬇ Exportar CSV</button>
    </div>
    <div className="tb-sc" style={{ maxHeight: alto }}>
      <table className="tb-tabla"><thead><tr>{cols.map(c => <th key={c[0]} className={c[3]?.includes('r') ? 'r' : ''}>{c[1]}</th>)}</tr></thead>
        <tbody>{vis.slice(0, tope).map((r, i) => <tr key={r.id ?? i} onClick={() => setSel(r)}>{cols.map(c => <td key={c[0]} className={c[3] || ''}>{c[2](r)}</td>)}</tr>)}
          {!vis.length && <tr style={{ cursor: 'default' }}><td colSpan={cols.length} className="tb-vacio">Sin registros con estos filtros</td></tr>}</tbody></table>
    </div>
    {vis.length > tope && <div style={{ textAlign: 'center', marginTop: 10 }}><button className="tb-btnmo sec" onClick={() => setTope(t => t + 200)}>Mostrar más ({ent(vis.length - tope)} restantes)</button></div>}
  </>
}

/** Sección al final de cada pestaña. */
export function SeccionDetalle({ tipo, det }) {
  return <div className="tb-card">
    <h3>Detalle de operaciones</h3>
    <div className="d">{TITULO[tipo]} del período · clic en una fila para ver el registro completo · las gráficas de arriba también abren este detalle al hacer clic</div>
    <PanelDetalle tipo={tipo} det={det} />
  </div>
}

/** Ventana que se abre al hacer clic en una gráfica. */
export function VentanaDetalle({ tipo, det, filtro, onClose }) {
  const f = parseF(filtro)
  const migas = Object.entries(f).map(([k, v]) => `${NOM[k] || k}: ${rotulo(k, v)}`).join(' · ')
  return <Modal open={!!filtro} onClose={onClose} size="xl" title={`${TITULO[tipo]} — ${migas}`}>
    <PanelDetalle tipo={tipo} det={det} inicial={filtro} alto={520} />
  </Modal>
}
