// Tablero ejecutivo · alimentado por el data warehouse (vistas piefirme.dw_kpi_*). KPIs del mes contra el anterior, tendencias de 12 meses,
// comparativo entre sedes y desgloses por servicio, método de pago, podólogo y perfil de paciente. Solo Administrador.
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ResponsiveContainer, ComposedChart, BarChart, Bar, Line, XAxis, YAxis, Tooltip, Legend, CartesianGrid, PieChart, Pie, Cell } from 'recharts'
import { TrendingUp, TrendingDown, Wallet, CalendarCheck, UserX, Users, Stethoscope, Banknote, RefreshCw, ShoppingCart, Truck, Boxes, ArrowLeftRight, UserCog } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { leer } from '../../lib/api'
import { refrescarWarehouse } from '../../lib/warehouse'
import { moneda, numero, fechaHora } from '../../lib/formato'
import PageHeader from '../../components/ui/PageHeader'
import KPICard from '../../components/ui/KPICard'
import DataTable from '../../components/ui/DataTable'
import EmptyState from '../../components/ui/EmptyState'
import LoadingSpinner from '../../components/ui/LoadingSpinner'

const COLORES = ['#7B5EA7', '#2E9E8F', '#E0A030', '#D9534F', '#4A7BD0', '#8A6F3B', '#5BB36B', '#B05BA8']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const etiquetaMes = m => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`
const corto = v => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)} M` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)} k` : String(Math.round(v)))
const ETQ = { ventas_producto: 'Ventas de producto', margen_producto: 'Margen de producto', unidades_vendidas: 'Unidades vendidas', compras_ordenadas: 'Compras ordenadas',
  ordenes_de_compra: 'Órdenes de compra', mercancia_recibida: 'Mercancía recibida', entregas_a_tiempo_pct: 'Entregas a tiempo', valor_traspasado: 'Valor traspasado',
  valor_diferencias_traspaso: 'Diferencias en traspasos', plantilla: 'Plantilla', altas: 'Altas', bajas: 'Bajas', costo_nomina: 'Costo de nómina', faltas: 'Faltas',
  monto_devuelto: 'Monto devuelto', unidades_devueltas: 'Unidades devueltas', devoluciones_pct_ventas: 'Devoluciones sobre ventas', cupones_impresos: 'Cupones impresos',
  descuento_ofertas: 'Descuento por ofertas', planes_vendidos: 'Planes vendidos', gift_cards_emitidas: 'Gift cards emitidas', anticipos_recibidos: 'Anticipos recibidos',
  turnos_con_diferencia: 'Turnos con diferencia', diferencia_efectivo_abs: 'Diferencia de efectivo', cancelaciones_monto: 'Cancelaciones', retiros_de_caja: 'Retiros de caja',
  facturado: 'Facturado', notas_de_credito: 'Notas de crédito', pagado_a_proveedores: 'Pagado a proveedores', credito_devoluciones_proveedor: 'Crédito por devolución a proveedor',
  pedidos_especiales: 'Pedidos especiales', pedidos_entregados: 'Pedidos entregados', valor_pedidos_especiales: 'Valor de pedidos especiales',
  incidencias_rh: 'Incidencias de RH', bonos_calculados: 'Bonos calculados', horas_capacitacion: 'Horas de capacitación' }
const ICONO_TEMA = { Ventas: Wallet, Compras: ShoppingCart, Traspasos: ArrowLeftRight, 'Recursos humanos': UserCog, Devoluciones: ArrowLeftRight, Caja: Banknote, Facturación: Banknote, 'Planes y saldos': Wallet, Promociones: TrendingUp, 'Pedidos especiales': Truck }
const fmtUnidad = (v, u) => (v == null ? '—' : u === 'MXN' ? moneda(v) : u === '%' ? `${Number(v).toFixed(1)} %` : numero(v))
const suma = (filas, k) => filas.reduce((s, f) => s + Number(f[k] ?? 0), 0)

function useDW(vista) {
  return useQuery({ queryKey: ['dw', vista], queryFn: async () => { const r = await leer(vista, { sedeCol: false, limite: 5000 }); if (r.error) throw new Error(r.error.message); return r.data }, retry: false })
}
const Tarjeta = ({ titulo, children, alto = 260 }) => (
  <div className="card" style={{ padding: 14 }}>
    <h3 style={{ margin: '0 0 8px', fontSize: 13 }}>{titulo}</h3>
    <div style={{ height: alto }}>{children}</div>
  </div>
)

export default function TableroEjecutivo() {
  const { sedes, sedeActivaId, sedeActiva } = useApp()
  const resumen = useDW('dw_kpi_resumen'), mensual = useDW('dw_kpi_mensual_sede'), servicios = useDW('dw_kpi_servicio_mes')
  const podologos = useDW('dw_kpi_podologo_mes'), pagos = useDW('dw_kpi_metodo_pago_mes'), pacientes = useDW('dw_kpi_pacientes'), inventario = useDW('dw_kpi_inventario')
  const act = useDW('dw_actualizacion')
  // Estrellas por tema (migración 398). Si el ambiente aún no la tiene, las consultas fallan en silencio y esas secciones no se muestran.
  const temas = useDW('dw_kpi_resumen_temas'), compras = useDW('dw_kpi_compras_mes'), provs = useDW('dw_kpi_proveedor_mes'), vlinea = useDW('dw_kpi_ventas_linea_mes')
  const caja = useDW('dw_kpi_caja_mes'), devs = useDW('dw_kpi_devoluciones_mes'), cobranza = useDW('dw_kpi_cuentas_cobrar')
  const rotacion = useDW('dw_kpi_inventario_rotacion'), traspasos = useDW('dw_kpi_traspasos_mes'), rh = useDW('dw_kpi_rh_mes')
  const qc = useQueryClient()
  const [refrescando, setRefrescando] = useState(false)
  async function refrescar() {
    setRefrescando(true)
    const r = await refrescarWarehouse()
    setRefrescando(false)
    if (r.error) return toast.error(`No se pudo actualizar: ${r.error.message}`)
    toast.success('Tablero actualizado')
    qc.invalidateQueries({ queryKey: ['dw'] })
  }
  // Primera vez (o tras limpiar): si el warehouse nunca se ha calculado para esta clínica, se calcula solo.
  useEffect(() => { if (act.isSuccess && !act.data?.length) refrescar() }, [act.isSuccess]) // eslint-disable-line react-hooks/exhaustive-deps
  const cargando = refrescando || [resumen, mensual, servicios, podologos, pagos, pacientes, inventario, act, temas, compras, provs, vlinea, rotacion, traspasos, rh].some(q => q.isLoading)
  const error = [resumen, mensual].find(q => q.isError)?.error
  const actualizado = act.data?.[0]?.actualizado_en

  const porSede = f => !sedeActivaId || f.sede_id === sedeActivaId
  const nombreSede = id => sedes.find(s => s.id === id)?.nombre ?? 'Sede'

  const serie = useMemo(() => {
    const m = new Map()
    for (const f of (mensual.data ?? []).filter(porSede)) {
      const x = m.get(f.anio_mes) ?? { anio_mes: f.anio_mes, ingresos: 0, gastos: 0, utilidad: 0, ventas: 0, tickets: 0, atendidas: 0, no_shows: 0, agendadas: 0, canceladas: 0, primeraVez: 0, consultas: 0 }
      x.primeraVez += Number(f.pacientes_primera_vez); x.consultas += Number(f.consultas)
      x.ingresos += Number(f.ingresos); x.gastos += Number(f.gastos); x.utilidad += Number(f.utilidad); x.ventas += Number(f.ventas); x.tickets += Number(f.tickets)
      x.atendidas += Number(f.citas_atendidas); x.no_shows += Number(f.no_shows); x.agendadas += Number(f.citas_agendadas); x.canceladas += Number(f.citas_canceladas)
      m.set(f.anio_mes, x)
    }
    const meses = [...m.values()].sort((a, b) => a.anio_mes.localeCompare(b.anio_mes))
    while (meses.length > 1 && meses[meses.length - 1].ingresos === 0 && meses[meses.length - 1].gastos === 0 && meses[meses.length - 1].atendidas === 0) meses.pop()  // mes recién iniciado, sin datos
    return meses.slice(-12)
      .map(x => ({ ...x, mes: etiquetaMes(x.anio_mes), ticket: x.tickets ? x.ventas / x.tickets : 0, noShow: x.agendadas - x.canceladas ? (100 * x.no_shows) / (x.agendadas - x.canceladas) : 0 }))
  }, [mensual.data, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps

  const meses12 = new Set(serie.map(s => s.anio_mes))
  const comparativoSedes = useMemo(() => {
    const m = new Map()
    for (const f of mensual.data ?? []) {
      if (!meses12.has(f.anio_mes)) continue
      const x = m.get(f.sede_id) ?? { sede: nombreSede(f.sede_id), ingresos: 0, gastos: 0, utilidad: 0 }
      x.ingresos += Number(f.ingresos); x.gastos += Number(f.gastos); x.utilidad += Number(f.utilidad)
      m.set(f.sede_id, x)
    }
    return [...m.values()].sort((a, b) => b.ingresos - a.ingresos)
  }, [mensual.data, serie, sedes]) // eslint-disable-line react-hooks/exhaustive-deps

  const topServicios = useMemo(() => {
    const m = new Map()
    for (const f of (servicios.data ?? []).filter(porSede)) if (meses12.has(f.anio_mes)) m.set(f.servicio, (m.get(f.servicio) ?? 0) + Number(f.ventas))
    return [...m].map(([servicio, ventas]) => ({ servicio, ventas })).sort((a, b) => b.ventas - a.ventas).slice(0, 8)
  }, [servicios.data, serie, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps

  const mezclaPago = useMemo(() => {
    const m = new Map()
    for (const f of (pagos.data ?? []).filter(porSede)) if (meses12.has(f.anio_mes)) m.set(f.metodo, (m.get(f.metodo) ?? 0) + Number(f.monto))
    return [...m].map(([metodo, monto]) => ({ metodo, monto })).sort((a, b) => b.monto - a.monto)
  }, [pagos.data, serie, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps

  const tablaPodologos = useMemo(() => {
    const ultimos = new Set(serie.slice(-3).map(s => s.anio_mes))
    const m = new Map()
    for (const f of podologos.data ?? []) {
      if (!ultimos.has(f.anio_mes)) continue
      const x = m.get(f.podologo_id) ?? { podologo_id: f.podologo_id, podologo: f.podologo ?? 'Sin asignar', agendadas: 0, atendidas: 0, no_shows: 0, ingreso: 0 }
      x.agendadas += Number(f.citas_agendadas); x.atendidas += Number(f.citas_atendidas); x.no_shows += Number(f.no_shows); x.ingreso += Number(f.ingreso_atendido ?? 0)
      m.set(f.podologo_id, x)
    }
    return [...m.values()].map(x => ({ ...x, tasa: x.agendadas ? (100 * x.atendidas) / x.agendadas : 0 })).sort((a, b) => b.ingreso - a.ingreso)
  }, [podologos.data, serie])

  const perfilEdad = useMemo(() => {
    const m = new Map()
    for (const f of pacientes.data ?? []) m.set(f.grupo_edad, (m.get(f.grupo_edad) ?? 0) + Number(f.pacientes))
    return ['0-17', '18-35', '36-50', '51-65', '66+', 'sin dato'].filter(g => m.has(g)).map(g => ({ grupo: g, pacientes: m.get(g) }))
  }, [pacientes.data])

  // ── Operación: devoluciones, caja y cobranza (12 meses / foto actual, respetan la sede activa) ──
  const tablaDevs = useMemo(() => {
    const m = new Map()
    for (const f of (devs.data ?? []).filter(porSede)) {
      const k = `${f.linea}|${f.destino}`, a = m.get(k) ?? { k, linea: f.linea, destino: f.destino, unidades: 0, monto: 0 }
      a.unidades += Number(f.unidades ?? 0); a.monto += Number(f.monto ?? 0); m.set(k, a)
    }
    return [...m.values()].sort((a, b) => b.monto - a.monto).slice(0, 15)
  }, [devs.data, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const tablaCaja = useMemo(() => {
    const m = new Map()
    for (const f of (caja.data ?? []).filter(porSede)) {
      const a = m.get(f.sede_id) ?? { sede: nombreSede(f.sede_id), turnos: 0, ventas: 0, dif: 0, con_dif: 0 }
      a.turnos += Number(f.turnos ?? 0); a.ventas += Number(f.ventas_total ?? 0); a.dif += Number(f.diferencia_abs ?? 0); a.con_dif += Number(f.turnos_con_diferencia ?? 0); m.set(f.sede_id, a)
    }
    return [...m.values()].sort((a, b) => b.ventas - a.ventas)
  }, [caja.data, sedeActivaId, sedes]) // eslint-disable-line react-hooks/exhaustive-deps
  const tablaCobranza = useMemo(() => {
    const m = new Map()
    for (const f of (cobranza.data ?? []).filter(porSede)) {
      const a = m.get(f.clasificacion) ?? { clasificacion: f.clasificacion ?? 'Sin clasificar', cuentas: 0, saldo: 0, vencido: 0 }
      a.cuentas += Number(f.cuentas_abiertas ?? 0); a.saldo += Number(f.saldo ?? 0); a.vencido += Number(f.saldo_vencido ?? 0); m.set(f.clasificacion, a)
    }
    return [...m.values()].sort((a, b) => b.saldo - a.saldo)
  }, [cobranza.data, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Por tema: ventas por línea, compras, proveedores, rotación, traspasos y RH ──
  const ponderado = (filas, campo, peso) => { const w = filas.filter(f => f[campo] != null); const t = w.reduce((a, f) => a + Number(f[peso] ?? 0), 0); return t ? w.reduce((a, f) => a + Number(f[campo]) * Number(f[peso] ?? 0), 0) / t : null }
  const lineasVenta = useMemo(() => {
    const m = new Map()
    for (const f of (vlinea.data ?? []).filter(porSede)) if (meses12.has(f.anio_mes)) { const x = m.get(f.linea) ?? { linea: f.linea, ventas: 0, margen: 0, unidades: 0 }; x.ventas += Number(f.ventas); x.margen += Number(f.margen ?? 0); x.unidades += Number(f.unidades); m.set(f.linea, x) }
    return [...m.values()].map(x => ({ ...x, margen_pct: x.ventas ? (100 * x.margen) / x.ventas : 0 })).sort((a, b) => b.ventas - a.ventas)
  }, [vlinea.data, serie, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const marcasVenta = useMemo(() => {
    const m = new Map()
    for (const f of (vlinea.data ?? []).filter(porSede)) if (meses12.has(f.anio_mes)) { const x = m.get(f.marca) ?? { marca: f.marca, ventas: 0, margen: 0 }; x.ventas += Number(f.ventas); x.margen += Number(f.margen ?? 0); m.set(f.marca, x) }
    return [...m.values()].sort((a, b) => b.ventas - a.ventas).slice(0, 8)
  }, [vlinea.data, serie, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const comprasProv = useMemo(() => {
    const m = new Map()
    for (const f of (compras.data ?? []).filter(porSede)) if (meses12.has(f.anio_mes)) { const x = m.get(f.proveedor) ?? { proveedor: f.proveedor, ordenado: 0, pendiente: 0 }; x.ordenado += Number(f.importe_ordenado); x.pendiente += Number(f.importe_pendiente); m.set(f.proveedor, x) }
    return [...m.values()].sort((a, b) => b.ordenado - a.ordenado).slice(0, 8)
  }, [compras.data, serie, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const tablaProv = useMemo(() => {
    const m = new Map()
    for (const f of (provs.data ?? []).filter(porSede)) if (meses12.has(f.anio_mes)) { const a = m.get(f.proveedor) ?? { proveedor: f.proveedor, filas: [] }; a.filas.push(f); m.set(f.proveedor, a) }
    return [...m.values()].map(({ proveedor, filas }) => ({ proveedor, recepciones: suma(filas, 'recepciones'), recibido: suma(filas, 'importe_recibido'),
      dias: ponderado(filas, 'dias_promedio_entrega', 'recepciones'), a_tiempo: ponderado(filas, 'pct_a_tiempo', 'recepciones'), variacion: ponderado(filas, 'variacion_costo_prom_pct', 'recepciones') }))
      .sort((a, b) => b.recibido - a.recibido)
  }, [provs.data, serie, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const tablaRotacion = useMemo(() => {
    const m = new Map()
    for (const f of (rotacion.data ?? []).filter(porSede)) { const a = m.get(f.linea) ?? { linea: f.linea, filas: [] }; a.filas.push(f); m.set(f.linea, a) }
    return [...m.values()].map(({ linea, filas }) => {
      const valuacion = suma(filas, 'valuacion'), existencia = suma(filas, 'existencia'), u90 = suma(filas, 'unidades_vendidas_90d'), c90 = suma(filas, 'costo_vendido_90d')
      return { linea, productos: suma(filas, 'productos'), valuacion, bajo_minimo: suma(filas, 'bajo_minimo'), sin_venta: suma(filas, 'productos_sin_venta_90d'), merma: suma(filas, 'merma_90d'),
        rotacion: valuacion ? (c90 * 365) / 90 / valuacion : null, cobertura: u90 ? existencia / (u90 / 90) : null }
    }).sort((a, b) => b.valuacion - a.valuacion)
  }, [rotacion.data, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const rutas = useMemo(() => {
    const m = new Map()
    for (const f of traspasos.data ?? []) {
      if (!meses12.has(f.anio_mes) || (sedeActivaId && f.sede_origen_id !== sedeActivaId && f.sede_destino_id !== sedeActivaId)) continue
      const k = `${f.sede_origen_id}>${f.sede_destino_id}`
      const a = m.get(k) ?? { k, ruta: `${nombreSede(f.sede_origen_id)} → ${nombreSede(f.sede_destino_id)}`, filas: [] }; a.filas.push(f); m.set(k, a)
    }
    return [...m.values()].map(({ k, ruta, filas }) => ({ k, ruta, traspasos: suma(filas, 'traspasos'), unidades: suma(filas, 'unidades_enviadas'), diferencia: suma(filas, 'unidades_diferencia'),
      valor: suma(filas, 'valor_enviado'), dias: ponderado(filas, 'dias_transito_prom', 'traspasos'), pct_dif: ponderado(filas, 'pct_con_diferencias', 'traspasos') })).sort((a, b) => b.unidades - a.unidades)
  }, [traspasos.data, serie, sedeActivaId, sedes]) // eslint-disable-line react-hooks/exhaustive-deps
  const serieRH = useMemo(() => {
    const m = new Map()
    for (const f of (rh.data ?? []).filter(porSede)) if (meses12.has(f.anio_mes)) { const x = m.get(f.anio_mes) ?? { anio_mes: f.anio_mes, plantilla: 0, altas: 0, bajas: 0, nomina: 0, faltas: 0, horas: 0 }
      x.plantilla += Number(f.plantilla); x.altas += Number(f.altas); x.bajas += Number(f.bajas); x.nomina += Number(f.nomina_percepciones); x.faltas += Number(f.faltas); x.horas += Number(f.horas_trabajadas); m.set(f.anio_mes, x) }
    return [...m.values()].sort((a, b) => a.anio_mes.localeCompare(b.anio_mes)).map(x => ({ ...x, mes: etiquetaMes(x.anio_mes) }))
  }, [rh.data, serie, sedeActivaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const tarjetasTema = useMemo(() => {
    const m = new Map()
    for (const f of temas.data ?? []) { const a = m.get(f.tema) ?? []; a.push(f); m.set(f.tema, a) }
    return [...m]
  }, [temas.data])
  const hayTemas = [lineasVenta, comprasProv, tablaProv, tablaRotacion, rutas, serieRH].some(x => x.length) || tarjetasTema.length

  const inv = (inventario.data ?? []).filter(porSede)
  // Las tarjetas comparan el último mes CON datos contra el anterior (al cambiar de mes el en curso aún está vacío y mostraría $0 / ↓100 %).
  const iRef = (() => { for (let i = serie.length - 1; i >= 0; i--) if (serie[i].ingresos > 0 || serie[i].atendidas > 0) return i; return serie.length - 1 })()
  const mesRef = serie[iRef], mesPrev = serie[iRef - 1]
  const CLAVE = { ingresos: 'ingresos', gastos: 'gastos', utilidad: 'utilidad', citas_atendidas: 'atendidas', no_shows: 'no_shows', pacientes_primera_vez: 'primeraVez', consultas: 'consultas' }
  const tarjeta = (k, titulo, icono, color, esDinero = true) => {
    const c = CLAVE[k], fmt = v => (esDinero ? moneda(v) : numero(v))
    const act = mesRef?.[c] ?? 0, ant = mesPrev?.[c]
    const anio = serie.filter(s => s.anio_mes.slice(0, 4) === mesRef?.anio_mes.slice(0, 4) && s.anio_mes <= mesRef.anio_mes).reduce((a, s) => a + (s[c] ?? 0), 0)
    return <KPICard title={`${titulo} · ${mesRef ? etiquetaMes(mesRef.anio_mes) : ''}`} icon={icono} color={color} value={fmt(act)}
      subtitle={`Mes anterior: ${ant == null ? '—' : fmt(ant)} · Año: ${fmt(anio)}`}
      trend={ant ? Math.round((1000 * (act - ant)) / Math.abs(ant)) / 10 : undefined} />
  }

  if (cargando) return <div className="pagina"><LoadingSpinner label="Calculando tablero…" /></div>
  if (error || !serie.length) return (
    <div className="pagina"><PageHeader titulo="Tablero ejecutivo" />
      <div className="card"><EmptyState title={error ? 'No se pudo cargar el tablero' : 'Sin datos todavía'}
        description={error ? error.message : 'Cuando haya citas, ventas y gastos el warehouse los resumirá aquí.'} /></div></div>
  )

  return (
    <div className="pagina">
      <PageHeader titulo="Tablero ejecutivo" subtitulo={`Últimos ${serie.length} meses · ${sedeActiva?.nombre ?? 'Todas las sedes'} · warehouse actualizado ${actualizado ? fechaHora(actualizado) : '—'} (el mes en curso puede estar incompleto)`}
        acciones={<button className="btn o sm" onClick={refrescar} disabled={refrescando}><RefreshCw size={13} style={{ verticalAlign: -2 }} /> {refrescando ? 'Actualizando…' : 'Actualizar datos'}</button>} />
      <div className="grid-kpis">
        {tarjeta('ingresos', 'Ingresos',TrendingUp, 'var(--green)')}
        {tarjeta('gastos', 'Gastos',TrendingDown, 'var(--red)')}
        {tarjeta('utilidad', 'Utilidad',Wallet, 'var(--accent)')}
        {tarjeta('citas_atendidas', 'Citas atendidas', CalendarCheck, 'var(--accent2)', false)}
        {tarjeta('no_shows', 'No asistieron', UserX, 'var(--gold)', false)}
        {tarjeta('pacientes_primera_vez', 'Pacientes de primera vez', Users, 'var(--accent2)', false)}
        {tarjeta('consultas', 'Consultas clínicas', Stethoscope, 'var(--accent)', false)}
        <KPICard title="Valuación de inventario" icon={Banknote} color="var(--gold)" value={moneda(suma(inv, 'valuacion'))} subtitle={`${numero(suma(inv, 'bajo_minimo'))} productos bajo mínimo`} />
      </div>

      <div className="grid2" style={{ marginTop: 14 }}>
        <Tarjeta titulo="Ingresos, gastos y utilidad por mes">
          <ResponsiveContainer><ComposedChart data={serie}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="mes" fontSize={11} /><YAxis fontSize={11} tickFormatter={corto} />
            <Tooltip formatter={v => moneda(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="ingresos" name="Ingresos" fill={COLORES[1]} radius={[3, 3, 0, 0]} /><Bar dataKey="gastos" name="Gastos" fill={COLORES[3]} radius={[3, 3, 0, 0]} />
            <Line dataKey="utilidad" name="Utilidad" stroke={COLORES[0]} strokeWidth={2} dot={false} /></ComposedChart></ResponsiveContainer>
        </Tarjeta>
        <Tarjeta titulo="Citas atendidas y tasa de no asistencia">
          <ResponsiveContainer><ComposedChart data={serie}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="mes" fontSize={11} />
            <YAxis yAxisId="a" fontSize={11} /><YAxis yAxisId="b" orientation="right" fontSize={11} unit="%" />
            <Tooltip formatter={(v, n) => (n === 'No asistió (%)' ? `${Number(v).toFixed(1)} %` : numero(v))} /><Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar yAxisId="a" dataKey="atendidas" name="Atendidas" fill={COLORES[0]} radius={[3, 3, 0, 0]} />
            <Line yAxisId="b" dataKey="noShow" name="No asistió (%)" stroke={COLORES[2]} strokeWidth={2} dot={false} /></ComposedChart></ResponsiveContainer>
        </Tarjeta>
        <Tarjeta titulo="Ticket promedio por mes">
          <ResponsiveContainer><ComposedChart data={serie}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="mes" fontSize={11} /><YAxis fontSize={11} tickFormatter={corto} />
            <Tooltip formatter={v => moneda(v)} /><Line dataKey="ticket" name="Ticket promedio" stroke={COLORES[4]} strokeWidth={2} dot /></ComposedChart></ResponsiveContainer>
        </Tarjeta>
        <Tarjeta titulo="Comparativo entre sedes (12 meses)">
          <ResponsiveContainer><BarChart data={comparativoSedes}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="sede" fontSize={10} /><YAxis fontSize={11} tickFormatter={corto} />
            <Tooltip formatter={v => moneda(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="ingresos" name="Ingresos" fill={COLORES[1]} /><Bar dataKey="gastos" name="Gastos" fill={COLORES[3]} /><Bar dataKey="utilidad" name="Utilidad" fill={COLORES[0]} /></BarChart></ResponsiveContainer>
        </Tarjeta>
        <Tarjeta titulo="Servicios con más ventas (12 meses)">
          <ResponsiveContainer><BarChart data={topServicios} layout="vertical" margin={{ left: 40 }}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis type="number" fontSize={11} tickFormatter={corto} />
            <YAxis type="category" dataKey="servicio" fontSize={10} width={130} /><Tooltip formatter={v => moneda(v)} /><Bar dataKey="ventas" name="Ventas" fill={COLORES[0]} radius={[0, 3, 3, 0]} /></BarChart></ResponsiveContainer>
        </Tarjeta>
        <Tarjeta titulo="Mezcla de métodos de pago">
          <ResponsiveContainer><PieChart><Pie data={mezclaPago} dataKey="monto" nameKey="metodo" outerRadius={90} label={e => e.metodo} labelLine={false} fontSize={10}>
            {mezclaPago.map((_, i) => <Cell key={i} fill={COLORES[i % COLORES.length]} />)}</Pie><Tooltip formatter={v => moneda(v)} /></PieChart></ResponsiveContainer>
        </Tarjeta>
        <Tarjeta titulo="Pacientes por grupo de edad">
          <ResponsiveContainer><BarChart data={perfilEdad}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="grupo" fontSize={11} /><YAxis fontSize={11} />
            <Tooltip /><Bar dataKey="pacientes" name="Pacientes" fill={COLORES[1]} radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>
        </Tarjeta>
      </div>

      <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Productividad por podólogo (últimos 3 meses)</h3>
      <DataTable filas={tablaPodologos} filaKey="podologo_id" sinPaginacion buscador={false} compacto exportarNombre="productividad_podologos"
        vacio={{ title: 'Sin citas en el periodo' }}
        columnas={[
          { key: 'podologo', label: 'Podólogo' },
          { key: 'agendadas', label: 'Agendadas', align: 'right', render: f => numero(f.agendadas), valor: f => f.agendadas },
          { key: 'atendidas', label: 'Atendidas', align: 'right', render: f => numero(f.atendidas), valor: f => f.atendidas },
          { key: 'tasa', label: '% atendidas', align: 'right', render: f => `${f.tasa.toFixed(1)} %`, valor: f => f.tasa },
          { key: 'no_shows', label: 'No asistió', align: 'right', render: f => numero(f.no_shows), valor: f => f.no_shows },
          { key: 'ingreso', label: 'Ingreso atendido', align: 'right', render: f => moneda(f.ingreso), valor: f => f.ingreso },
        ]} />
      {hayTemas && (<>
        <h2 style={{ fontSize: 16, margin: '26px 0 4px' }}>Por tema · ventas, devoluciones, caja, compras, inventario, traspasos y recursos humanos</h2>
        <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 10px' }}>Las tarjetas son de toda la clínica; las gráficas y tablas respetan la sede activa. Costos y márgenes usan el costo promedio vigente de cada producto.</p>
        {tarjetasTema.map(([tema, filas]) => (
          <div key={tema} style={{ marginBottom: 12 }}>
            <h3 style={{ fontSize: 13, margin: '6px 0' }}>{tema}</h3>
            <div className="grid-kpis">
              {filas.map(f => (
                <KPICard key={f.metrica} title={ETQ[f.metrica] ?? f.metrica} icon={ICONO_TEMA[tema] ?? Boxes} color="var(--accent)" value={fmtUnidad(f.mes_actual, f.unidad)}
                  subtitle={`Mes anterior: ${fmtUnidad(f.mes_anterior, f.unidad)}${f.acumulado_anio != null ? ` · Año: ${fmtUnidad(f.acumulado_anio, f.unidad)}` : ''}`} />
              ))}
            </div>
          </div>
        ))}

        <div className="grid2" style={{ marginTop: 14 }}>
          {lineasVenta.length > 0 && <Tarjeta titulo="Ventas y margen de producto por línea (12 meses)">
            <ResponsiveContainer><BarChart data={lineasVenta.slice(0, 8)}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="linea" fontSize={10} /><YAxis fontSize={11} tickFormatter={corto} />
              <Tooltip formatter={v => moneda(v)} /><Legend wrapperStyle={{ fontSize: 11 }} /><Bar dataKey="ventas" name="Ventas" fill={COLORES[0]} /><Bar dataKey="margen" name="Margen" fill={COLORES[1]} /></BarChart></ResponsiveContainer>
          </Tarjeta>}
          {marcasVenta.length > 0 && <Tarjeta titulo="Ventas por marca / fabricante (12 meses)">
            <ResponsiveContainer><BarChart data={marcasVenta} layout="vertical" margin={{ left: 40 }}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis type="number" fontSize={11} tickFormatter={corto} />
              <YAxis type="category" dataKey="marca" fontSize={10} width={110} /><Tooltip formatter={v => moneda(v)} /><Bar dataKey="ventas" name="Ventas" fill={COLORES[4]} radius={[0, 3, 3, 0]} /></BarChart></ResponsiveContainer>
          </Tarjeta>}
          {comprasProv.length > 0 && <Tarjeta titulo="Compras por proveedor: ordenado y pendiente (12 meses)">
            <ResponsiveContainer><BarChart data={comprasProv} layout="vertical" margin={{ left: 40 }}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis type="number" fontSize={11} tickFormatter={corto} />
              <YAxis type="category" dataKey="proveedor" fontSize={10} width={130} /><Tooltip formatter={v => moneda(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="ordenado" name="Ordenado" fill={COLORES[0]} /><Bar dataKey="pendiente" name="Pendiente de recibir" fill={COLORES[2]} /></BarChart></ResponsiveContainer>
          </Tarjeta>}
          {serieRH.length > 0 && <Tarjeta titulo="Plantilla, altas y bajas por mes">
            <ResponsiveContainer><ComposedChart data={serieRH}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="mes" fontSize={11} /><YAxis yAxisId="a" fontSize={11} /><YAxis yAxisId="b" orientation="right" fontSize={11} />
              <Tooltip /><Legend wrapperStyle={{ fontSize: 11 }} /><Bar yAxisId="a" dataKey="plantilla" name="Plantilla" fill={COLORES[0]} radius={[3, 3, 0, 0]} />
              <Line yAxisId="b" dataKey="altas" name="Altas" stroke={COLORES[1]} strokeWidth={2} dot={false} /><Line yAxisId="b" dataKey="bajas" name="Bajas" stroke={COLORES[3]} strokeWidth={2} dot={false} /></ComposedChart></ResponsiveContainer>
          </Tarjeta>}
          {serieRH.length > 0 && <Tarjeta titulo="Costo de nómina y horas trabajadas">
            <ResponsiveContainer><ComposedChart data={serieRH}><CartesianGrid strokeDasharray="3 3" stroke="#e5e0ef" /><XAxis dataKey="mes" fontSize={11} /><YAxis yAxisId="a" fontSize={11} tickFormatter={corto} /><YAxis yAxisId="b" orientation="right" fontSize={11} />
              <Tooltip formatter={(v, n) => (n === 'Nómina' ? moneda(v) : numero(v))} /><Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="a" dataKey="nomina" name="Nómina" fill={COLORES[2]} radius={[3, 3, 0, 0]} /><Line yAxisId="b" dataKey="horas" name="Horas trabajadas" stroke={COLORES[4]} strokeWidth={2} dot={false} /></ComposedChart></ResponsiveContainer>
          </Tarjeta>}
        </div>

        {tablaProv.length > 0 && (<>
          <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Desempeño de proveedores (12 meses)</h3>
          <DataTable filas={tablaProv} filaKey="proveedor" sinPaginacion buscador={false} compacto exportarNombre="desempeno_proveedores"
            columnas={[
              { key: 'proveedor', label: 'Proveedor' },
              { key: 'recepciones', label: 'Recepciones', align: 'right', render: f => numero(f.recepciones), valor: f => f.recepciones },
              { key: 'recibido', label: 'Recibido', align: 'right', render: f => moneda(f.recibido), valor: f => f.recibido },
              { key: 'dias', label: 'Días de entrega', align: 'right', render: f => (f.dias == null ? '—' : f.dias.toFixed(1)), valor: f => f.dias },
              { key: 'a_tiempo', label: '% a tiempo', align: 'right', render: f => (f.a_tiempo == null ? '—' : `${f.a_tiempo.toFixed(1)} %`), valor: f => f.a_tiempo },
              { key: 'variacion', label: 'Costo vs pedido', align: 'right', render: f => (f.variacion == null ? '—' : `${f.variacion.toFixed(1)} %`), valor: f => f.variacion },
            ]} />
        </>)}

        {tablaRotacion.length > 0 && (<>
          <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Inventario por línea: valuación, rotación y cobertura</h3>
          <DataTable filas={tablaRotacion} filaKey="linea" sinPaginacion buscador={false} compacto exportarNombre="inventario_por_linea"
            columnas={[
              { key: 'linea', label: 'Línea' },
              { key: 'productos', label: 'Productos', align: 'right', render: f => numero(f.productos), valor: f => f.productos },
              { key: 'valuacion', label: 'Valuación', align: 'right', render: f => moneda(f.valuacion), valor: f => f.valuacion },
              { key: 'rotacion', label: 'Rotación anual', align: 'right', render: f => (f.rotacion == null ? '—' : `${f.rotacion.toFixed(1)} ×`), valor: f => f.rotacion },
              { key: 'cobertura', label: 'Cobertura (días)', align: 'right', render: f => (f.cobertura == null ? '—' : numero(Math.round(f.cobertura))), valor: f => f.cobertura },
              { key: 'bajo_minimo', label: 'Bajo mínimo', align: 'right', render: f => numero(f.bajo_minimo), valor: f => f.bajo_minimo },
              { key: 'sin_venta', label: 'Sin venta 90 d', align: 'right', render: f => numero(f.sin_venta), valor: f => f.sin_venta },
              { key: 'merma', label: 'Merma 90 d', align: 'right', render: f => moneda(f.merma), valor: f => f.merma },
            ]} />
        </>)}

        {rutas.length > 0 && (<>
          <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Traspasos entre sucursales (12 meses)</h3>
          <DataTable filas={rutas} filaKey="k" sinPaginacion buscador={false} compacto exportarNombre="traspasos_por_ruta"
            columnas={[
              { key: 'ruta', label: 'Ruta' },
              { key: 'traspasos', label: 'Traspasos', align: 'right', render: f => numero(f.traspasos), valor: f => f.traspasos },
              { key: 'unidades', label: 'Unidades enviadas', align: 'right', render: f => numero(f.unidades), valor: f => f.unidades },
              { key: 'diferencia', label: 'Unidades con diferencia', align: 'right', render: f => numero(f.diferencia), valor: f => f.diferencia },
              { key: 'valor', label: 'Valor', align: 'right', render: f => moneda(f.valor), valor: f => f.valor },
              { key: 'dias', label: 'Días en tránsito', align: 'right', render: f => (f.dias == null ? '—' : f.dias.toFixed(1)), valor: f => f.dias },
              { key: 'pct_dif', label: '% con diferencias', align: 'right', render: f => (f.pct_dif == null ? '—' : `${f.pct_dif.toFixed(0)} %`), valor: f => f.pct_dif },
            ]} />
        </>)}
        <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Devoluciones por línea y destino (12 meses)</h3>
        <DataTable filas={tablaDevs} filaKey="k" sinPaginacion buscador={false} compacto exportarNombre="devoluciones_por_linea"
          columnas={[
            { key: 'linea', label: 'Línea' }, { key: 'destino', label: 'Destino' },
            { key: 'unidades', label: 'Unidades', align: 'right', render: f => numero(f.unidades), valor: f => f.unidades },
            { key: 'monto', label: 'Monto', align: 'right', render: f => moneda(f.monto), valor: f => f.monto },
          ]} />
        <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Caja por sucursal (12 meses): ventas y diferencias de efectivo</h3>
        <DataTable filas={tablaCaja} filaKey="sede" sinPaginacion buscador={false} compacto exportarNombre="caja_por_sucursal"
          columnas={[
            { key: 'sede', label: 'Sucursal' },
            { key: 'turnos', label: 'Turnos', align: 'right', render: f => numero(f.turnos), valor: f => f.turnos },
            { key: 'ventas', label: 'Ventas', align: 'right', render: f => moneda(f.ventas), valor: f => f.ventas },
            { key: 'dif', label: 'Diferencia (abs.)', align: 'right', render: f => moneda(f.dif), valor: f => f.dif },
            { key: 'con_dif', label: 'Turnos con diferencia', align: 'right', render: f => numero(f.con_dif), valor: f => f.con_dif },
          ]} />
        <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Cobranza abierta por clasificación</h3>
        <DataTable filas={tablaCobranza} filaKey="clasificacion" sinPaginacion buscador={false} compacto exportarNombre="cobranza"
          columnas={[
            { key: 'clasificacion', label: 'Clasificación' },
            { key: 'cuentas', label: 'Cuentas abiertas', align: 'right', render: f => numero(f.cuentas), valor: f => f.cuentas },
            { key: 'saldo', label: 'Saldo', align: 'right', render: f => moneda(f.saldo), valor: f => f.saldo },
            { key: 'vencido', label: 'Saldo vencido', align: 'right', render: f => moneda(f.vencido), valor: f => f.vencido },
          ]} />
      </>)}
    </div>
  )
}
