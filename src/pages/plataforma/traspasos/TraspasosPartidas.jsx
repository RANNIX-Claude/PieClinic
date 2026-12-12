// TRASPASOS › Productos traspasados: el registro de qué se movió, cuándo, quién lo pidió y de dónde a dónde (una fila por producto).
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import PageHeader from '../../../components/ui/PageHeader'
import DataTable from '../../../components/ui/DataTable'
import StatusBadge from '../../../components/ui/StatusBadge'
import { fecha } from '../../../lib/formato'
import { partidasRegistro } from '../../../lib/plataforma/traspasosRegistro'
import { msgError, qty } from '../inventario/comun'
import { useDatosTraspasos } from './comunTraspasos'

export default function TraspasosPartidas() {
  const nav = useNavigate()
  const d = useDatosTraspasos()
  const [mes, setMes] = useState('')
  const filas = useMemo(() => partidasRegistro(d.traspasos, d.lineas, d.productos, d.personas).filter(f => !mes || (f.fecha ?? '').startsWith(mes)), [d.traspasos, d.lineas, d.productos, d.personas, mes])
  const piezas = filas.reduce((s, f) => s + f.enviada, 0)
  const cols = [
    { key: 'folio', label: 'Folio', render: f => <b>{f.folio}</b> },
    { key: 'fecha', label: 'Fecha', render: f => (f.fecha ? fecha(f.fecha) : '—') },
    { key: 'solicito', label: 'Lo pidió', filtro: true },
    { key: 'origen', label: 'De', filtro: true },
    { key: 'destino', label: 'A', filtro: true },
    { key: 'sku', label: 'Código' },
    { key: 'producto', label: 'Producto' },
    { key: 'enviada', label: 'Enviadas', align: 'right', render: f => qty(f.enviada) },
    { key: 'recibida', label: 'Recibidas', align: 'right', render: f => (f.recibida == null ? '—' : qty(f.recibida)) },
    { key: 'faltante', label: 'Faltaron', align: 'right', render: f => (f.faltante ? <b style={{ color: 'var(--red)' }}>{qty(f.faltante)}</b> : '—') },
    { key: 'etapa', label: 'Etapa', filtro: true, render: f => <>
      <StatusBadge estado={f.estado} label={f.etapa} />
      {f.pendiente > 0 && <span className="bd r" style={{ marginLeft: 4 }}>en conflicto</span>}</> },
  ]
  return (
    <div className="pagina">
      <PageHeader titulo="Productos traspasados" subtitulo={`Qué se movió entre sucursales, en qué fecha, quién lo pidió y de dónde a dónde · ${filas.length} partida(s), ${qty(piezas)} pieza(s)`} />
      <DataTable columnas={cols} filas={filas} cargando={d.cargando} error={msgError(d.error)} exportarNombre="productos_traspasados" placeholderBusqueda="Buscar folio, producto o código…"
        onFila={f => nav(`/traspasos?abrir=${f.traspaso_id}`)} acciones={<input type="month" value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes" />}
        vacio={{ title: 'Sin traspasos', description: 'Aquí aparece cada producto que se mueva de una sucursal a otra.' }} />
    </div>
  )
}
