// «Complemento de inventario» (pedido del dueño, 2026-12-23; migración 564): Administración agrega desde el celular lo que una sucursal no dio de alta.
// Es la misma captura del inventario inicial (escáner, fotos, piezas y precio), con otra regla: SE APLICA AL INSTANTE, sin autorización.
//   · Al leer el código se dice si el producto está o no en el catálogo. No está → se da de alta y entra con las piezas de esta sucursal.
//     Ya está → solo se ponen las piezas de esta sucursal.
// Todo va por inv_complemento_* (solo administrador). Lo usan la web (/inventario-movil/complemento) y la app instalable (/inv/): sin toast ni router.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, CameraOff, PackagePlus } from 'lucide-react'
import { rpc, esVistaInexistente } from '../../lib/api.js'
import { subirFotoMovil } from '../../lib/plataforma/fotoInventarioMovil.js'
import { limpiarCodigo } from '../../lib/plataforma/inventarioMovil.js'
import { faltantes, errorFormato } from '../../lib/plataforma/capturaMovil.js'
import { hojaComplemento, hojaNuevaComplemento, argumentosAplicar, resumenAplicado } from '../../lib/plataforma/complementoInventario.js'
import EscanerCamara from '../ui/EscanerCamara.jsx'
import HojaCaptura from './HojaCaptura.jsx'
import ParecidosAlta from './ParecidosAlta.jsx'
import BuscarPorNombre from './BuscarPorNombre.jsx'

const RECUERDA = 'pf-complemento-sede'
const moneda = n => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
const hora = f => new Date(f).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const COLOR = { ok: ['#ecfdf3', '#14532d'], rojo: ['#fef2f2', '#991b1b'], info: ['#eff6ff', '#1e3a8a'] }
const noAplicada = e => esVistaInexistente(e) || e?.code === 'PGRST202' || /could not find the function/i.test(e?.message ?? '')
const texto = e => (noAplicada(e) ? 'Esta función aún no está disponible en este ambiente (falta la migración 564).'
  : /failed to fetch|networkerror|load failed/i.test(e?.message ?? '') ? 'Falló la conexión. No se perdió lo capturado: revisa tu señal y vuelve a intentar.' : e?.message || 'No se pudo completar.')

function Aviso({ tipo, children }) {
  const [fondo, letra] = COLOR[tipo]
  return <div role={tipo === 'rojo' ? 'alert' : 'status'} style={{ background: fondo, color: letra, borderRadius: 10, padding: '10px 12px', margin: '0 0 12px', fontSize: 14 }}>{children}</div>
}

