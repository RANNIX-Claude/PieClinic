// Resumen del dueño · un solo vistazo, en tarjetas, de lo que hay y de lo que se vende en todo el negocio.
// INVENTARIO (arriba): piezas por sucursal con avance del conteo inicial y detalle por sucursal; luego totales, por línea y por marca. RPC dueno_inventario_resumen / dueno_inventario_sede (migración 420).
// VENTAS: periodo a elegir (mes o rango), total vendido, piezas, productos vs servicios, meta, por sucursal, por línea y por forma de pago (RPC dueno_ventas_resumen, migración 375).
// Solo administrador y supervisor (los costos solo los ve quien tiene inventario.ver_costos; aquí el valor es a costo y a precio de venta).
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Package, Boxes, Wallet, Tag, Receipt, Store, Target, Banknote, CreditCard, ArrowLeftRight, Layers, ClipboardCheck } from 'lucide-react'
import { leer, rpc } from '../../lib/api'
import { moneda, numero } from '../../lib/formato'
import PageHeader from '../../components/ui/PageHeader'
import KPICard from '../../components/ui/KPICard'
import Modal from '../../components/ui/Modal'

async function leerInventario() {
  const r = await rpc('dueno_inventario_resumen')
  if (r.error) throw new Error(r.error.message)
  return r.data
}
const pct = (a, b) => (Number(b) > 0 ? Math.round((Number(a) / Number(b)) * 1000) / 10 : 0)
const FECHA_HORA = v => (v ? new Date(v).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
const ESTADO_CONTEO = { borrador: 'en captura', capturado: 'capturado', aprobado: 'aprobado', cancelado: 'cancelado' }

/** Detalle de una sucursal: productos con existencia registrada y lo contado en su conteo inicial. */
function DetalleSucursal({ sede, onClose }) {
  const [buscar, setBuscar] = useState('')
  const [q, setQ] = useState('')
  const det = useQuery({
    queryKey: ['dueno', 'inventario-sede', sede?.sede_id, q], enabled: !!sede, retry: false,
    queryFn: async () => { const r = await rpc('dueno_inventario_sede', { p_sede: sede.sede_id, p_buscar: q || null, p_limite: 500 }); if (r.error) throw new Error(r.error.message); return r.data },
  })
  const filas = det.data?.productos ?? []
  return (
    <Modal open={!!sede} onClose={onClose} title={sede ? `Inventario · ${sede.sede}` : ''} size="lg">
      {sede && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 10 }}>
            <Mini t="Piezas registradas" v={numero(sede.piezas)} /><Mini t="Productos con existencia" v={numero(sede.productos)} />
            <Mini t="Vale a venta" v={moneda(sede.valor_venta)} />
            {sede.conteo && <Mini t="Conteo inicial" v={`${numero(sede.conteo.contados)} prod. · ${numero(sede.conteo.piezas)} pzas`} />}
          </div>
          <form onSubmit={e => { e.preventDefault(); setQ(buscar.trim()) }} style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
            <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar por nombre, SKU o código" style={{ flex: 1, minWidth: 0 }} />
            <button className="btn" type="submit">Buscar</button>
          </form>
          {det.isError ? <div className="hint">No se pudo leer el detalle: {det.error.message}</div>
            : det.isLoading ? <div className="hint">Cargando…</div>
            : !filas.length ? <div className="hint">Sin productos{q ? ' con esa búsqueda' : ''}.</div> : (
              <>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>{numero(det.data.total)} productos{det.data.total > filas.length ? ` · se muestran ${numero(filas.length)}; usa la búsqueda` : ''}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: '55vh', overflowY: 'auto' }}>
                  {filas.map(f => (
                    <div key={f.producto_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 8, background: 'var(--bg, #f7f7f9)', fontSize: 13 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.nombre}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{[f.sku, f.linea, f.marca].filter(Boolean).join(' · ')}{f.precio != null ? ` · ${moneda(f.precio)}` : ''}</div>
                      </div>
                      <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{numero(f.existencia)} pzas</div>
                        {f.contado != null && <div style={{ fontSize: 11.5, color: Number(f.contado) === Number(f.existencia) ? 'var(--green)' : 'var(--gold)' }}>contado {numero(f.contado)}</div>}
                      </div>
                    </div>))}
                </div>
              </>)}
        </div>)}
    </Modal>
  )
}
const Mini = ({ t, v }) => <div style={{ background: 'var(--bg, #f7f7f9)', borderRadius: 8, padding: '6px 8px' }}><div style={{ fontSize: 11, color: 'var(--muted)' }}>{t}</div><div style={{ fontWeight: 800, fontSize: 15 }}>{v}</div></div>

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
  const [mes, setMes] = useState(mesActual())
  const [rango, setRango] = useState(null) // { desde, hasta } si se eligen fechas a mano
  const { desde, hasta } = rango ?? rangoDeMes(mes)

  const inv = useQuery({ queryKey: ['dueno', 'inventario'], queryFn: leerInventario, retry: false })
  const ven = useQuery({ queryKey: ['dueno', 'ventas', desde, hasta], queryFn: async () => { const r = await rpc('dueno_ventas_resumen', { p_desde: desde, p_hasta: hasta }); if (r.error) throw new Error(r.error.message); return r.data }, retry: false })

  const ri = inv.data
  const t = ri?.totales ?? {}
  const suc = ri?.por_sede ?? []
  const lineas = ri?.por_linea ?? []
  const marcas = ri?.por_marca ?? []
  const piezasTot = Number(t.piezas ?? 0)
  const [abierta, setAbierta] = useState(null)
  const v = ven.data
  const metaTotal = (v?.por_sede ?? []).reduce((s, x) => s + Number(x.meta ?? 0), 0)

  return (
    <div>
      <PageHeader title="Resumen del dueño" subtitle="Lo que hay y lo que se vende en todo el negocio, de un vistazo. Toca una tarjeta para ver el detalle." />

      <Seccion titulo="Inventario por sucursal" nota="Piezas registradas en cada sucursal y avance del conteo inicial. Toca una sucursal para ver sus productos." />
      {inv.isError ? <div className="hint">No se pudo leer el inventario: {inv.error.message}</div> : (
        <>
          <Rejilla min={200}>
            {inv.isLoading && <div className="hint">Cargando inventario…</div>}
            {suc.map(s => (
              <button key={s.sede_id} type="button" onClick={() => setAbierta(s)} aria-label={`Ver inventario de ${s.sede}`}
                style={{ textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer', background: 'var(--white)', borderRadius: 10, boxShadow: 'var(--card-sh)', border: 'none', borderTop: '3px solid var(--green)', padding: '10px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}><Store size={14} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.sede}</span></div>
                <div style={{ fontSize: 24, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{numero(s.piezas)} <span style={{ fontSize: 13, fontWeight: 600 }}>piezas</span></div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{numero(s.productos)} productos · {moneda(s.valor_venta)} · {pct(s.piezas, piezasTot)}%</div>
                {s.conteo && (
                  <div style={{ marginTop: 6, fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, color: 'var(--accent)' }}>
                    <ClipboardCheck size={13} /> Conteo {ESTADO_CONTEO[s.conteo.estado] ?? s.conteo.estado}: {numero(s.conteo.contados)} prod. · {numero(s.conteo.piezas)} pzas
                  </div>)}
                {s.conteo?.ultima_captura && <div style={{ fontSize: 11, color: 'var(--muted)' }}>última captura {FECHA_HORA(s.conteo.ultima_captura)}</div>}
                <div style={{ marginTop: 4, fontSize: 12, fontWeight: 600, color: 'var(--accent)' }}>Ver detalle →</div>
              </button>))}
          </Rejilla>

          <Seccion titulo="Inventario total" nota="Existencias actuales de todas las sucursales." />
          <Rejilla min={200}>
            <KPICard title="Productos distintos" value={numero(t.productos ?? 0)} subtitle={`${numero(t.con_existencia ?? 0)} con existencia`} icon={Package} loading={inv.isLoading} />
            <KPICard title="Piezas en total" value={numero(piezasTot)} icon={Boxes} loading={inv.isLoading} />
            {ri?.ve_costos && <KPICard title="Vale a costo" value={moneda(t.valor_costo ?? 0)} icon={Wallet} color="var(--gold)" loading={inv.isLoading} />}
            <KPICard title="Vale a precio de venta" value={moneda(t.valor_venta ?? 0)} subtitle={ri?.ve_costos && Number(t.valor_venta) > 0 ? `margen ${pct(Number(t.valor_venta) - Number(t.valor_costo), t.valor_venta)}%` : undefined} icon={Tag} color="var(--green)" loading={inv.isLoading} />
          </Rejilla>

          <Seccion titulo="Por línea de producto" nota="Cuántos productos y piezas hay en cada línea y cuánto suman." />
          <Rejilla>{lineas.map(l => (
            <Cuadro key={l.clave} titulo={l.clave} cifra={`${numero(l.productos)} prod.`} sub={`${numero(l.piezas)} piezas · ${moneda(l.valor_venta)}`} icono={Layers}>
              {ri?.ve_costos && <Renglon a="Valor a costo" b={moneda(l.valor_costo)} />}<Renglon a="Valor a venta" b={moneda(l.valor_venta)} /><Renglon a="% del inventario" b={`${pct(l.valor_venta, t.valor_venta)}%`} />
              {l.bajo_minimo > 0 && <Renglon a="Bajo mínimo o agotados" b={l.bajo_minimo} />}
            </Cuadro>))}</Rejilla>

          <Seccion titulo="Por marca" />
          <Rejilla>{marcas.map(l => (
            <Cuadro key={l.clave} titulo={l.clave} cifra={`${numero(l.productos)} prod.`} sub={`${numero(l.piezas)} piezas · ${moneda(l.valor_venta)}`} color="var(--gold)">
              {ri?.ve_costos && <Renglon a="Valor a costo" b={moneda(l.valor_costo)} />}<Renglon a="Valor a venta" b={moneda(l.valor_venta)} /><Renglon a="% del inventario" b={`${pct(l.valor_venta, t.valor_venta)}%`} />
            </Cuadro>))}</Rejilla>
        </>
      )}
      <DetalleSucursal sede={abierta} onClose={() => setAbierta(null)} />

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
