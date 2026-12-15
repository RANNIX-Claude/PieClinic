// Ventana «Concepto abierto» de Caja (migración 451): algo especial que no está en el catálogo se cobra con una descripción escrita y un monto.
// Producto especial lleva IVA 16 %; servicio especial va exento. No mueve inventario. El renglón usa el servicio especial de la clínica
// (servicios.concepto_abierto), así que el cobro, el IVA, el EDR y los controles de precio cotizado son los de siempre.
import { useState } from 'react'
import toast from 'react-hot-toast'
import { Package, Stethoscope } from 'lucide-react'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import { moneda } from '../../../lib/formato'

/** conceptos = { producto: { id, nombre, iva_tipo }, servicio: {…} }. onAgregar({ clase, servicio_id, iva_tipo, descripcion, cantidad, precio_unitario }) */
export default function ConceptoAbiertoCaja({ conceptos, onCerrar, onAgregar }) {
  const [clase, setClase] = useState('producto')
  const [descripcion, setDescripcion] = useState('')
  const [monto, setMonto] = useState('')
  const [cantidad, setCantidad] = useState('1')
  const c = conceptos?.[clase]
  const total = Number(monto || 0) * Number(cantidad || 0)

  function agregar(e) {
    e.preventDefault()
    if (!c) return toast.error('Esta clínica aún no tiene el concepto abierto: conéctate a internet una vez para crearlo.')
    if (descripcion.trim().length < 3) return toast.error('Describe qué se vende (al menos 3 letras).')
    if (!(Number(monto) > 0)) return toast.error('Captura el monto.')
    if (!(Number(cantidad) > 0)) return toast.error('La cantidad debe ser mayor a cero.')
    onAgregar({ clase, servicio_id: c.id, iva_tipo: c.iva_tipo, descripcion: descripcion.trim(), cantidad: Number(cantidad), precio_unitario: Number(monto) })
  }

  return (
    <Modal open onClose={onCerrar} title="Concepto abierto" cerrarAlClicFuera={false}>
      <form onSubmit={agregar} style={{ display: 'grid', gap: 12 }} data-testid="concepto-abierto">
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>Para algo especial que no está en el catálogo: escribe qué es y cuánto cuesta. Va al ticket como cualquier renglón, sin mover inventario.</div>
        <div style={{ display: 'flex', gap: 8 }}>
          {[['producto', 'Producto especial', Package, 'IVA 16 %'], ['servicio', 'Servicio especial', Stethoscope, 'exento']].map(([v, l, Icono, iva]) => (
            <button key={v} type="button" className={clase === v ? 'btn' : 'btn o'} style={{ flex: 1, display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center' }} onClick={() => setClase(v)} aria-pressed={clase === v}>
              <Icono size={16} /> {l} <span style={{ fontSize: 11, opacity: 0.8 }}>({iva})</span>
            </button>))}
        </div>
        <FormField label="Descripción" required as="textarea" rows={2} autoFocus value={descripcion} onChange={e => setDescripcion(e.target.value)} maxLength={300}
          placeholder={clase === 'producto' ? 'Ej. Plantilla especial bordada, talla 26, color café' : 'Ej. Retiro de uña a domicilio, colonia Centro'} aria-label="Descripción del concepto" />
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 110px)', gap: 10 }}>
          <FormField label="Monto (precio unitario, IVA incluido)" required style={{ minWidth: 0 }} type="number" min="0.01" step="0.01" value={monto} onChange={e => setMonto(e.target.value)} aria-label="Monto del concepto" />
          <FormField label="Cantidad" style={{ minWidth: 0 }} type="number" min="1" step="1" value={cantidad} onChange={e => setCantidad(e.target.value)} aria-label="Cantidad del concepto" />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span>Importe <b style={{ fontSize: 18 }}>{moneda(total)}</b></span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn o" onClick={onCerrar}>Cancelar</button>
            <button type="submit" className="btn">Agregar al ticket</button>
          </span>
        </div>
      </form>
    </Modal>
  )
}
