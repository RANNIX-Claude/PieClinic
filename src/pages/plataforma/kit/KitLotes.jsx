// KIT TRACE › Lotes: el almacén (Centenario) arma N kits de un tipo. La receta sale del consumo esperado del servicio; los insumos se descuentan al armar
// (kardex «armado_kit»). Con insumo insuficiente avisa y no arma (solo el administrador puede forzarlo). Cada kit sale con folio legible y QR con token aleatorio.
// Las recetas, precios y umbrales que aquí se ven son valores de ejemplo: «decidido por defecto, revisable» (REGLAS_NEGOCIO.md).
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import QRCode from 'qrcode'
import { Boxes, Printer, Plus, Settings2 } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import PageHeader from '../../../components/ui/PageHeader'
import Tabs from '../../../components/ui/Tabs'
import Modal from '../../../components/ui/Modal'
import ImprimirHoja from '../../../components/ui/ImprimirHoja'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import EmptyState from '../../../components/ui/EmptyState'
import { leer, rpc } from '../../../lib/api'
import { fechaHora, moneda } from '../../../lib/formato'
import { puedeKit, paginarEtiquetas, necesidadLote } from '../../../lib/plataforma/kitTrace'
import { useCargar, useSedeKit, msgError } from './comun'

export default function KitLotes() {
  const { rol } = useApp()
  const [tab, setTab] = useState('lotes')
  const configura = puedeKit(rol, 'configurar')
  return (
    <div className="pagina">
      <PageHeader titulo="Kit Trace · Lotes y recetas" subtitulo="Arma kits con folio y QR, descuenta los insumos de la receta y avisa si no alcanza el material." />
      <Tabs items={[{ id: 'lotes', label: 'Lotes de kits' }, { id: 'tipos', label: 'Tipos de kit y recetas', oculto: !configura }]} value={tab} onChange={setTab} />
      {tab === 'lotes' ? <Lotes /> : <Tipos />}
    </div>
  )
}

// ───────────────────────── lotes ─────────────────────────
function Lotes() {
  const { rol } = useApp()
  const { sedeId, selector } = useSedeKit()
  const lotes = useCargar(() => leer('prp_kit_lotes', { sedeCol: 'sede_id', orden: [{ columna: 'creado_en', asc: false }], limite: 100 }), [])
  const [nuevo, setNuevo] = useState(false)
  const [etiquetas, setEtiquetas] = useState(null)
  const nav = useNavigate()
  const verEtiquetas = async l => {
    const { data, error } = await rpc('kit_etiquetas', { p_lote: l.id })
    if (error) return toast.error(msgError(error))
    if (!data?.kits?.length) return toast('Todos los kits de este lote ya salieron del almacén: sus etiquetas ya no se reimprimen.')
    setEtiquetas({ ...data, lote: l })
  }
  return (
    <>
      <div style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', margin: '10px 0' }}>
        {selector}
        {puedeKit(rol, 'armar') && <button className="btn" onClick={() => setNuevo(true)} disabled={!sedeId} title={sedeId ? '' : 'Elige la sucursal en la que se arma'}><Plus size={14} style={{ verticalAlign: -2 }} /> Armar lote</button>}
      </div>
      {lotes.cargando ? <LoadingSpinner /> : lotes.error ? <div className="card" style={{ color: 'var(--red)' }}>{msgError(lotes.error)}</div>
        : !lotes.data?.length ? <div className="card"><EmptyState icon={Boxes} title="Aún no hay lotes" description="Arma el primero con «Armar lote»." /></div>
        : <div className="card" style={{ overflowX: 'auto' }}>
          <table className="tabla" style={{ width: '100%' }}>
            <thead><tr><th>Lote</th><th>Tipo</th><th>Sucursal</th><th>Fecha</th><th style={{ textAlign: 'right' }}>Kits</th><th style={{ textAlign: 'right' }}>Armados</th><th style={{ textAlign: 'right' }}>Enviados</th><th style={{ textAlign: 'right' }}>Recibidos</th><th style={{ textAlign: 'right' }}>Usados</th><th style={{ textAlign: 'right' }}>Cobrados</th><th /></tr></thead>
            <tbody>{lotes.data.map(l => (
              <tr key={l.id} data-testid="kit-lote-fila">
                <td><b>{l.folio}</b>{l.insumo_insuficiente && <span className="bd r" style={{ marginLeft: 6 }} title="Se armó con insumo insuficiente (forzado por el administrador)">forzado</span>}</td>
                <td>{l.tipo}</td><td>{l.sucursal}</td><td>{fechaHora(l.creado_en)}</td>
                <td style={{ textAlign: 'right' }}>{l.cantidad}</td><td style={{ textAlign: 'right' }}>{l.armados}</td><td style={{ textAlign: 'right' }}>{l.enviados}</td>
                <td style={{ textAlign: 'right' }}>{l.recibidos}</td><td style={{ textAlign: 'right' }}>{l.usados}</td><td style={{ textAlign: 'right' }}>{l.cobrados}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {Number(l.armados) > 0 && puedeKit(rol, 'armar') && <button className="btn o sm" onClick={() => verEtiquetas(l)}><Printer size={13} style={{ verticalAlign: -2 }} /> Etiquetas</button>}
                  {' '}<button className="btn o sm" onClick={() => nav(`/kit/buscar?lote=${encodeURIComponent(l.folio)}`)}>Ver kits</button>
                </td>
              </tr>))}</tbody>
          </table>
        </div>}
      {nuevo && <ModalLote sedeId={sedeId} onClose={() => setNuevo(false)} onListo={async r => { setNuevo(false); await lotes.recargar(); if (r?.lote_id) verEtiquetas({ id: r.lote_id, folio: r.folio }) }} />}
      {etiquetas && <HojaEtiquetas datos={etiquetas} onClose={() => setEtiquetas(null)} />}
    </>
  )
}

