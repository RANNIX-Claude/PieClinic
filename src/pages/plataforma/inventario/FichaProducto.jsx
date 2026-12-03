// Ficha de un producto (ventana): foto, códigos (SKU interno y código de barras dibujado), marca, línea, modelo, color, talla, presentación, precio de venta
// y la EXISTENCIA EN CADA SUCURSAL (inventario_red: todas las sucursales ven cuánto hay en las demás, sin costos). El costo solo lo ven administración y supervisión.
// Acciones: Editar y Borrar solo administración (catalogo.editar); el cajero y el podólogo la ven como consulta.
// Borrar: si el producto nunca se usó (sin ventas, compras, traspasos ni conteos) se elimina; si ya tiene historia, no se puede borrar y se ofrece darlo de baja (pausar).
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import JsBarcode from 'jsbarcode'
import toast from 'react-hot-toast'
import { Pencil, Trash2, Printer, ArrowRightLeft, FileText, Package } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc, borrar, actualizar } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { codigoEtiqueta } from '../../../lib/plataforma/etiquetas'
import Modal from '../../../components/ui/Modal'
import StatusBadge from '../../../components/ui/StatusBadge'

function Foto({ path }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    let vivo = true
    if (path) (async () => { const u = (await urlFirmada(BUCKETS.catalogo, path, 600)) ?? (await urlFirmada(BUCKETS.documentos, path, 600)); if (vivo) setUrl(u) })()
    return () => { vivo = false }
  }, [path])
  if (!url) return <div style={{ width: 140, height: 140, borderRadius: 10, background: 'rgba(0,0,0,.06)', display: 'grid', placeItems: 'center', flex: 'none' }}><Package size={40} color="var(--muted)" /></div>
  return <img src={url} alt="" style={{ width: 140, height: 140, objectFit: 'contain', borderRadius: 10, background: '#fff', border: '1px solid var(--border)', flex: 'none' }} />
}

function Barras({ p }) {
  const ref = useRef(null)
  const c = codigoEtiqueta(p)
  useEffect(() => {
    if (!ref.current || !c.valor) return
    try { JsBarcode(ref.current, c.valor, { format: c.formato, height: 50, width: 2, fontSize: 14, margin: 6, background: '#ffffff' }) } catch { /* no representable */ }
  }, [c.valor, c.formato])
  if (!c.valor) return <span style={{ color: 'var(--muted)' }}>Sin código</span>
  return <div><svg ref={ref} style={{ maxWidth: '100%', background: '#fff', borderRadius: 6 }} /><div style={{ fontSize: 11.5, color: c.origen === 'sku' ? '#b45309' : 'var(--muted)' }}>{c.origen === 'sku' ? 'Sin código de fábrica: se lee por su SKU' : 'Código de barras de fábrica'}</div></div>
}

const Dato = ({ k, v }) => <div><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{k}</div><div style={{ fontWeight: 600 }}>{v ?? '—'}</div></div>

