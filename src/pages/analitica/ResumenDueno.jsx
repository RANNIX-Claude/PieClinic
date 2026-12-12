// Resumen del dueño · un solo vistazo, en tarjetas, de lo que hay y de lo que se vende en todo el negocio.
// INVENTARIO: productos, piezas y valor; por línea, por marca y por sucursal (número y detalle desplegable). Lee prp_inventario_analisis.
// VENTAS: periodo a elegir (mes o rango), total vendido, piezas, productos vs servicios, meta, por sucursal, por línea y por forma de pago (RPC dueno_ventas_resumen, migración 375).
// Solo administrador y supervisor (los costos solo los ve quien tiene inventario.ver_costos; aquí el valor es a costo y a precio de venta).
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Package, Boxes, Wallet, Tag, Receipt, Store, Target, Banknote, CreditCard, ArrowLeftRight, Layers } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { leer, rpc } from '../../lib/api'
import { moneda, numero } from '../../lib/formato'
import PageHeader from '../../components/ui/PageHeader'
import KPICard from '../../components/ui/KPICard'
import { totales, porLinea, porMarca, porSucursal } from '../../lib/plataforma/inventarioAnalisis'

const TAM = 1000
async function leerInventario() {
  const filas = []
  for (let pagina = 0; pagina < 200; pagina++) {
    const r = await leer('prp_inventario_analisis', { pagina, tamano: TAM, orden: [{ columna: 'sede_id' }, { columna: 'producto_id' }] })
    if (r.error) throw new Error(r.error.message)
    filas.push(...r.data)
    if (r.data.length < TAM) break
  }
  return filas
}

const hoy = new Date()
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const mesActual = () => `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`
function rangoDeMes(m) { const [a, mm] = m.split('-').map(Number); return { desde: iso(new Date(a, mm - 1, 1)), hasta: iso(new Date(a, mm, 0)) } }
const NOMBRE_PAGO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', clip: 'Tarjeta (Clip)', gift_card: 'Tarjeta de regalo', monedero: 'Monedero', anticipo: 'Anticipo', cortesia: 'Cortesía' }
const ICONO_PAGO = { efectivo: Banknote, tarjeta: CreditCard, clip: CreditCard, transferencia: ArrowLeftRight }

/** Un «cuadrito»: título, cifra grande y el detalle desplegable. */
function Cuadro({ titulo, cifra, sub, color = 'var(--accent)', icono: Icono, children, abierto = false }) {
  return (
    <details open={abierto} style={{ background: 'var(--white)', borderRadius: 10, boxShadow: 'var(--card-sh)', borderTop: `3px solid ${color}`, padding: '10px 12px' }}>
      <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{Icono && <Icono size={14} />}<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{titulo}</span></div>
        <div style={{ fontSize: 24, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{cifra}</div>
        {sub && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{sub}</div>}
      </summary>
      {children && <div style={{ marginTop: 8, fontSize: 12.5, borderTop: '1px solid var(--border, #e5e7eb)', paddingTop: 6 }}>{children}</div>}
    </details>
  )
}
const Rejilla = ({ children, min = 220 }) => <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 12, marginBottom: 18 }}>{children}</div>
const Seccion = ({ titulo, nota }) => <div style={{ margin: '18px 0 8px' }}><h2 style={{ margin: 0, fontSize: 15 }}>{titulo}</h2>{nota && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{nota}</div>}</div>
const Renglon = ({ a, b, c }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '2px 0' }}><span>{a}</span><span style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{b}{c ? ` · ${c}` : ''}</span></div>

