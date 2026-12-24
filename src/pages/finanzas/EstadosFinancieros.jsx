// Estados financieros de toda la organización o de una sucursal (/estados-financieros): estado de resultados del año mes por mes,
// flujo de efectivo y posición de hoy. Se calculan con lo que ya registra el sistema; son gerenciales, no sustituyen a la contabilidad.
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { RefreshCw } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { rpc } from '../../lib/api'
import { usePermiso } from '../../lib/permisos'
import { moneda, porcentaje } from '../../lib/formato'
import { MESES } from '../../lib/finanzas/constantes.js'
import { resultadosAnuales, flujoAnual, posicion } from '../../lib/finanzas/estadosFinancieros.js'
import PageHeader from '../../components/ui/PageHeader'
import KPICard from '../../components/ui/KPICard'
import Tabs from '../../components/ui/Tabs'
import { useVista, anioMesActual, mensajeError, BotonesExportar, TablaImprimible } from './componentes/comunes.jsx'

const M3 = MESES.map(m => m.slice(0, 3))
const cel = { textAlign: 'right', whiteSpace: 'nowrap' }
const val = v => (v ? moneda(v) : <span style={{ color: 'var(--muted)' }}>—</span>)

/** lineas: [{ tipo: 'titulo'|'fila'|'total'|'pct', nombre, meses, total }] */
function TablaAnual({ lineas, meses }) {
  return (
    <div className="card" style={{ padding: 0, overflow: 'auto' }}>
      <table className="tabla" style={{ fontSize: 12.5 }}>
        <thead><tr><th style={{ position: 'sticky', left: 0, background: 'var(--card, #fff)', minWidth: 200 }}>Concepto</th>{meses.map(m => <th key={m} style={cel}>{M3[m]}</th>)}<th style={cel}>Año</th></tr></thead>
        <tbody>{lineas.map((l, i) => l.tipo === 'titulo'
          ? <tr key={i}><td colSpan={meses.length + 2} style={{ fontWeight: 800, fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', paddingTop: 12 }}>{l.nombre}</td></tr>
          : <tr key={i} style={l.tipo === 'fila' ? undefined : { fontWeight: 700, background: l.fuerte ? 'var(--accent-light)' : 'var(--bg-soft, #f6f6f8)' }}>
            <td style={{ position: 'sticky', left: 0, background: l.fuerte ? 'var(--accent-light)' : 'var(--card, #fff)' }}>{l.nombre}</td>
            {[...meses.map(m => l.meses[m]), l.total].map((v, j) => <td key={j} style={{ ...cel, color: l.signo && v < 0 ? 'var(--red)' : undefined, fontWeight: j === meses.length ? 700 : undefined }}>{l.tipo === 'pct' ? (v == null ? '—' : porcentaje(v)) : val(v)}</td>)}
          </tr>)}</tbody>
      </table>
    </div>)
}
const hoja = (nombre, lineas, meses) => ({ nombre, columnas: [{ label: 'Concepto', key: 'c' }, ...meses.map(m => ({ label: MESES[m], key: `m${m}`, formato: 'moneda' })), { label: 'Año', key: 't', formato: 'moneda' }],
  filas: lineas.filter(l => l.tipo !== 'pct').map(l => ({ c: l.tipo === 'titulo' ? l.nombre.toUpperCase() : l.nombre, ...(l.tipo === 'titulo' ? {} : { ...Object.fromEntries(meses.map(m => [`m${m}`, l.meses[m]])), t: l.total }) })) })
const imprimible = h => <TablaImprimible columnas={h.columnas.map(c => ({ key: c.key, label: c.label, align: c.key === 'c' ? 'left' : 'right', render: f => (c.key === 'c' ? f.c : f[c.key] == null ? '' : moneda(f[c.key])) }))} filas={h.filas} />

export default function EstadosFinancieros() {
  const { sedes, sedeActivaId } = useApp()
  const qc = useQueryClient()
  const puedeCalcular = usePermiso('edr.proyectar')
  const hoy = anioMesActual()
  const [anio, setAnio] = useState(hoy.anio)
  const [tab, setTab] = useState('resultados')
  const [avance, setAvance] = useState(null)
  const universo = sedeActivaId ? sedes.find(s => s.id === sedeActivaId)?.nombre : 'Toda la organización'
  const rango = { gte: `${anio}-01-01`, lte: `${anio}-12-31` }
  const edr = useVista('ef-edr', 'prp_edr', { filtros: { anio }, orden: { columna: 'id' }, limite: 10000 })
  const ing = useVista('ef-ing', 'prp_ingresos', { filtros: { fecha_pago: rango }, columnas: 'id,fecha_pago,importe_neto,forma_pago', orden: { columna: 'id' }, limite: 60000 }, { enabled: tab === 'flujo' })
  const gas = useVista('ef-gas', 'prp_gastos', { filtros: { fecha: rango }, columnas: 'id,fecha,total,grupo_nombre,estado', orden: { columna: 'id' }, limite: 20000 }, { enabled: tab === 'flujo' })
  const enPos = { enabled: tab === 'posicion' }
  const cta = useVista('ef-cta', 'cuentas_bancarias', { limite: 100 }, enPos)
  const mov = useVista('ef-mov', 'movimientos_bancarios', { columnas: 'id,cuenta_id,monto', orden: { columna: 'id' }, limite: 60000, sedeCol: false }, enPos)
  const kpi = useVista('ef-kpi', 'prp_kpis_finanzas', { limite: 100 }, enPos)
  const pct = useVista('ef-pct', 'prp_por_cobrar', { limite: 1000 }, enPos)
  const mon = useVista('ef-mon', 'prp_monedero_saldos', { sedeCol: false, limite: 1000 }, { enabled: tab === 'posicion' && !sedeActivaId })
  const ant = useVista('ef-ant', 'prp_anticipos', { filtros: { estado: 'pagado' }, columnas: 'id,estado,monto', limite: 1000 }, enPos)

  const res = useMemo(() => resultadosAnuales(edr.filas), [edr.filas])
  const flu = useMemo(() => flujoAnual(ing.filas, gas.filas), [ing.filas, gas.filas])
  const pos = useMemo(() => posicion({ cuentas: cta.filas, movimientos: mov.filas, kpis: kpi.filas, porCobrarTickets: pct.filas, monedero: mon.filas, anticipos: ant.filas }), [cta.filas, mov.filas, kpi.filas, pct.filas, mon.filas, ant.filas])
  const meses = Array.from({ length: anio === hoy.anio ? hoy.mes : 12 }, (_, i) => i)

  const linRes = [
    ...res.secciones.filter(s => s.tipo !== 'memo').flatMap(s => [{ tipo: 'titulo', nombre: s.titulo }, ...s.filas.map(f => ({ ...f, tipo: 'fila' })), { tipo: 'total', nombre: `Total ${s.titulo.toLowerCase()}`, meses: s.meses, total: s.total }]),
    { tipo: 'total', fuerte: true, signo: true, nombre: 'Utilidad (antes de impuestos)', meses: res.utilidad, total: res.utilidadTotal },
    { tipo: 'pct', nombre: 'Margen', meses: res.margen, total: res.margenTotal },
  ]
  const linFlu = [
    { tipo: 'titulo', nombre: 'Entradas (cobros por forma de pago)' }, ...flu.entradas.filas.map(f => ({ ...f, tipo: 'fila' })), { tipo: 'total', nombre: 'Total entradas', meses: flu.entradas.meses, total: flu.entradas.total },
    { tipo: 'titulo', nombre: 'Salidas (gastos y pagos a proveedores)' }, ...flu.salidas.filas.map(f => ({ ...f, tipo: 'fila' })), { tipo: 'total', nombre: 'Total salidas', meses: flu.salidas.meses, total: flu.salidas.total },
    { tipo: 'total', fuerte: true, signo: true, nombre: 'Flujo del mes', meses: flu.neto, total: flu.netoTotal }, { tipo: 'total', signo: true, nombre: 'Acumulado del año', meses: flu.acumulado, total: flu.acumulado[meses.length - 1] ?? 0 },
  ]
  const hojaPos = { nombre: 'Posición', columnas: [{ label: 'Concepto', key: 'c' }, { label: 'Importe', key: 't', formato: 'moneda' }],
    filas: [{ c: 'LO QUE SE TIENE' }, ...pos.activos.map(a => ({ c: a.nombre, t: a.importe })), { c: 'Total de lo que se tiene', t: pos.totalActivos }, { c: 'LO QUE SE DEBE' }, ...pos.pasivos.map(a => ({ c: a.nombre, t: a.importe })), { c: 'Total de lo que se debe', t: pos.totalPasivos }, { c: 'Diferencia', t: pos.diferencia }] }
  const h = tab === 'resultados' ? hoja('Resultados', linRes, meses) : tab === 'flujo' ? hoja('Flujo', linFlu, meses) : hojaPos
  const nombreTab = { resultados: 'Estado de resultados', flujo: 'Flujo de efectivo', posicion: 'Posición financiera' }[tab]
  const actual = { resultados: [edr], flujo: [ing, gas], posicion: [cta, mov, kpi, pct, ant, mon] }[tab]
  const cargando = actual.some(x => x.cargando), falla = actual.find(x => x.error)?.error

  async function recalcular() {
    for (const m of meses) {
      setAvance(MESES[m])
      const { error } = await rpc('edr_recalcular', { p_anio: anio, p_mes: m + 1 })
      if (error) { toast.error(`${MESES[m]}: ${mensajeError(error)}`); setAvance(null); return }
    }
    setAvance(null); toast.success(`Año ${anio} recalculado desde ingresos, gastos y nómina.`)
    qc.invalidateQueries({ queryKey: ['finanzas'] })
  }

  return (
    <div className="pagina">
      <PageHeader titulo="Estados financieros" subtitulo={`${universo} · ${tab === 'posicion' ? 'al día de hoy' : anio}. Cambia de sucursal con el selector de arriba.`}
        acciones={<BotonesExportar nombre={`${tab}_${anio}`} titulo={`${nombreTab} ${tab === 'posicion' ? '' : anio} — ${universo}`} entidad="estados_financieros" hojas={[h]} deshabilitado={cargando}>{imprimible(h)}</BotonesExportar>} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'resultados', label: 'Estado de resultados' }, { id: 'flujo', label: 'Flujo de efectivo' }, { id: 'posicion', label: 'Posición financiera' }]} />
      {tab !== 'posicion' && <div className="toolbar" style={{ margin: '12px 0' }}>
        <select value={anio} onChange={e => setAnio(Number(e.target.value))} aria-label="Año">{Array.from({ length: 5 }, (_, i) => hoy.anio - i).map(a => <option key={a} value={a}>{a}</option>)}</select>
        {tab === 'resultados' && puedeCalcular && <button type="button" className="btn o sm" disabled={!!avance} onClick={recalcular}><RefreshCw size={12} /> {avance ? `Calculando ${avance}…` : 'Recalcular el año'}</button>}
      </div>}
      {falla ? <div className="card" style={{ color: 'var(--red)' }}>No se pudo leer: {falla.message}</div> : cargando ? <div className="card">Leyendo…</div> : <>
        {tab === 'resultados' && <>
          <div className="grid-kpis" style={{ marginBottom: 12 }}>
            <KPICard title="Ingresos del año" value={moneda(res.secciones[0].total)} color="var(--green)" />
            <KPICard title="Gastos del año" value={moneda(res.secciones[1].total + res.secciones[2].total)} color="var(--red)" />
            <KPICard title="Utilidad antes de impuestos" value={moneda(res.utilidadTotal)} color={res.utilidadTotal < 0 ? 'var(--red)' : 'var(--accent)'} subtitle={res.margenTotal == null ? undefined : `margen ${porcentaje(res.margenTotal)}`} />
          </div>
          {edr.filas.length ? <TablaAnual lineas={linRes} meses={meses} /> : <div className="card">Este año aún no tiene cálculo. {puedeCalcular && 'Usa «Recalcular el año».'}</div>}
          <Nota>Importes sin IVA. El detalle de cada renglón y lo proyectado están en «Estado de resultados del mes».</Nota></>}
        {tab === 'flujo' && <><TablaAnual lineas={linFlu} meses={meses} />
          <Nota>Dinero que entró y salió, con IVA, según la fecha de cobro o de pago capturada.{sedeActivaId ? ' Los gastos compartidos de la clínica no están en esta sucursal: se ven en «Todas».' : ''} Las retenciones de nómina cuentan como salida al pagar la nómina, aunque se enteren después.</Nota></>}
        {tab === 'posicion' && <>
          <div className="grid2">
            <Lista titulo="Lo que se tiene" filas={pos.activos} total={pos.totalActivos} />
            <Lista titulo="Lo que se debe" filas={pos.pasivos} total={pos.totalPasivos} />
          </div>
          <div className="card" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', fontWeight: 800, background: 'var(--accent-light)' }}><span>Diferencia (lo que se tiene menos lo que se debe)</span><span>{moneda(pos.diferencia)}</span></div>
          <Nota>Bancos = saldo inicial de cada cuenta más los movimientos importados: si falta subir un estado de cuenta, el saldo no está al día.{pos.otrasMonedas ? ` No incluye ${pos.otrasMonedas} cuenta(s) en otra moneda.` : ''}{sedeActivaId ? ' El monedero de clientes y las cuentas generales solo se ven en «Todas».' : ''} El sistema no registra equipo y mobiliario, efectivo en caja, préstamos, impuestos por pagar ni capital: con esos datos el contador arma el balance general.</Nota></>}
      </>}
    </div>
  )
}
const Nota = ({ children }) => <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '8px 2px' }}>{children}</p>
function Lista({ titulo, filas, total }) {
  return <div className="card"><h3 style={{ marginTop: 0 }}>{titulo}</h3>
    {filas.map(f => <div key={f.nombre} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13.5 }}><span>{f.nombre}</span><span>{moneda(f.importe)}</span></div>)}
    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, paddingTop: 8 }}><span>Total</span><span>{moneda(total)}</span></div></div>
}
