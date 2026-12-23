// Lista de la ventana «Producto» (F3) de Caja: la misma búsqueda, foto, precio y existencia del buscador principal, más filtros en cascada
// por tipo, marca, talla y color. Solo elige; quien la abre lleva los elegidos y el ticket.
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { catalogoCaja, productoPorEnter, textoAgotados } from '../../../lib/comercial/buscadorCaja'
import { CRITERIOS_VACIOS, aplicados, opcionesCascada } from '../../../lib/comercial/criteriosProductos'
import ResultadoProducto from './ResultadoProducto'

const LISTAS = [['tipo', 'Tipo', 'todos'], ['marca', 'Marca', 'todas'], ['talla', 'Talla', 'todas'], ['color', 'Color', 'todos']]
const TANDA = 60

export default function ProductosCaja({ productos, texto, onTexto, existenciaDe, enOtras, alcance, onVerFuera, precioSede, fotoDe, otras, elegidos, sinPiezas, onElegir, onAlta }) {
  const [filtros, setFiltros] = useState(CRITERIOS_VACIOS)
  const [tope, setTope] = useState(TANDA)
  useEffect(() => { setTope(TANDA) }, [texto, filtros, alcance])
  const { filas, base, fuera, agotados } = useMemo(() => catalogoCaja(productos, texto, filtros, existenciaDe, enOtras, alcance), [productos, texto, filtros, existenciaDe, enOtras, alcance])
  const opciones = useMemo(() => Object.fromEntries(LISTAS.map(([k]) => [k, opcionesCascada(base, filtros, {}, k)])), [base, filtros])
  const hayFiltros = aplicados(filtros).length > 0
  const enter = e => {   // lector de código de barras: el código exacto (o el único resultado) se elige solo
    if (e.key !== 'Enter' || !texto.trim()) return
    e.preventDefault()
    const p = productoPorEnter(filas, texto)
    if (!p) return toast.error(filas.length ? 'Hay varios resultados: elige uno de la lista.' : 'No hay productos con esa búsqueda.')
    onElegir(p); onTexto('')
  }
  return (
    <>
      <input autoFocus value={texto} onChange={e => onTexto(e.target.value)} onKeyDown={enter} className="cj-cat-buscar" aria-label="Buscar producto"
        placeholder="Busca o escanea: nombre, marca, talla, color o código…" />
      <div className="cj-cat-filtros">
        {LISTAS.map(([k, label, todos]) => (
          <select key={k} value={filtros[k]} onChange={e => setFiltros(f => ({ ...f, [k]: e.target.value }))} aria-label={`Filtrar por ${label}`}>
            <option value="">{label}: {todos}</option>
            {opciones[k].map(o => <option key={o.valor} value={o.valor}>{o.valor} ({o.n})</option>)}
          </select>))}
      </div>
      <div className="cj-cat-cuenta">
        <span><b>{filas.length.toLocaleString('es-MX')}</b> {filas.length === 1 ? 'producto' : 'productos'}{{ aqui: ' en esta sucursal', red: ' con las demás sucursales' }[alcance]}</span>
        {hayFiltros && <button type="button" onClick={() => setFiltros(CRITERIOS_VACIOS)}>Quitar filtros</button>}
        {fuera > 0 && <button type="button" onClick={onVerFuera}>Ver {fuera.toLocaleString('es-MX')} que hay en otras sucursales</button>}
        {onAlta && <button type="button" onClick={onAlta}>+ Dar de alta un producto nuevo</button>}
      </div>
      <div className="cj-cat-lista">
        {filas.length === 0 && <div className="text-muted" style={{ padding: '8px 0' }}>{fuera > 0 ? 'En esta sucursal no hay.' : agotados > 0 ? textoAgotados(agotados) : 'Sin resultados.'}</div>}
        {filas.slice(0, tope).map(p => (
          <button type="button" key={p.id} className={`cj-fila-btn ${sinPiezas(p) ? 'cj-sin' : ''} ${elegidos[p.id] ? 'cj-elegido' : ''}`} onClick={() => onElegir(p)}>
            {elegidos[p.id] && <b className="cj-veces">×{elegidos[p.id]}</b>}
            <ResultadoProducto producto={p} precio={precioSede[p.id] ?? p.precio_lista} existencia={existenciaDe(p)} fotoInventario={fotoDe[p.id]} otras={otras[p.id]} />
          </button>))}
        {filas.length > tope && <button type="button" className="btn o" style={{ width: '100%', marginTop: 8 }} onClick={() => setTope(t => t + TANDA)}>Ver más ({(filas.length - tope).toLocaleString('es-MX')} por mostrar)</button>}
        {onAlta && texto.trim().length >= 2 && fuera + agotados > 0 && <button type="button" className="btn cj-en-mano" onClick={onAlta}>¿Lo tienes en la mano? Registrar sus piezas</button>}
      </div>
    </>
  )
}
