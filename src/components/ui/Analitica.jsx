// Vista «Analítica»: tabla dinámica reutilizable (Proveedores, Gastos, Recursos Humanos). Motor en src/lib/analitica.js.
// temas: [{ id, label, ayuda?, datos, cargando, error, fecha?: fila => 'AAAA-MM-DD', dimensiones, medidas, inicio?: { fila1, fila2, columna, medida },
//           detalle: columnas de DataTable, abrir?: fila => void }]
// Se eligen hasta dos agrupaciones en filas y una en columnas, periodo y un filtro; al tocar un renglón se ven los registros que lo forman.
import { useMemo, useState } from 'react'
import { ArrowRightLeft, ListTree } from 'lucide-react'
import { moneda } from '../../lib/formato'
import { cruzar, filtrar, medir, valoresDe } from '../../lib/analitica'
import DataTable from './DataTable'
import MenuExportar from './MenuExportar'
import Modal from './Modal'
import { columna as col, useTablaOrdenable, ThCol, LimpiarTabla } from './EncabezadoOrdenable'

const fmt = (m, v) => (v == null ? '—' : m.tipo === 'moneda' ? moneda(v) : m.tipo === 'pct' ? `${Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 })} %` : m.tipo === 'horas' ? `${Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 })} h` : Number(v).toLocaleString('es-MX', { maximumFractionDigits: 2 }))

function Sel({ label, value, onChange, children }) {
  return <label className="field" style={{ margin: 0, minWidth: 150, flex: '1 1 150px', maxWidth: 230 }}><span style={{ fontSize: 12, color: 'var(--muted)' }}>{label}</span><select value={value} onChange={e => onChange(e.target.value)}>{children}</select></label>
}

export default function Analitica({ temas, nombre }) {
  const lista = temas.filter(Boolean)
  const [id, setId] = useState(lista[0]?.id)
  const tema = lista.find(t => t.id === id) ?? lista[0]
  if (!tema) return null
  return (
    <div data-testid="analitica">
      {lista.length > 1 && <div className="seg" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
        {lista.map(t => <button key={t.id} type="button" className={`btn sm ${t.id === tema.id ? '' : 'o'}`} aria-pressed={t.id === tema.id} onClick={() => setId(t.id)}>{t.label}</button>)}
      </div>}
      <Tabla key={tema.id} tema={tema} nombre={`${nombre}_${tema.id}`} />
    </div>
  )
}