function ModalLote({ sedeId, onClose, onListo }) {
  const { rol } = useApp()
  const tipos = useCargar(() => leer('prp_kit_tipos', { sedeCol: false, filtros: { activo: true }, orden: [{ columna: 'nombre', asc: true }], limite: 100 }), [])
  const [tipo, setTipo] = useState('')
  const [cantidad, setCantidad] = useState(10)
  const [nota, setNota] = useState('')
  const [rev, setRev] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    let vivo = true
    setRev(null)
    if (!tipo || !sedeId || !(Number(cantidad) >= 1)) return
    const t = setTimeout(async () => {
      const { data, error } = await rpc('kit_lote_revisar', { p_tipo: tipo, p_sede: sedeId, p_cantidad: Math.trunc(Number(cantidad)) })
      if (vivo) setRev(error ? { error: msgError(error) } : data)
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [tipo, sedeId, cantidad])
  const local = useMemo(() => rev?.insumos ? necesidadLote(rev.insumos.map(i => ({ producto_id: i.producto_id, nombre: i.nombre, por_kit: i.por_kit })), cantidad, Object.fromEntries(rev.insumos.map(i => [i.producto_id, i.existencia]))) : null, [rev, cantidad])
  const admin = rol === 'administrador'
  const armar = async forzar => {
    setOcupado(true)
    const { data, error } = await rpc('kit_lote_generar', { p_tipo: tipo, p_sede: sedeId, p_cantidad: Math.trunc(Number(cantidad)), p_forzar: !!forzar, p_nota: nota.trim() || null })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    if (data?.ok === false) { setRev(r => ({ ...(r ?? {}), insumos: data.insumos ?? r?.insumos, insuficiente: true })); return toast.error(data.mensaje) }
    toast.success(`Lote ${data.folio} armado: ${data.cantidad} kits`)
    onListo(data)
  }
  return (
    <Modal open onClose={onClose} title="Armar lote de kits" size="wide"
      footer={<>
        <button className="btn o" onClick={onClose} disabled={ocupado}>Cancelar</button>
        {rev?.insuficiente && admin && <button className="btn o" disabled={ocupado} onClick={() => confirm('El insumo no alcanza. ¿Armar el lote de todos modos? Quedará marcado como forzado.') && armar(true)}>Armar de todos modos</button>}
        <button className="btn" disabled={ocupado || !tipo || !rev?.ok || rev?.insuficiente} onClick={() => armar(false)}>{ocupado ? 'Armando…' : 'Armar y generar etiquetas'}</button>
      </>}>
      <div className="grid2">
        <label style={{ fontSize: 12 }}>Tipo de kit<br />
          <select value={tipo} onChange={e => setTipo(e.target.value)} style={{ width: '100%' }} aria-label="Tipo de kit">
            <option value="">— Elige el tipo —</option>
            {(tipos.data ?? []).map(t => <option key={t.id} value={t.id}>{t.codigo} · {t.nombre} ({t.servicio})</option>)}
          </select></label>
        <label style={{ fontSize: 12 }}>Cantidad de kits<br /><input type="number" min="1" max="500" value={cantidad} onChange={e => setCantidad(e.target.value)} style={{ width: '100%' }} aria-label="Cantidad de kits" /></label>
      </div>
      <label style={{ fontSize: 12, display: 'block', marginTop: 8 }}>Nota (opcional)<br /><input value={nota} onChange={e => setNota(e.target.value)} style={{ width: '100%' }} /></label>
      {tipo && !rev && <div style={{ marginTop: 10 }}><LoadingSpinner /></div>}
      {rev?.error && <div className="bd r" style={{ display: 'block', marginTop: 10 }}>{rev.error}</div>}
      {rev && !rev.error && (
        <div style={{ marginTop: 12 }}>
          {rev.sin_receta ? <div className="bd r" style={{ display: 'block' }}>Este tipo de kit no tiene receta. El administrador la define en «Tipos de kit y recetas».</div> : <>
            <h4 style={{ margin: '0 0 6px' }}>Insumos que se descuentan</h4>
            <table className="tabla" style={{ width: '100%' }}>
              <thead><tr><th>Insumo</th><th style={{ textAlign: 'right' }}>Por kit</th><th style={{ textAlign: 'right' }}>Total</th><th style={{ textAlign: 'right' }}>Existencia</th><th style={{ textAlign: 'right' }}>Falta</th>{rev.costo_kit != null && <th style={{ textAlign: 'right' }}>Costo unit.</th>}</tr></thead>
              <tbody>{rev.insumos.map(i => (
                <tr key={i.producto_id} style={Number(i.falta) > 0 ? { color: 'var(--red)', fontWeight: 600 } : undefined}>
                  <td>{i.nombre}</td><td style={{ textAlign: 'right' }}>{i.por_kit}</td><td style={{ textAlign: 'right' }}>{i.total}</td>
                  <td style={{ textAlign: 'right' }}>{i.existencia}</td><td style={{ textAlign: 'right' }}>{Number(i.falta) > 0 ? i.falta : '—'}</td>
                  {rev.costo_kit != null && <td style={{ textAlign: 'right' }}>{moneda(i.costo_unitario)}</td>}
                </tr>))}</tbody>
            </table>
            {rev.costo_kit != null && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Costo por kit {moneda(rev.costo_kit)} · del lote {moneda(rev.costo_total)} (solo administrador y supervisor ven costos).</div>}
            {rev.insuficiente
              ? <div className="bd r" style={{ display: 'block', marginTop: 8 }} role="alert">No alcanza el insumo para {cantidad} kits{local?.insuficiente ? `: faltan ${local.insumos.filter(i => i.falta > 0).map(i => `${i.falta} de ${i.nombre}`).join(', ')}` : ''}. {admin ? 'Como administrador puedes armarlo de todos modos (queda marcado).' : 'Pide el traspaso de insumo o reduce la cantidad.'}</div>
              : <div className="bd g" style={{ display: 'block', marginTop: 8 }}>Alcanza el insumo para armar el lote completo.</div>}
          </>}
        </div>)}
    </Modal>
  )
}

/** Hoja de etiquetas: un QR por kit, con el folio legible debajo. Se imprime tal cual (A4, 3 × 8). */
function HojaEtiquetas({ datos, onClose }) {
  const [imgs, setImgs] = useState({})
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const m = {}
      for (const k of datos.kits) m[k.qr] = await QRCode.toDataURL(k.qr, { margin: 1, width: 220, errorCorrectionLevel: 'M' })
      if (vivo) setImgs(m)
    })()
    return () => { vivo = false }
  }, [datos])
  const hojas = paginarEtiquetas(datos.kits, 3, 8)
  const listo = Object.keys(imgs).length === datos.kits.length
  return (
    <Modal open onClose={onClose} title={`Etiquetas · lote ${datos.lote?.folio ?? ''}`} size="wide"
      footer={<button className="btn o" onClick={onClose}>Cerrar</button>}>
      <div style={{ fontSize: 13, marginBottom: 8 }}>{datos.kits.length} etiqueta(s) de kits que siguen en el almacén. Un kit que ya salió no se reimprime (evita clonar su QR). La impresión queda en la bitácora.</div>
      {!listo ? <LoadingSpinner /> : (
        <ImprimirHoja titulo={`Etiquetas de kits · ${datos.lote?.folio ?? ''}`} entidad="kit_lote" entidadId={datos.lote?.id} etiqueta="Imprimir etiquetas" className="btn">
          {hojas.map((h, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, pageBreakAfter: i < hojas.length - 1 ? 'always' : 'auto', marginBottom: 8 }}>
              {h.map(k => (
                <div key={k.qr} style={{ border: '1px dashed #999', padding: 6, textAlign: 'center', breakInside: 'avoid' }} data-testid="kit-etiqueta">
                  <img src={imgs[k.qr]} alt={`QR ${k.folio}`} style={{ width: 96, height: 96 }} />
                  <div style={{ fontFamily: 'monospace', fontSize: 11, fontWeight: 700 }}>{k.folio}</div>
                  <div style={{ fontSize: 9 }}>{datos.tipo ?? ''}{datos.servicio ? ` · ${datos.servicio}` : ''}</div>
                </div>))}
            </div>))}
        </ImprimirHoja>)}
    </Modal>
  )
}

