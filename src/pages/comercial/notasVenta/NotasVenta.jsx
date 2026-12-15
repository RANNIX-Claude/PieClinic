// VENTAS › Notas de venta del día (migración 450). Calendario del mes: una fila por sucursal y una columna por día, con el total y el estado
// del reporte de cada día (sin reporte, por aplicar, aplicado, revisado). Clic en un día abre (o crea) el reporte de esa sucursal y fecha.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, FileBarChart, ImagePlus, NotebookPen } from 'lucide-react'
import toast from 'react-hot-toast'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { useApp } from '../../../context/AppContext'
import { rpc } from '../../../lib/api'
import { moneda, hoyISO } from '../../../lib/formato'
import { diasDelMes, rangoMes, mesVecino, diaSemana, matrizMes, estadoDia, ESTADO_DIA } from '../../../lib/comercial/notasVenta'

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const nombreMes = mes => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${a}` }
const miles = v => { const x = Number(v ?? 0); return x >= 10000 ? `${(x / 1000).toFixed(1)}k` : x.toLocaleString('es-MX', { maximumFractionDigits: 0 }) }

export default function NotasVenta() {
  const nav = useNavigate()
  const { sedes, rol } = useApp()
  const [qs, setQs] = useSearchParams()
  const hoy = hoyISO()
  const mes = qs.get('mes') || hoy.slice(0, 7)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [abriendo, setAbriendo] = useState(null)
  const puedeCrear = ['administrador', 'encargado', 'operario'].includes(rol)

  const cargar = useCallback(async () => {
    setDatos(null); setError(null)
    const { desde, hasta } = rangoMes(mes)
    const { data, error: e } = await rpc('nv_resumen', { p_desde: desde, p_hasta: hasta, p_sede: null })
    if (e) setError(e.message); else setDatos(data)
  }, [mes])
  useEffect(() => { cargar() }, [cargar])

  const dias = useMemo(() => diasDelMes(mes), [mes])
  const matriz = useMemo(() => matrizMes(datos?.dias ?? []), [datos])
  const sedesVisibles = useMemo(() => sedes.filter(s => s.activa !== false), [sedes])
  const t = datos?.totales ?? {}

  async function abrir(sede, fecha) {
    const fila = matriz[sede.id]?.[fecha]
    if (fila) return nav(`/notas-venta/${fila.id}`)
    if (!puedeCrear) return toast('Ese día no tiene reporte todavía')
    if (fecha > hoy) return toast.error('No se reporta un día que aún no llega')
    setAbriendo(`${sede.id}${fecha}`)
    const { data, error: e } = await rpc('nv_reporte_abrir', { p_sede: sede.id, p_fecha: fecha })
    setAbriendo(null)
    if (e) return toast.error(e.message)
    nav(`/notas-venta/${data}`)
  }

  return (
    <div className="pagina">
      <PageHeader titulo="Notas de venta del día" subtitulo="Cada sucursal reporta sus notas de venta y sus notas de cargo; el sistema busca los productos, muestra lo que va a mover y lo aplica al confirmar."
        acciones={<>
          <button className="btn o" onClick={() => nav('/notas-venta/importar')}><ImagePlus size={15} /> Importar fotos de notas</button>
          <button className="btn o" onClick={() => nav(`/notas-venta/mes?mes=${mes}`)}><FileBarChart size={15} /> Reporte de ventas del mes</button>
        </>} />

      <div className="card form-suelto" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <button className="btn o sm" onClick={() => setQs({ mes: mesVecino(mes, -1) })} aria-label="Mes anterior"><ChevronLeft size={15} /></button>
        <b style={{ fontSize: 16, textTransform: 'capitalize', minWidth: 150, textAlign: 'center' }}>{nombreMes(mes)}</b>
        <button className="btn o sm" onClick={() => setQs({ mes: mesVecino(mes, 1) })} aria-label="Mes siguiente"><ChevronRight size={15} /></button>
        <input type="month" value={mes} onChange={e => e.target.value && setQs({ mes: e.target.value })} style={{ width: 160 }} />
        <div style={{ flex: 1 }} />
        {Object.entries(ESTADO_DIA).map(([k, e]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--muted)' }}>
            <span style={{ width: 12, height: 12, borderRadius: 3, background: e.fondo, border: `1px solid ${e.color}` }} />{e.label}
          </span>))}
      </div>

      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Ventas del mes" value={moneda(t.ventas)} subtitle={`${t.notas ?? 0} notas en ${t.reportes ?? 0} reportes`} loading={!datos} />
        <KPICard title="Efectivo" value={moneda(t.efectivo)} subtitle={`Tarjeta ${moneda(t.tarjeta)} · Transf. ${moneda(t.transferencia)}`} loading={!datos} color="var(--green, #059669)" />
        <KPICard title="Notas de cargo" value={moneda(t.cargos)} subtitle="Pagos a proveedor y gastos con efectivo de la sucursal" loading={!datos} color="var(--amber, #d97706)" />
        <KPICard title="Efectivo a entregar" value={moneda(t.efectivo_a_entregar)} subtitle={t.pendientes ? `${t.pendientes} pendiente(s) por aplicar` : 'Todo aplicado'} loading={!datos} color={t.pendientes ? 'var(--red)' : 'var(--accent)'} />
      </div>

      {error ? <div className="card" style={{ color: 'var(--red)' }}>{error}</div> : !datos ? <LoadingSpinner /> : (
        <div className="card" style={{ padding: 0 }}>
          <div className="tabla-wrap" style={{ overflowX: 'auto' }}>
            <table data-testid="calendario-notas" style={{ fontSize: 12, borderCollapse: 'separate', borderSpacing: 2 }}>
              <thead><tr>
                <th style={{ position: 'sticky', left: 0, background: 'var(--white)', zIndex: 1, minWidth: 150 }}>Sucursal</th>
                {dias.map(d => <th key={d} style={{ textAlign: 'center', minWidth: 46, color: d === hoy ? 'var(--accent)' : undefined }}>{diaSemana(d)}<br />{Number(d.slice(8))}</th>)}
                <th style={{ textAlign: 'right', minWidth: 90 }}>Mes</th>
              </tr></thead>
              <tbody>
                {sedesVisibles.map(s => {
                  const fila = matriz[s.id] ?? {}
                  const totalSede = Object.values(fila).reduce((a, f) => a + Number(f.ventas ?? 0), 0)
                  return (
                    <tr key={s.id}>
                      <td style={{ position: 'sticky', left: 0, background: 'var(--white)', zIndex: 1, fontWeight: 600 }}>{s.nombre}</td>
                      {dias.map(d => {
                        const f = fila[d]; const e = ESTADO_DIA[estadoDia(f)]; const futuro = d > hoy
                        return (
                          <td key={d} title={f ? `${e.label} · ${moneda(f.ventas)} · ${f.notas} nota(s)` : futuro ? '' : 'Sin reporte: clic para abrirlo'}
                            onClick={() => !futuro && abrir(s, d)} data-testid={`dia-${s.id}-${d}`}
                            style={{ textAlign: 'center', cursor: futuro ? 'default' : 'pointer', background: e.fondo, color: e.color, borderRadius: 4, padding: '6px 2px',
                              border: f ? 'none' : '1px dashed var(--border, #e5e7eb)', opacity: futuro ? 0.35 : abriendo === `${s.id}${d}` ? 0.5 : 1, fontVariantNumeric: 'tabular-nums' }}>
                            {f ? (Number(f.ventas) ? miles(f.ventas) : '·') : ''}
                          </td>)
                      })}
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{moneda(totalSede)}</td>
                    </tr>)
                })}
              </tbody>
            </table>
          </div>
          {!sedesVisibles.length && <div style={{ padding: 16, color: 'var(--muted)' }}>No tienes sucursales asignadas.</div>}
        </div>)}

      <div className="card" style={{ marginTop: 12, fontSize: 13, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <NotebookPen size={18} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <b>Cómo funciona.</b> Abre el día de tu sucursal, captura cada nota en papel (folio, productos, forma de pago y su foto) y las notas de cargo
          (pagos a proveedor o gastos pagados con el efectivo de la sucursal). Al pulsar <b>Revisar y aplicar</b> el sistema muestra qué va a salir del inventario y cuánto
          entra por cada forma de pago; si una nota ya se cobró en Caja solo se concilia, para no descontar dos veces. Confirmas y queda aplicado.
        </div>
      </div>
    </div>
  )
}