export default function FichaProducto({ producto: p, onClose, onEditar, onCambio, borrarAlAbrir = false }) {
  const nav = useNavigate()
  const puedeEditar = usePermiso('catalogo.editar')
  const verCostos = usePermiso('inventario.ver_costos')
  const [red, setRed] = useState(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let vivo = true
    if (!p) return
    setRed(null)
    rpc('inventario_red', { p_texto: p.sku, p_limite: 50 }).then(r => {
      if (!vivo) return
      if (r.error) { setRed({ error: r.error.message, filas: [] }); return }
      setRed({ filas: (r.data ?? []).filter(x => x.producto_id === p.id) })
    })
    return () => { vivo = false }
  }, [p?.id])  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (borrarAlAbrir && puedeEditar) setTimeout(() => eliminarRef.current?.(), 200) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  const eliminarRef = useRef(null)

  if (!p) return null
  const total = (red?.filas ?? []).reduce((a, x) => a + Number(x.existencia ?? 0), 0)

  const eliminar = async () => {
    if (!window.confirm(`¿Borrar el producto ${p.sku} · ${p.nombre}?\n\nSolo se puede borrar si nunca se ha vendido, comprado, traspasado ni contado.`)) return
    setOcupado(true)
    const r = await borrar('productos', p.id)
    if (!r?.error) { toast.success('Producto borrado'); setOcupado(false); onCambio?.(); onClose(); return }
    const conHistoria = /foreign key|violates|23503|inmutable|no se puede/i.test(r.error.message ?? '')
    if (conHistoria && p.estado !== 'pausado' && window.confirm('Este producto ya tiene movimientos (ventas, compras, traspasos o conteos) y no se puede borrar sin perder la historia.\n\n¿Darlo de BAJA? Deja de aparecer en Caja y en el catálogo activo, pero su historia se conserva.')) {
      const b = await actualizar('productos', p.id, { estado: 'pausado' })
      if (b?.error) toast.error(b.error.message); else { toast.success('Producto dado de baja'); onCambio?.(); onClose() }
    } else if (!conHistoria) toast.error(r.error.message)
    setOcupado(false)
  }
  eliminarRef.current = eliminar

  return (
    <Modal open onClose={onClose} title={`${p.sku} · ${p.nombre}`} size="wide"
      footer={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: '100%' }}>
        <button className="btn o" onClick={() => nav(`/productos/etiquetas?sku=${encodeURIComponent(p.sku)}`)}><Printer size={14} /> Imprimir etiqueta</button>
        <button className="btn o" onClick={() => nav('/inventario/consulta')}><ArrowRightLeft size={14} /> Consultar y solicitar traspaso</button>
        {verCostos && <button className="btn o" onClick={() => nav(`/inventario/producto/${p.id}`)}><FileText size={14} /> Expediente completo</button>}
        <span style={{ flex: 1 }} />
        {puedeEditar && <button className="btn o" onClick={() => onEditar?.(p)}><Pencil size={14} /> Editar</button>}
        {puedeEditar && <button className="btn o" style={{ color: 'var(--danger, #b91c1c)' }} disabled={ocupado} onClick={eliminar}><Trash2 size={14} /> Borrar</button>}
      </div>}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <Foto path={p.imagen_path} />
        <div style={{ flex: '1 1 320px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          <Dato k="SKU (ID interno)" v={<code>{p.sku}</code>} />
          <Dato k="Código de barras" v={p.codigo_barras ? <code>{p.codigo_barras}</code> : 'Sin código de fábrica'} />
          <Dato k="Marca" v={p.marca} />
          <Dato k="Línea" v={p.categoria} />
          <Dato k="Modelo" v={p.modelo} />
          <Dato k="Color" v={p.color} />
          <Dato k="Talla / tamaño" v={p.talla} />
          <Dato k="Presentación" v={p.presentacion} />
          <Dato k="Precio de venta" v={moneda(p.precio_lista)} />
          {verCostos && <Dato k="Costo promedio (sin IVA)" v={moneda(p.costo_promedio)} />}
          <Dato k="Estatus" v={<StatusBadge estado={p.estado} />} />
          <Dato k="Existencia total" v={red ? total : '…'} />
        </div>
        <div style={{ flex: '0 1 260px' }}><Barras p={p} /></div>
      </div>

      <h4 style={{ margin: '16px 0 6px' }}>Existencia por sucursal</h4>
      {!red ? <div style={{ color: 'var(--muted)' }}>Consultando…</div>
        : red.error ? <div style={{ color: 'var(--danger, #b91c1c)' }}>{red.error}</div>
          : (
            <table className="tabla" style={{ width: '100%' }}>
              <thead><tr><th>Sucursal</th><th style={{ textAlign: 'right' }}>Existencia</th><th style={{ textAlign: 'right' }}>Mínimo</th><th /></tr></thead>
              <tbody>
                {red.filas.map(x => (
                  <tr key={x.sede_id}><td>{x.sede_nombre}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{Number(x.existencia)}</td><td style={{ textAlign: 'right' }}>{Number(x.minimo) || '—'}</td>
                    <td>{Number(x.existencia) <= 0 ? <span style={{ color: 'var(--danger, #b91c1c)', fontSize: 12 }}>Sin existencia</span> : Number(x.minimo) > 0 && Number(x.existencia) <= Number(x.minimo) ? <span style={{ color: '#b45309', fontSize: 12 }}>En el mínimo</span> : null}</td></tr>
                ))}
                <tr><td><b>Total</b></td><td style={{ textAlign: 'right' }}><b>{total}</b></td><td /><td /></tr>
              </tbody>
            </table>
          )}
    </Modal>
  )
}