// ───────────────────────── tipos de kit y recetas (administrador) ─────────────────────────
function Tipos() {
  const tipos = useCargar(() => leer('prp_kit_tipos', { sedeCol: false, orden: [{ columna: 'nombre', asc: true }], limite: 100 }), [])
  const consumo = useCargar(() => leer('ctl_consumo_esperado', { sedeCol: false, limite: 1000 }), [])
  const productos = useCargar(() => leer('productos', { sedeCol: false, filtros: { tipo: 'insumo_clinico' }, columnas: 'id,nombre,sku', orden: [{ columna: 'nombre', asc: true }], limite: 1000 }), [])
  const servicios = useCargar(() => leer('servicios', { sedeCol: false, columnas: 'id,nombre,codigo', orden: [{ columna: 'nombre', asc: true }], limite: 500 }), [])
  const [edit, setEdit] = useState(null)
  const nomP = useMemo(() => Object.fromEntries((productos.data ?? []).map(p => [p.id, p.nombre])), [productos.data])
  const receta = sid => (consumo.data ?? []).filter(c => c.servicio_id === sid && c.activo)
  return (
    <>
      <div className="card" style={{ margin: '10px 0', fontSize: 13 }}>
        Un <b>tipo de kit</b> se liga a un servicio (uno por servicio); su <b>receta</b> es el consumo esperado de ese servicio: lo que se descuenta del almacén por cada kit y lo que el cuadre de insumos espera ver gastado.
        Los valores que aparecen son de ejemplo: <i>decidido por defecto, revisable</i>.
      </div>
      <div style={{ marginBottom: 10 }}><button className="btn" onClick={() => setEdit({ id: null, codigo: '', nombre: '', servicio_id: '', precio_referencia: 0, activo: true, nota: '' })}><Plus size={14} style={{ verticalAlign: -2 }} /> Nuevo tipo de kit</button></div>
      {tipos.cargando ? <LoadingSpinner /> : !tipos.data?.length ? <div className="card"><EmptyState icon={Settings2} title="Sin tipos de kit" description="Crea el primero y liga su servicio." /></div>
        : tipos.data.map(t => (
          <div key={t.id} className="card" style={{ marginBottom: 10 }} data-testid="kit-tipo">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div><b>{t.codigo}</b> · {t.nombre} {!t.activo && <span className="bd m">inactivo</span>}
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>Servicio: {t.servicio} · precio de catálogo {moneda(t.precio_catalogo)}{Number(t.precio_referencia) ? ` · referencia ${moneda(t.precio_referencia)}` : ''}</div></div>
              <button className="btn o sm" onClick={() => setEdit({ ...t })}>Editar</button>
            </div>
            <div style={{ fontSize: 13, marginTop: 6 }}>
              <b>Receta por kit:</b> {receta(t.servicio_id).length ? receta(t.servicio_id).map(c => `${c.cantidad} × ${nomP[c.insumo_producto_id] ?? 'insumo'}`).join(' · ') : <span style={{ color: 'var(--red)' }}>sin receta: no se puede armar</span>}
            </div>
          </div>))}
      {edit && <ModalTipo f={edit} servicios={servicios.data ?? []} productos={productos.data ?? []} receta={edit.servicio_id ? receta(edit.servicio_id) : []} onClose={() => setEdit(null)} onListo={async () => { setEdit(null); await Promise.all([tipos.recargar(), consumo.recargar()]) }} />}
    </>
  )
}

