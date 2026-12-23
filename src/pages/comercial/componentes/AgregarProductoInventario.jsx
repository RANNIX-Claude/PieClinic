// Inventario › «Agregar producto». Todo en una ventana: 1) se busca en el catálogo; 2) si no existe, se da de alta ahí mismo con su precio obligatorio
// (AltaProductoCompra: crea el producto, no mueve piezas); si ya existe sin precio de venta, se le pide; 3) se escriben las piezas de la sucursal
// (PiezasPorSucursal, 563), que ya respeta inventario inicial abierto y lotes. Solo Administración.
import { useDeferredValue, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import toast from 'react-hot-toast'
import { useApp } from '../../../context/AppContext'
import { insertar } from '../../../lib/api'
import { hoyISO, moneda } from '../../../lib/formato'
import { busquedaRapida } from '../../../lib/comercial/criteriosProductos'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import AltaProductoCompra from '../../plataforma/inventario/AltaProductoCompra'
import PiezasPorSucursal from './PiezasPorSucursal'
import { CATALOGO_LIGERO, textoError, useLeer, useLeerPorIds } from './comun'

const TOPE = 30
const ESTADOS = ['activo', 'sin_existencia', 'provisional']

/** Precio de venta que le falta a un producto del catálogo: sin él no se le ponen piezas (no se podría vender). */
function PrecioFaltante({ producto, onListo }) {
  const [monto, setMonto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const guardar = async e => {
    e.preventDefault()
    if (!(Number(monto) > 0)) return toast.error('Escribe el precio de venta (con IVA incluido)')
    setOcupado(true)
    const r = await insertar('precios', { item_tipo: 'producto', producto_id: producto.id, sede_id: null, vigente_desde: hoyISO(), precio: Number(monto), tipo_precio: 'fijo', motivo: 'Alta inicial' }).catch(error => ({ error }))
    setOcupado(false)
    if (r.error) return toast.error(textoError(r.error))
    toast.success(`Precio guardado: ${moneda(Number(monto))}`)
    onListo(Number(monto))
  }
  return (
    <form className="card" onSubmit={guardar}>
      <div style={{ fontSize: 13, marginBottom: 8 }}>Este producto no tiene precio de venta. Escríbelo primero y enseguida pones sus piezas.</div>
      <FormField label="Precio de venta (IVA incluido)" required autoFocus type="number" min="0.01" step="0.01" value={monto} onChange={e => setMonto(e.target.value)} />
      <button className="btn" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar precio y seguir'}</button>
    </form>
  )
}

export default function AgregarProductoInventario({ onClose, onListo }) {
  const { sedeActivaId, sedeActiva } = useApp()
  const qc = useQueryClient()
  const { filas: productos, cargando, error } = useLeer(...CATALOGO_LIGERO)
  const [texto, setTexto] = useState('')
  const [elegido, setElegido] = useState(null)
  const [alta, setAlta] = useState(false)
  const [pendiente, setPendiente] = useState(false)
  const buscado = useDeferredValue(texto.trim())
  const activos = useMemo(() => productos.filter(p => ESTADOS.includes(p.estado)), [productos])
  const hallados = useMemo(() => (buscado.length < 2 ? [] : busquedaRapida(activos, buscado)), [activos, buscado])
  const vistos = useMemo(() => hallados.slice(0, TOPE), [hallados])
  // El precio se pide solo de lo que se está viendo.
  const ids = useMemo(() => (elegido ? [elegido.id] : vistos.map(p => p.id)), [elegido, vistos])
  const pr = useLeerPorIds('agregar-precio', 'prp_productos', { columnas: 'id,precio_lista' }, ids)
  const precios = useMemo(() => Object.fromEntries(pr.filas.map(p => [p.id, Number(p.precio_lista) || 0])), [pr.filas])
  const precioDe = p => p.precio_lista ?? precios[p.id]
  const elegir = p => { setElegido(p); setPendiente(false) }
  const cambio = () => { qc.invalidateQueries({ queryKey: ['comercial'] }); onListo?.() }
  const cerrar = () => { if (!pendiente || window.confirm('Las piezas que escribiste no se han guardado. ¿Cerrar de todos modos?')) onClose() }
  const datos = p => [p.sku, p.codigo_barras !== p.sku && p.codigo_barras, p.marca, p.talla && `Talla ${p.talla}`, p.color].filter(Boolean).join(' · ')

  if (alta) return <AltaProductoCompra productos={productos} inicial={texto} textoGuardar="Dar de alta y poner sus piezas" onClose={() => setAlta(false)}
    onListo={p => { setAlta(false); elegir({ ...p, precio_lista: p.precio_lista == null ? undefined : Number(p.precio_lista) }); cambio() }} />
  return (
    <Modal open onClose={cerrar} title="Agregar producto al inventario" footer={<button className="btn o" onClick={cerrar}>Cerrar</button>}>
      {elegido ? (<>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}><b>{elegido.nombre}</b><div className="text-muted" style={{ fontSize: 12.5 }}>{datos(elegido)}{precioDe(elegido) > 0 && ` · ${moneda(precioDe(elegido))}`}</div></div>
          <button className="btn o sm" onClick={() => { if (!pendiente || window.confirm('Las piezas que escribiste no se han guardado. ¿Elegir otro producto?')) elegir(null) }}>Elegir otro</button>
        </div>
        {pr.error && precioDe(elegido) === undefined ? <div className="hint">{textoError(pr.error)}</div>
          : precioDe(elegido) === undefined ? <div className="text-muted" style={{ fontSize: 13 }}>Cargando…</div>
          : elegido.estado !== 'provisional' && !(precioDe(elegido) > 0) ? <PrecioFaltante producto={elegido} onListo={m => { setElegido(p => ({ ...p, precio_lista: m })); cambio() }} />
          : <PiezasPorSucursal key={elegido.id} productoId={elegido.id} provisional={elegido.estado === 'provisional'} sedeActivaId={sedeActivaId} motivoInicial="Pieza no registrada" onListo={cambio} onPendiente={setPendiente} />}
      </>) : (<>
        <div className="text-muted" style={{ fontSize: 13, marginBottom: 8 }}>Busca el producto en el catálogo y escribe cuántas piezas hay{sedeActiva?.nombre ? <> en <b>{sedeActiva.nombre}</b></> : ' en cada sucursal'}.</div>
        <div style={{ position: 'relative', marginBottom: 8 }}>
          <Search size={15} style={{ position: 'absolute', left: 11, top: 12, color: 'var(--muted)' }} />
          <input autoFocus value={texto} onChange={e => setTexto(e.target.value)} placeholder="Nombre, SKU o código de barras…" aria-label="Buscar producto del catálogo"
            onKeyDown={e => { if (e.key !== 'Enter') return; const r = busquedaRapida(activos, texto.trim()); if (texto.trim() && r.length === 1) elegir(r[0]) }}
            style={{ width: '100%', padding: '9px 12px 9px 34px', border: '1.5px solid var(--border)', borderRadius: 8 }} />
        </div>
        {error ? <div className="hint">{textoError(error)}</div> : cargando ? <div className="text-muted" style={{ fontSize: 13 }}>Cargando el catálogo…</div>
          : buscado.length < 2 ? null
          : <div style={{ maxHeight: '46vh', overflowY: 'auto' }}>
            {vistos.map(p => (
              <button key={p.id} type="button" onClick={() => elegir(p)} style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', textAlign: 'left', padding: '8px 6px', background: 'none', border: 'none', borderBottom: '1px solid var(--row-line)', cursor: 'pointer', color: 'var(--text)' }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13.5 }}><b>{p.nombre}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{datos(p)}{p.estado === 'provisional' && ' · provisional'}</small></span>
                <span style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{precios[p.id] === undefined ? '' : precios[p.id] > 0 ? moneda(precios[p.id]) : 'Sin precio'}</span>
              </button>))}
            {hallados.length > TOPE && <div className="text-muted" style={{ fontSize: 12.5, padding: 8 }}>Se muestran {TOPE} de {hallados.length}: escribe algo más para acotar.</div>}
            {!hallados.length && <div className="text-muted" style={{ fontSize: 13, padding: 8 }}>Ningún producto del catálogo coincide con «{buscado}».</div>}
          </div>}
        {!cargando && !error && <div style={{ marginTop: 10, fontSize: 13 }}>¿No está en el catálogo? <button type="button" className="btn o sm" onClick={() => setAlta(true)}><Plus size={12} style={{ verticalAlign: -2 }} /> Darlo de alta</button></div>}
      </>)}
    </Modal>
  )
}
