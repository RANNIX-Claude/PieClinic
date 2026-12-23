// «Dar de alta en el catálogo» desde Compra individual: una compra solo se registra sobre un producto que EXISTE en el catálogo de productos.
// Crea el producto y su precio de venta (RPC producto_alta_interno); NO mueve inventario: las piezas entran con la compra. Antes ofrece los parecidos.
import { useMemo, useState } from 'react'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import { CAT_TALLA, CAT_COLOR } from '../../../lib/catalogosClinica'
import { rpc } from '../../../lib/api'
import { parecidosCatalogo } from '../../../lib/plataforma/buscarArticulos'
import { faltaEnAlta, pareceCodigo } from '../../../lib/plataforma/compraIndividual'
import { useAccion } from './comun'

/** inicial = lo que se escribió en el buscador. onListo(producto) recibe el producto recién creado o el parecido que se eligió. */
export default function AltaProductoCompra({ productos, inicial = '', textoGuardar = 'Dar de alta y usar en la compra', onListo, onClose }) {
  const { correr, ocupado } = useAccion()
  const [f, setF] = useState(() => {
    const t = inicial.trim(), cod = pareceCodigo(t)
    return { nombre: cod ? '' : t, codigo: cod ? t : '', categoria: '', precio: '', iva: '16', marca: '', modelo: '', color: '', talla: '' }
  })
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const lineas = useMemo(() => [...new Set(productos.map(p => p.categoria).filter(c => c && c !== 'Por clasificar'))].sort((a, b) => a.localeCompare(b, 'es')), [productos])
  const parecidos = useMemo(() => parecidosCatalogo(productos, { nombre: f.nombre, codigo: f.codigo }), [productos, f.nombre, f.codigo])
  const falta = faltaEnAlta(f)
  const guardar = async () => {
    const r = await correr(() => rpc('producto_alta_interno', {
      p_nombre: f.nombre.trim(), p_categoria: f.categoria.trim(), p_precio: Number(f.precio), p_marca: f.marca || null, p_modelo: f.modelo || null, p_color: f.color || null,
      p_talla: f.talla || null, p_costo: 0, p_iva_tipo: f.iva, p_codigo: f.codigo.trim() || null,
    }), 'Producto dado de alta en el catálogo')
    if (r) onListo({ id: r.id, sku: r.sku, codigo_barras: r.codigo_barras, nombre: r.nombre, precio_lista: r.precio, marca: f.marca, modelo: f.modelo, color: f.color, talla: f.talla, estado: 'activo' })
  }
  return (
    <Modal open onClose={() => { if (!ocupado) onClose() }} title="Dar de alta en el catálogo de productos" cerrarAlClicFuera={false}
      footer={<><button type="button" className="btn o" disabled={ocupado} onClick={onClose}>Cancelar</button>
        <button type="button" className="btn" disabled={ocupado || !!falta} title={falta ?? ''} onClick={guardar} data-testid="alta-compra-guardar">{textoGuardar}</button></>}>
      <FormField label="Nombre del producto" required autoFocus value={f.nombre} onChange={set('nombre')} />
      <FormField label="Código de barras (si trae)" value={f.codigo} onChange={set('codigo')} hint="Sin código se le asigna uno interno" />
      {parecidos.length > 0 && (
        <div className="card" data-testid="alta-compra-parecidos">
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>¿Es alguno de estos? Ya están en el catálogo</div>
          {parecidos.map(p => (
            <div key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
              <span>{[p.nombre, p.talla, p.color].filter(Boolean).join(' · ')} <small style={{ color: 'var(--muted)' }}>{p.sku}</small></span>
              <button type="button" className="btn o sm" onClick={() => onListo(p)}>Es este</button>
            </div>))}
        </div>)}
      <div className="grid2">
        <div className="field"><label className="req" htmlFor="alta-co-linea">Línea</label><input id="alta-co-linea" list="alta-co-lineas" value={f.categoria} onChange={set('categoria')} placeholder="Elige o escribe" /><datalist id="alta-co-lineas">{lineas.map(l => <option key={l} value={l} />)}</datalist></div>
        <FormField label="Precio de venta" required type="number" min="0.01" step="0.01" value={f.precio} onChange={set('precio')} />
        <FormField label="IVA" as="select" value={f.iva} onChange={set('iva')} options={[{ value: '16', label: '16 %' }, { value: 'exento', label: 'Exento' }, { value: 'tasa0', label: 'Tasa 0' }]} />
        <FormField label="Marca / proveedor" value={f.marca} onChange={set('marca')} />
        <FormField label="Modelo" value={f.modelo} onChange={set('modelo')} />
        <ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color} onChange={set('color')} />
        <ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla} onChange={set('talla')} />
      </div>
      {falta && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{falta}</div>}
    </Modal>
  )
}
