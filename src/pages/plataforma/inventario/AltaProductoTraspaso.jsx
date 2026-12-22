// «¿No está? Darlo de alta» (Traspasos › Nuevo traspaso): el producto se omitió en el inventario inicial y no aparece en el origen. Solo Administración.
// Antes de crear uno nuevo ofrece los parecidos del catálogo: si ya existe, solo se le da existencia. El motivo queda en el kardex. (RPC traspaso_alta_producto, migración 522)
import { useEffect, useMemo, useState } from 'react'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import { CAT_TALLA, CAT_COLOR } from '../../../lib/catalogosClinica'
import { rpc } from '../../../lib/api'
import { faltaAltaTraspaso, parecidosCatalogo } from '../../../lib/plataforma/buscarArticulos'
import { useAccion } from './comun'

const MOTIVO = 'Producto omitido en el inventario inicial'
const pareceCodigo = t => /^[A-Za-z0-9-]{6,}$/.test(t) && /\d/.test(t)

/** inicial = lo que se escribió en el buscador. onListo(articulo) recibe la misma forma que una fila del buscador. */
export default function AltaProductoTraspaso({ sedeId, sedeNombre, productos = [], inicial = '', onListo, onClose }) {
  const { correr, ocupado } = useAccion()
  const [f, setF] = useState(() => {
    const t = inicial.trim(), cod = pareceCodigo(t)
    return { nombre: cod ? '' : t, codigo: cod ? t : '', categoria: '', precio: '', piezas: '', motivo: MOTIVO, marca: '', modelo: '', color: '', talla: '', costo: '', iva: '16' }
  })
  const [existente, setExistente] = useState(null)   // producto del catálogo elegido: solo se le da existencia
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const lineas = useMemo(() => [...new Set(productos.map(p => p.categoria).filter(c => c && c !== 'Por clasificar'))].sort((a, b) => a.localeCompare(b, 'es')), [productos])
  const parecidos = useMemo(() => (existente ? [] : parecidosCatalogo(productos, { nombre: f.nombre, codigo: f.codigo })), [productos, f.nombre, f.codigo, existente])
  const falta = faltaAltaTraspaso(f, !!existente)

  // Esc cierra solo esta ventana, no el traspaso que está detrás (ambas escuchan en document)
  useEffect(() => {
    const alTeclear = e => { if (e.key === 'Escape') { e.stopPropagation(); if (!ocupado) onClose() } }
    window.addEventListener('keydown', alTeclear, true)
    return () => window.removeEventListener('keydown', alTeclear, true)
  }, [onClose, ocupado])

  const guardar = async () => {
    const comun = { p_sede: sedeId, p_cantidad: Number(f.piezas), p_motivo: f.motivo.trim() }
    const art = await correr(() => rpc('traspaso_alta_producto', existente ? { ...comun, p_producto: existente.id } : {
      ...comun, p_nombre: f.nombre, p_categoria: f.categoria, p_precio: Number(f.precio), p_marca: f.marca || null, p_modelo: f.modelo || null, p_color: f.color || null,
      p_talla: f.talla || null, p_costo: f.costo === '' ? 0 : Number(f.costo), p_iva_tipo: f.iva, p_codigo: f.codigo.trim() || null,
    }), existente ? 'Existencia registrada' : 'Producto dado de alta')
    if (art) onListo(art)
  }

  return (
    <Modal open onClose={onClose} title={`Dar de alta en ${sedeNombre ?? 'el origen'}`} cerrarAlClicFuera={false}
      footer={<><button type="button" className="btn o" disabled={ocupado} onClick={onClose}>Cancelar</button>
        <button type="button" className="btn" disabled={ocupado || !!falta} title={falta ?? ''} onClick={guardar} data-testid="alta-traspaso-guardar">{existente ? 'Dar existencia y agregar al paquete' : 'Dar de alta y agregar al paquete'}</button></>}>
      <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10 }}>Las piezas entran al inventario de <b>{sedeNombre}</b> al guardar, aunque después no envíes el traspaso.</div>
      {existente ? (
        <div className="card" style={{ marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
          <div><b>{existente.nombre}</b><div style={{ fontSize: 12, color: 'var(--muted)' }}>{existente.sku} · ya está en el catálogo; solo se registra su existencia</div></div>
          <button type="button" className="btn o sm" onClick={() => setExistente(null)}>Cambiar</button>
        </div>
      ) : (<>
        <FormField label="Nombre del producto" required autoFocus value={f.nombre} onChange={set('nombre')} />
        <FormField label="Código de barras (si trae)" value={f.codigo} onChange={set('codigo')} hint="Sin código se le asigna uno interno" />
        {parecidos.length > 0 && (
          <div className="card" style={{ marginBottom: 10 }} data-testid="alta-traspaso-parecidos">
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>¿Es alguno de estos? Ya están en el catálogo</div>
            {parecidos.map(p => (
              <div key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
                <span>{p.nombre}{p.talla ? ` · ${p.talla}` : ''}{p.color ? ` · ${p.color}` : ''} <small style={{ color: 'var(--muted)' }}>{p.sku}</small></span>
                <button type="button" className="btn o sm" onClick={() => setExistente(p)}>Es este</button>
              </div>))}
          </div>)}
        <div className="grid2">
          <div className="field"><label className="req" htmlFor="alta-tr-linea">Línea</label><input id="alta-tr-linea" list="alta-tr-lineas" value={f.categoria} onChange={set('categoria')} placeholder="Elige o escribe" /><datalist id="alta-tr-lineas">{lineas.map(l => <option key={l} value={l} />)}</datalist></div>
          <FormField label="Precio de venta" required type="number" min="0.01" step="0.01" value={f.precio} onChange={set('precio')} />
          <FormField label="Costo (opcional)" type="number" min="0" step="0.01" value={f.costo} onChange={set('costo')} />
          <FormField label="IVA" as="select" value={f.iva} onChange={set('iva')} options={[{ value: '16', label: '16 %' }, { value: 'exento', label: 'Exento' }, { value: 'tasa0', label: 'Tasa 0' }]} />
          <FormField label="Marca / proveedor" value={f.marca} onChange={set('marca')} />
          <FormField label="Modelo" value={f.modelo} onChange={set('modelo')} />
          <ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color} onChange={set('color')} />
          <ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla} onChange={set('talla')} />
        </div>
      </>)}
      <FormField label={`Piezas que hay en ${sedeNombre ?? 'el origen'}`} required type="number" min="1" step="1" value={f.piezas} onChange={set('piezas')} />
      <FormField label="Motivo" required value={f.motivo} onChange={set('motivo')} hint="Queda en el kardex y en la bitácora" />
      {falta && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{falta}</div>}
    </Modal>
  )
}
