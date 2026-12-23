// Panel de criterios del Catálogo de productos: texto + listas en cascada (proveedor, línea, marca, color, talla) + estatus,
// existencia y precio. Debajo, una franja de cifras del universo filtrado (sin criterios = 100 % del catálogo), los criterios
// aplicados como chips y «Limpiar criterios».
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import LimpiarBusqueda from '../../../components/ui/LimpiarBusqueda'
import {
  CRITERIOS_VACIOS, ETIQUETAS, OPC_ESTATUS, OPC_EXISTENCIA, OPC_PRECIO, OPC_PRECIO_SEDE, OPC_COMPRA, aplicados, opcionesCascada, metricas,
} from '../../../lib/comercial/criteriosProductos'
import { moneda } from '../../../lib/formato'

const LISTAS = [['tipo', 'Tipo de producto'], ['zona', 'Zona del cuerpo'], ['proveedor', 'Proveedor'], ['departamento', 'Departamento'], ['linea', 'Línea'], ['marca', 'Fabricante (marca)'], ['color', 'Color'], ['talla', 'Talla']]
const pct = (n, d) => (d ? `${Math.round((n / d) * 1000) / 10} %` : '—')
const Cifra = ({ titulo, valor, nota, color }) => (
  <div style={{ flex: '1 1 130px', minWidth: 120, padding: '6px 10px', borderLeft: `3px solid ${color ?? 'var(--border, #ddd)'}` }}>
    <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.03em' }}>{titulo}</div>
    <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.25 }}>{valor}</div>
    {nota && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{nota}</div>}
  </div>
)
const etiquetaValor = (k, v, notas) => {
  if (k === 'nota') return notas?.find(n => n.id === v)?.ref ?? v
  const t = { estatus: OPC_ESTATUS, existencia: OPC_EXISTENCIA, precio: OPC_PRECIO, precioSede: OPC_PRECIO_SEDE, compra: OPC_COMPRA }[k]
  if (t) return t.find(o => o[0] === v)?.[1] ?? v
  if (k === 'precioMin' || k === 'precioMax') return `$${v}`
  return v
}

