// Inventario móvil: pantalla del INVENTARISTA (y de Administración para probarla). Escanear o teclear el código → hoja de captura compartida
// con la app instalable (HojaCaptura): producto existente con todos sus atributos para comparar; producto nuevo con Paso 1 foto de frente,
// Paso 2 foto de atrás, Paso 3 validar datos (talla y precio obligatorios). Lo que no cuadra se avisa y, si se guarda así, queda marcado.
// Todo va por las funciones invm_* (sin costos; solo su sucursal). A ciegas (parámetro invm_ciego): no se muestra la existencia registrada.
import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Camera, CameraOff, Receipt, PackagePlus, Timer, ListChecks } from 'lucide-react'
import { Link } from 'react-router-dom'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { subirFotoMovil } from '../../../lib/plataforma/fotoInventarioMovil'
import { limpiarCodigo, hojaExistente } from '../../../lib/plataforma/inventarioMovil'
import { faltantes, errorFormato } from '../../../lib/plataforma/capturaMovil'
import HojaCaptura from '../../../components/inventarioMovil/HojaCaptura'
import Productividad from '../../../components/inventarioMovil/Productividad'
import EscanerCamara from '../../../components/ui/EscanerCamara'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import ResumenCaptura from '../../../components/inventarioMovil/ResumenCaptura.jsx'
import MisProductos from '../../../components/inventarioMovil/MisProductos.jsx'
import SedeDeTrabajo from '../../../components/inventarioMovil/SedeDeTrabajo.jsx'
import CedulaCaptura from '../../../components/inventarioMovil/CedulaCaptura.jsx'
import ParecidosAlta from '../../../components/inventarioMovil/ParecidosAlta.jsx'
import BuscarPorNombre from '../../../components/inventarioMovil/BuscarPorNombre.jsx'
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
  const [proveedores, setProveedores] = useState([])
  const [listas, setListas] = useState(null)
  const [verRitmo, setVerRitmo] = useState(false)
  const [cedula, setCedula] = useState(null)
  const [verResumen, setVerResumen] = useState(false)
  const [verProductos, setVerProductos] = useState(false)
  const [resumen, setResumen] = useState(null)
  const [parecidos, setParecidos] = useState(null)   // antes de dar de alta: productos del catálogo que se parecen (455)
  const [busqueda, setBusqueda] = useState(null)     // código que no está (o producto sin código): PRIMERO se busca por nombre (456)
  const campo = useRef(null)

  const cargar = useCallback(async () => {
    const c = await rpc('invm_contexto')
    if (c.error) { setErrCtx(msgError(c.error)); return }
    setCtx(c.data); setErrCtx(null)
    const r = await rpc('invm_mis_capturas', { p_limite: 30 })
    setRecientes(r.data ?? [])
    rpc('invm_resumen').then(x => setResumen(x.error ? { error: msgError(x.error) } : x.data))
    rpc('invm_proveedores').then(p => { if (!p.error) setProveedores(p.data ?? []) })
    rpc('invm_listas').then(async p => { if (!p.error) { const k = await rpc('invm_categorias'); setListas({ ...p.data, categorias: k.error ? [] : (k.data ?? []) }) } })
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const abrirCodigo = async texto => {
    const c = limpiarCodigo(texto)
    if (!c || hoja) return
    const r = await rpc('invm_buscar', { p_codigo: c })
    if (r.error) return toast.error(msgError(r.error))
    setCamara(false)
    if (!r.data) return setBusqueda({ codigo: c })   // no está: primero se busca por nombre; el alta como nuevo es la última opción
    setHoja(hojaExistente(r.data, c))
  }
  const revisarParecidos = async (h, inc) => {
    const r = await rpc('invm_parecidos', { p_codigo: h.codigo, p_nombre: h.nombre?.trim() || null, p_talla: h.talla?.trim() || null, p_marca: h.fabricante?.trim() || null, p_precio: h.precio === '' || h.precio == null ? null : Number(h.precio) })
    if (r.error || !(r.data ?? []).length) return false
    setParecidos({ lista: r.data, inc }); return true
  }
  const elegirParecido = async p => {
    const h = hoja; setParecidos(x => ({ ...x, ocupado: true, error: null }))
    let nota = ''
    if (!/^INT-/i.test(h.codigo) && h.codigo !== p.codigo && h.codigo !== p.sku) {
      const l = await rpc('invm_ligar_codigo', { p_producto: p.id, p_codigo: h.codigo })
      nota = l.error ? ` (el código leído no se le agregó: ${msgError(l.error)})` : ` y se le agregó el código ${h.codigo}`
    }
    const r = await rpc('invm_buscar', { p_codigo: p.sku })
    if (r.error || !r.data) return setParecidos(x => ({ ...x, ocupado: false, error: r.error ? msgError(r.error) : 'No se pudo abrir ese producto.' }))
    setParecidos(null); setHoja(hojaExistente(r.data, p.codigo || p.sku, h))
    toast(`Se usa «${p.nombre}» del catálogo${nota}. Revisa las piezas y el precio, y guarda.`, { icon: 'ℹ️' })
  }
  // «Sí, es este» en la búsqueda por nombre: se le liga el código escaneado (si es real) y se abre su hoja.
  const ligar = async p => {
    const c = busqueda.codigo, interno = /^INT-/i.test(c)
    setBusqueda(b => ({ ...b, ocupado: true, error: null }))
    if (!interno && c !== p.codigo && c !== p.sku) {
      const l = await rpc('invm_ligar_codigo', { p_producto: p.id, p_codigo: c })
      if (l.error) return setBusqueda(b => ({ ...b, ocupado: false, error: msgError(l.error) }))
    }
    const r = await rpc('invm_buscar', { p_codigo: interno ? p.sku : c })
    if (r.error || !r.data) return setBusqueda(b => ({ ...b, ocupado: false, error: r.error ? msgError(r.error) : 'No se pudo abrir ese producto.' }))
    setBusqueda(null); setHoja(hojaExistente(r.data, interno ? (p.codigo || p.sku) : c))
    toast.success(interno ? `Se usa «${p.nombre}» del catálogo` : `Código ligado a «${p.nombre}»`)
  }
  const enviar = e => { e.preventDefault(); const c = codigo; setCodigo(''); abrirCodigo(c) }

  // La hoja ya validó lo obligatorio y confirmó las inconsistencias (inc); aquí se revisa de nuevo por si acaso.
  const guardar = async (inc = [], confirmado = false) => {
    const h = hoja
    const falta = faltantes(h), err = falta.length ? `Falta: ${falta.join(', ')}.` : errorFormato(h)
    if (err) return toast.error(err)
    setGuardando(true)
    if (h.nuevo && !confirmado && await revisarParecidos(h, inc)) { setGuardando(false); return }
    try {
      const subir = async f => { const ruta = await subirFotoMovil(f, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' }); if (ruta?.error) throw new Error(msgError(ruta.error)); return ruta }
      const ruta = h.archivo ? await subir(h.archivo) : h.fotoPath ?? null
      const rutaAtras = h.archivoAtras ? await subir(h.archivoAtras) : h.fotoAtrasPath ?? null
      const precio = h.precio === '' ? null : Number(h.precio)
      const t = v => (v ?? '').trim() || null
      const r = h.nuevo
        ? await rpc('invm_producto_nuevo', { p_codigo: h.codigo, p_nombre: h.nombre.trim(), p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta, p_talla: t(h.talla), p_color: t(h.color),
            p_foto_atras_path: rutaAtras, p_modelo: t(h.modelo), p_descripcion: t(h.descripcion), p_ancho: h.ancho ? Number(h.ancho) : null, p_alto: h.alto ? Number(h.alto) : null, p_proveedor: t(h.proveedor), p_fabricante: t(h.fabricante), p_categoria: t(h.categoria), p_inconsistencias: inc, p_confirmo_nuevo: confirmado })
        : await rpc('invm_guardar', { p_producto: h.id, p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta, p_foto_atras_path: rutaAtras, p_inconsistencias: inc })
      if (r.error) throw new Error(msgError(r.error))
      const base = h.nuevo ? 'Producto nuevo guardado' : (r.data?.precio_en_revision ? 'Guardado · precio en revisión' : 'Guardado')
      if (inc.length) toast(`${base} · marcado con inconsistencia para revisión`, { icon: '⚠️' }); else toast.success(base)
      setHoja(null); await cargar()
    } catch (e) { if (!(h.nuevo && /se parece al de/i.test(e.message || '') && await revisarParecidos(h, inc))) toast.error(e.message || 'No se pudo guardar. Revisa tu conexión y vuelve a intentar.') }
    setGuardando(false)
  }

  if (!ctx && !errCtx) return <div className="pagina"><LoadingSpinner /></div>
  if (errCtx) return <div className="pagina"><PageHeader titulo="Inventario móvil" /><SedeDeTrabajo onCambio={cargar} /><div className="card"><EmptyState title="Todavía no puedes contar" description={errCtx} /></div></div>

  return (
    <div className="pagina">
      <PageHeader titulo={`Contar · ${ctx.sede_nombre ?? ''}`} subtitulo={`${ctx.persona} · ${ctx.contados} productos contados · ${ctx.con_foto} con foto${ctx.ciego ? ' · conteo a ciegas' : ''}`} />
      <SedeDeTrabajo onCambio={cargar} />
      {ctx.complemento && <div role="note" style={{ background: '#fef3c7', color: '#78350f', border: '1px solid #f59e0b', borderRadius: 10, padding: '10px 12px', margin: '0 0 12px', fontSize: 13.5 }}><b>Captura complementaria.</b> El inventario de esta sucursal ya se autorizó: cuenta <b>solo lo que faltó</b>. Lo que captures se suma a lo que ya está cargado.</div>}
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
          <button className="btn ghost" onClick={() => setBusqueda({ codigo: `INT-${Date.now().toString(36).toUpperCase()}` })}><PackagePlus size={16} style={{ verticalAlign: -3 }} /> Producto sin código</button>
          <Link className="btn ghost" to="/inventario-movil/venta"><Receipt size={16} style={{ verticalAlign: -3 }} /> Reportar venta</Link>
          <button className={`btn ${verResumen ? '' : 'ghost'}`} onClick={() => setVerResumen(v => !v)}><ListChecks size={16} style={{ verticalAlign: -3 }} /> Mi resumen</button>
          <button className={`btn ${verProductos ? '' : 'ghost'}`} onClick={() => setVerProductos(v => !v)}><Receipt size={16} style={{ verticalAlign: -3 }} /> Lo que llevo</button>
          <button className={`btn ${verRitmo ? '' : 'ghost'}`} onClick={() => setVerRitmo(v => !v)}><Timer size={16} style={{ verticalAlign: -3 }} /> Mi ritmo</button>
        </div>
      </div>
      {verResumen && <div className="card" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0, fontSize: 15 }}>Mi resumen · lo que llevo contado</h3><ResumenCaptura datos={resumen?.error ? null : resumen} cargando={!resumen} error={resumen?.error} /></div>}
      {verProductos && <div className="card" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0, fontSize: 15 }}>Lo que llevo, producto por producto</h3><MisProductos /></div>}
      {verRitmo && <div className="card" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0, fontSize: 15 }}>Mi ritmo de captura</h3><Productividad /></div>}

      <h3 style={{ margin: '18px 4px 8px', fontSize: 15 }}>Lo último que contaste</h3>
      {!recientes.length ? <div className="card"><EmptyState compacto title="Aún no has contado nada" description="Escanea un producto para empezar." /></div> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {recientes.map(c => (
            <div key={c.id} className="card" role="button" tabIndex={0} title="Ver la cédula del producto" onClick={() => setCedula(c)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCedula(c) } }} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', cursor: 'pointer' }}>
              <div><b>{c.producto}</b>{c.provisional && <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--bd-a-fg)' }}>nuevo</span>}{c.con_inconsistencia && <span title={(c.inconsistencias ?? []).map(i => i.mensaje).join('\n')} style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: '#b45309' }}>⚠ inconsistencia</span>}
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{Number(c.cantidad)} pzas{c.precio_observado != null ? ` · precio visto ${moneda(c.precio_observado)}` : ''}{c.foto_path ? ' · con foto' : ' · sin foto'}</div></div><span style={{ color: 'var(--muted)', fontSize: 22 }} aria-hidden="true">›</span>
            </div>
          ))}
        </div>
      )}

      {cedula && <CedulaCaptura c={cedula} onCerrar={() => setCedula(null)} onCorregir={x => { setCedula(null); abrirCodigo(x.codigo || x.sku) }} />}
      {hoja && <HojaCaptura hoja={hoja} setHoja={setHoja} guardando={guardando} onGuardar={guardar} onCerrar={() => setHoja(null)} proveedores={proveedores} listas={listas} />}
      {hoja && parecidos && <ParecidosAlta codigo={hoja.codigo} nombre={hoja.nombre} lista={parecidos.lista} ocupado={parecidos.ocupado || guardando} error={parecidos.error}
        onElegir={elegirParecido} onEsNuevo={() => { const inc = parecidos.inc; setParecidos(null); guardar(inc, true) }} onCancelar={() => setParecidos(null)} />}
      {busqueda && !hoja && <BuscarPorNombre codigo={busqueda.codigo} rpc={rpc} ocupado={busqueda.ocupado} error={busqueda.error} onElegir={ligar}
        onNuevo={nombre => { setHoja({ ...hojaNueva(busqueda.codigo), nombre }); setBusqueda(null) }} onCancelar={() => setBusqueda(null)} />}
    </div>
  )
}

const hojaNueva = codigo => ({ nuevo: true, codigo, nombre: '', talla: '', color: '', modelo: '', proveedor: '', fabricante: '', categoria: '', descripcion: '', cantidad: '1', precio: '', archivo: null, archivoAtras: null })