function Tabla({ tema, nombre }) {
  const { datos, dimensiones, medidas, fecha } = tema
  const dim = k => dimensiones.find(d => d.k === k) ?? null
  const ini = tema.inicio ?? {}
  const [fila1, setFila1] = useState(ini.fila1 ?? dimensiones[0].k)
  const [fila2, setFila2] = useState(ini.fila2 ?? '')
  const [columna, setColumna] = useState(ini.columna ?? '')
  const [medidaK, setMedidaK] = useState(ini.medida ?? medidas[0].k)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [filtroK, setFiltroK] = useState('')
  const [valor, setValor] = useState('')
  const [ver, setVer] = useState(null)   // { titulo, filas }
  const medida = medidas.find(m => m.k === medidaK) ?? medidas[0]
  const filas = [fila1, fila2].filter(Boolean).map(dim).filter(Boolean)

  const base = useMemo(() => filtrar(datos, { fecha, desde, hasta, dimension: dim(filtroK), valor }), [datos, desde, hasta, filtroK, valor]) // eslint-disable-line react-hooks/exhaustive-deps
  const res = useMemo(() => cruzar(base, { filas, columna: dim(columna), medidas }), [base, fila1, fila2, columna]) // eslint-disable-line react-hooks/exhaustive-deps
  const opcionesFiltro = useMemo(() => valoresDe(datos, dim(filtroK)), [datos, filtroK]) // eslint-disable-line react-hooks/exhaustive-deps

  const COLS = useMemo(() => {
    const cs = filas.map((d, i) => col(`d${i}`, d.label, f => f.claves[i]))
    if (!columna) return [...cs, ...medidas.map(m => col(`m_${m.k}`, m.label, f => f.total[m.k], { texto: x => fmt(m, x) }))]
    return [...cs, ...res.columnas.map((c, i) => col(`c${i}`, c, f => f.celdas[c]?.[medida.k] ?? null, { texto: x => fmt(medida, x) })), col('total', 'Total', f => f.total[medida.k], { texto: x => fmt(medida, x) })]
  }, [fila1, fila2, columna, medida, res.columnas, medidas]) // eslint-disable-line react-hooks/exhaustive-deps
  const t = useTablaOrdenable(res.filas, COLS)
  const vis = t.visibles
  // El total se mide sobre los registros de lo visible: así cuadran también los promedios y los conteos sin repetir.
  const totales = useMemo(() => {
    if (!columna) { const o = medir(vis.flatMap(f => f.datos), medidas); return medidas.map(m => fmt(m, o[m.k])) }
    return [...res.columnas.map(c => medir(vis.flatMap(f => f.datosCol[c] ?? []), medidas)[medida.k]), medir(vis.flatMap(f => f.datos), medidas)[medida.k]].map(v => fmt(medida, v))
  }, [vis, columna, medida, medidas, res.columnas])

  const usadas = [fila1, fila2, columna]
  const opciones = (propia, excluir) => dimensiones.filter(d => d.k === propia || !excluir.includes(d.k)).map(d => <option key={d.k} value={d.k}>{d.label}</option>)
  const elegir1 = v => { if (v === fila2) setFila2(fila1); if (v === columna) setColumna(fila1); setFila1(v) }
  const girar = () => { if (columna) { setFila1(columna); setColumna(fila1) } }
  const titulo = `${tema.label} · ${filas.map(d => d.label).join(' › ')}${columna ? ` × ${dim(columna).label} (${medida.label})` : ''}`
  const exportar = () => ({ columnas: COLS.map(c => c.label), filas: vis.map(f => COLS.map(c => c.orden(f) ?? '')) })

  return (
    <>
      <div className="card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Sel label="Filas" value={fila1} onChange={elegir1}>{opciones(fila1, [])}</Sel>
        <Sel label="Y después por" value={fila2} onChange={setFila2}><option value="">(nada)</option>{opciones(fila2, usadas)}</Sel>
        <Sel label="Columnas" value={columna} onChange={setColumna}><option value="">(todas las métricas)</option>{opciones(columna, usadas)}</Sel>
        {columna && <Sel label="Métrica" value={medidaK} onChange={setMedidaK}>{medidas.map(m => <option key={m.k} value={m.k}>{m.label}</option>)}</Sel>}
        <Sel label="Filtrar por" value={filtroK} onChange={v => { setFiltroK(v); setValor('') }}><option value="">(sin filtro)</option>{dimensiones.map(d => <option key={d.k} value={d.k}>{d.label}</option>)}</Sel>
        {filtroK && <Sel label={dim(filtroK).label} value={valor} onChange={setValor}><option value="">Todos</option>{opcionesFiltro.map(v => <option key={v} value={v}>{v}</option>)}</Sel>}
        {fecha && <><label className="field" style={{ margin: 0 }}><span style={{ fontSize: 12, color: 'var(--muted)' }}>Desde</span><input type="date" value={desde} max={hasta || undefined} onChange={e => setDesde(e.target.value)} /></label>
          <label className="field" style={{ margin: 0 }}><span style={{ fontSize: 12, color: 'var(--muted)' }}>Hasta</span><input type="date" value={hasta} min={desde || undefined} onChange={e => setHasta(e.target.value)} /></label></>}
        {columna && <button type="button" className="btn o sm" onClick={girar} title="Cambiar filas por columnas"><ArrowRightLeft size={13} /> Girar</button>}
        <LimpiarTabla tabla={t.tabla} />
        <MenuExportar obtener={exportar} nombre={nombre} titulo={titulo} deshabilitado={!vis.length} />
      </div>
      {tema.ayuda && <div style={{ fontSize: 12.5, color: 'var(--muted)', margin: '6px 2px' }}>{tema.ayuda}</div>}
      <div className="card" style={{ padding: 0, overflow: 'auto', maxHeight: '70vh' }}>
        {tema.error && <p style={{ color: 'var(--red)', padding: 12 }}>No se pudo leer: {tema.error.message ?? String(tema.error)}</p>}
        {tema.cargando ? <p style={{ padding: 12 }}>Leyendo datos…</p> : (
          <table className="tabla" style={{ fontSize: 13 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 1, background: 'var(--card, #fff)' }}><tr>{COLS.map((c, i) => <ThCol key={c.key} t={t} k={c.key} style={i >= filas.length ? { textAlign: 'right' } : undefined} />)}</tr></thead>
            <tbody>
              {vis.map(f => <tr key={f.claves.join('|')} style={{ cursor: 'pointer' }} title="Ver los registros" onClick={() => setVer({ titulo: f.claves.join(' › '), filas: f.datos })}>
                {COLS.map((c, i) => {
                  const enCol = columna && i >= filas.length && c.key !== 'total' ? res.columnas[i - filas.length] : null
                  return <td key={c.key} style={i >= filas.length ? { textAlign: 'right', whiteSpace: 'nowrap', fontWeight: c.key === 'total' ? 600 : undefined } : undefined}
                    onClick={enCol && f.datosCol[enCol] ? e => { e.stopPropagation(); setVer({ titulo: `${f.claves.join(' › ')} · ${enCol}`, filas: f.datosCol[enCol] }) } : undefined}>
                    {i < filas.length ? f.claves[i] : c.orden(f) == null ? '—' : c.valor(f)}</td>
                })}
              </tr>)}
              {!vis.length && <tr><td colSpan={COLS.length} style={{ color: 'var(--muted)' }}>{datos.length ? 'Nada coincide con el filtro.' : 'Aún no hay registros para analizar.'}</td></tr>}
            </tbody>
            {vis.length > 0 && <tfoot><tr style={{ fontWeight: 700, background: 'var(--bg-soft, #f6f6f8)' }}>
              <td colSpan={filas.length}>Total{vis.length !== res.filas.length ? ' de lo filtrado' : ''} ({vis.length} {vis.length === 1 ? 'grupo' : 'grupos'})</td>
              {totales.map((v, i) => <td key={i} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{v}</td>)}
            </tr></tfoot>}
          </table>)}
      </div>
      <details style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 6 }}>
        <summary style={{ cursor: 'pointer' }}><ListTree size={12} /> Variables disponibles: {dimensiones.length} dimensiones y {medidas.length} métricas</summary>
        <div style={{ marginTop: 4 }}><b>Dimensiones:</b> {dimensiones.map(d => d.label).join(', ')}.</div>
        <div><b>Métricas:</b> {medidas.map(m => m.label).join(', ')}.</div>
      </details>
      {ver && <Modal open onClose={() => setVer(null)} size="wide" title={`${tema.label}: ${ver.titulo}`} footer={<button className="btn" onClick={() => setVer(null)}>Cerrar</button>}>
        <DataTable columnas={tema.detalle} filas={tema.fecha ? [...ver.filas].sort((x, y) => String(tema.fecha(y) ?? '').localeCompare(String(tema.fecha(x) ?? ''))) : ver.filas} exportarNombre={nombre} tamanoPagina={25} onFila={tema.abrir} />
      </Modal>}
    </>
  )
}
