// Panel de criterios del Catálogo de productos: texto + listas en cascada (proveedor, línea, marca, color, talla) + estatus,
// existencia y precio. Debajo, una franja de cifras del universo filtrado (sin criterios = 100 % del catálogo), los criterios
// aplicados como chips y «Limpiar criterios».
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import LimpiarBusqueda from '../../../components/ui/LimpiarBusqueda'
import {
  CRITERIOS_VACIOS, ETIQUETAS, OPC_ESTATUS, OPC_EXISTENCIA, OPC_PRECIO, OPC_PRECIO_SEDE, aplicados, opcionesCascada, metricas,
} from '../../../lib/comercial/criteriosProductos'
import { moneda } from '../../../lib/formato'

const LISTAS = [['tipo', 'Tipo de producto'], ['proveedor', 'Proveedor'], ['departamento', 'Departamento'], ['linea', 'Línea'], ['marca', 'Fabricante (marca)'], ['color', 'Color'], ['talla', 'Talla']]
const pct = (n, d) => (d ? `${Math.round((n / d) * 1000) / 10} %` : '—')
const Cifra = ({ titulo, valor, nota, color }) => (
  <div style={{ flex: '1 1 130px', minWidth: 120, padding: '6px 10px', borderLeft: `3px solid ${color ?? 'var(--border, #ddd)'}` }}>
    <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.03em' }}>{titulo}</div>
    <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.25 }}>{valor}</div>
    {nota && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{nota}</div>}
  </div>
)
const etiquetaValor = (k, v) => {
  const t = { estatus: OPC_ESTATUS, existencia: OPC_EXISTENCIA, precio: OPC_PRECIO, precioSede: OPC_PRECIO_SEDE }[k]
  if (t) return t.find(o => o[0] === v)?.[1] ?? v
  if (k === 'precioMin' || k === 'precioMax') return `$${v}`
  return v
}

