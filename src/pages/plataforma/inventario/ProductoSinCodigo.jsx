// Productos · Alta sin código de barras: para mercancía de proveedores artesanales que no trae código. Se da de alta completa (nombre, línea, marca, modelo,
// color, talla, costo, precio, IVA) y el sistema le asigna un código interno EAN-13 (empieza con 2). Queda activo y disponible en traspasos, caja y etiquetas.
// Debajo se arma la tanda de etiquetas (cuántas de cada producto, con extras) y se manda a «Etiquetas de productos» listo para imprimir. Migración 365.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Printer, Plus } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import PageHeader from '../../../components/ui/PageHeader'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import { CAT_TALLA, CAT_COLOR } from '../../../lib/catalogosClinica'
import { useLectura, msgError } from './comun'

const VACIO = { nombre: '', categoria: '', marca: '', modelo: '', color: '', talla: '', costo: '', precio: '', iva: '16', descripcion: '' }

export default function ProductoSinCodigo() {
  const puede = usePermiso('catalogo.editar')
  const nav = useNavigate()
  const q = useLectura('productos-lineas', 'prp_productos', { sedeCol: false, filtros: { estado: ['activo', 'provisional'] }, limite: 6000, columnas: 'id,categoria' })
  const [f, setF] = useState(VACIO)
  const [ocupado, setOcupado] = useState(false)
  const [hechos, setHechos] = useState([])        // [{ id, nombre, codigo_barras, sku, n }]
  const lineas = useMemo(() => [...new Set(q.filas.map(p => p.categoria).filter(c => c && c !== 'Por clasificar'))].sort((a, b) => a.localeCompare(b, 'es')), [q.filas])
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))

  const guardar = async e => {
    e.preventDefault()
    setOcupado(true)
    try {
      const { data, error } = await rpc('producto_alta_interno', {
        p_nombre: f.nombre, p_categoria: f.categoria, p_precio: Number(f.precio), p_marca: f.marca || null, p_modelo: f.modelo || null, p_color: f.color || null,
        p_talla: f.talla || null, p_costo: f.costo === '' ? 0 : Number(f.costo), p_iva_tipo: f.iva, p_descripcion: f.descripcion || null,
      })
      if (error) throw new Error(msgError(error))
      setHechos(h => [...h, { ...data, n: 1 }])
      toast.success(`Alta lista · código ${data.codigo_barras}`)
      setF(x => ({ ...VACIO, categoria: x.categoria, marca: x.marca, iva: x.iva }))   // conserva línea y marca para capturar varios seguidos
    } catch (err) { toast.error(err.message) } finally { setOcupado(false) }
  }
  const total = hechos.reduce((s, h) => s + (Number(h.n) || 0), 0)
  const imprimir = () => {
    const sel = hechos.filter(h => Number(h.n) > 0).map(h => `${h.id}:${Math.floor(Number(h.n))}`).join(',')
    if (!sel) return toast.error('Indica cuántas etiquetas de cada producto')
    nav(`/productos/etiquetas?sel=${encodeURIComponent(sel)}`)
  }

  if (!puede) return <div className="card">Solo Administración da de alta productos.</div>
  return (
    <div className="pagina">
      <PageHeader titulo="Alta de producto sin código de barras" subtitulo="Para mercancía artesanal que no trae código. El sistema le asigna un código interno que se imprime en una etiqueta; después se lee igual que cualquier código en caja, traspasos y conteos." />

      <form className="card" onSubmit={guardar} style={{ marginBottom: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, alignItems: 'end' }}>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Nombre del producto *</label><input required value={f.nombre} onChange={set('nombre')} placeholder="Ej. Calcetín tejido a mano" /></div>
        <div className="field"><label>Línea *</label><input required list="lineas-prod" value={f.categoria} onChange={set('categoria')} placeholder="Elige o escribe" /><datalist id="lineas-prod">{lineas.map(l => <option key={l} value={l} />)}</datalist></div>
        <div className="field"><label>Marca / proveedor</label><input value={f.marca} onChange={set('marca')} /></div>
        <div className="field"><label>Modelo</label><input value={f.modelo} onChange={set('modelo')} /></div>
        <ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color} onChange={set('color')} />
        <ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla} onChange={set('talla')} />
        <div className="field"><label>Costo (opcional)</label><input type="number" min="0" step="0.01" value={f.costo} onChange={set('costo')} /></div>
        <div className="field"><label>Precio de venta *</label><input required type="number" min="0.01" step="0.01" value={f.precio} onChange={set('precio')} /></div>
        <div className="field"><label>IVA</label><select value={f.iva} onChange={set('iva')}><option value="16">16 %</option><option value="exento">Exento</option><option value="tasa0">Tasa 0</option></select></div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Descripción</label><input value={f.descripcion} onChange={set('descripcion')} /></div>
        <div><button className="btn" type="submit" disabled={ocupado}><Plus size={14} /> Dar de alta y asignar código</button></div>
      </form>

      {hechos.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Etiquetas por imprimir</h3>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 8 }}>Pon cuántas etiquetas quieres de cada producto (puedes pedir de más: una por pieza y algunas extra). Se imprimen con su código interno.</div>
          <table className="tabla" style={{ width: '100%' }}>
            <thead><tr><th>Producto</th><th>Código interno</th><th style={{ width: 120 }}>Etiquetas</th></tr></thead>
            <tbody>{hechos.map((h, i) => (
              <tr key={h.id}><td>{h.nombre}</td><td><code>{h.codigo_barras}</code></td>
                <td><input style={{ border: "1px solid #d1d5db", borderRadius: 8, padding: "6px 8px", width: 90 }} type="number" min="0" max="500" value={h.n} onChange={e => setHechos(x => x.map((y, j) => (j === i ? { ...y, n: e.target.value } : y)))}/></td></tr>))}</tbody>
          </table>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10 }}>
            <button className="btn" onClick={imprimir}><Printer size={14} /> Lanzar a impresión ({total} etiquetas)</button>
            <button className="btn o" onClick={() => setHechos([])}>Limpiar lista</button>
          </div>
        </div>
      )}
    </div>
  )
}
