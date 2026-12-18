// Ventana «Dar de alta producto» desde Caja: el producto que se va a cobrar no está en el catálogo. Si venía con código de barras (escaneado) se conserva;
// si no, el sistema asigna un código interno. Al guardar, el producto queda activo con su precio y se agrega solo al ticket. (RPC producto_alta_interno, migración 366)
import { useState } from 'react'
import toast from 'react-hot-toast'
import { rpc } from '../../../lib/api'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import { CAT_TALLA, CAT_COLOR } from '../../../lib/catalogosClinica'

const VACIO = { nombre: '', categoria: '', marca: '', modelo: '', color: '', talla: '', costo: '', precio: '', iva: '16', piezas: '1' }
const parecidoACodigo = t => /^[A-Za-z0-9-]{6,}$/.test(String(t ?? '').trim()) && /\d/.test(t)

/** inicial = lo que se tecleó o escaneó en la búsqueda. lineas = categorías existentes. onCreado(producto) recibe { id, sku, codigo_barras, nombre, iva_tipo, precio }. */
export default function AltaProductoCaja({ inicial = '', sedeId, sedeNombre, lineas = [], onCerrar, onCreado }) {
  const codigoInicial = parecidoACodigo(inicial) ? String(inicial).trim() : ''
  const [f, setF] = useState({ ...VACIO, nombre: codigoInicial ? '' : String(inicial ?? '').trim() })
  const [codigo, setCodigo] = useState(codigoInicial)
  const [ocupado, setOcupado] = useState(false)
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const guardar = async e => {
    e.preventDefault()
    setOcupado(true)
    try {
      // alta + existencia inicial en la sucursal que opera (migración 491)
      const { data, error } = await rpc('producto_alta_en_caja', {
        p_sede: sedeId, p_cantidad: Number(f.piezas), p_nombre: f.nombre, p_categoria: f.categoria, p_precio: Number(f.precio), p_marca: f.marca || null, p_modelo: f.modelo || null, p_color: f.color || null,
        p_talla: f.talla || null, p_costo: f.costo === '' ? 0 : Number(f.costo), p_iva_tipo: f.iva, p_codigo: codigo.trim() || null,
      })
      if (error) throw new Error(error.message || String(error))
      toast.success(codigo.trim() ? 'Producto dado de alta' : `Producto dado de alta · código interno ${data.codigo_barras}`)
      onCreado(data)
    } catch (err) { toast.error(err.message) } finally { setOcupado(false) }
  }
  return (
    <Modal open onClose={onCerrar} title="Dar de alta producto" cerrarAlClicFuera={false}>
      <form onSubmit={guardar} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <div style={{ gridColumn: '1 / -1', fontSize: 13, color: 'var(--muted)' }}>El producto queda en el catálogo, entra al inventario de esta sucursal y se agrega a este ticket. {codigo ? 'Conserva el código que escaneaste.' : 'Si no trae código de barras, el sistema le asigna uno interno para etiquetarlo después.'}</div>
        <div style={{ gridColumn: '1 / -1' }}><FormField label="Nombre del producto" required autoFocus value={f.nombre} onChange={set('nombre')} /></div>
        <FormField label="Precio de venta" required type="number" min="0.01" step="0.01" value={f.precio} onChange={set('precio')} />
        <div className="field"><label className="req">Línea</label><input required list="alta-lineas" value={f.categoria} onChange={set('categoria')} placeholder="Elige o escribe" /><datalist id="alta-lineas">{lineas.map(l => <option key={l} value={l} />)}</datalist></div>
        <FormField label={`Piezas en ${sedeNombre ?? 'esta sucursal'}`} required type="number" min="1" step="1" value={f.piezas} onChange={set('piezas')} hint="Entran al inventario de esta sucursal" />
        <FormField label="Código de barras (si trae)" value={codigo} onChange={e => setCodigo(e.target.value)} />
        <FormField label="IVA" as="select" value={f.iva} onChange={set('iva')} options={[{ value: '16', label: '16 %' }, { value: 'exento', label: 'Exento' }, { value: 'tasa0', label: 'Tasa 0' }]} />
        <FormField label="Marca / proveedor" value={f.marca} onChange={set('marca')} />
        <FormField label="Modelo" value={f.modelo} onChange={set('modelo')} />
        <ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color} onChange={set('color')} />
        <ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla} onChange={set('talla')} />
        <FormField label="Costo (opcional)" type="number" min="0" step="0.01" value={f.costo} onChange={set('costo')} />
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn o" onClick={onCerrar}>Cancelar</button>
          <button type="submit" className="btn" disabled={ocupado}>Dar de alta y agregar al ticket</button>
        </div>
      </form>
    </Modal>
  )
}
