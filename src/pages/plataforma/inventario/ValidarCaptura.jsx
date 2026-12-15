// Validar una captura del inventario inicial (migración 423): el administrador o la supervisora ven las fotos, los datos y el precio
// de lo que capturó el operario, corrigen lo necesario y la «palomean». En ese momento el producto queda listo en esa sucursal
// (existencia = lo contado) y se puede cobrar. Solo Administración cambia el precio; un provisional se completa aquí y queda activo.
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, Image as ImagenIcono, Trash2 } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { CAT_TALLA, CAT_COLOR } from '../../../lib/catalogosClinica'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import { useLeer } from '../../comercial/componentes/comun'
import { msgError } from './comun'

const num = v => Number(v ?? 0)

function Foto({ path, titulo }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; setUrl(null); if (path) urlFirmada(BUCKETS.invMovil, path, 600).then(u => vivo && setUrl(u)); return () => { vivo = false } }, [path])
  const caja = { width: 170, height: 170, borderRadius: 10, background: 'var(--bg-soft, #f3f4f6)', display: 'grid', placeItems: 'center', color: 'var(--muted)', objectFit: 'contain' }
  return (
    <div><div className="hint">{titulo}</div>
      {!path ? <div style={caja}><ImagenIcono size={22} /></div>
        : url ? <a href={url} target="_blank" rel="noopener noreferrer" title="Abrir en grande"><img src={url} alt={`Foto ${titulo}`} style={caja} /></a> : <div style={caja} />}
    </div>)
}