export default function CriteriosProductos({ filas, filtradas, criterios, onCambio, ctx, sedeNombre, conProveedor, extras }) {
  // Siempre sobre los criterios más recientes (el texto se aplica con retraso y no debe pisar una lista elegida mientras tanto).
  const actual = useRef(criterios)
  actual.current = criterios
  const set = (k, v) => onCambio({ ...actual.current, [k]: v })
  const listas = conProveedor ? LISTAS : LISTAS.filter(([k]) => k !== 'proveedor')
  // El texto se aplica al dejar de teclear (250 ms) para no recalcular 3,000 productos en cada letra.
  const [texto, setTexto] = useState(criterios.texto)
  useEffect(() => { setTexto(criterios.texto) }, [criterios.texto])
  useEffect(() => {
    if (texto === criterios.texto) return
    const t = setTimeout(() => set('texto', texto), 250)
    return () => clearTimeout(t)
  }, [texto]) // eslint-disable-line react-hooks/exhaustive-deps

  const opciones = useMemo(() => Object.fromEntries(listas.map(([k]) => [k, opcionesCascada(filas, criterios, ctx, k)])), [filas, criterios, ctx, listas])
  const m = useMemo(() => metricas(filtradas, ctx), [filtradas, ctx])
  const total = filas.length
  const chips = aplicados(criterios)
  const [mas, setMas] = useState(() => chips.some(([k]) => !['texto', 'tipo', 'proveedor', 'departamento', 'linea', 'marca', 'color', 'talla'].includes(k)))

  return (
    <div className="card" style={{ margin: '10px 0', padding: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 260px', minWidth: 220 }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
          <input value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setTexto('') }}
            placeholder="Palabras del nombre, SKU, modelo, marca…" aria-label="Buscar productos por texto" style={{ width: '100%', paddingLeft: 32, paddingRight: 34 }} />
          <LimpiarBusqueda valor={texto} onLimpiar={() => { setTexto(''); set('texto', '') }} />
        </div>
        {listas.filter(([k]) => k !== 'departamento' || opciones[k].length || criterios[k]).map(([k, label]) => (  // sin departamentos dados de alta, no estorba
          <select key={k} value={criterios[k]} onChange={e => set(k, e.target.value)} aria-label={`Filtrar por ${label}`} style={{ maxWidth: 220 }}>
            <option value="">{label}: {['tipo', 'proveedor', 'departamento', 'marca'].includes(k) ? 'todos' : 'todas'} ({opciones[k].length})</option>
            {opciones[k].map(o => <option key={o.valor} value={o.valor}>{o.valor} ({o.n})</option>)}
          </select>
        ))}
        <button type="button" className={`btn ${mas ? '' : 'o'} sm`} onClick={() => setMas(v => !v)} aria-expanded={mas}>
          <SlidersHorizontal size={13} style={{ verticalAlign: -2 }} /> {mas ? 'Menos criterios' : 'Más criterios'}
        </button>
        <button type="button" className="btn o sm" disabled={!chips.length} onClick={() => { setTexto(''); onCambio({ ...CRITERIOS_VACIOS }) }}
          title="Quita todos los filtros y vuelve al catálogo completo">
          <X size={13} style={{ verticalAlign: -2 }} /> Limpiar filtros{chips.length ? ` (${chips.length})` : ''}
        </button>
      </div>

      {mas && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
          <select value={criterios.estatus} onChange={e => set('estatus', e.target.value)} aria-label="Estatus">{OPC_ESTATUS.map(([v, l]) => <option key={v} value={v}>Estatus: {l}</option>)}</select>
          <select value={criterios.existencia} onChange={e => set('existencia', e.target.value)} aria-label="Existencia">
            {OPC_EXISTENCIA.map(([v, l]) => <option key={v} value={v} disabled={v === 'sede' && !sedeNombre}>{v === 'sede' && sedeNombre ? `Con existencia en ${sedeNombre}` : l}</option>)}
          </select>
          <select value={criterios.precio} onChange={e => set('precio', e.target.value)} aria-label="Precio de lista">{OPC_PRECIO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select value={criterios.precioSede} onChange={e => set('precioSede', e.target.value)} aria-label="Precio por sucursal">{OPC_PRECIO_SEDE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>Precio de venta</span>
          <input type="number" min="0" inputMode="decimal" value={criterios.precioMin} onChange={e => set('precioMin', e.target.value)} placeholder="desde" aria-label="Precio desde" style={{ width: 100 }} />
          <input type="number" min="0" inputMode="decimal" value={criterios.precioMax} onChange={e => set('precioMax', e.target.value)} placeholder="hasta" aria-label="Precio hasta" style={{ width: 100 }} />
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border, #eee)' }} aria-live="polite">
        <Cifra titulo="Productos" valor={`${m.productos.toLocaleString('es-MX')} de ${total.toLocaleString('es-MX')}`} nota={`${pct(m.productos, total)} del catálogo`} color="var(--primary, #6d4bb3)" />
        <Cifra titulo="Con existencia" valor={m.conExistencia.toLocaleString('es-MX')} nota={pct(m.conExistencia, m.productos)} color="var(--green)" />
        <Cifra titulo="Sin existencia" valor={m.sinExistencia.toLocaleString('es-MX')} nota={pct(m.sinExistencia, m.productos)} color="var(--gold)" />
        <Cifra titulo="Piezas" valor={m.piezas.toLocaleString('es-MX')} nota="en todas las sucursales" />
        <Cifra titulo="Sin precio de lista" valor={m.sinPrecio.toLocaleString('es-MX')} nota={pct(m.sinPrecio, m.productos)} color="var(--red)" />
        <Cifra titulo="Valor a precio de venta" valor={moneda(m.valorVenta)} nota="piezas × precio vigente" />
        {extras?.map(x => <Cifra key={x.titulo} {...x} />)}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, fontSize: 13 }}>
        {chips.map(([k, v]) => (
          <span key={k} style={{ background: 'rgba(0,0,0,.06)', borderRadius: 14, padding: '3px 6px 3px 10px' }}>
            {ETIQUETAS[k]}: <b>{etiquetaValor(k, v) || 'Todos'}</b>{' '}
            <button type="button" className="btn ghost sm" aria-label={`Quitar ${ETIQUETAS[k]}`} style={{ padding: '0 4px' }}
              onClick={() => { if (k === 'texto') setTexto(''); set(k, CRITERIOS_VACIOS[k]) }}><X size={12} /></button>
          </span>
        ))}
      </div>
    </div>
  )
}