export default function Complemento({ sedeInicial = null, conTitulo = false, onAplicado = null }) {
  const [sedes, setSedes] = useState(null)
  const [sede, setSede] = useState('')
  const [org, setOrg] = useState(null)
  const [listas, setListas] = useState(null)
  const [ultimos, setUltimos] = useState([])
  const [codigo, setCodigo] = useState('')
  const [camara, setCamara] = useState(false)
  const [aviso, setAviso] = useState(null)          // { tipo, texto } en la pantalla
  const [avisoHoja, setAvisoHoja] = useState(null)  // lo mismo, dentro de la hoja de captura
  const [hoja, setHoja] = useState(null)
  const [busqueda, setBusqueda] = useState(null)
  const [parecidos, setParecidos] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const enCurso = useRef(false)
  const actual = sedes?.find(s => s.id === sede)

  useEffect(() => {
    rpc('inv_complemento_sedes').then(r => {
      if (r.error) { setAviso({ tipo: 'rojo', texto: texto(r.error) }); return setSedes([]) }
      const l = r.data ?? []; setSedes(l)
      let recordada = null; try { recordada = localStorage.getItem(RECUERDA) } catch { /* sin almacenamiento */ }
      setSede([sedeInicial, recordada].find(id => id && l.some(s => s.id === id && !s.bloqueo)) ?? '')
    })
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps

  // Las mismas consultas de la captura móvil, para la sucursal elegida.
  const leer = useCallback((que, args = {}) => rpc('inv_complemento_leer', { p_sede: sede, p_que: que, p_args: args }), [sede])
  const verUltimos = useCallback(async () => { const r = await leer('ultimos'); if (!r.error) setUltimos(r.data ?? []) }, [leer])
  useEffect(() => {
    if (!sede) { setUltimos([]); return }
    verUltimos()
    leer('invm_listas').then(r => { if (!r.error) { setListas(r.data); setOrg(r.data?.org ?? null) } })
  }, [sede, leer, verUltimos])
  const elegirSede = id => { setSede(id); setAviso(null); setCamara(false); try { localStorage.setItem(RECUERDA, id) } catch { /* sin almacenamiento */ } }

  // Abre la hoja de un producto del catálogo o dice por qué no se puede.
  const abrir = (d, extra = {}) => {
    if (d.pausado) { setAviso({ tipo: 'rojo', texto: `«${d.nombre}» está en el catálogo, pero pausado. Actívalo en Productos antes de ponerle piezas.` }); return false }
    if (d.bloqueo) { setAviso({ tipo: 'rojo', texto: `«${d.nombre}»: ${d.bloqueo}.` }); return false }
    setAviso(null); setHoja(hojaComplemento(d, extra))
    setAvisoHoja({ tipo: 'ok', texto: extra.nota ?? 'Ya está en el catálogo: solo pon las piezas que hay en esta sucursal.' })
    return true
  }
  const abrirCodigo = async t => {
    const c = limpiarCodigo(t)
    if (!c || hoja || busqueda || enCurso.current) return
    enCurso.current = true; setBuscando(true); setAviso(null)
    const r = await leer('invm_buscar', { p_codigo: c })
    enCurso.current = false; setBuscando(false)
    if (r.error) return setAviso({ tipo: 'rojo', texto: texto(r.error) })
    setCamara(false)
    if (!r.data) return setBusqueda({ codigo: c })   // no está: primero se busca por nombre; darlo de alta es la última opción
    abrir(r.data, { codigo: c })
  }
  const elegirDelCatalogo = async (p, leido, previo) => {
    const r = await leer('invm_buscar', { p_codigo: p.sku })
    if (r.error || !r.data) return r.error ? texto(r.error) : 'No se pudo abrir ese producto.'
    const ligar = /^INT-/i.test(leido) || leido === p.codigo || leido === p.sku ? null : leido
    abrir(r.data, { codigo: p.codigo || p.sku, ligar, previo, nota: `Se usa «${p.nombre}» del catálogo${ligar ? ` y se le agregará el código ${ligar}` : ''}. Revisa piezas y precio.` })
    return null
  }
  const elegirBusqueda = async p => {
    setBusqueda(b => ({ ...b, ocupado: true, error: null }))
    const error = await elegirDelCatalogo(p, busqueda.codigo, null)
    setBusqueda(b => (error ? { ...b, ocupado: false, error } : null))
  }
  const elegirParecido = async p => {
    setParecidos(x => ({ ...x, ocupado: true, error: null }))
    const previo = hoja
    const error = await elegirDelCatalogo(p, previo.codigo, previo)
    if (error) return setParecidos(x => ({ ...x, ocupado: false, error }))
    setParecidos(null)
  }
  const revisarParecidos = async (h, inc) => {
    const r = await leer('invm_parecidos', { p_codigo: h.codigo, p_nombre: h.nombre?.trim() || null, p_talla: h.talla?.trim() || null, p_marca: h.fabricante?.trim() || null, p_precio: Number(h.precio) || null })
    if (r.error || !(r.data ?? []).length) return false
    setParecidos({ lista: r.data, inc }); return true
  }

  const aplicar = async (inc = [], confirmado = false) => {
    if (enCurso.current) return
    const h = hoja, falta = faltantes(h), err = falta.length ? `Falta: ${falta.join(', ')}.` : errorFormato(h)
    if (err) return setAvisoHoja({ tipo: 'rojo', texto: err })
    enCurso.current = true; setGuardando(true); setAvisoHoja(null)
    try {
      if (h.nuevo && !confirmado && await revisarParecidos(h, inc)) return
      // La foto ya subida se conserva en la hoja: si algo falla después, el reintento no la sube otra vez.
      const subir = async (archivo, ruta, campo) => {
        if (!archivo) return ruta ?? null
        if (h.subidas?.[campo]?.archivo === archivo) return h.subidas[campo].ruta
        const nueva = await subirFotoMovil(archivo, { org, sede, carpeta: 'complemento' })
        h.subidas = { ...h.subidas, [campo]: { archivo, ruta: nueva } }; setHoja(x => x && ({ ...x, subidas: h.subidas }))
        return nueva
      }
      const frente = await subir(h.archivo, h.fotoPath, 'frente'), atras = await subir(h.archivoAtras, h.fotoAtrasPath, 'atras')
      const r = await rpc('inv_complemento_aplicar', argumentosAplicar(h, { sede, frente, atras, inc, confirmado }))
      if (r.error) throw r.error
      setHoja(null); setAviso({ tipo: 'ok', texto: resumenAplicado(r.data, actual?.nombre) })
      verUltimos(); onAplicado?.()
    } catch (e) {
      if (!(h.nuevo && /se parece al de/i.test(e.message || '') && await revisarParecidos(h, inc))) setAvisoHoja({ tipo: 'rojo', texto: texto(e) })
      document.querySelector('.hcm')?.scrollTo({ top: 0, behavior: 'smooth' })
    } finally { enCurso.current = false; setGuardando(false) }
  }

  const buscarRpc = useMemo(() => (fn, args) => leer(fn, args), [leer])
  if (!sedes) return <div className="card">Cargando…</div>
  const fila = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }
  const grande = { minHeight: 52, fontSize: 17 }
  return (
    <div>
      {conTitulo && <h2>Complemento de inventario</h2>}
      <div className="card" style={{ marginBottom: 12 }}>
        <label htmlFor="cmp-sede" style={{ display: 'block', fontWeight: 800, fontSize: 14, marginBottom: 6 }}>📍 Sucursal donde está el producto</label>
        <select id="cmp-sede" value={sede} onChange={e => elegirSede(e.target.value)} style={{ width: '100%', minHeight: 48, fontSize: 16, padding: '0 10px', borderRadius: 10, border: '1.5px solid var(--bd, var(--border, #d1d5db))', background: 'var(--card, var(--white, #fff))', color: 'inherit' }}>
          <option value="">— Elige la sucursal —</option>
          {sedes.map(s => <option key={s.id} value={s.id} disabled={!!s.bloqueo}>{s.nombre}{s.bloqueo ? ' (inventario inicial abierto)' : ''}</option>)}
        </select>
        {sedes.some(s => s.bloqueo) && <div style={{ fontSize: 12.5, marginTop: 6, opacity: .75 }}>Donde el inventario inicial sigue abierto, el producto se captura en «Contar».</div>}
      </div>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}

      {sede && <>
        <div className="card" style={{ display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 13.5 }}>Lee el código: te digo si ya está en el catálogo. Lo que guardes <b>se aplica de inmediato</b> al inventario de {actual?.nombre}.</div>
          <button className={`btn ${camara ? 'red' : ''}`} style={{ ...fila, minHeight: 64, fontSize: 20, fontWeight: 800 }} onClick={() => setCamara(v => !v)} data-testid="cmp-escanear">
            {camara ? <><CameraOff size={22} /> Apagar cámara</> : <><Camera size={22} /> Escanear</>}
          </button>
          {camara && !hoja && !busqueda && <EscanerCamara onCodigo={abrirCodigo} onError={m => { setAviso({ tipo: 'rojo', texto: m }); setCamara(false) }} />}
          <form onSubmit={e => { e.preventDefault(); const c = codigo; setCodigo(''); abrirCodigo(c) }} style={{ display: 'flex', gap: 8 }}>
            <input value={codigo} onChange={e => setCodigo(e.target.value)} placeholder="Código o SKU" aria-label="Código del producto" autoComplete="off" style={{ ...grande, flex: 1, minWidth: 0, padding: '0 12px', border: '1.5px solid var(--bd, var(--border))', borderRadius: 8 }} />
            <button className="btn" type="submit" style={grande} disabled={buscando || !codigo.trim()}>{buscando ? 'Buscando…' : 'Buscar'}</button>
          </form>
          <button className="btn ghost o" style={{ ...fila, minHeight: 48 }} onClick={() => { setAviso(null); setCamara(false); setBusqueda({ codigo: `INT-${Date.now().toString(36).toUpperCase()}` }) }}><PackagePlus size={16} /> Producto sin código</button>
        </div>

        <h3 style={{ margin: '18px 4px 8px', fontSize: 15 }}>Lo último que se agregó aquí</h3>
        {!ultimos.length ? <div className="card" style={{ fontSize: 14 }}>Todavía no se ha complementado nada en esta sucursal.</div> : (
          <div style={{ display: 'grid', gap: 8 }}>
            {ultimos.map(u => (
              <div key={u.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', margin: 0 }}>
                <div style={{ minWidth: 0 }}><b>{u.producto}</b>{u.nuevo && <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: '#166534' }}>nuevo</span>}
                  <div style={{ fontSize: 12, opacity: .75 }}>{u.codigo} · {moneda(u.precio)} · {hora(u.cuando)} · {u.quien}</div></div>
                <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><b style={{ fontSize: 18 }}>{u.piezas}</b><div style={{ fontSize: 11, opacity: .75 }}>{u.antes !== 0 ? `antes ${u.antes}` : u.piezas === 1 ? 'pieza' : 'piezas'}</div></div>
              </div>
            ))}
          </div>
        )}
      </>}

      {hoja && <HojaCaptura key={hoja.clave} hoja={hoja} setHoja={setHoja} aviso={avisoHoja} guardando={guardando} onGuardar={aplicar} onCerrar={() => setHoja(null)} listas={listas} sucursal={actual?.nombre} />}
      {hoja && parecidos && <ParecidosAlta codigo={hoja.codigo} nombre={hoja.nombre} lista={parecidos.lista} ocupado={parecidos.ocupado || guardando} error={parecidos.error}
        onElegir={elegirParecido} onEsNuevo={() => { const { inc } = parecidos; setParecidos(null); aplicar(inc, true) }} onCancelar={() => setParecidos(null)} />}
      {busqueda && !hoja && <BuscarPorNombre codigo={busqueda.codigo} rpc={buscarRpc} ocupado={busqueda.ocupado} error={busqueda.error} onElegir={elegirBusqueda}
        onNuevo={nombre => { setHoja(hojaNuevaComplemento(busqueda.codigo, nombre)); setAvisoHoja({ tipo: 'info', texto: 'No está en el catálogo: se dará de alta como producto nuevo, con las piezas de esta sucursal.' }); setBusqueda(null) }} onCancelar={() => setBusqueda(null)} />}
    </div>
  )
}