/** `fila` = renglón de prp_inventario_inicial (sucursal × producto). */
export default function ValidarCaptura({ fila, esAdmin, onClose, onValidado, onMasDatos, onCorregido }) {
  const [caps, setCaps] = useState(null)
  const [pzas, setPzas] = useState({})        // captura_id -> piezas tecleadas
  const [recarga, setRecarga] = useState(0)
  const conteoAbierto = ['borrador', 'capturado'].includes(fila.conteo_estado)
  const [f, setF] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [borrar, setBorrar] = useState(null)   // { id, motivo }: registro que se va a eliminar
  const lineas = useLeer('cat-lineas-prod', 'prp_productos', { sedeCol: false, columnas: 'categoria', limite: 10000 })
  const categorias = useMemo(() => [...new Set(lineas.filas.map(x => x.categoria).filter(c => c && c !== 'Por clasificar'))].sort((a, b) => a.localeCompare(b, 'es')), [lineas.filas])
  const provisional = fila.producto_estado === 'provisional'

  useEffect(() => {
    let vivo = true
    rpc('invm_levantamiento', { p_sede: fila.sede_id, p_limite: 2000 }).then(r => {
      if (!vivo) return
      const mias = (r.data ?? []).filter(x => x.producto_id === fila.producto_id)
      setCaps(mias)
      setPzas(Object.fromEntries(mias.map(c => [c.id, String(num(c.cantidad))])))
      if (recarga) return
      const x = mias[0] ?? {}
      setF({ nombre: fila.nombre ?? x.producto ?? '', categoria: fila.categoria && fila.categoria !== 'Por clasificar' ? fila.categoria : '', marca: fila.marca ?? '', modelo: x.modelo ?? '', talla: x.talla ?? '', color: x.color ?? '',
        precio: fila.precio_aplicar != null ? String(num(fila.precio_aplicar)) : '' })
    })
    return () => { vivo = false }
  }, [fila.sede_id, fila.producto_id, recarga]) // eslint-disable-line react-hooks/exhaustive-deps

  const contado = caps ? caps.reduce((t, c) => t + num(c.cantidad), 0) : num(fila.piezas)
  const guardarPiezas = async c => {
    const v = Number(pzas[c.id])
    if (!Number.isFinite(v) || v < 0) return toast.error('Las piezas deben ser cero o más')
    setOcupado(true)
    const { error } = await rpc('invm_captura_corregir', { p_captura: c.id, p_cambios: { cantidad: v } })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`Piezas corregidas: ${num(c.cantidad)} → ${v}${fila.aplicado ? '. Ya estaba validado: vuelve a validar para que la existencia tome las piezas nuevas.' : ''}`)
    setRecarga(n => n + 1)
    onCorregido?.()
  }

  // Eliminar UN registro de captura (dato de prueba o equivocado), no el producto: inv_captura_eliminar (431) borra la captura y su
  // precio propuesto pendiente de esa sucursal, con copia en la bitácora. Solo administrador y mientras el conteo no se haya aplicado.
  const eliminar = async c => {
    setOcupado(true)
    const { data, error } = await rpc('inv_captura_eliminar', { p_captura: c.id, p_motivo: borrar.motivo.trim() })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`Registro de ${c.persona} eliminado (${num(c.cantidad)} pza(s)); queda copia en la bitácora`)
    setBorrar(null)
    onCorregido?.()
    if (caps.length <= 1) return onClose()
    setRecarga(n => n + 1)
  }

  const cam = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const listo = f && f.nombre.trim() && num(f.precio) > 0 && (!provisional || f.categoria.trim())
  const validar = async () => {
    setOcupado(true)
    const datos = { nombre: f.nombre.trim(), categoria: f.categoria.trim() || undefined, marca: f.marca, modelo: f.modelo, talla: f.talla, color: f.color }
    const { data, error } = await rpc('inventario_inicial_validar', { p_conteo: fila.conteo_id, p_producto: fila.producto_id, p_precio: num(f.precio), p_datos: datos })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`Validado: ${num(data?.contado)} pza(s) en ${fila.sede_nombre} a ${moneda(data?.precio)}${data?.activado ? ' · producto dado de alta' : ''}. Ya se puede cobrar.`)
    onValidado()
  }

  const fotos = (caps ?? []).filter(x => x.foto_path || x.foto_atras_path)
  return (
    <Modal open onClose={onClose} size="lg" cerrarAlClicFuera={false} title={`Validar · ${fila.nombre}`}
      footer={<>
        {onMasDatos && <button className="btn o" style={{ marginRight: 'auto' }} onClick={onMasDatos}>Más datos del producto</button>}
        <button className="btn o" onClick={onClose}>Cerrar</button>
        <button className="btn" disabled={!listo || ocupado} onClick={validar}><CheckCircle2 size={15} style={{ verticalAlign: -3 }} /> {ocupado ? 'Validando…' : fila.aplicado ? 'Validar de nuevo' : 'Correcto: validar y aplicar'}</button>
      </>}>
      {!f ? <div className="hint">Cargando la captura…</div> : (
        <div>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 8 }}>
            {fila.sede_nombre} · {fila.sku}{fila.codigo_barras ? ` · código ${fila.codigo_barras}` : ''} · contado <b>{contado} pza(s)</b> · hoy en sistema {num(fila.existencia_sistema)}
            {provisional && <b style={{ color: '#b45309', marginLeft: 6 }}>PRODUCTO NUEVO: elige su línea para darlo de alta</b>}
            {fila.aplicado && <b style={{ color: '#15803d', marginLeft: 6 }}>Ya validado</b>}
          </div>
          {fotos.length ? fotos.slice(0, 3).map(x => (
            <div key={x.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
              <Foto path={x.foto_path} titulo="Frente" /><Foto path={x.foto_atras_path} titulo="Atrás (etiqueta)" />
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>capturó {x.persona}<br />{num(x.cantidad)} pza(s){x.precio_observado != null ? <> · vio {moneda(x.precio_observado)}</> : ''}<br />{new Date(x.hora).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
            </div>))
            : <div className="hint" style={{ marginBottom: 8 }}>{caps?.length ? 'La captura no trae fotos.' : 'Se capturó fuera del inventario móvil (sin fotos).'}</div>}

          {caps?.length > 0 && (
            <div style={{ border: '1px solid var(--row-line, #e5e7eb)', borderRadius: 10, padding: '8px 10px', marginBottom: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Piezas contadas en {fila.sede_nombre}</div>
              {caps.map(c => (
                <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '4px 0' }}>
                  <span style={{ fontSize: 12.5, color: 'var(--muted)', minWidth: 210 }}>{c.persona} · {new Date(c.hora).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}{c.precio_observado != null ? ` · vio ${moneda(c.precio_observado)}` : ''}</span>
                  <input type="number" min="0" step="1" aria-label="Piezas" value={pzas[c.id] ?? ''} disabled={!conteoAbierto || ocupado}
                    onChange={e => setPzas(x => ({ ...x, [c.id]: e.target.value }))} style={{ width: 100, textAlign: 'right' }} />
                  <span style={{ fontSize: 12.5 }}>pza(s)</span>
                  {conteoAbierto && String(num(c.cantidad)) !== String(pzas[c.id]) && (
                    <button className="btn sm" disabled={ocupado} onClick={() => guardarPiezas(c)}>Guardar piezas</button>)}
                  {esAdmin && conteoAbierto && borrar?.id !== c.id && (
                    <button className="btn sm o" style={{ color: '#b91c1c', marginLeft: 'auto' }} disabled={ocupado} onClick={() => setBorrar({ id: c.id, motivo: '' })}><Trash2 size={13} style={{ verticalAlign: -2 }} /> Eliminar registro</button>)}
                  {borrar?.id === c.id && (
                    <div style={{ flexBasis: '100%', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: 8 }}>
                      <b style={{ color: '#b91c1c', fontSize: 13 }}>¿Eliminar este registro de {c.persona} ({num(c.cantidad)} pza(s))? El producto sigue en el catálogo.</b>
                      <input aria-label="Motivo" autoFocus placeholder="Motivo (obligatorio): captura de prueba, duplicado…" value={borrar.motivo} onChange={e => setBorrar(b => ({ ...b, motivo: e.target.value }))} style={{ flex: 1, minWidth: 220 }} />
                      <button className="btn sm" style={{ background: '#b91c1c', borderColor: '#b91c1c' }} disabled={ocupado || borrar.motivo.trim().length < 3} onClick={() => eliminar(c)}>Sí, eliminar</button>
                      <button className="btn sm o" disabled={ocupado} onClick={() => setBorrar(null)}>No</button>
                    </div>)}
                </div>))}
              <div className="hint">{conteoAbierto ? 'Corrige aquí la cantidad contada (no el producto ni su existencia), o elimina un registro de prueba o equivocado: queda en la bitácora. Si el renglón ya estaba validado, vuelve a validarlo para que la existencia tome las piezas nuevas.' : 'El conteo de esta sucursal ya se aplicó: la cantidad se ajusta con un ajuste de inventario.'}</div>
            </div>)}
          <FormField label="Nombre" required value={f.nombre} onChange={cam('nombre')} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
            <div className="field"><label className={provisional ? 'req' : ''}>Línea</label><input list="validar-lineas" value={f.categoria} onChange={cam('categoria')} placeholder="Elige o escribe" /><datalist id="validar-lineas">{categorias.map(c => <option key={c} value={c} />)}</datalist></div>
            <FormField label="Fabricante (marca)" value={f.marca} onChange={cam('marca')} />
            <FormField label="Modelo" value={f.modelo} onChange={cam('modelo')} />
            <ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla} onChange={cam('talla')} />
            <ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color} onChange={cam('color')} />
            <FormField label="Precio de venta (IVA incluido)" required type="number" min="0.01" step="0.01" value={f.precio} onChange={cam('precio')} disabled={!esAdmin}
              hint={!esAdmin ? 'Solo Administración cambia el precio' : fila.precio_propuesto != null && num(fila.precio_propuesto) !== num(fila.precio_vigente) ? `propuesto por la sucursal${fila.precio_vigente != null ? ` · hoy ${moneda(fila.precio_vigente)}` : ''}` : undefined} />
          </div>
          <div className="hint" style={{ marginTop: 6 }}>Al validar: el precio queda en el catálogo (uno para todas las sucursales), los datos se guardan y las {contado} pza(s) contadas entran al inventario de {fila.sede_nombre}. Queda en la bitácora.</div>
        </div>)}
    </Modal>
  )
}