export default function CriteriosProductos({ filas, filtradas, criterios, onCambio, ctx, sedeNombre, alcance = 'en las sucursales que puedes ver', conProveedor, extras, notas, onVerNotas, inventario, cifras }) {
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
  // cifras = { existencia(p), alcance, lista }: el catálogo lista todo, pero sus cifras son solo de lo que tiene piezas en la sucursal elegida.
  const m = useMemo(() => (cifras ? metricas(filtradas.filter(p => cifras.existencia(p)), { ...ctx, existencia: cifras.existencia }) : metricas(filtradas, ctx)), [filtradas, ctx, cifras])
  const total = useMemo(() => (cifras ? filas.filter(p => cifras.existencia(p)).length : filas.length), [filas, cifras])
  const conPiezas = inventario || !!cifras
  const num = v => (cifras && !cifras.lista ? '…' : v)
  const chips = aplicados(criterios)
  const [mas, setMas] = useState(() => chips.some(([k]) => !['texto', 'tipo', 'zona', 'proveedor', 'departamento', 'linea', 'marca', 'color', 'talla', 'compra', 'nota'].includes(k)))

  return (
    <div className="card" style={{ margin: '10px 0', padding: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 260px', minWidth: 220 }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
          <input value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setTexto('') }}
            placeholder="Palabras del nombre, SKU, modelo, marca…" aria-label="Buscar productos por texto" style={{ width: '100%', paddingLeft: 32, paddingRight: 34 }} />
          <LimpiarBusqueda valor={texto} onLimpiar={() => { setTexto(''); set('texto', '') }} />
        </div>
        {listas.filter(([k]) => !['departamento', 'zona'].includes(k) || opciones[k].length || criterios[k]).map(([k, label]) => (  // sin departamentos dados de alta, no estorba
          <select key={k} value={criterios[k]} onChange={e => set(k, e.target.value)} aria-label={`Filtrar por ${label}`} style={{ maxWidth: 220 }}>
            <option value="">{label}: {['tipo', 'proveedor', 'departamento', 'marca'].includes(k) ? 'todos' : 'todas'} ({opciones[k].length})</option>
            {opciones[k].map(o => <option key={o.valor} value={o.valor}>{o.valor} ({o.n})</option>)}
          </select>
        ))}
        {notas && <>
          <select value={criterios.compra} onChange={e => set('compra', e.target.value)} aria-label="Comprados en nota o factura">{OPC_COMPRA.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select value={criterios.nota} onChange={e => set('nota', e.target.value)} aria-label="Nota de compra" style={{ maxWidth: 240 }}>
            <option value="">Nota de compra: todas ({notas.length})</option>
            {notas.map(n => <option key={n.id} value={n.id}>{n.ref} · {n.fecha} · {n.proveedor || 'sin proveedor'} ({n.productos} prod.)</option>)}
          </select>
          {onVerNotas && <button type="button" className="btn o sm" onClick={onVerNotas} title="Cada nota con sus renglones, productos y cuadre contra el total">Revisar notas de compra</button>}
        </>}
        <button type="button" className={`btn ${mas ? '' : 'o'} sm`} onClick={() => setMas(v => !v)} aria-expanded={mas}>
          <SlidersHorizontal size={13} style={{ verticalAlign: -2 }} /> {mas ? 'Menos criterios' : 'Más criterios'}
        </button>
        <button type="button" className="btn o sm" disabled={!chips.length} onClick={() => { setTexto(''); onCambio({ ...CRITERIOS_VACIOS }) }}
          title={`Quita todos los filtros y vuelve ${inventario ? 'al inventario' : 'al catálogo'} completo`}>
          <X size={13} style={{ verticalAlign: -2 }} /> Limpiar filtros{chips.length ? ` (${chips.length})` : ''}
        </button>
      </div>

      {mas && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
          <select value={criterios.estatus} onChange={e => set('estatus', e.target.value)} aria-label="Estatus">{OPC_ESTATUS.map(([v, l]) => <option key={v} value={v}>Estatus: {l}</option>)}</select>
          {!inventario && <select value={criterios.existencia} onChange={e => set('existencia', e.target.value)} aria-label="Existencia">
            {OPC_EXISTENCIA.map(([v, l]) => <option key={v} value={v} disabled={v === 'sede' && !sedeNombre}>{v === 'sede' && sedeNombre ? `Con existencia en ${sedeNombre}` : l}</option>)}
          </select>}
          <select value={criterios.precio} onChange={e => set('precio', e.target.value)} aria-label="Precio de lista">{OPC_PRECIO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select value={criterios.precioSede} onChange={e => set('precioSede', e.target.value)} aria-label="Precio por sucursal">{OPC_PRECIO_SEDE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>Precio de venta</span>
          <input type="number" min="0" inputMode="decimal" value={criterios.precioMin} onChange={e => set('precioMin', e.target.value)} placeholder="desde" aria-label="Precio desde" style={{ width: 100 }} />
          <input type="number" min="0" inputMode="decimal" value={criterios.precioMax} onChange={e => set('precioMax', e.target.value)} placeholder="hasta" aria-label="Precio hasta" style={{ width: 100 }} />
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border, #eee)' }} aria-live="polite">
        <Cifra titulo="Productos" valor={num(cifras && m.productos === total ? total.toLocaleString('es-MX') : `${m.productos.toLocaleString('es-MX')} de ${total.toLocaleString('es-MX')}`)} nota={cifras ? `con piezas ${cifras.alcance.replace(/^solo /, '')}` : `${pct(m.productos, total)} del ${inventario ? 'inventario' : 'catálogo'}`} color="var(--primary, #6d4bb3)" />
        {/* En el inventario todo tiene piezas: solo se avisa de lo que quedó en negativo. */}
        {!conPiezas && <Cifra titulo="Con existencia" valor={m.conExistencia.toLocaleString('es-MX')} nota={pct(m.conExistencia, m.productos)} color="var(--green)" />}
        {(!conPiezas || m.sinExistencia > 0) && <Cifra titulo={conPiezas ? 'Existencia negativa' : 'Sin existencia'} valor={m.sinExistencia.toLocaleString('es-MX')} nota={pct(m.sinExistencia, m.productos)} color={conPiezas ? 'var(--red)' : 'var(--gold)'} />}
        <Cifra titulo="Piezas" valor={num(m.piezas.toLocaleString('es-MX'))} nota={cifras?.alcance ?? alcance} />
        <Cifra titulo="Sin precio de lista" valor={num(m.sinPrecio.toLocaleString('es-MX'))} nota={pct(m.sinPrecio, m.productos)} color="var(--red)" />
        <Cifra titulo="Valor a precio de venta" valor={num(moneda(m.valorVenta))} nota="piezas × precio vigente" />
        {extras?.map(x => <Cifra key={x.titulo} {...x} />)}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, fontSize: 13 }}>
        {chips.map(([k, v]) => (
          <span key={k} style={{ background: 'rgba(0,0,0,.06)', borderRadius: 14, padding: '3px 6px 3px 10px' }}>
            {ETIQUETAS[k]}: <b>{etiquetaValor(k, v, notas) || 'Todos'}</b>{' '}
            <button type="button" className="btn ghost sm" aria-label={`Quitar ${ETIQUETAS[k]}`} style={{ padding: '0 4px' }}
              onClick={() => { if (k === 'texto') setTexto(''); set(k, CRITERIOS_VACIOS[k]) }}><X size={12} /></button>
          </span>
        ))}
      </div>
    </div>
  )
}
