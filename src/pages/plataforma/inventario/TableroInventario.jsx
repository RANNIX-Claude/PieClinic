// Tablero de inventario: cuántos productos hay, cuántas piezas en total y por sucursal, traspasos en camino, compras pendientes y movimientos del día.
// Todo sale de las mismas vistas prp_* que ya usa Inventario (la existencia vive en inventario_sede; los movimientos, en el kardex).
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Package, Boxes, ArrowRightLeft, ShoppingCart, History, AlertTriangle, MapPin, Wallet } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { moneda, fecha, fechaHora, hoyISO } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import { useLectura, useProductos, msgError, TIPO_MOV, num, qty } from './comun'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const COLS_TR = [
  columna('folio', 'Folio', t => t.folio), columna('ruta', 'De → a', t => `${t.sede_origen ?? ''} → ${t.sede_destino ?? ''}`),
  columna('estado', 'Estado', t => t.estado), columna('unidades', 'Unid.', t => num(t.unidades), { align: 'right' }),
  columna('fecha', 'Fecha', t => t.enviado_en ?? t.created_at, { texto: v => fecha(v) }),
]
const COLS_OC = [
  columna('folio', 'Folio', o => o.folio), columna('proveedor', 'Proveedor', o => o.proveedor_nombre), columna('sede', 'Sucursal', o => o.sede_nombre),
  columna('estado', 'Estado', o => o.estado), columna('fecha', 'Fecha', o => o.fecha, { texto: v => fecha(v) }),
]

