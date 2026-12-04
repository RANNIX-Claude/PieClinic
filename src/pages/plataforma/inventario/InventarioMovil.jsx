// Inventario móvil: pantalla del INVENTARISTA (y de Administración para probarla). Escanear o teclear el código → hoja con existencia contada,
// precio que se ve en el anaquel (queda como PROPUESTA; Administración lo aprueba) y FOTO obligatoria → Guardar.
// Producto que no existe → «Producto nuevo» (queda provisional). Todo va por las funciones invm_* (sin costos; solo su sucursal).
// A ciegas (parámetro invm_ciego): no se muestra la existencia registrada.
import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Camera, CameraOff, Minus, Plus, ImagePlus, X, Receipt, PackagePlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { subirFotoMovil } from '../../../lib/plataforma/fotoInventarioMovil'
import { limpiarCodigo, validarCaptura, precioDifiere } from '../../../lib/plataforma/inventarioMovil'
import EscanerCamara from '../../../components/ui/EscanerCamara'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { msgError } from './comun'

const GRANDE = { minHeight: 52, fontSize: 17 }

export default function InventarioMovil() {
  const [ctx, setCtx] = useState(null)
  const [errCtx, setErrCtx] = useState(null)
  const [recientes, setRecientes] = useState([])
  const [codigo, setCodigo] = useState('')
  const [camara, setCamara] = useState(false)
  const [hoja, setHoja] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const campo = useRef(null)

  const cargar = useCallback(async () => {
    const c = await rpc('invm_contexto')
    if (c.error) { setErrCtx(msgError(c.error)); return }
    setCtx(c.data); setErrCtx(null)
    const r = await rpc('invm_mis_capturas', { p_limite: 30 })
    setRecientes(r.data ?? [])
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const abrirCodigo = async texto => {
    const c = limpiarCodigo(texto)
    if (!c || hoja) return
    const r = await rpc('invm_buscar', { p_codigo: c })
    if (r.error) return toast.error(msgError(r.error))
    setCamara(false)
    if (!r.data) return setHoja({ nuevo: true, codigo: c, nombre: '', cantidad: '1', precio: '', fotoArchivo: null })
    const d = r.data
    setHoja({ nuevo: false, codigo: c, id: d.id, nombre: d.nombre, precioLista: d.precio_lista, existenciaSistema: d.existencia_sistema, ciego: d.ciego,
      cantidad: d.ya_contado != null ? String(Number(d.ya_contado)) : '1', precio: d.precio_observado != null ? String(Number(d.precio_observado)) : '',
      fotoPath: d.foto_path ?? null, fotoArchivo: null })
  }
  const enviar = e => { e.preventDefault(); const c = codigo; setCodigo(''); abrirCodigo(c) }

  const guardar = async () => {
    const h = hoja
    const fotoOk = h.fotoArchivo || h.fotoPath
    const err = validarCaptura({ cantidad: h.cantidad, precio: h.precio, foto: fotoOk })
      || (h.nuevo && !h.nombre.trim() ? 'Escribe el nombre del producto.' : null)
    if (err) return toast.error(err)
    setGuardando(true)
    try {
      let ruta = h.fotoPath ?? null
      if (h.fotoArchivo) ruta = await subirFotoMovil(h.fotoArchivo, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' })
      const precio = h.precio === '' ? null : Number(h.precio)
      const r = h.nuevo
        ? await rpc('invm_producto_nuevo', { p_codigo: h.codigo, p_nombre: h.nombre.trim(), p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta })
        : await rpc('invm_guardar', { p_producto: h.id, p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta })
      if (r.error) throw new Error(msgError(r.error))
      toast.success(h.nuevo ? 'Producto nuevo guardado' : (r.data?.precio_en_revision ? 'Guardado · precio en revisión' : 'Guardado'))
      setHoja(null); await cargar()
    } catch (e) { toast.error(e.message || 'No se pudo guardar. Revisa tu conexión y vuelve a intentar.') }
    setGuardando(false)
  }

  if (!ctx && !errCtx) return <div className="pagina"><LoadingSpinner /></div>
  if (errCtx) return <div className="pagina"><PageHeader titulo="Inventario móvil" /><div className="card"><EmptyState title="Todavía no puedes contar" description={errCtx} /></div></div>

  return (
    <div className="pagina">
      <PageHeader titulo={`Contar · ${ctx.sede_nombre ?? ''}`} subtitulo={`${ctx.persona} · ${ctx.contados} productos contados · ${ctx.con_foto} con foto${ctx.ciego ? ' · conteo a ciegas' : ''}`} />
      <div className="card" style={{ display: 'grid', gap: 10 }}>
        <button className={`btn ${camara ? 'red' : ''}`} style={{ ...GRANDE, minHeight: 64, fontSize: 20, fontWeight: 800 }} onClick={() => setCamara(v => !v)} data-testid="invm-escanear">
          {camara ? <><CameraOff size={22} style={{ verticalAlign: -4 }} /> Apagar cámara</> : <><Camera size={22} style={{ verticalAlign: -4 }} /> Escanear</>}
        </button>
        {camara && !hoja && <EscanerCamara onCodigo={abrirCodigo} onError={m => { toast.error(m); setCamara(false) }} />}
        <form onSubmit={enviar} style={{ display: 'flex', gap: 8 }}>
          <input ref={campo} value={codigo} onChange={e => setCodigo(e.target.value)} inputMode="text" placeholder="Código, SKU o escáner" aria-label="Código del producto" style={{ ...GRANDE, flex: 1, padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 8 }} />
          <button className="btn" type="submit" style={GRANDE}>Buscar</button>
        </form>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn ghost" onClick={() => setHoja({ nuevo: true, codigo: `INT-${Date.now().toString(36).toUpperCase()}`, nombre: '', cantidad: '1', precio: '', fotoArchivo: null })}><PackagePlus size={16} style={{ verticalAlign: -3 }} /> Producto sin código</button>
          <Link className="btn ghost" to="/inventario-movil/venta"><Receipt size={16} style={{ verticalAlign: -3 }} /> Reportar venta</Link>
        </div>
      </div>

      <h3 style={{ margin: '18px 4px 8px', fontSize: 15 }}>Lo último que contaste</h3>
      {!recientes.length ? <div className="card"><EmptyState compacto title="Aún no has contado nada" description="Escanea un producto para empezar." /></div> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {recientes.map(c => (
            <div key={c.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
              <div><b>{c.producto}</b>{c.provisional && <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--bd-a-fg)' }}>nuevo</span>}
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{Number(c.cantidad)} pzas{c.precio_observado != null ? ` · precio visto ${moneda(c.precio_observado)}` : ''}{c.foto_path ? ' · con foto' : ' · sin foto'}</div></div>
            </div>
          ))}
        </div>
      )}

      {hoja && <Hoja hoja={hoja} setHoja={setHoja} guardando={guardando} onGuardar={guardar} onCerrar={() => setHoja(null)} />}
    </div>
  )
}

function Hoja({ hoja, setHoja, guardando, onGuardar, onCerrar }) {
  const [vista, setVista] = useState(null)
  useEffect(() => { // vista previa de la foto nueva o de la ya guardada
    let url = null
    if (hoja.fotoArchivo) { url = URL.createObjectURL(hoja.fotoArchivo); setVista(url) }
    else if (hoja.fotoPath) urlFirmada(BUCKETS.invMovil, hoja.fotoPath, 600).then(setVista)
    else setVista(null)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [hoja.fotoArchivo, hoja.fotoPath])
  const cambio = k => e => setHoja({ ...hoja, [k]: e.target.value })
  const paso = d => setHoja({ ...hoja, cantidad: String(Math.max(0, (Number(hoja.cantidad) || 0) + d)) })
  const dif = !hoja.nuevo && hoja.precio !== '' && precioDifiere(hoja.precio, hoja.precioLista)
  return (
    <div role="dialog" aria-modal="true" aria-label="Captura de producto" style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'var(--white)', overflowY: 'auto', padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
        <div>
          {hoja.nuevo
            ? <><div style={{ fontSize: 12, color: 'var(--bd-a-fg)', fontWeight: 700 }}>PRODUCTO NUEVO · código {hoja.codigo}</div>
                <input value={hoja.nombre} onChange={cambio('nombre')} placeholder="Nombre del producto" aria-label="Nombre del producto" style={{ ...GRANDE, width: '100%', marginTop: 6, padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 8 }} /></>
            : <><div style={{ fontSize: 18, fontWeight: 800 }}>{hoja.nombre}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{hoja.ciego ? 'Cuenta a ciegas: no se muestra lo registrado.' : `En el sistema: ${Number(hoja.existenciaSistema ?? 0)} pzas`} · Precio actual: {hoja.precioLista != null ? moneda(hoja.precioLista) : 'sin precio'}</div></>}
        </div>
        <button className="btn ghost" onClick={onCerrar} aria-label="Cerrar"><X size={20} /></button>
      </div>

      <label style={{ display: 'block', fontWeight: 700, margin: '18px 0 6px' }}>Piezas que hay</label>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button className="btn ghost" style={{ ...GRANDE, width: 64 }} onClick={() => paso(-1)} aria-label="Menos"><Minus /></button>
        <input value={hoja.cantidad} onChange={cambio('cantidad')} inputMode="decimal" aria-label="Piezas" style={{ ...GRANDE, flex: 1, textAlign: 'center', fontSize: 26, fontWeight: 800, border: '1.5px solid var(--border)', borderRadius: 8 }} />
        <button className="btn" style={{ ...GRANDE, width: 64 }} onClick={() => paso(1)} aria-label="Más"><Plus /></button>
      </div>

      <label style={{ display: 'block', fontWeight: 700, margin: '18px 0 6px' }}>Precio que ves en el anaquel <span style={{ fontWeight: 400, color: 'var(--muted)' }}>(opcional)</span></label>
      <input value={hoja.precio} onChange={cambio('precio')} inputMode="decimal" placeholder="$" aria-label="Precio visto" style={{ ...GRANDE, width: '100%', padding: '0 12px', border: '1.5px solid var(--border)', borderRadius: 8 }} />
      {dif && <div style={{ fontSize: 12.5, color: 'var(--bd-a-fg)', marginTop: 4 }}>Es distinto al precio actual: queda como propuesta y Administración lo aprueba.</div>}

      <label style={{ display: 'block', fontWeight: 700, margin: '18px 0 6px' }}>Foto del producto</label>
      {vista && <img src={vista} alt="Foto del producto" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 8, background: '#f3f4f6', marginBottom: 8 }} />}
      <label className="btn ghost" style={{ ...GRANDE, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer' }}>
        <ImagePlus size={20} /> {vista ? 'Cambiar foto' : 'Tomar foto'}
        <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) setHoja({ ...hoja, fotoArchivo: f }) }} />
      </label>

      <button className="btn" disabled={guardando} onClick={onGuardar} style={{ ...GRANDE, width: '100%', marginTop: 22, fontWeight: 800 }} data-testid="invm-guardar">{guardando ? 'Guardando…' : 'Guardar'}</button>
    </div>
  )
}
