// Sección «Ticket: QR y espacio de corte» de Parámetros de los dueños (migración 334). Las promociones viven en su propia pantalla (comercial/Promociones.jsx).
//  · Por sucursal: URL a donde lleva el QR del ticket, leyenda bajo el QR y líneas en blanco para liberar el corte.
import { useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { QrCode } from 'lucide-react'
import { leer, actualizar } from '../../../lib/api'
import { esSuperadmin } from '../../../lib/permisos'
import FormField from '../../../components/ui/FormField'
import { ESPACIO_CORTE_DEFECTO, urlValida } from '../../../lib/comercial/promocionesTicket'
import { useDatos, errMsg, EstadoConsulta } from './comun'

function SucursalQr({ sede, onGuardado }) {
  const [url, setUrl] = useState(sede.ticket_qr_url ?? '')
  const [leyenda, setLeyenda] = useState(sede.ticket_qr_leyenda ?? '')
  const [espacio, setEspacio] = useState(String(sede.ticket_espacio_corte ?? ESPACIO_CORTE_DEFECTO))
  const [ancho, setAncho] = useState(String(sede.ticket_ancho_mm ?? 80))
  const [ocupado, setOcupado] = useState(false)
  const malUrl = !urlValida(url)
  const malEspacio = !(Number.isInteger(Number(espacio)) && Number(espacio) >= 0 && Number(espacio) <= 30)
  async function guardar() {
    setOcupado(true)
    const r = await actualizar('sedes', sede.id, { ticket_qr_url: url.trim() || null, ticket_qr_leyenda: leyenda.trim() || null, ticket_espacio_corte: Number(espacio), ticket_ancho_mm: Number(ancho) })
    setOcupado(false)
    if (r.error) return toast.error(errMsg(r.error))
    toast.success(`QR de ${sede.nombre} guardado`); onGuardado()
  }
  return (
    <div style={{ borderTop: '1px solid var(--borde, #ddd)', paddingTop: 10, marginTop: 10 }}>
      <b>{sede.nombre}</b>
      <FormField label="URL a la que lleva el QR" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://miclinica.mx/promociones?folio={folio}" />
      {malUrl && <div className="hint" style={{ color: 'crimson' }}>Debe empezar con http:// o https://</div>}
      <div className="hint" style={{ marginBottom: 8 }}>Puede usar {'{folio}'} y {'{token}'} del ticket. Vacía = el QR trae el código para facturar.</div>
      <FormField label="Leyenda bajo el QR" value={leyenda} onChange={e => setLeyenda(e.target.value)} placeholder="Escanea y conoce nuestras promociones" />
      <FormField label="Líneas en blanco al final (0–30)" type="number" min="0" max="30" value={espacio} onChange={e => setEspacio(e.target.value)} />
      <div className="hint" style={{ marginBottom: 8 }}>Dejan avanzar el papel después del QR para que la cuchilla no lo corte.</div>
      <FormField label="Ancho del papel de la impresora de tickets" as="select" value={ancho} onChange={e => setAncho(e.target.value)} options={[{ value: '80', label: '80 mm (estándar)' }, { value: '58', label: '58 mm (térmica POS-58)' }]} />
      <div className="hint" style={{ marginBottom: 8 }}>Con 58 mm el ticket se arma más angosto para que no se corten las últimas letras.</div>
      <button className="btn" disabled={ocupado || malUrl || malEspacio} onClick={guardar}>Guardar QR de la sucursal</button>
    </div>
  )
}

export default function TicketQrPromociones() {
  const qc = useQueryClient()
  const qs = useDatos(['ticket-sedes-qr'], () => leer('sedes', { sedeCol: false, orden: { columna: 'nombre' } }))
  return (
    <div className="card" style={{ maxWidth: 560, marginTop: 16 }}>
      <h3 style={{ marginTop: 0 }}><QrCode size={16} style={{ verticalAlign: -3 }} /> Ticket: QR y espacio de corte</h3>
      {esSuperadmin() && <div className="hint" style={{ marginBottom: 6 }}>Las promociones se crean y consultan en <Link to="/promociones">la sección Promociones</Link>.</div>}
      <EstadoConsulta q={qs} />
      {(qs.data?.data ?? []).map(s => <SucursalQr key={s.id + (s.updated_at ?? '')} sede={s} onGuardado={() => qc.invalidateQueries({ queryKey: ['ticket-sedes-qr'] })} />)}
    </div>
  )
}