export default function ResumenDueno() {
  const { sedes } = useApp()
  const [mes, setMes] = useState(mesActual())
  const [rango, setRango] = useState(null) // { desde, hasta } si se eligen fechas a mano
  const { desde, hasta } = rango ?? rangoDeMes(mes)

  const inv = useQuery({ queryKey: ['dueno', 'inventario'], queryFn: leerInventario, retry: false })
  const ven = useQuery({ queryKey: ['dueno', 'ventas', desde, hasta], queryFn: async () => { const r = await rpc('dueno_ventas_resumen', { p_desde: desde, p_hasta: hasta }); if (r.error) throw new Error(r.error.message); return r.data }, retry: false })

  const filas = inv.data ?? []
  const t = useMemo(() => totales(filas), [filas])
  const lineas = useMemo(() => porLinea(filas), [filas])
  const marcas = useMemo(() => porMarca(filas), [filas])
  const suc = useMemo(() => porSucursal(filas, sedes.filter(s => !filas.some(x => x.sede_id === s.id))), [filas, sedes])
  const v = ven.data
  const metaTotal = (v?.por_sede ?? []).reduce((s, x) => s + Number(x.meta ?? 0), 0)

  return (
    <div>
      <PageHeader title="Resumen del dueño" subtitle="Lo que hay y lo que se vende en todo el negocio, de un vistazo. Toca una tarjeta para ver el detalle." />

      <Seccion titulo="Inventario" nota="Existencias actuales de todas las sucursales." />
      {inv.isError ? <div className="hint">No se pudo leer el inventario: {inv.error.message}</div> : (
        <>
          <Rejilla min={200}>
            <KPICard title="Productos distintos" value={numero(t.productos)} subtitle={`${numero(t.conExistencia)} con existencia`} icon={Package} loading={inv.isLoading} />
            <KPICard title="Piezas en total" value={numero(t.piezas)} subtitle={`${numero(t.sinExistencia)} productos sin existencia`} icon={Boxes} loading={inv.isLoading} />
            <KPICard title="Vale a costo" value={moneda(t.valorCosto)} icon={Wallet} color="var(--gold)" loading={inv.isLoading} />
            <KPICard title="Vale a precio de venta" value={moneda(t.valorVenta)} subtitle={t.margenPct != null ? `margen ${t.margenPct}%` : undefined} icon={Tag} color="var(--green)" loading={inv.isLoading} />
          </Rejilla>

          <Seccion titulo="Por línea de producto" nota="Cuántos productos y piezas hay en cada línea y cuánto suman." />
          <Rejilla>{lineas.map(l => (
            <Cuadro key={l.clave} titulo={l.etiqueta} cifra={`${numero(l.productos)} prod.`} sub={`${numero(l.piezas)} piezas · ${moneda(l.valorVenta)}`} icono={Layers}>
              <Renglon a="Valor a costo" b={moneda(l.valorCosto)} /><Renglon a="Valor a venta" b={moneda(l.valorVenta)} /><Renglon a="% del inventario" b={`${l.pctValor}%`} />
              {l.bajoMinimo > 0 && <Renglon a="Bajo mínimo o agotados" b={l.bajoMinimo} />}
            </Cuadro>))}</Rejilla>

          <Seccion titulo="Por marca" />
          <Rejilla>{marcas.map(l => (
            <Cuadro key={l.clave} titulo={l.etiqueta} cifra={`${numero(l.productos)} prod.`} sub={`${numero(l.piezas)} piezas · ${moneda(l.valorVenta)}`} color="var(--gold)">
              <Renglon a="Valor a costo" b={moneda(l.valorCosto)} /><Renglon a="Valor a venta" b={moneda(l.valorVenta)} /><Renglon a="% del inventario" b={`${l.pctValor}%`} />
            </Cuadro>))}</Rejilla>

          <Seccion titulo="Por sucursal" nota="Número de productos y piezas en cada sucursal." />
          <Rejilla>{suc.map(l => (
            <Cuadro key={l.clave} titulo={l.etiqueta} cifra={`${numero(l.productos)} prod.`} sub={`${numero(l.piezas)} piezas`} icono={Store} color="var(--green)">
              <Renglon a="Valor a costo" b={moneda(l.valorCosto)} /><Renglon a="Valor a venta" b={moneda(l.valorVenta)} /><Renglon a="% de las piezas" b={`${l.pctPiezas}%`} />
              <Renglon a="Bajo mínimo o agotados" b={l.bajoMinimo} />
              <div style={{ marginTop: 6 }}><Link to="/inventario/analisis">Ver detalle de productos →</Link></div>
            </Cuadro>))}</Rejilla>
        </>
      )}

      <Seccion titulo="Ventas" nota="Productos y servicios cobrados en todas las sucursales (con IVA)." />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <label style={{ fontSize: 13 }}>Mes <input type="month" value={mes} onChange={e => { setMes(e.target.value); setRango(null) }} /></label>
        <span style={{ fontSize: 13, color: 'var(--muted)' }}>o del</span>
        <input type="date" aria-label="Desde" value={desde} onChange={e => setRango({ desde: e.target.value, hasta: e.target.value > hasta ? e.target.value : hasta })} />
        <span style={{ fontSize: 13, color: 'var(--muted)' }}>al</span>
        <input type="date" aria-label="Hasta" value={hasta} onChange={e => setRango({ desde: e.target.value < desde ? e.target.value : desde, hasta: e.target.value })} />
      </div>
      {ven.isError ? <div className="hint">No se pudieron leer las ventas: {ven.error.message}</div> : (
        <>
          <Rejilla min={200}>
            <KPICard title="Total vendido" value={moneda(v?.total ?? 0)} subtitle={`${numero(v?.tickets ?? 0)} tickets`} icon={Receipt} color="var(--green)" loading={ven.isLoading} />
            <KPICard title="Piezas / servicios vendidos" value={numero(v?.piezas ?? 0)} icon={Boxes} loading={ven.isLoading} />
            <KPICard title="Productos" value={moneda(v?.productos?.monto ?? 0)} subtitle={`${numero(v?.productos?.piezas ?? 0)} piezas`} icon={Package} color="var(--gold)" loading={ven.isLoading} />
            <KPICard title="Servicios" value={moneda(v?.servicios?.monto ?? 0)} subtitle={`${numero(v?.servicios?.piezas ?? 0)} servicios`} icon={Tag} color="#4A90D9" loading={ven.isLoading} />
            {metaTotal > 0 && <KPICard title="Meta del periodo" value={moneda(metaTotal)} subtitle={`${Math.round(((v?.total ?? 0) / metaTotal) * 100)}% cumplida`} icon={Target} color="var(--red)" loading={ven.isLoading} />}
          </Rejilla>

          <Seccion titulo="Forma de pago" nota="Cuánto se cobró en efectivo, tarjeta, transferencia y demás." />
          <Rejilla min={180}>{(v?.por_pago ?? []).map(p => (
            <Cuadro key={p.metodo} titulo={NOMBRE_PAGO[p.metodo] ?? p.metodo} cifra={moneda(p.monto)} icono={ICONO_PAGO[p.metodo] ?? Wallet} color="var(--green)"
              sub={(v?.por_pago ?? []).reduce((s, x) => s + Number(x.monto), 0) > 0 ? `${Math.round((Number(p.monto) / (v.por_pago.reduce((s, x) => s + Number(x.monto), 0))) * 100)}% de lo cobrado` : undefined} />))}
            {!ven.isLoading && !(v?.por_pago?.length) && <div className="hint">Sin cobros en el periodo.</div>}
          </Rejilla>

          <Seccion titulo="Ventas por sucursal" />
          <Rejilla>{(v?.por_sede ?? []).map(s => (
            <Cuadro key={s.sede_id} titulo={s.sede} cifra={moneda(s.monto)} icono={Store}
              sub={s.meta ? `meta ${moneda(s.meta)} · ${Math.round((Number(s.monto) / Number(s.meta)) * 100)}%` : `${numero(s.piezas)} piezas · ${numero(s.tickets)} tickets`}>
              <Renglon a="Productos" b={moneda(s.productos_monto)} /><Renglon a="Servicios" b={moneda(s.servicios_monto)} /><Renglon a="Piezas / servicios" b={numero(s.piezas)} /><Renglon a="Tickets" b={numero(s.tickets)} />
            </Cuadro>))}</Rejilla>

          <Seccion titulo="Ventas por línea de producto o servicio" />
          <Rejilla>{(v?.por_linea ?? []).map(l => (
            <Cuadro key={`${l.tipo}-${l.linea}`} titulo={l.linea} cifra={moneda(l.monto)} sub={`${numero(l.piezas)} ${l.tipo === 'producto' ? 'piezas' : 'servicios'}`} color={l.tipo === 'producto' ? 'var(--gold)' : '#4A90D9'} icono={Layers} />))}</Rejilla>
        </>
      )}
    </div>
  )
}
