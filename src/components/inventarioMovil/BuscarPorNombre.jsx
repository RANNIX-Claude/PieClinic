// «No está por ese código: búscalo por nombre» — se abre en cuanto un código escaneado no está en el catálogo (decisión del dueño, 2026-12-15).
// Con 5 sucursales capturando a la vez, lo más probable es que otra sucursal ya lo haya dado de alta o que el código venga mal leído:
// PRIMERO se busca por nombre (invm_buscar_nombre, por palabras sueltas) y por código casi igual (invm_parecidos); dar de alta un producto
// nuevo es la ÚLTIMA opción. «Leer el nombre de la etiqueta» toma una foto y lee el texto en el celular (tesseract.js, sin IA) para buscar.
// Lo usan la app instalable (/inv/) y la pantalla web del inventario móvil; estilos de HojaCaptura (prefijo hcm-).
import { useEffect, useRef, useState } from 'react'
import { CSS_HCM } from './HojaCaptura.jsx'
import { leerFotoProducto } from '../../lib/ocrProducto.js'

const moneda = n => (n == null ? null : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }))

export default function BuscarPorNombre({ codigo, rpc, ocupado = false, error = null, onElegir, onNuevo, onCancelar }) {
  const [texto, setTexto] = useState('')
  const [lista, setLista] = useState(null)        // resultados por nombre
  const [porCodigo, setPorCodigo] = useState([])  // código casi igual (el 7 que se pierde, ceros, prefijo del lector)
  const [buscando, setBuscando] = useState(false)
  const [leyendo, setLeyendo] = useState(null)    // avance de la lectura de la etiqueta (0–100) o null
  const [sugeridos, setSugeridos] = useState([])  // nombres leídos de la etiqueta
  const [errLocal, setErrLocal] = useState(null)
  const foto = useRef(null), vuelta = useRef(0)
  const interno = /^INT-/i.test(String(codigo ?? ''))

  useEffect(() => {
    if (interno || !codigo) return
    rpc('invm_parecidos', { p_codigo: codigo }).then(r => { if (!r.error) setPorCodigo((r.data ?? []).filter(p => p.motivo === 'Código casi igual')) })
  }, [codigo, interno, rpc])

  const buscar = async t => {
    const q = String(t ?? '').trim()
    if (q.length < 3) { setLista(null); return }
    const mia = ++vuelta.current
    setBuscando(true); setErrLocal(null)
    const r = await rpc('invm_buscar_nombre', { p_texto: q, p_limite: 15 })
    if (mia !== vuelta.current) return   // ya se escribió otra cosa
    setBuscando(false)
    if (r.error) { setErrLocal(r.error.message || 'No se pudo buscar.'); setLista([]) } else setLista(r.data ?? [])
  }
  // busca mientras se escribe (con una pausa corta para no buscar letra por letra)
  useEffect(() => { const t = setTimeout(() => buscar(texto), 350); return () => clearTimeout(t) }, [texto])   // eslint-disable-line react-hooks/exhaustive-deps

  const leerEtiqueta = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setLeyendo(0); setErrLocal(null)
    try {
      const r = await leerFotoProducto(f, { alAvanzar: setLeyendo })
      const nombres = [...new Set([...(r.nombres ?? []), ...(r.lineas ?? [])])].filter(Boolean).slice(0, 5)
      setSugeridos(nombres)
      if (nombres[0]) setTexto(nombres[0]); else setErrLocal('No se alcanzó a leer el nombre. Escríbelo o toma la foto más de cerca.')
    } catch { setErrLocal('No se pudo leer la etiqueta. Escribe el nombre.') }
    setLeyendo(null)
  }

  const tarjeta = (p, motivo) => (
    <div key={p.id} className="hcm-paso" style={{ marginTop: 10 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 16, flex: 1 }}>{p.nombre}</b>
        {motivo && <span className="hcm-chip" style={{ background: '#fee2e2', color: '#991b1b' }}>{motivo}</span>}
        {p.estado === 'provisional' && <span className="hcm-chip">alta reciente</span>}
      </div>
      <div className="hcm-sub">{[p.codigo || p.sku, p.marca, p.talla && `talla ${p.talla}`, p.color, p.modelo && `modelo ${p.modelo}`, moneda(p.precio_lista) && `precio ${moneda(p.precio_lista)}`].filter(Boolean).join(' · ')}</div>
      {p.capturado_en && <div className="hcm-sub">Ya se capturó en: <b>{p.capturado_en}</b></div>}
      <button type="button" className="hcm-b bloque" style={{ marginTop: 8 }} disabled={ocupado} onClick={() => onElegir(p)}>Sí, es este</button>
    </div>)

  const vistos = new Set(porCodigo.map(p => p.id))
  return (
    <div className="hcm" style={{ zIndex: 65 }} role="dialog" aria-modal="true" aria-label="Buscar el producto por nombre">
      <style>{CSS_HCM}</style>
      <div className="hcm-in">
        <div className="hcm-top"><h2>No está por ese código</h2><button type="button" className="hcm-x" aria-label="Cancelar" onClick={onCancelar} disabled={ocupado}>✕</button></div>
        <div className="hcm-av am">
          {interno ? 'Antes de darlo de alta, búscalo por nombre: ' : <>El código <b>{codigo}</b> no está en el catálogo. Búscalo por nombre: </>}
          puede que otra sucursal ya lo haya dado de alta o que el código se haya leído mal. Si lo encuentras, elígelo{interno ? '' : ' y se le agrega este código'}.
        </div>
        {(error || errLocal) && <div className="hcm-av rojo" role="alert">{error || errLocal}</div>}

        {porCodigo.length > 0 && <>
          <h3 style={{ margin: '12px 0 0', fontSize: 15 }}>Con un código casi igual</h3>
          {porCodigo.map(p => tarjeta(p, 'Código casi igual'))}
        </>}

        <div className="hcm-paso" style={{ marginTop: 12 }}>
          <label htmlFor="bpn-texto" style={{ fontWeight: 700 }}>Nombre, marca o modelo</label>
          <input id="bpn-texto" autoFocus value={texto} onChange={e => setTexto(e.target.value)} placeholder="Ej. faja lumbar, rodillera medipar" style={{ width: '100%', minHeight: 48, fontSize: 17, marginTop: 6, padding: '0 10px', boxSizing: 'border-box' }} />
          <button type="button" className="hcm-b o bloque" style={{ marginTop: 8 }} disabled={ocupado || leyendo != null} onClick={() => foto.current?.click()}>
            {leyendo != null ? `Leyendo la etiqueta… ${leyendo}%` : '📷 Leer el nombre de la etiqueta'}
          </button>
          <input ref={foto} type="file" accept="image/*" capture="environment" hidden onChange={leerEtiqueta} />
          {sugeridos.length > 1 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {sugeridos.map(s => <button key={s} type="button" className="hcm-chip" style={{ border: 0, cursor: 'pointer', fontSize: 14, padding: '6px 10px', fontWeight: s === texto ? 800 : 400 }} onClick={() => setTexto(s)}>{s}</button>)}
          </div>}
        </div>

        {buscando && <p className="hcm-sub">Buscando…</p>}
        {!buscando && lista && !lista.filter(p => !vistos.has(p.id)).length && texto.trim().length >= 3 && <p className="hcm-sub">No hay productos con «{texto.trim()}». Prueba con otra palabra (la marca o el tipo: faja, rodillera, plantilla…).</p>}
        {(lista ?? []).filter(p => !vistos.has(p.id)).map(p => tarjeta(p))}

        <button type="button" className="hcm-b o bloque" style={{ marginTop: 16 }} disabled={ocupado} onClick={() => onNuevo(texto.trim())}>No lo encuentro: darlo de alta como producto nuevo</button>
        <button type="button" className="hcm-b o bloque sm" style={{ marginTop: 8 }} disabled={ocupado} onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}