export default function TableroInventario() {
  const nav = useNavigate()
  const { sedes } = useApp()
  const verCostos = usePermiso('inventario.ver_costos')
  const { productos, mapa, cargando: cp, error: ep } = useProductos()
  const inv = useLectura('tab-inv', 'prp_inventario', { sedeId: null, limite: 20000 })
  const tr = useLectura('tab-tr', 'prp_traspasos', { sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 2000 })
  const oc = useLectura('tab-oc', 'prp_ordenes_compra', { sedeId: null, orden: { columna: 'fecha', asc: false }, limite: 2000 })
  const hoyK = useLectura('tab-kx-hoy', 'prp_kardex', { sedeId: null, filtros: { fecha: { gte: hoyISO() } }, columnas: 'id,tipo,cantidad,sede_id', limite: 20000 })
  const ult = useLectura('tab-kx-ult', 'prp_kardex', { sedeId: null, orden: { columna: 'fecha', asc: false }, limite: 10 })

  const d = useMemo(() => {
    const activos = productos.filter(p => p.estado !== 'pausado')
    const porSede = sedes.map(s => {
      const f = inv.filas.filter(i => i.sede_id === s.id)
      return {
        sede: s, filas: f.length,
        piezas: f.reduce((a, i) => a + Math.max(num(i.existencia), 0), 0),
        conExist: f.filter(i => num(i.existencia) > 0).length,
        bajo: f.filter(i => i.estado === 'bajo_minimo').length,
        negativos: f.filter(i => i.existencia_negativa).length,
        valor: f.reduce((a, i) => a + num(i.valor), 0),
      }
    })
    const piezas = porSede.reduce((a, s) => a + s.piezas, 0)
    const conExist = new Set(inv.filas.filter(i => num(i.existencia) > 0).map(i => i.producto_id)).size
    const enCamino = tr.filas.filter(t => ['enviada', 'recibida_parcial'].includes(t.estado))
    const porRecibir = oc.filas.filter(o => ['enviada', 'recibida_parcial'].includes(o.estado))
    const borradores = oc.filas.filter(o => o.estado === 'borrador').length
    const porTipo = {}
    hoyK.filas.forEach(m => { porTipo[m.tipo] = (porTipo[m.tipo] ?? 0) + 1 })
    return { activos: activos.length, porSede, piezas, conExist, enCamino, porRecibir, borradores, movsHoy: hoyK.filas.length, porTipo,
      bajo: porSede.reduce((a, s) => a + s.bajo, 0), negativos: porSede.reduce((a, s) => a + s.negativos, 0), valor: porSede.reduce((a, s) => a + s.valor, 0) }
  }, [productos, sedes, inv.filas, tr.filas, oc.filas, hoyK.filas])

  const colsMov = useMemo(() => [
    columna('fecha', 'Fecha', m => m.fecha, { texto: v => fechaHora(v) }), columna('tipo', 'Tipo', m => TIPO_MOV[m.tipo] ?? m.tipo),
    columna('producto', 'Producto', m => mapa[m.producto_id]?.nombre), columna('sede', 'Sucursal', m => m.sede_nombre),
    columna('cantidad', 'Cant.', m => num(m.cantidad), { align: 'right' }),
  ], [mapa])
  const tTr = useTablaOrdenable(tr.filas, COLS_TR)
  const tOc = useTablaOrdenable(oc.filas, COLS_OC)
  const tMov = useTablaOrdenable(ult.filas, colsMov)

  const cargando = cp || inv.cargando
  const error = ep || inv.error
  return (
    <div className="pagina">
      <PageHeader titulo="Tablero de inventario" subtitulo="Cuánto hay, dónde está y qué se está moviendo · catálogo único, existencia por sucursal" />
      {error && <div className="card" style={{ color: 'var(--red)', marginBottom: 10 }}>{msgError(error)}</div>}

      <div className="grid-kpis" style={{ marginBottom: 14 }}>
        <KPICard title="Productos en catálogo" value={d.activos} subtitle={`${d.conExist} con existencia en alguna sucursal`} icon={Package} loading={cargando} onClick={() => nav('/productos/catalogo')} />
        <KPICard title="Piezas en existencia (total)" value={qty(d.piezas)} subtitle={`${sedes.length} sucursales`} icon={Boxes} color="var(--green)" loading={cargando} onClick={() => nav('/inventario')} />
        <KPICard title="Traspasos en camino" value={d.enCamino.length} subtitle={`${d.enCamino.reduce((a, t) => a + num(t.unidades), 0)} unidades por recibir`} icon={ArrowRightLeft} color="var(--gold)" loading={tr.cargando} onClick={() => nav('/traspasos')} />
        <KPICard title="Compras por recibir" value={d.porRecibir.length} subtitle={`${d.borradores} borradores`} icon={ShoppingCart} color="var(--gold)" loading={oc.cargando} onClick={() => nav('/compras')} />
        <KPICard title="Movimientos de hoy" value={d.movsHoy} subtitle={Object.entries(d.porTipo).map(([t, n]) => `${n} ${(TIPO_MOV[t] ?? t).toLowerCase()}`).join(' · ') || 'Sin movimientos todavía'} icon={History} loading={hoyK.cargando} onClick={() => nav('/inventario/movimientos')} />
        <KPICard title="Bajo mínimo / negativas" value={`${d.bajo} / ${d.negativos}`} subtitle="producto-sede" icon={AlertTriangle} color="var(--red)" loading={cargando} onClick={() => nav('/inventario?tab=existencias')} />
        {verCostos && <KPICard title="Valor del inventario (al costo)" value={moneda(d.valor)} icon={Wallet} color="var(--green)" loading={cargando} />}
      </div>

      <h3 style={{ margin: '4px 0 8px' }}>Existencia por sucursal</h3>
      <div className="grid-kpis" style={{ marginBottom: 14 }}>
        {d.porSede.map(s => (
          <KPICard key={s.sede.id} title={s.sede.nombre} value={`${qty(s.piezas)} pzas`} icon={MapPin} color="var(--accent2)" loading={cargando}
            subtitle={`${s.conExist} productos con existencia de ${s.filas}${s.bajo ? ` · ${s.bajo} bajo mínimo` : ''}${s.negativos ? ` · ${s.negativos} negativas` : ''}${verCostos ? ` · ${moneda(s.valor)}` : ''}`}
            onClick={() => nav('/inventario')} />
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 14 }}>
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}><h3 style={{ margin: 0 }}>Traspasos recientes</h3><LimpiarTabla tabla={tTr.tabla} /></div>
          <div className="tabla-wrap"><table>
            <thead><tr>{COLS_TR.map(c => <ThCol key={c.key} t={tTr} k={c.key} />)}</tr></thead>
            <tbody>{tTr.visibles.slice(0, 8).map(t => <tr key={t.id}><td>{t.folio ?? '—'}</td><td>{t.sede_origen} → {t.sede_destino}</td><td>{t.estado}</td><td style={{ textAlign: 'right' }}>{qty(t.unidades)}</td><td>{fecha(t.enviado_en ?? t.created_at)}</td></tr>)}
              {!tr.cargando && !tTr.visibles.length && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>{tr.filas.length ? 'Ningún traspaso con esos filtros de columna.' : 'Aún no hay traspasos.'}</td></tr>}</tbody></table></div>
          <button className="btn o sm" style={{ marginTop: 8 }} onClick={() => nav('/traspasos')}>Ver todos los traspasos</button>
        </div>
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}><h3 style={{ margin: 0 }}>Compras recientes</h3><LimpiarTabla tabla={tOc.tabla} /></div>
          <div className="tabla-wrap"><table>
            <thead><tr>{COLS_OC.map(c => <ThCol key={c.key} t={tOc} k={c.key} />)}</tr></thead>
            <tbody>{tOc.visibles.slice(0, 8).map(o => <tr key={o.id}><td>{o.folio ?? '—'}</td><td>{o.proveedor_nombre}</td><td>{o.sede_nombre}</td><td>{o.estado}</td><td>{fecha(o.fecha)}</td></tr>)}
              {!oc.cargando && !tOc.visibles.length && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>{oc.filas.length ? 'Ninguna compra con esos filtros de columna.' : 'Aún no hay compras.'}</td></tr>}</tbody></table></div>
          <button className="btn o sm" style={{ marginTop: 8 }} onClick={() => nav('/compras')}>Ver todas las compras</button>
        </div>
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}><h3 style={{ margin: 0 }}>Últimos movimientos</h3><LimpiarTabla tabla={tMov.tabla} /></div>
          <div className="tabla-wrap"><table>
            <thead><tr>{colsMov.map(c => <ThCol key={c.key} t={tMov} k={c.key} />)}</tr></thead>
            <tbody>{tMov.visibles.map(m => <tr key={m.id}><td>{fechaHora(m.fecha)}</td><td>{TIPO_MOV[m.tipo] ?? m.tipo}</td><td>{mapa[m.producto_id]?.nombre ?? '—'}</td><td>{m.sede_nombre}</td>
              <td style={{ textAlign: 'right', color: num(m.cantidad) < 0 ? 'var(--red)' : 'var(--green)' }}><b>{num(m.cantidad) > 0 ? '+' : ''}{qty(m.cantidad)}</b></td></tr>)}
              {!ult.cargando && !tMov.visibles.length && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>{ult.filas.length ? 'Ningún movimiento con esos filtros de columna.' : 'El kardex registra cada entrada y salida; todavía no hay movimientos.'}</td></tr>}</tbody></table></div>
          <button className="btn o sm" style={{ marginTop: 8 }} onClick={() => nav('/inventario/movimientos')}>Ver todos los movimientos</button>
        </div>
      </div>
    </div>
  )
}
