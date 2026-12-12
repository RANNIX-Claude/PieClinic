// Egresos a proveedores (migración 397, vista prp_egresos_proveedor): la hoja de pagos hechos a los proveedores que nos surten insumos.
// Es aparte de Gastos (renta, luz, papelería, gastos de sucursal): aquí solo va lo que se le pagó a un proveedor contra una factura o cuenta por pagar.
// Detalle pago por pago o resumen por proveedor, por periodo, con forma de pago, cuenta de origen, quién autorizó, conciliación y comprobante.
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Wallet, Truck, AlertTriangle, Landmark, FileText, List, Users } from 'lucide-react'
import { moneda, fecha, hoyISO } from '../../lib/formato'
import { resumenEgresos, egresosPorProveedor, egresosPorMes, rangoMes } from '../../lib/plataforma/proveedorExpediente'
import { BUCKETS } from '../../lib/urlFirmada'
import PageHeader from '../../components/ui/PageHeader'
import KPICard from '../../components/ui/KPICard'
import DataTable from '../../components/ui/DataTable'
import StatusBadge from '../../components/ui/StatusBadge'
import { useLectura, msgError, num, CATEGORIAS_PROVEEDOR } from '../plataforma/inventario/comun'
import { abrirArchivo } from '../plataforma/inventario/ProveedorSecciones'

const FORMAS = { transferencia: 'Transferencia', cheque: 'Cheque', tarjeta_clinica: 'Tarjeta de la clínica' }
const mesActual = () => hoyISO().slice(0, 7)
const sumaMeses = (p, k) => { const [y, m] = p.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7) }

