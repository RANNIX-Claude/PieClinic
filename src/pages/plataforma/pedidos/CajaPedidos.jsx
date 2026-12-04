// Pestaña «Pedidos» de Caja: pedidos APROBADOS por el propietario que esperan abonos, abonos de pedidos en curso y pedidos recibidos listos para entregar con cobro del saldo.
// Primero se hace el pedido y el propietario fija el monto; en Caja se elige ese pedido y se registra el abono (puede haber varios). Mismo cobro que la pantalla Pedidos
// (ModalCobroPedido): exige el turno abierto de esta caja. No toca el cobro normal de tickets ni el modo sin internet.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import DataTable from '../../../components/ui/DataTable'
import { moneda, fecha } from '../../../lib/formato'
import { useEnLinea } from '../../comercial/componentes/comun'
import { useLectura, EstadoPedido, Semaforo } from './comun'
import ModalCobroPedido from './ModalCobroPedido'

export default function CajaPedidos({ turno }) {
  const enLinea = useEnLinea()
  const q = useLectura('caja-pedidos', 'prp_pedidos_especiales', { orden: [{ columna: 'created_at', asc: true }], limite: 500 })
  const [cobro, setCobro] = useState(null)
  const porAbonar = useMemo(() => q.filas.filter(p => p.estado === 'aprobado'), [q.filas])
  const conSaldo = useMemo(() => q.filas.filter(p => ['autorizado', 'enviado_proveedor', 'aceptado', 'en_transito'].includes(p.estado) && Number(p.saldo) > 0), [q.filas])
  const entregables = useMemo(() => q.filas.filter(p => p.estado === 'recibido'), [q.filas])
  const bloqueado = !turno || !enLinea
  const abonar = p => <button className="btn sm" disabled={bloqueado} onClick={() => setCobro({ modo: 'abono', pedido: p })}>Cobrar abono</button>
  const colsBase = [
    { key: 'folio', label: 'Pedido', render: p => <Link to={`/pedidos/${p.id}`}><b>{p.folio}</b></Link> }, { key: 'paciente_nombre', label: 'Cliente' },
    { key: 'producto', label: 'Producto', render: p => <span style={{ fontSize: 12.5 }}>{p.producto}</span> },
    { key: 'total', label: 'Total', align: 'right', render: p => moneda(p.total) }, { key: 'anticipo_monto', label: 'Abonado', align: 'right', render: p => moneda(p.anticipo_monto) },
  ]
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {!turno && <div className="card text-muted" style={{ fontSize: 13 }}>Abre el turno de caja para cobrar abonos y entregar pedidos.</div>}
      {!enLinea && <div className="card text-red" role="alert" style={{ fontSize: 13 }}>Sin internet no se cobran abonos ni entregas de pedidos: espera a tener conexión (el cobro normal de tickets sigue funcionando sin internet).</div>}
      <div className="card">
        <h3 style={{ marginBottom: 2 }}>Pedidos aprobados por abonar</h3>
        <div className="text-muted" style={{ fontSize: 12, marginBottom: 6 }}>El propietario ya fijó el monto. Elige el pedido y registra el abono del cliente: el pedido se pide al proveedor cuando cubre el anticipo mínimo.</div>
        <DataTable sinPaginacion buscador={false} cargando={q.cargando} filas={porAbonar}
          columnas={[...colsBase,
            { key: 'anticipo_minimo', label: 'Anticipo mínimo', align: 'right', render: p => <b>{moneda(p.anticipo_minimo)}</b> }, { key: 'saldo', label: 'Pendiente', align: 'right', render: p => moneda(p.saldo) },
            { key: 'acc', label: '', sortable: false, exportar: false, render: abonar }]}
          vacio={{ title: 'Sin pedidos por abonar', description: 'Los pedidos aparecen aquí cuando el propietario los aprueba y fija el monto.' }} />
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 6 }}>Pedidos en proceso con saldo</h3>
        <DataTable sinPaginacion buscador={false} cargando={q.cargando} filas={conSaldo}
          columnas={[...colsBase, { key: 'estado', label: 'Etapa', render: p => <EstadoPedido estado={p.estado} /> }, { key: 'saldo', label: 'Pendiente', align: 'right', render: p => <b>{moneda(p.saldo)}</b> },
            { key: 'acc', label: '', sortable: false, exportar: false, render: abonar }]}
          vacio={{ title: 'Nada con saldo en proceso', description: 'Aquí puedes registrar abonos adicionales mientras el pedido llega.' }} />
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 6 }}>Listos para entregar</h3>
        <DataTable sinPaginacion buscador={false} cargando={q.cargando} filas={entregables}
          columnas={[
            { key: 'folio', label: 'Pedido', render: p => <Link to={`/pedidos/${p.id}`}><b>{p.folio}</b></Link> }, { key: 'paciente_nombre', label: 'Cliente' }, { key: 'estado', label: 'Etapa', render: p => <EstadoPedido estado={p.estado} /> },
            { key: 'saldo', label: 'Saldo', align: 'right', render: p => <b>{moneda(p.saldo)}</b> }, { key: 'plazo_saldo', label: 'Plazo del saldo', render: p => <>{fecha(p.plazo_saldo)} <Semaforo valor={p.semaforo} dias={p.dias_retraso} /></> },
            { key: 'acc', label: '', sortable: false, exportar: false, render: p => <button className="btn sm" disabled={bloqueado} onClick={() => setCobro({ modo: 'entrega', pedido: p })}>Entregar y cobrar saldo</button> },
          ]} vacio={{ title: 'Nada por entregar', description: 'Aquí aparecen los pedidos que ya recibió la sucursal.' }} />
      </div>
      {cobro && <ModalCobroPedido modo={cobro.modo} pedido={cobro.pedido} onClose={() => setCobro(null)} />}
    </div>
  )
}
