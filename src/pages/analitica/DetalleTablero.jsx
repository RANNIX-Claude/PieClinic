// Detalle de operaciones de los Tableros (estilo «Corte del día — Detalle de operaciones» de IwolPark): tabla con filtros, exportación a CSV y ficha del registro.
// Se usa al final de cada pestaña y también dentro de la ventana que se abre al hacer clic en una barra, fila, rebanada o celda de las gráficas.
// Los filtros viajan como texto «campo:valor;campo:~texto» (~ = contiene). Los datos vienen de la RPC tablero_detalle (migración 503).
import { useEffect, useMemo, useState } from 'react'
import { rpc } from '../../lib/api'
import Modal from '../../components/ui/Modal'
import { dia, ent, fcorta, mon, num, sumar } from '../../components/ui/GraficasTablero'

export const TIPO_DETALLE = { inicial: 'captura', inventario: 'inventario', ventas: 'ventas', compras: 'compras' }
const corto = s => String(s ?? '').replace(/^Pie Clinic\s*/i, '').replace(' (matriz)', '')
const TIPOS_MOV = { compra: 'Compra', conteo: 'Conteo / ajuste', venta: 'Venta', traspaso_entrada: 'Traspaso entrada', traspaso_salida: 'Traspaso salida' }
const NOM = { d: 'Fecha', h: 'Hora', sede: 'Sucursal', tipo: 'Tipo', persona: 'Persona', metodo: 'Método', estado: 'Estado', proveedor: 'Proveedor', categoria: 'Línea', metodos: 'Pago', tipos: 'Concepto', conceptos: 'Contiene', folio: 'Folio' }

