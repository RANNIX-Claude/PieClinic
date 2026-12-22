// Buscador incremental de artículos de la sucursal de origen (Traspasos › Nuevo traspaso). Reemplaza el combo con todo el catálogo.
// Busca en el servidor (RPC traspaso_buscar_articulos, migración 485) mientras se escribe: 300 ms de pausa, mínimo 2 caracteres, código/modelo/nombre,
// sin mayúsculas ni acentos, SOLO con existencia en la sucursal de origen; existencia y precio son los de esa sucursal. Mouse o flechas + Enter.
// Dos presentaciones: 'lista' (desplegable bajo la caja) y 'panel' (la lista siempre visible, ocupa el alto que le den; cada clic agrega al paquete y el
// texto de búsqueda se conserva para poder agregar varias tallas o colores seguidos).
import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { DEBOUNCE_MS, MAX_PANEL, MAX_VISIBLES, moverResaltado, puedeBuscar, textoConteo, textoExplorar } from '../../../lib/plataforma/buscarArticulos'
import { qty } from './comun'

const BuscadorArticulos = forwardRef(function BuscadorArticulos({ sedeId, sedeNombre, enLista = {}, restantes = null, onSeleccionar, onNoEsta, version = 0, disabled, modo: presentacion = 'lista' }, ref) {
  const idLista = useId()
  const entrada = useRef(null)
  const lista = useRef(null)
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState({ cargando: false, total: 0, filas: [], error: null, buscado: '', modo: 'buscar' })
  const [activo, setActivo] = useState(-1)
  const panel = presentacion === 'panel'
  const [abierto, setAbierto] = useState(panel)
  useImperativeHandle(ref, () => ({ enfocar: () => entrada.current?.focus() }), [])

  // Con 2+ letras busca (con pausa); con la caja vacía y abierta EXPLORA: lista una muestra de lo que hay con existencia en el origen (488).
  // Si llega otra letra antes de que responda la anterior, se ignora esa respuesta.
  useEffect(() => {
    if (!sedeId) { setEstado({ cargando: false, total: 0, filas: [], error: null, buscado: '', modo: 'buscar' }); setActivo(-1); return undefined }
    if (!abierto) return undefined
    const modo = puedeBuscar(texto) ? 'buscar' : 'explorar'
    let vivo = true
    setEstado(e => (e.modo === modo ? { ...e, cargando: true } : { cargando: true, total: 0, filas: [], error: null, buscado: '', modo }))
    const t = setTimeout(async () => {
      const { data, error } = await rpc('traspaso_buscar_articulos', { p_sede: sedeId, p_texto: modo === 'buscar' ? texto.trim() : '', p_limite: panel ? MAX_PANEL : MAX_VISIBLES, p_explorar: modo === 'explorar', p_desde: 0 })
      if (!vivo) return
      setEstado({ cargando: false, total: data?.total ?? 0, filas: data?.filas ?? [], error: error ? (error.message || 'No se pudo buscar') : null, buscado: modo === 'buscar' ? texto.trim() : '', modo })
      setActivo(modo === 'buscar' && data?.filas?.length ? 0 : -1)   // al explorar no se resalta nada: Enter con la caja vacía no agrega por accidente
    }, modo === 'buscar' ? DEBOUNCE_MS : 0)
    return () => { vivo = false; clearTimeout(t) }
  }, [texto, sedeId, abierto, panel, version])   // version: cambia cuando se da de alta un artículo, para volver a consultar

  // al cambiar de sucursal de origen se limpia
  useEffect(() => { setTexto(''); setAbierto(panel) }, [sedeId, panel])
  useEffect(() => { lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [activo])

  // Panel: la lista se recorre completa de 50 en 50 (al llegar al final del panel o con «Mostrar más»); el orden del servidor es estable.
  const [cargandoMas, setCargandoMas] = useState(false)
  const cargarMas = async () => {
    if (!panel || cargandoMas || estado.cargando || estado.filas.length >= estado.total) return
    const modo = estado.modo, buscado = estado.buscado, desde = estado.filas.length
    setCargandoMas(true)
    const { data, error } = await rpc('traspaso_buscar_articulos', { p_sede: sedeId, p_texto: modo === 'buscar' ? buscado : '', p_limite: MAX_PANEL, p_explorar: modo === 'explorar', p_desde: desde })
    setCargandoMas(false)
    setEstado(e => (e.modo !== modo || e.buscado !== buscado || e.filas.length !== desde || error ? e : { ...e, total: data?.total ?? e.total, filas: [...e.filas, ...(data?.filas ?? [])] }))
  }
  const alDesplazar = e => { const el = e.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) cargarMas() }
  const faltan = Math.max(estado.total - estado.filas.length, 0)

  const elegir = f => {
    if (!f) return
    onSeleccionar(f)
    if (!panel) { setTexto(''); setAbierto(false); setActivo(-1) }
    entrada.current?.focus()
  }
  const alTeclear = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAbierto(true); setActivo(a => moverResaltado(a, estado.filas.length, e.key === 'ArrowDown' ? 1 : -1)) }
    else if (e.key === 'Enter') { if (abierto && estado.filas[activo]) { e.preventDefault(); elegir(estado.filas[activo]) } }
    else if (e.key === 'Escape') { if (abierto && !panel) { e.stopPropagation(); setAbierto(false) } else if (panel && texto) { e.stopPropagation(); setTexto('') } }
  }

  const buscando = puedeBuscar(texto)
  const explorando = !buscando && estado.modo === 'explorar'
  const sinCoincidencias = buscando && !estado.cargando && !estado.error && estado.modo === 'buscar' && estado.buscado === texto.trim() && estado.total === 0
  const conteo = panel
    ? (estado.total ? `${estado.total.toLocaleString('es-MX')} ${estado.total === 1 ? 'artículo' : 'artículos'}${explorando ? ' con existencia' : ' encontrados'}${faltan > 0 ? ` · viendo ${estado.filas.length.toLocaleString('es-MX')}` : ''}` : '')
    : explorando ? textoExplorar(estado.total, estado.filas.length) : textoConteo(estado.total, estado.filas.length)
  return (
    <div style={panel ? { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } : { position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: panel ? 'wrap' : undefined }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={14} style={{ position: 'absolute', left: 8, top: 10, color: 'var(--muted)', pointerEvents: 'none' }} />
          <input ref={entrada} type="search" autoComplete="off" disabled={disabled} value={texto} style={{ width: '100%', paddingLeft: 28 }}
            placeholder={disabled ? 'Primero elige la sucursal de origen' : 'Código, modelo o descripción (mín. 2 letras)'}
            role="combobox" aria-expanded={abierto && estado.filas.length > 0} aria-controls={idLista} aria-autocomplete="list" aria-label="Buscar artículo con existencia en el origen"
            aria-activedescendant={activo >= 0 ? `${idLista}-${activo}` : undefined} data-testid="buscador-articulos"
            onChange={e => { setTexto(e.target.value); setAbierto(true) }} onFocus={() => setAbierto(true)} onBlur={() => { if (!panel) setAbierto(false) }} onKeyDown={alTeclear} />
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: panel ? 'normal' : 'nowrap', minWidth: panel ? 0 : 150 }} role="status" aria-live="polite" data-testid="buscador-conteo">
          {estado.cargando ? 'Buscando…' : estado.error ? <span style={{ color: 'var(--red)' }}>{estado.error}</span>
            : sinCoincidencias ? 'Sin coincidencias' : buscando ? conteo : explorando ? conteo : texto ? 'Escribe al menos 2 caracteres' : ''}
        </div>
      </div>
      {abierto && !disabled && (estado.filas.length > 0 || sinCoincidencias || panel) && (
        <div ref={lista} id={idLista} role="listbox" onMouseDown={e => e.preventDefault()} onScroll={panel ? alDesplazar : undefined} data-testid="buscador-lista"
          style={panel
            ? { flex: 1, minHeight: 0, marginTop: 8, overflowY: 'auto', background: 'var(--card, #fff)', border: '1px solid var(--border, #ccc)', borderRadius: 8 }
            : { position: 'absolute', zIndex: 30, left: 0, width: 'min(780px, calc(100vw - 64px))', top: '100%', marginTop: 2, maxHeight: 320, overflowY: 'auto', background: 'var(--card, #fff)', border: '1px solid var(--border, #ccc)', borderRadius: 6, boxShadow: '0 6px 18px rgba(0,0,0,.15)' }}>
          {sinCoincidencias
            ? <div style={{ padding: 12, fontSize: 13, color: 'var(--muted)' }}>No hay artículos con existencia{sedeNombre ? ` en ${sedeNombre}` : ' en el origen'} que coincidan con «{estado.buscado}». Los que no tienen existencia no aparecen.
                {onNoEsta && <div style={{ marginTop: 10 }}><button type="button" className="btn sm" onClick={() => onNoEsta(estado.buscado)} data-testid="buscador-no-esta">¿No está? Darlo de alta</button></div>}</div>
            : estado.filas.length === 0
              ? <div style={{ padding: 12, fontSize: 13, color: 'var(--muted)' }}>{estado.cargando ? 'Buscando…' : estado.error ? estado.error : 'Elige la sucursal de origen para ver sus artículos.'}</div>
              : <>{explorando && !panel && <div style={{ padding: '6px 10px', fontSize: 12, color: 'var(--muted)', borderBottom: '1px solid var(--border, #ccc)' }}>Artículos con existencia{sedeNombre ? ` en ${sedeNombre}` : ' en el origen'} (por nombre). Escribe al menos 2 letras para buscar uno en particular.</div>}
                <table style={{ width: '100%', fontSize: 12.5 }}>
                  <thead><tr style={{ position: 'sticky', top: 0, background: 'var(--card, #fff)', zIndex: 1 }}><th>Código</th><th>Modelo</th><th>Descripción</th><th>Unidad</th><th style={{ textAlign: 'right' }}>Existencia</th><th style={{ textAlign: 'right' }}>Precio</th></tr></thead>
                  <tbody>{estado.filas.map((f, i) => {
                    const lleno = restantes ? restantes(f) <= 0 : false
                    return (
                      <tr key={f.producto_id} id={`${idLista}-${i}`} role="option" aria-selected={i === activo} aria-disabled={lleno || undefined} onMouseEnter={() => setActivo(i)} onClick={() => elegir(f)}
                        style={{ cursor: 'pointer', background: i === activo ? 'var(--hover, #e8f1ff)' : undefined, opacity: lleno ? 0.55 : 1 }}>
                        <td style={{ whiteSpace: 'nowrap' }}><b>{f.sku}</b></td><td style={{ whiteSpace: 'nowrap' }}>{f.modelo ?? '—'}</td>
                        <td>{f.nombre}{enLista[f.producto_id] > 0 && <span className="bd g" style={{ marginLeft: 6, whiteSpace: 'nowrap' }}>{lleno ? 'completo' : `en paquete: ${qty(enLista[f.producto_id])}`}</span>}</td>
                        <td>{f.unidad}</td><td style={{ textAlign: 'right' }}>{qty(f.existencia)}</td><td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{f.precio == null ? '—' : moneda(f.precio)}</td>
                      </tr>)
                  })}</tbody>
                </table>
                {panel && faltan > 0 && <div style={{ padding: 10, textAlign: 'center', fontSize: 12.5 }}>
                  <button type="button" className="btn o sm" onClick={cargarMas} disabled={cargandoMas} data-testid="buscador-mas">{cargandoMas ? 'Cargando…' : `Mostrar más (${faltan.toLocaleString('es-MX')} restantes)`}</button>
                </div>}
                {panel && faltan === 0 && estado.filas.length > MAX_PANEL && <div style={{ padding: 8, textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>Fin de la lista · {estado.filas.length.toLocaleString('es-MX')} artículos</div>}</>}
        </div>)}
    </div>
  )
})
export default BuscadorArticulos
