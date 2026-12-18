// Pestaña «Por cobrar»: tickets con anticipo y saldo pendiente (zapatos, plantillas…): cliente, lo abonado, lo que falta y la fecha del siguiente pago.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { useApp } from '../../../context/AppContext'
import { rpc } from '../../../lib/api'
import { fecha, moneda } from '../../../lib/formato'
import { suma } from '../../../lib/comercial/dinero'
import DataTable from '../../../components/ui/DataTable'
import KPICard from '../../../components/ui/KPICard'
import { useLeer, AvisoError, textoError } from './comun'
import ModalAnticipo from './ModalAnticipo'
import { reimprimirComprobanteCuenta } from './anticipoComprobante'

export default function CajaPorCobrar({ turno, onCobrar, onCambio }) {
  const { organizacion, perfil } = useApp()
  const qc = useQueryClient()
  const q = useLeer('por-cobrar', 'prp_por_cobrar', { orden: { columna: 'fecha_saldo', asc: true }, limite: 500 })
  const [abonar, setAbonar] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [soloVencidas, setSoloVencidas] = useState(false)
  const filas = soloVencidas ? q.filas.filter(f => f.vencida) : q.filas
  const nombreCajero = `${perfil?.nombre ?? ''} ${perfil?.apellidos ?? ''}`.trim()

  const confirmarAbono = async d => {
    setOcupado(true)
    const r = await rpc('anticipo_dejar_en_ticket', { p_venta: abonar.venta_id, p_monto: d.monto, p_metodo: d.metodo, p_fecha_saldo: d.fecha_saldo, p_referencia: d.referencia, p_efectivo_recibido: d.efectivo_recibido })
    setOcupado(false)
    if (r.error) return toast.error(textoError(r.error))
    toast.success(`Abono ${r.data.folio} cobrado · pendiente ${moneda(r.data.pendiente)}`)
    reimprimirComprobanteCuenta({ org: organizacion, fila: { ...abonar, abonado: r.data.abonado, saldo: r.data.pendiente, fecha_saldo: r.data.fecha_saldo }, cajero: nombreCajero })
    setAbonar(null); qc.invalidateQueries({ queryKey: ['comercial'] }); onCambio?.()
  }
  const columnas = [
    { key: 'folio', label: 'Ticket' },
    { key: 'paciente_nombre', label: 'Cliente', render: f => <span>{f.paciente_nombre}{f.paciente_telefono ? <div className="text-muted" style={{ fontSize: 12 }}>{f.paciente_telefono}</div> : null}</span> },
    { key: 'conceptos', label: 'Qué es', render: f => <span style={{ fontSize: 12.5 }}>{f.conceptos}</span> },
    { key: 'total', label: 'Total', align: 'right', render: f => moneda(f.total), valor: f => Number(f.total) },
    { key: 'abonado', label: 'Abonado', align: 'right', render: f => moneda(f.abonado), valor: f => Number(f.abonado) },
    { key: 'saldo', label: 'Pendiente', align: 'right', render: f => <b>{moneda(f.saldo)}</b>, valor: f => Number(f.saldo) },
    { key: 'fecha_saldo', label: 'Siguiente pago', render: f => <span>{fecha(f.fecha_saldo)} {f.vencida ? <span className="bd r">Vencida</span> : Number(f.dias_para_pagar) <= 3 ? <span className="bd a">Próxima</span> : null}</span>, valor: f => f.fecha_saldo },
    { key: 'sede_nombre', label: 'Sucursal', filtro: true },
    { key: 'acc', label: 'Acciones', sortable: false, exportar: false, render: f => (
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        <button className="btn" disabled={!turno} title={turno ? '' : 'Abre tu turno de caja'} onClick={() => onCobrar(f.venta_id)}>Entregar y cobrar saldo</button>
        <button className="btn o" disabled={!turno} onClick={() => setAbonar(f)}>Abonar</button>
        <button className="btn o" onClick={() => reimprimirComprobanteCuenta({ org: organizacion, fila: f, cajero: nombreCajero })}>Comprobante</button>
      </div>) },
  ]
  return (
    <div>
      <div className="grid-kpis" style={{ marginBottom: 10 }}>
        <KPICard title="Cuentas por cobrar" value={q.filas.length} loading={q.cargando} />
        <KPICard title="Saldo pendiente" value={moneda(suma(q.filas.map(f => f.saldo)))} color="var(--gold)" loading={q.cargando} />
        <KPICard title="Vencidas" value={q.filas.filter(f => f.vencida).length} color="var(--red)" loading={q.cargando} />
      </div>
      <div className="toolbar" style={{ marginBottom: 8 }}><label style={{ fontSize: 13 }}><input type="checkbox" checked={soloVencidas} onChange={e => setSoloVencidas(e.target.checked)} /> Solo vencidas</label></div>
      <AvisoError error={q.error} titulo="No se pudieron cargar las cuentas por cobrar" />
      <div className="card" style={{ padding: 0 }}>
        <DataTable columnas={columnas} filas={filas} cargando={q.cargando} exportarNombre="por-cobrar" vacio={{ title: 'Nada por cobrar', description: 'Los tickets con anticipo y saldo pendiente aparecen aquí. Se crean con «Dejar anticipo» en Cobro.' }} />
      </div>
      {abonar && <ModalAnticipo titulo={`Abonar · ${abonar.folio}`} cliente={abonar.paciente_nombre} total={abonar.total} abonado={abonar.abonado} fechaSaldo={abonar.fecha_saldo} ocupado={ocupado} onConfirmar={confirmarAbono} onClose={() => setAbonar(null)} />}
    </div>
  )
}
