// VENTAS › Reporte de ventas del mes (notas de venta del día, migración 450): totales por sucursal, una fila por sucursal y día,
// productos más vendidos y exportación (Excel, CSV, PDF).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import MenuExportar from '../../../components/ui/MenuExportar'
import { useApp } from '../../../context/AppContext'
import { rpc } from '../../../lib/api'
import { moneda, fecha, hoyISO } from '../../../lib/formato'
import { rangoMes, mesVecino, diaSemana, estadoDia, ESTADO_DIA, filasExportar } from '../../../lib/comercial/notasVenta'
import { nombreMes } from './NotasVenta'

const n = v => Number(v ?? 0)

export default function ReporteMes() {
  const nav = useNavigate()
  const { sedes } = useApp()
  const [qs, setQs] = useSearchParams()
  const mes = qs.get('mes') || hoyISO().slice(0, 7)
  const sede = qs.get('sede') || ''
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)

  const cargar = useCallback(async () => {
    setDatos(null); setError(null)
    const { desde, hasta } = rangoMes(mes)
    const { data, error: e } = await rpc('nv_resumen', { p_desde: desde, p_hasta: hasta, p_sede: sede || null })
    if (e) setError(e.message); else setDatos(data)
  }, [mes, sede])
  useEffect(() => { cargar() }, [cargar])
  const cambiar = c => setQs(Object.fromEntries(Object.entries({ mes, sede, ...c }).filter(([, v]) => v)))
  const t = datos?.totales ?? {}
  const exportar = useMemo(() => () => {
    const filas = filasExportar(datos?.dias ?? [])
    const columnas = filas.length ? Object.keys(filas[0]) : ['Fecha']
    return { columnas, filas: filas.map(f => columnas.map(c => f[c])) }
  }, [datos])

  return (
    <div className="pagina">
      <PageHeader titulo="Reporte de ventas del mes" subtitulo="Notas de venta reportadas por las sucursales, día por día"
        acciones={<>
          <button className="btn o" onClick={() => nav(`/notas-venta?mes=${mes}`)}><ArrowLeft size={15} /> Calendario</button>
          <MenuExportar obtener={exportar} nombre={`ventas_notas_${mes}`} entidad="nv_reportes" titulo={`Reporte de ventas ${nombreMes(mes)}`} criterios={sede ? sedes.find(s => s.id === sede)?.nombre : 'Todas las sucursales'} deshabilitado={!datos?.dias?.length} />
        </>} />
      <div className="card form-suelto" style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        <button className="btn o sm" onClick={() => cambiar({ mes: mesVecino(mes, -1) })} aria-label="Mes anterior"><ChevronLeft size={15} /></button>
        <b style={{ textTransform: 'capitalize', minWidth: 150, textAlign: 'center' }}>{nombreMes(mes)}</b>
        <button className="btn o sm" onClick={() => cambiar({ mes: mesVecino(mes, 1) })} aria-label="Mes siguiente"><ChevronRight size={15} /></button>
        <select value={sede} onChange={e => cambiar({ sede: e.target.value })} style={{ maxWidth: 260 }}>
          <option value="">Todas las sucursales</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select>
      </div>
      {error ? <div className="card" style={{ color: 'var(--red)' }}>{error}</div> : !datos ? <LoadingSpinner /> : <>
        <div className="grid-kpis" style={{ marginBottom: 12 }}>
          <KPICard title="Ventas" value={moneda(t.ventas)} subtitle={`${t.notas} notas · ${t.reportes} reportes`} />
          <KPICard title="Efectivo" value={moneda(t.efectivo)} color="var(--green, #059669)" />
          <KPICard title="Tarjeta + transferencia" value={moneda(n(t.tarjeta) + n(t.transferencia))} subtitle={`Tarjeta ${moneda(t.tarjeta)} · Transf. ${moneda(t.transferencia)}`} />
          <KPICard title="Cargos" value={moneda(t.cargos)} color="var(--amber, #d97706)" />
          <KPICard title="Efectivo a entregar" value={moneda(t.efectivo_a_entregar)} subtitle={t.pendientes ? `${t.pendientes} por aplicar` : 'Todo aplicado'} color={t.pendientes ? 'var(--red)' : 'var(--accent)'} />
        </div>

        <div className="card" style={{ marginBottom: 12 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Por sucursal</div>
          <div className="tabla-wrap"><table data-testid="tabla-por-sede">
            <thead><tr><th>Sucursal</th><th style={{ textAlign: 'right' }}>Días</th><th style={{ textAlign: 'right' }}>Notas</th><th style={{ textAlign: 'right' }}>Ventas</th><th style={{ textAlign: 'right' }}>Efectivo</th><th style={{ textAlign: 'right' }}>Tarjeta</th><th style={{ textAlign: 'right' }}>Transf.</th><th style={{ textAlign: 'right' }}>Cargos</th><th style={{ textAlign: 'right' }}>Efectivo a entregar</th><th style={{ textAlign: 'right' }}>Diferencia</th><th style={{ textAlign: 'right' }}>Revisados</th></tr></thead>
            <tbody>{datos.por_sede.map(s => <tr key={s.sede_id}><td><b>{s.sede}</b></td><td style={{ textAlign: 'right' }}>{s.dias}</td><td style={{ textAlign: 'right' }}>{s.notas}</td>
              <td style={{ textAlign: 'right', fontWeight: 700 }}>{moneda(s.ventas)}</td><td style={{ textAlign: 'right' }}>{moneda(s.efectivo)}</td><td style={{ textAlign: 'right' }}>{moneda(s.tarjeta)}</td>
              <td style={{ textAlign: 'right' }}>{moneda(s.transferencia)}</td><td style={{ textAlign: 'right' }}>{moneda(s.cargos)}</td><td style={{ textAlign: 'right' }}>{moneda(s.efectivo_a_entregar)}</td>
              <td style={{ textAlign: 'right', color: Math.abs(n(s.diferencia_efectivo)) >= 0.5 ? 'var(--red)' : undefined }}>{s.diferencia_efectivo == null ? '—' : moneda(s.diferencia_efectivo)}</td>
              <td style={{ textAlign: 'right' }}>{s.revisados}/{s.dias}</td></tr>)}</tbody>
          </table></div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(260px, 1fr)', gap: 12 }}>
          <div className="card">
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Día por día</div>
            <div className="tabla-wrap" style={{ maxHeight: 560, overflowY: 'auto' }}><table data-testid="tabla-dias">
              <thead><tr><th>Fecha</th><th>Sucursal</th><th style={{ textAlign: 'right' }}>Notas</th><th style={{ textAlign: 'right' }}>Ventas</th><th style={{ textAlign: 'right' }}>Efectivo</th><th style={{ textAlign: 'right' }}>Cargos</th><th style={{ textAlign: 'right' }}>A entregar</th><th>Estado</th></tr></thead>
              <tbody>{datos.dias.map(d => { const e = ESTADO_DIA[estadoDia(d)]; return (
                <tr key={d.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/notas-venta/${d.id}`)}>
                  <td>{diaSemana(d.fecha)} {fecha(d.fecha)}</td><td>{d.sede}</td><td style={{ textAlign: 'right' }}>{d.notas}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{moneda(d.ventas)}</td><td style={{ textAlign: 'right' }}>{moneda(d.efectivo)}</td><td style={{ textAlign: 'right' }}>{moneda(d.cargos)}</td>
                  <td style={{ textAlign: 'right' }}>{moneda(d.efectivo_a_entregar)}</td>
                  <td><span style={{ background: e.fondo, color: e.color, borderRadius: 4, padding: '1px 6px', fontSize: 11.5 }}>{e.label}</span></td></tr>) })}</tbody>
            </table></div>
          </div>
          <div className="card">
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Productos más vendidos</div>
            {!datos.productos.length ? <div style={{ color: 'var(--muted)', fontSize: 13 }}>Sin productos aplicados.</div> : (
              <table style={{ fontSize: 12.5 }}><tbody>{datos.productos.map((p, i) => <tr key={i}><td>{p.nombre}</td><td style={{ textAlign: 'right' }}>{n(p.piezas)} pz</td><td style={{ textAlign: 'right', fontWeight: 600 }}>{moneda(p.importe)}</td></tr>)}</tbody></table>)}
          </div>
        </div>
      </>}
    </div>
  )
}