export const parseF = s => Object.fromEntries(String(s || '').split(';').filter(Boolean).map(p => { const i = p.indexOf(':'); return [p.slice(0, i), p.slice(i + 1)] }))
export const strF = o => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}:${v}`).join(';')
const valor = (r, k) => (k === 'd' ? dia(r.d) : r[k])
const aplica = (rows, f, q) => {
  const txt = q.trim().toLowerCase()
  return rows.filter(r => Object.entries(f).every(([k, v]) => {
    const x = valor(r, k)
    return v.startsWith('~') ? String(x ?? '').toLowerCase().includes(v.slice(1).toLowerCase()) : String(x ?? '') === v
  }) && (!txt || [r.folio, r.producto, r.codigo, r.conceptos, r.persona, r.proveedor, r.sede, r.nota].some(t => String(t ?? '').toLowerCase().includes(txt))))
}
const rotulo = (k, v) => (v.startsWith('~') ? v.slice(1) : k === 'd' ? fcorta(v) : k === 'h' ? `${v}:00` : k === 'sede' ? corto(v) : k === 'tipo' ? (TIPOS_MOV[v] || v) : v)

// Columnas por concepto. fmt devuelve el texto/elemento; cls = clase de la celda.
const COLS = {
  captura: [['d', 'Fecha', r => fcorta(r.d)], ['hora', 'Hora', r => r.hora], ['sede', 'Sucursal', r => corto(r.sede)], ['folio', 'Conteo', r => r.folio, 'fo'], ['persona', 'Persona', r => r.persona], ['producto', 'Producto', r => r.producto],
    ['codigo', 'Código', r => r.codigo], ['cantidad', 'Cant.', r => ent(r.cantidad), 'r'], ['precio', 'Precio visto', r => (r.precio != null ? mon(r.precio) : '—'), 'r'], ['metodo', 'Método', r => (r.metodo === 'camara' ? 'Cámara' : 'Manual')]],
  inventario: [['d', 'Fecha', r => fcorta(r.d)], ['hora', 'Hora', r => r.hora], ['sede', 'Sucursal', r => corto(r.sede)], ['tipo', 'Movimiento', r => <span className="tb-tt">{TIPOS_MOV[r.tipo] || r.tipo}</span>], ['producto', 'Producto', r => r.producto],
    ['categoria', 'Línea', r => r.categoria], ['cantidad', 'Piezas', r => ent(r.cantidad), 'r'], ['costo', 'Costo', r => (r.costo != null ? mon(r.costo) : '—'), 'r'], ['folio', 'Referencia', r => r.folio || '—', 'fo'], ['persona', 'Registró', r => r.persona]],
  ventas: [['d', 'Fecha', r => fcorta(r.d)], ['hora', 'Hora', r => r.hora], ['folio', 'Folio', r => r.folio, 'fo'], ['sede', 'Sucursal', r => corto(r.sede)], ['persona', 'Cajero', r => r.persona], ['estado', 'Estado', r => <span className="tb-tt">{({ cobrada: 'Cobrada', por_cobrar: 'Por cobrar', cuenta_abierta: 'Abierta' })[r.estado] || r.estado}</span>],
    ['metodos', 'Pago', r => r.metodos || '—'], ['conceptos', 'Conceptos', r => r.conceptos, 'cn'], ['total', 'Importe', r => mon(r.total), 'r im']],
  compras: [['d', 'Fecha factura', r => fcorta(r.d)], ['folio', 'Folio', r => r.folio || '—', 'fo'], ['sede', 'Sucursal', r => corto(r.sede)], ['proveedor', 'Proveedor', r => r.proveedor], ['renglones', 'Renglones', r => ent(r.renglones), 'r'], ['conceptos', 'Conceptos', r => r.conceptos, 'cn'],
    ['subtotal', 'Subtotal', r => mon(r.subtotal), 'r'], ['iva', 'IVA', r => mon(r.iva), 'r'], ['total', 'Total', r => mon(r.total), 'r im']],
}
const FILTROS = { captura: ['sede', 'persona', 'metodo'], inventario: ['sede', 'tipo', 'categoria'], ventas: ['sede', 'estado', 'metodos'], compras: ['sede', 'proveedor'] }
const TITULO = { captura: 'Detalle de capturas', inventario: 'Detalle de movimientos de inventario', ventas: 'Detalle de tickets emitidos', compras: 'Detalle de compras' }

/** Carga el detalle del concepto activo y lo mantiene al día. */
export function useDetalle(tipo, desde, hasta) {
  const [est, setEst] = useState({ cargando: true, error: null, data: null })
  const cargar = async () => {
    const { data, error } = await rpc('tablero_detalle', { p_tipo: tipo, p_desde: desde, p_hasta: hasta, p_limite: 5000 })
    setEst({ cargando: false, error: error ? (error.message || String(error)) : null, data: error ? null : data })
  }
  useEffect(() => { setEst(e => ({ ...e, cargando: true })); cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t) }, [tipo, desde, hasta])   // eslint-disable-line react-hooks/exhaustive-deps
  return est
}

function csv(tipo, rows) {
  const cols = COLS[tipo].filter(c => c[0] !== 'costo' || rows.some(r => r.costo != null))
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
  const totales = tipo === 'ventas' ? [`${ent(vis.length)} tickets`, `${ent(vis.filter(r => r.estado === 'cobrada').length)} cobrados`, mon(sumar(vis, r => r.total))]
    : tipo === 'compras' ? [`${ent(vis.length)} documentos`, mon(sumar(vis, r => r.total))]
      : tipo === 'captura' ? [`${ent(vis.length)} capturas`, `${ent(sumar(vis, r => r.cantidad))} piezas`]
        : [`${ent(vis.length)} movimientos`, `${ent(sumar(vis, r => r.cantidad))} piezas netas`]
  const cols = COLS[tipo].filter(c => c[0] !== 'costo' || filas.some(r => r.costo != null))
  const ponF = (k, v) => setF(o => { const n = { ...o }; if (v === '') delete n[k]; else n[k] = v; return n })
  if (det?.cargando && !det.data) return <div className="tb-vacio">Cargando detalle…</div>
  if (det?.error) return <div className="tb-vacio" style={{ color: 'var(--rj)' }}>{det.error}</div>
  if (sel) return <><button className="tb-btnmo sec" onClick={() => setSel(null)} style={{ marginBottom: 12 }}>← Volver</button><Ficha tipo={tipo} r={sel} /></>
  return <>
    <div className="tb-res">{totales.map((t, i) => <b key={i}>{t}</b>)}{det?.data?.truncado && <span style={{ color: 'var(--rj)' }}>Se muestran los 5,000 más recientes de {ent(det.data.total)}: acota el período.</span>}</div>
    <div className="tb-filtros">
      {FILTROS[tipo].map(k => <select key={k} aria-label={NOM[k]} value={f[k] && !f[k].startsWith('~') ? f[k] : ''} onChange={e => ponF(k, e.target.value)}>
        <option value="">{NOM[k]}: todos</option>{opc(k).map(v => <option key={v} value={v}>{k === 'sede' ? corto(v) : k === 'tipo' ? (TIPOS_MOV[v] || v) : v}</option>)}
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
