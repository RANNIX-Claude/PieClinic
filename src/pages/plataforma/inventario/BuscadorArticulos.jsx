// Buscador incremental de artículos de la sucursal de origen (Traspasos › Nuevo traspaso). Reemplaza el combo con todo el catálogo.
// Busca en el servidor (RPC traspaso_buscar_articulos, migración 485) mientras se escribe: 300 ms de pausa, mínimo 2 caracteres, código/modelo/nombre,
// sin mayúsculas ni acentos, SOLO con existencia en la sucursal de origen; existencia y precio son los de esa sucursal. Mouse o flechas + Enter.
import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { DEBOUNCE_MS, MAX_VISIBLES, moverResaltado, puedeBuscar, textoConteo } from '../../../lib/plataforma/buscarArticulos'
import { qty } from './comun'

const BuscadorArticulos = forwardRef(function BuscadorArticulos({ sedeId, sedeNombre, enLista = {}, onSeleccionar, disabled }, ref) {
  const idLista = useId()
  const entrada = useRef(null)
  const lista = useRef(null)
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState({ cargando: false, total: 0, filas: [], error: null, buscado: '' })
  const [activo, setActivo] = useState(-1)
  const [abierto, setAbierto] = useState(false)
  useImperativeHandle(ref, () => ({ enfocar: () => entrada.current?.focus() }), [])

  // búsqueda con pausa; si llega otra letra antes de que responda la anterior, se ignora esa respuesta
  useEffect(() => {
    if (!sedeId || !puedeBuscar(texto)) { setEstado({ cargando: false, total: 0, filas: [], error: null, buscado: '' }); setActivo(-1); return undefined }
    let vivo = true
    setEstado(e => ({ ...e, cargando: true }))
    const t = setTimeout(async () => {
      const { data, error } = await rpc('traspaso_buscar_articulos', { p_sede: sedeId, p_texto: texto.trim(), p_limite: MAX_VISIBLES })
      if (!vivo) return
      setEstado({ cargando: false, total: data?.total ?? 0, filas: data?.filas ?? [], error: error ? (error.message || 'No se pudo buscar') : null, buscado: texto.trim() })
      setActivo(data?.filas?.length ? 0 : -1)
    }, DEBOUNCE_MS)
    return () => { vivo = false; clearTimeout(t) }
  }, [texto, sedeId])

  // al cambiar de sucursal de origen se limpia
  useEffect(() => { setTexto(''); setAbierto(false) }, [sedeId])
  useEffect(() => { lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [activo])

  const elegir = f => {
    if (!f) return
    onSeleccionar(f)
    setTexto(''); setAbierto(false); setActivo(-1)
    entrada.current?.focus()
  }
  const alTeclear = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAbierto(true); setActivo(a => moverResaltado(a, estado.filas.length, e.key === 'ArrowDown' ? 1 : -1)) }
    else if (e.key === 'Enter') { if (abierto && estado.filas[activo]) { e.preventDefault(); elegir(estado.filas[activo]) } }
    else if (e.key === 'Escape') { if (abierto) { e.stopPropagation(); setAbierto(false) } }
  }

  const buscando = puedeBuscar(texto)
  const sinCoincidencias = buscando && !estado.cargando && !estado.error && estado.buscado === texto.trim() && estado.total === 0
  const conteo = textoConteo(estado.total, estado.filas.length)
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={14} style={{ position: 'absolute', left: 8, top: 10, color: 'var(--muted)', pointerEvents: 'none' }} />
          <input ref={entrada} type="search" autoComplete="off" disabled={disabled} value={texto} style={{ width: '100%', paddingLeft: 28 }}
            placeholder={disabled ? 'Primero elige la sucursal de origen' : 'Código, modelo o descripción (mín. 2 letras)'}
            role="combobox" aria-expanded={abierto && estado.filas.length > 0} aria-controls={idLista} aria-autocomplete="list" aria-label="Buscar artículo con existencia en el origen"
            aria-activedescendant={activo >= 0 ? `${idLista}-${activo}` : undefined} data-testid="buscador-articulos"
            onChange={e => { setTexto(e.target.value); setAbierto(true) }} onFocus={() => setAbierto(true)} onKeyDown={alTeclear} />
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap', minWidth: 150 }} role="status" aria-live="polite" data-testid="buscador-conteo">
          {estado.cargando ? 'Buscando…' : estado.error ? <span style={{ color: 'var(--red)' }}>{estado.error}</span>
            : sinCoincidencias ? 'Sin coincidencias' : buscando ? conteo : texto ? 'Escribe al menos 2 caracteres' : ''}
        </div>
      </div>
      {abierto && !buscando && sedeId && !disabled && (
        <div role="note" onMouseDown={e => e.preventDefault()}
          style={{ position: 'absolute', zIndex: 30, left: 0, width: 'min(520px, calc(100vw - 64px))', top: '100%', marginTop: 2, padding: 12, fontSize: 13, background: 'var(--card, #fff)', border: '1px solid var(--border, #ccc)', borderRadius: 6, boxShadow: '0 6px 18px rgba(0,0,0,.15)' }}>
          Escribe <b>al menos 2 letras</b> del código, modelo o descripción y aparecen aquí los artículos que tienen existencia{sedeNombre ? ` en ${sedeNombre}` : ' en el origen'}.
        </div>)}
      {abierto && buscando && (estado.filas.length > 0 || sinCoincidencias) && (
        <div ref={lista} id={idLista} role="listbox" onMouseDown={e => e.preventDefault()}
          style={{ position: 'absolute', zIndex: 30, left: 0, width: 'min(780px, calc(100vw - 64px))', top: '100%', marginTop: 2, maxHeight: 320, overflowY: 'auto', background: 'var(--card, #fff)', border: '1px solid var(--border, #ccc)', borderRadius: 6, boxShadow: '0 6px 18px rgba(0,0,0,.15)' }}>
          {sinCoincidencias
            ? <div style={{ padding: 12, fontSize: 13, color: 'var(--muted)' }}>No hay artículos con existencia{sedeNombre ? ` en ${sedeNombre}` : ' en el origen'} que coincidan con «{estado.buscado}». Los que no tienen existencia no aparecen.</div>
            : <table style={{ width: '100%', fontSize: 12.5 }}>
              <thead><tr style={{ position: 'sticky', top: 0, background: 'var(--card, #fff)' }}><th>Código</th><th>Modelo</th><th>Descripción</th><th>Unidad</th><th style={{ textAlign: 'right' }}>Existencia</th><th style={{ textAlign: 'right' }}>Precio</th></tr></thead>
              <tbody>{estado.filas.map((f, i) => (
                <tr key={f.producto_id} id={`${idLista}-${i}`} role="option" aria-selected={i === activo} onMouseEnter={() => setActivo(i)} onClick={() => elegir(f)}
                  style={{ cursor: 'pointer', background: i === activo ? 'var(--hover, #e8f1ff)' : undefined }}>
                  <td style={{ whiteSpace: 'nowrap' }}><b>{f.sku}</b></td><td style={{ whiteSpace: 'nowrap' }}>{f.modelo ?? '—'}</td>
                  <td>{f.nombre}{enLista[f.producto_id] > 0 && <span className="bd" style={{ marginLeft: 6 }}>en lista: {qty(enLista[f.producto_id])}</span>}</td>
                  <td>{f.unidad}</td><td style={{ textAlign: 'right' }}>{qty(f.existencia)}</td><td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{f.precio == null ? '—' : moneda(f.precio)}</td>
                </tr>))}</tbody>
            </table>}
        </div>)}
    </div>
  )
})
export default BuscadorArticulos