function ModalTipo({ f, servicios, productos, receta, onClose, onListo }) {
  const [v, setV] = useState(f)
  const [lineas, setLineas] = useState(() => receta.map(c => ({ insumo: c.insumo_producto_id, cantidad: c.cantidad })))
  const [ocupado, setOcupado] = useState(false)
  const set = (k, x) => setV(a => ({ ...a, [k]: x }))
  const guardar = async () => {
    setOcupado(true)
    try {
      const t = await rpc('kit_tipo_guardar', { p_id: v.id, p_codigo: v.codigo, p_nombre: v.nombre, p_servicio: v.servicio_id, p_precio_referencia: Number(v.precio_referencia) || 0, p_activo: !!v.activo, p_nota: v.nota?.trim() || null })
      if (t.error) throw t.error
      const previos = new Set(receta.map(c => c.insumo_producto_id))
      const nuevos = new Set(lineas.filter(l => l.insumo && Number(l.cantidad) > 0).map(l => l.insumo))
      for (const l of lineas.filter(l => l.insumo && Number(l.cantidad) > 0)) {
        const r = await rpc('ctl_consumo_esperado_guardar', { p_servicio: v.servicio_id, p_insumo: l.insumo, p_cantidad: Number(l.cantidad), p_activo: true })
        if (r.error) throw r.error
      }
      for (const id of previos) if (!nuevos.has(id)) {
        const r = await rpc('ctl_consumo_esperado_guardar', { p_servicio: v.servicio_id, p_insumo: id, p_cantidad: 1, p_activo: false })
        if (r.error) throw r.error
      }
      toast.success('Tipo de kit guardado'); onListo()
    } catch (e) { toast.error(msgError(e)) } finally { setOcupado(false) }
  }
  const valido = v.codigo.trim().length >= 2 && v.nombre.trim() && v.servicio_id
  return (
    <Modal open onClose={onClose} title={v.id ? `Editar ${f.codigo}` : 'Nuevo tipo de kit'} size="wide"
      footer={<><button className="btn o" onClick={onClose} disabled={ocupado}>Cancelar</button><button className="btn" onClick={guardar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : 'Guardar'}</button></>}>
      <div className="grid2">
        <label style={{ fontSize: 12 }}>Código (2 a 5 letras)<br /><input value={v.codigo} onChange={e => set('codigo', e.target.value.toUpperCase())} maxLength={5} style={{ width: '100%' }} aria-label="Código del tipo" disabled={!!v.id} /></label>
        <label style={{ fontSize: 12 }}>Nombre<br /><input value={v.nombre} onChange={e => set('nombre', e.target.value)} style={{ width: '100%' }} aria-label="Nombre del tipo" /></label>
        <label style={{ fontSize: 12 }}>Servicio que cubre<br />
          <select value={v.servicio_id} onChange={e => { set('servicio_id', e.target.value) }} style={{ width: '100%' }} aria-label="Servicio del kit" disabled={!!v.id}>
            <option value="">— Elige el servicio —</option>{servicios.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select></label>
        <label style={{ fontSize: 12 }}>Precio de referencia (si el servicio no tiene precio)<br /><input type="number" min="0" step="0.01" value={v.precio_referencia} onChange={e => set('precio_referencia', e.target.value)} style={{ width: '100%' }} /></label>
      </div>
      <h4 style={{ margin: '12px 0 6px' }}>Receta por kit (consumo esperado del servicio)</h4>
      {lineas.map((l, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6, alignItems: 'center' }}>
          <select value={l.insumo} onChange={e => setLineas(a => a.map((x, j) => (j === i ? { ...x, insumo: e.target.value } : x)))} style={{ flex: 1 }} aria-label={`Insumo ${i + 1}`}>
            <option value="">— Insumo —</option>{productos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
          <input type="number" min="0" step="any" value={l.cantidad} onChange={e => setLineas(a => a.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} style={{ width: 90 }} aria-label={`Cantidad ${i + 1}`} />
          <button type="button" className="btn o sm" onClick={() => setLineas(a => a.filter((_, j) => j !== i))}>Quitar</button>
        </div>))}
      <button type="button" className="btn o sm" onClick={() => setLineas(a => [...a, { insumo: '', cantidad: 1 }])}><Plus size={12} style={{ verticalAlign: -2 }} /> Agregar insumo</button>
      {!productos.length && <div style={{ fontSize: 12, color: '#d97706', marginTop: 6 }}>No hay productos de tipo «insumo clínico»: da de alta los insumos en Inventario primero.</div>}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 10, fontSize: 13 }}><input type="checkbox" checked={!!v.activo} onChange={e => set('activo', e.target.checked)} /> Tipo activo</label>
    </Modal>
  )
}