export default function EgresosProveedores() {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const proveedor = sp.get('proveedor') ?? ''
  const vista = sp.get('vista') === 'proveedor' ? 'proveedor' : 'detalle'
  const [periodo, setPeriodo] = useState(sp.get('periodo') ?? (proveedor ? 'todo' : 'ult12'))
  const [desde, hasta] = useMemo(() => {
    if (periodo === 'todo') return ['', '']
    if (periodo === 'ult12') { const ini = sumaMeses(mesActual(), -11); return [`${ini}-01`, rangoMes(mesActual()).hasta] }
    if (periodo === 'anio') return [`${hoyISO().slice(0, 4)}-01-01`, `${hoyISO().slice(0, 4)}-12-31`]
    const r = rangoMes(periodo); return [r.desde, r.hasta]
  }, [periodo])
  const filtros = { ...(proveedor ? { proveedor_id: proveedor } : {}), ...(desde ? { fecha: { gte: desde, lte: hasta } } : {}) }
  const pagos = useLectura(`egresos-${periodo}`, 'prp_egresos_proveedor', { sedeCol: false, filtros, orden: { columna: 'fecha', asc: false }, limite: 10000 })
  const docs = useLectura('egresos-docs', 'prp_proveedor_documentos', { sedeCol: false, filtros: { tipo: 'comprobante_pago' }, limite: 10000 })
  const porPago = useMemo(() => { const m = {}; for (const d of docs.filas) if (d.pago_id) (m[d.pago_id] ??= []).push(d); return m }, [docs.filas])
  const r = useMemo(() => resumenEgresos(pagos.filas), [pagos.filas])
  const grupos = useMemo(() => egresosPorProveedor(pagos.filas), [pagos.filas])
  const meses = useMemo(() => egresosPorMes(pagos.filas), [pagos.filas])
  const maxMes = Math.max(1, ...meses.map(m => m.total))
  const opcionesMes = useMemo(() => Array.from({ length: 18 }, (_, i) => sumaMeses(mesActual(), -i)), [])
  const setParam = (k, v) => setSp(x => { const y = new URLSearchParams(x); if (v) y.set(k, v); else y.delete(k); return y }, { replace: true })
  const nombreProv = proveedor ? pagos.filas[0]?.proveedor_nombre : null

  return (
    <div className="pagina">
      <PageHeader titulo="Egresos a proveedores" subtitulo={`Hoja de pagos a los proveedores que nos surten insumos y mercancía${nombreProv ? ` · ${nombreProv}` : ''}. Los gastos de operación (renta, servicios, papelería) van en Gastos.`}
        acciones={<button className="btn o" onClick={() => nav('/gastos')}>Ir a Gastos</button>} />
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <select value={periodo} onChange={e => { setPeriodo(e.target.value); setParam('periodo', e.target.value) }}>
          <option value="ult12">Últimos 12 meses</option><option value="anio">Año en curso</option><option value="todo">Todo el historial</option>
          {opcionesMes.map(m => <option key={m} value={m}>Mes {m}</option>)}
        </select>
        {proveedor && <button className="btn o sm" onClick={() => setParam('proveedor', '')}>Quitar filtro de proveedor ✕</button>}
        <div style={{ display: 'inline-flex', gap: 2, marginLeft: 'auto' }}>
          <button className={`btn sm ${vista === 'detalle' ? '' : 'o'}`} onClick={() => setParam('vista', '')}><List size={13} /> Pago por pago</button>
          <button className={`btn sm ${vista === 'proveedor' ? '' : 'o'}`} onClick={() => setParam('vista', 'proveedor')}><Users size={13} /> Por proveedor</button>
        </div>
      </div>
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Total pagado" value={moneda(r.total)} icon={Wallet} color="var(--accent)" subtitle={`${r.pagos} pago(s)`} loading={pagos.cargando} />
        <KPICard title="Proveedores pagados" value={r.proveedores} icon={Truck} loading={pagos.cargando} />
        <KPICard title="Por forma de pago" value={Object.entries(r.porForma).sort((a, b) => b[1] - a[1]).map(([f, v]) => `${FORMAS[f] ?? f} ${moneda(v)}`)[0] ?? '—'}
          subtitle={Object.entries(r.porForma).sort((a, b) => b[1] - a[1]).slice(1).map(([f, v]) => `${FORMAS[f] ?? f} ${moneda(v)}`).join(' · ') || undefined} icon={Landmark} loading={pagos.cargando} />
        <KPICard title="Sin conciliar" value={moneda(r.sinConciliar)} icon={AlertTriangle} color={r.sinConciliar ? 'var(--gold)' : 'var(--green)'} subtitle={`${r.tarde} pagado(s) después del vencimiento · ${r.sinComprobante} sin comprobante`} loading={pagos.cargando} />
      </div>
      {meses.length > 1 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Pagado por mes</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 90 }} role="img" aria-label="Pagos a proveedores por mes">
            {meses.map(m => (
              <button key={m.periodo} type="button" title={`${m.periodo}: ${moneda(m.total)}`} onClick={() => { setPeriodo(m.periodo); setParam('periodo', m.periodo) }}
                style={{ flex: 1, minWidth: 14, border: 0, padding: 0, background: 'transparent', cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
                <div style={{ height: `${Math.max(4, (m.total / maxMes) * 70)}px`, background: periodo === m.periodo ? 'var(--accent-dark)' : 'var(--accent)', borderRadius: '4px 4px 0 0' }} />
                <div style={{ fontSize: 9.5, color: 'var(--muted)', marginTop: 3 }}>{m.periodo.slice(2)}</div>
              </button>))}
          </div>
        </div>)}
      {vista === 'detalle' ? (
        <DataTable cargando={pagos.cargando} error={msgError(pagos.error)} filas={pagos.filas} exportarNombre={`egresos_proveedores_${periodo}`} placeholderBusqueda="Buscar proveedor, factura o referencia…"
          columnas={[
            { key: 'fecha', label: 'Fecha', render: x => fecha(x.fecha) },
            { key: 'proveedor_nombre', label: 'Proveedor', filtro: true, render: x => <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, color: 'var(--accent-dark)', fontWeight: 700, cursor: 'pointer' }} onClick={e => { e.stopPropagation(); nav(`/proveedores/${x.proveedor_id}?tab=pagos`) }}>{x.proveedor_nombre}</button> },
            { key: 'categoria', label: 'Categoría', filtro: true, valor: x => CATEGORIAS_PROVEEDOR[x.proveedor_categoria] ?? x.proveedor_categoria },
            { key: 'folio_factura', label: 'Factura', render: x => x.folio_factura ?? 'pendiente' },
            { key: 'concepto', label: 'Concepto', render: x => <span style={{ fontSize: 12 }}>{x.concepto ?? '—'}</span> },
            { key: 'sede_nombre', label: 'Sucursal', filtro: true },
            { key: 'monto', label: 'Monto', align: 'right', valor: x => num(x.monto), render: x => <b>{moneda(x.monto)}</b> },
            { key: 'forma_pago', label: 'Forma de pago', filtro: true, valor: x => FORMAS[x.forma_pago] ?? x.forma_pago },
            { key: 'cuenta_origen', label: 'Desde la cuenta', render: x => x.cuenta_origen ?? '—' },
            { key: 'referencia', label: 'Referencia', render: x => x.referencia ?? '—' },
            { key: 'autorizado_por_nombre', label: 'Autorizó', filtro: true, valor: x => x.autorizado_por_nombre ?? '—' },
            { key: 'a_tiempo', label: 'A tiempo', filtro: true, valor: x => (x.pagado_tarde ? 'Tarde' : 'A tiempo'), render: x => <StatusBadge estado={x.pagado_tarde ? 'vencida' : 'pagada'} label={x.pagado_tarde ? 'Tarde' : 'A tiempo'} /> },
            { key: 'conciliado', label: 'Conciliado', filtro: true, valor: x => (x.conciliado ? 'Sí' : 'No') },
            { key: 'comp', label: 'Comprobante', sortable: false, exportar: false, render: x => (porPago[x.id]?.length ? <button className="btn o sm" onClick={e => { e.stopPropagation(); abrirArchivo(BUCKETS.documentos, porPago[x.id][0].archivo_path) }}><FileText size={12} /> Ver</button> : '—') },
          ]} vacio={{ title: 'Sin pagos en el periodo', description: 'Los pagos se registran en Cuentas por pagar; aquí se ven todos los egresos a proveedores.' }} />
      ) : (
        <DataTable cargando={pagos.cargando} error={msgError(pagos.error)} filas={grupos} exportarNombre={`egresos_por_proveedor_${periodo}`} onFila={g => nav(`/proveedores/${g.proveedor_id}?tab=pagos`)}
          columnas={[
            { key: 'proveedor_nombre', label: 'Proveedor', render: g => <><b>{g.proveedor_nombre}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{g.proveedor_clave}</div></> },
            { key: 'categoria', label: 'Categoría', filtro: true, valor: g => CATEGORIAS_PROVEEDOR[g.proveedor_categoria] ?? g.proveedor_categoria },
            { key: 'pagos', label: 'Pagos', align: 'right' }, { key: 'facturas', label: 'Facturas pagadas', align: 'right' },
            { key: 'total', label: 'Total pagado', align: 'right', valor: g => g.total, render: g => <b>{moneda(g.total)}</b> },
            { key: 'participacion', label: '% del total', align: 'right', valor: g => g.participacion, render: g => (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                <div style={{ width: 60, height: 6, background: 'var(--border)', borderRadius: 3 }}><div style={{ width: `${g.participacion}%`, height: 6, background: 'var(--accent)', borderRadius: 3 }} /></div>{g.participacion} %</div>) },
            { key: 'ultimo', label: 'Último pago', render: g => fecha(g.ultimo) },
          ]} vacio={{ title: 'Sin pagos en el periodo', description: '' }} />
      )}
    </div>
  )
}
