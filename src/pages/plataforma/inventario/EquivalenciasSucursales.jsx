// Dos pestañas de la Matriz para que el catálogo de las sucursales case:
//  · Equivalencias entre sucursales: el mismo artículo capturado con ID distinto en dos sucursales (casi siempre lo que no traía
//    código del proveedor y cada sucursal le generó uno interno, o un código leído con un dígito distinto). Lo que solo está en la
//    sucursal A se compara contra lo que solo está en la B por nombre (palabras significativas), precio, marca, modelo y código.
//    Una persona confirma y se fusionan con producto_fusionar (ventana «Fusionar» de la Matriz). «No es el mismo» lo oculta en este equipo.
//  · Códigos internos: los productos sin código del proveedor que ya tienen uno interno; se mandan a imprimir sus etiquetas para que
//    la siguiente sucursal escanee ESA etiqueta en lugar de dar de alta otro producto.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { GitMerge, Printer, EyeOff } from 'lucide-react'
import { moneda } from '../../../lib/formato'
import { equivalenciasSucursales } from '../../../lib/plataforma/equivalencias'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'
import MenuExportar from '../../../components/ui/MenuExportar'

const num = v => Number(v ?? 0)
const corto = n => String(n ?? '').replace(/^Pie Clinic\s*/i, '')
const CLAVE_DESCARTES = 'pf-equivalencias-descartadas'
const leerDescartes = () => { try { return new Set(JSON.parse(localStorage.getItem(CLAVE_DESCARTES) ?? '[]')) } catch { return new Set() } }
const precioEn = (f, sede) => { const s = (f.sedes ?? []).find(x => x.sede_id === sede); return num(s?.precio) > 0 ? num(s.precio) : num(f.precio_catalogo) > 0 ? num(f.precio_catalogo) : null }
const piezasEn = (f, sede) => num((f.sedes ?? []).find(x => x.sede_id === sede)?.piezas)

function Producto({ f, sede }) {
  const p = precioEn(f, sede)
  return (
    <div>
      <b>{f.nombre}</b>
      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{f.folio ?? ''} · {f.codigo || f.sku || 'sin código'}{f.marca ? ` · ${f.marca}` : ''}{f.modelo ? ` ${f.modelo}` : ''}{f.talla ? ` · ${f.talla}` : ''}</div>
      <div style={{ fontSize: 12 }}>{p ? moneda(p) : <span style={{ color: '#b45309' }}>sin precio</span>} · {piezasEn(f, sede)} pzas{f.estado === 'provisional' ? ' · nuevo' : ''}</div>
    </div>)
}

export function Equivalencias({ filas, sedes, esAdmin, onRevisar }) {
  const conCaptura = sedes.filter(s => (filas ?? []).some(f => (f.sedes ?? []).some(x => x.sede_id === s.id)))
  const [a, setA] = useState(conCaptura[0]?.id ?? '')
  const [b, setB] = useState(conCaptura[1]?.id ?? '')
  const [minimo, setMinimo] = useState(60)
  const [soloMejor, setSoloMejor] = useState(true)
  const [descartes, setDescartes] = useState(leerDescartes)
  const [verDescartadas, setVerDescartadas] = useState(false)
  const [vista, setVista] = useState('parejas')   // parejas | lista
  const nom = id => corto(sedes.find(s => s.id === id)?.nombre ?? 'Sucursal')

  const pares = useMemo(() => (a && b && a !== b ? equivalenciasSucursales(filas, a, b, { umbral: 50 }) : []), [filas, a, b])
  const lista = useMemo(() => pares.filter(p => p.puntos >= minimo && (!soloMejor || p.mejor) && (verDescartadas || !descartes.has(`${p.a.id}|${p.b.id}`))), [pares, minimo, soloMejor, descartes, verDescartadas])
  const cols = useMemo(() => [
    columna('a', nom(a), p => p.a.nombre), columna('b', nom(b), p => p.b.nombre),
    columna('puntos', 'Parecido %', p => p.puntos, { align: 'right' }),
    columna('precio', 'Precio', p => { const x = precioEn(p.a, a), y = precioEn(p.b, b); return x && y ? (x === y ? 'Igual' : Math.abs(x - y) / Math.max(x, y) <= 0.1 ? 'Casi igual' : 'Distinto') : 'Sin precio en uno' }),
    columna('motivos', 'Por qué', p => p.motivos.join(' · '), { filtrable: false }),
  ], [a, b]) // eslint-disable-line react-hooks/exhaustive-deps
  const t = useTablaOrdenable(lista, cols)
  const descartar = p => {
    const k = `${p.a.id}|${p.b.id}`, n = new Set(descartes)
    if (n.has(k)) n.delete(k); else n.add(k)
    setDescartes(n); localStorage.setItem(CLAVE_DESCARTES, JSON.stringify([...n]))
  }
  const exportar = () => ({
    columnas: [`${nom(a)} ID`, `${nom(a)} código`, `${nom(a)} nombre`, `${nom(a)} precio`, `${nom(b)} ID`, `${nom(b)} código`, `${nom(b)} nombre`, `${nom(b)} precio`, 'Parecido %', 'Por qué'],
    filas: t.visibles.map(p => [p.a.folio ?? '', p.a.codigo || p.a.sku || '', p.a.nombre, precioEn(p.a, a) ?? '', p.b.folio ?? '', p.b.codigo || p.b.sku || '', p.b.nombre, precioEn(p.b, b) ?? '', p.puntos, p.motivos.join(' · ')]),
  })
  const fuertes = pares.filter(p => p.mejor && p.puntos >= 80 && !descartes.has(`${p.a.id}|${p.b.id}`)).length

  if (vista === 'lista' && a && b && a !== b) return (
    <div className="card">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <SelectorVista vista={vista} setVista={setVista} />
        <select aria-label="Sucursal A" value={a} onChange={e => setA(e.target.value)}>{conCaptura.map(s => <option key={s.id} value={s.id}>{corto(s.nombre)}</option>)}</select>
        <span>y</span>
        <select aria-label="Sucursal B" value={b} onChange={e => setB(e.target.value)}>{conCaptura.map(s => <option key={s.id} value={s.id}>{corto(s.nombre)}</option>)}</select>
      </div>
      <ListaConjunta filas={filas} a={a} b={b} nom={nom} pares={pares} />
    </div>)
  if (conCaptura.length < 2) return <div className="card">Hace falta que al menos dos sucursales hayan capturado para buscar equivalencias.</div>
  return (
    <div className="card">
      <p style={{ marginTop: 0, fontSize: 13 }}>
        El mismo artículo que dos sucursales capturaron con <b>ID distinto</b>: sobre todo lo que no traía código del proveedor (cada sucursal le generó uno interno) o un código leído con un dígito distinto.
        Se compara lo que <b>solo</b> tiene una sucursal contra lo que <b>solo</b> tiene la otra: nombre (palabras significativas y sus primeras letras), precio, marca, modelo y código. Una talla distinta no se propone.
        El sistema sugiere; una persona confirma con «Revisar» y se fusionan en un solo ID (se suman las piezas de cada sucursal).
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <SelectorVista vista={vista} setVista={setVista} />
        <select aria-label="Sucursal A" value={a} onChange={e => setA(e.target.value)}>{conCaptura.map(s => <option key={s.id} value={s.id}>{corto(s.nombre)}</option>)}</select>
        <span>contra</span>
        <select aria-label="Sucursal B" value={b} onChange={e => setB(e.target.value)}>{conCaptura.map(s => <option key={s.id} value={s.id}>{corto(s.nombre)}</option>)}</select>
        <label style={{ fontSize: 13 }}>Parecido mínimo <select aria-label="Parecido mínimo" value={minimo} onChange={e => setMinimo(Number(e.target.value))}>{[50, 60, 70, 80, 90].map(n => <option key={n} value={n}>{n} %</option>)}</select></label>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={soloMejor} onChange={e => setSoloMejor(e.target.checked)} /> Solo la mejor pareja de cada producto</label>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={verDescartadas} onChange={e => setVerDescartadas(e.target.checked)} /> Ver las descartadas</label>
        <LimpiarTabla tabla={t.tabla} />
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t.visibles.length} parejas · {fuertes} muy probables (80 % o más)</span>
        <MenuExportar obtener={exportar} nombre="equivalencias_sucursales" titulo={`Equivalencias ${nom(a)} contra ${nom(b)}`} deshabilitado={!t.visibles.length} />
      </div>
      {a === b ? <div className="hint">Elige dos sucursales distintas.</div> : !t.visibles.length ? <div style={{ textAlign: 'center', color: 'var(--muted)' }}>No hay parejas con ese parecido.</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla" style={{ width: '100%', fontSize: 13 }}>
            <thead><tr><ThCol t={t} k="a" /><ThCol t={t} k="b" /><ThCol t={t} k="puntos" /><ThCol t={t} k="precio" /><ThCol t={t} k="motivos" /><th /></tr></thead>
            <tbody>{t.visibles.slice(0, 300).map(p => {
              const k = `${p.a.id}|${p.b.id}`, fuera = descartes.has(k)
              return (
                <tr key={k} style={{ verticalAlign: 'top', opacity: fuera ? 0.5 : 1 }}>
                  <td><Producto f={p.a} sede={a} /></td>
                  <td><Producto f={p.b} sede={b} /></td>
                  <td style={{ textAlign: 'right', fontWeight: 700, color: p.puntos >= 80 ? '#15803d' : p.puntos >= 65 ? '#b45309' : 'var(--muted)' }}>{p.puntos} %</td>
                  <td style={{ fontSize: 12 }}>{t.tabla.columnas.find(c => c.key === 'precio').valor(p)}</td>
                  <td style={{ fontSize: 12 }}>{p.motivos.join(' · ')}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {esAdmin && !fuera && <button className="btn sm" onClick={() => onRevisar(p)}><GitMerge size={13} /> Revisar y unir</button>}{' '}
                    <button className="btn sm o" onClick={() => descartar(p)} title={fuera ? 'Volver a proponer esta pareja' : 'No es el mismo producto: ya no proponerla en este equipo'}><EyeOff size={13} /> {fuera ? 'Volver a proponer' : 'No es el mismo'}</button>
                  </td>
                </tr>)
            })}</tbody>
          </table>
          {t.visibles.length > 300 && <div className="hint">Se muestran las primeras 300; sube el parecido mínimo o exporta para ver todas.</div>}
        </div>)}
    </div>
  )
}

function SelectorVista({ vista, setVista }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      {[['parejas', 'Parejas sugeridas'], ['lista', 'Lista conjunta por nombre']].map(([k, t]) =>
        <button key={k} type="button" className={`btn sm${vista === k ? '' : ' o'}`} onClick={() => setVista(k)}>{t}</button>)}
    </span>)
}

const llaveNombre = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Todos los productos de las dos sucursales en una sola tabla, ordenada por nombre: los parecidos quedan juntos y se ve
 * a simple vista si coinciden. Situación = en las dos (mismo ID) / solo en una. Se ordena y filtra por cualquier columna.
 */
function ListaConjunta({ filas, a, b, nom, pares }) {
  const [soloNoCoinciden, setSoloNoCoinciden] = useState(true)
  const mejor = useMemo(() => {
    const m = new Map()
    for (const p of pares) {
      if (!m.has(p.a.id) || m.get(p.a.id).puntos < p.puntos) m.set(p.a.id, { otro: p.b, puntos: p.puntos })
      if (!m.has(p.b.id) || m.get(p.b.id).puntos < p.puntos) m.set(p.b.id, { otro: p.a, puntos: p.puntos })
    }
    return m
  }, [pares])
  const base = useMemo(() => {
    const out = []
    for (const f of filas ?? []) {
      if (f.estado === 'pausado') continue
      const enA = (f.sedes ?? []).some(x => x.sede_id === a), enB = (f.sedes ?? []).some(x => x.sede_id === b)
      if (!enA && !enB) continue
      const ambas = enA && enB
      if (soloNoCoinciden && ambas) continue
      const sedesF = ambas ? [a, b] : [enA ? a : b]
      for (const sd of sedesF) {
        const m = mejor.get(f.id)
        out.push({ k: `${f.id}-${sd}`, f, sede: sd, situacion: ambas ? 'En las dos (mismo ID)' : `Solo ${nom(sd)}`,
          precio: precioEn(f, sd), piezas: piezasEn(f, sd), pareja: m ? `${m.otro.nombre} (${m.puntos} %)` : null, puntos: m?.puntos ?? null })
      }
    }
    return out
  }, [filas, a, b, soloNoCoinciden, mejor, nom])
  const cols = useMemo(() => [
    columna('nombre', 'Nombre', r => llaveNombre(r.f.nombre), { texto: (v, r) => r.f.nombre }),
    columna('sucursal', 'Sucursal', r => nom(r.sede)), columna('situacion', 'Situación', r => r.situacion),
    columna('precio', 'Precio', r => r.precio, { align: 'right' }), columna('piezas', 'Piezas', r => r.piezas, { align: 'right' }),
    columna('monto', 'Monto', r => (r.precio ? Math.round(r.precio * r.piezas * 100) / 100 : null), { align: 'right' }),
    columna('codigo', 'Código', r => r.f.codigo || r.f.sku), columna('folio', 'ID', r => r.f.folio),
    columna('pareja', 'Se parece a (otra sucursal)', r => r.pareja), columna('puntos', 'Parecido %', r => r.puntos, { align: 'right' }),
  ], [nom])
  const t = useTablaOrdenable(base, cols)
  // por omisión, ordenada por nombre
  const { fijarOrden } = t.tabla
  useEffect(() => { fijarOrden('nombre', 'asc') }, [fijarOrden])
  const exportar = () => ({ columnas: cols.map(c => c.label), filas: t.visibles.map(r => [r.f.nombre, nom(r.sede), r.situacion, r.precio ?? '', r.piezas, r.precio ? r.precio * r.piezas : '', r.f.codigo || r.f.sku || '', r.f.folio ?? '', r.pareja ?? '', r.puntos ?? '']) })
  const colorSede = sd => (sd === a ? '#1d4ed8' : '#b45309')
  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={soloNoCoinciden} onChange={e => setSoloNoCoinciden(e.target.checked)} /> Solo los que no coinciden por ID</label>
        <LimpiarTabla tabla={t.tabla} />
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t.visibles.length} renglones · ordenada por nombre: los parecidos quedan juntos</span>
        <MenuExportar obtener={exportar} nombre="lista_conjunta_sucursales" titulo={`Lista conjunta ${nom(a)} y ${nom(b)}`} deshabilitado={!t.visibles.length} />
      </div>
      <div style={{ overflowX: 'auto', maxHeight: '70vh' }}>
        <table className="tabla" style={{ width: '100%', fontSize: 13 }}>
          <thead style={{ position: 'sticky', top: 0, background: 'var(--card, #fff)', zIndex: 1 }}><tr>{cols.map(c => <ThCol key={c.key} t={t} k={c.key} />)}</tr></thead>
          <tbody>{t.visibles.slice(0, 1500).map(r => (
            <tr key={r.k}>
              <td><b>{r.f.nombre}</b>{r.f.estado === 'provisional' ? <span style={{ fontSize: 11, color: '#b45309' }}> · nuevo</span> : null}</td>
              <td style={{ color: colorSede(r.sede), fontWeight: 600 }}>{nom(r.sede)}</td>
              <td style={{ fontSize: 12 }}>{r.situacion}</td>
              <td style={{ textAlign: 'right' }}>{r.precio ? moneda(r.precio) : '—'}</td>
              <td style={{ textAlign: 'right' }}>{r.piezas}</td>
              <td style={{ textAlign: 'right' }}>{r.precio ? moneda(r.precio * r.piezas) : '—'}</td>
              <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.f.codigo || r.f.sku || ''}</td>
              <td>{r.f.folio}</td>
              <td style={{ fontSize: 12 }}>{r.pareja ?? ''}</td>
              <td style={{ textAlign: 'right' }}>{r.puntos != null ? `${r.puntos} %` : ''}</td>
            </tr>))}</tbody>
        </table>
      </div>
    </>)
}

const esInterno = f => f.codigo_estado === 'interno' || /^(PROV-)?INT-/i.test(String(f.codigo ?? '')) || /^(PROV-)?INT-/i.test(String(f.sku ?? ''))
const COLS_INT = [
  columna('folio', 'ID', f => f.folio), columna('codigo', 'Código interno', f => f.codigo || f.sku), columna('nombre', 'Nombre', f => f.nombre),
  columna('marca', 'Marca', f => f.marca), columna('sucursales', 'Sucursales donde está', f => f._sedes),
  columna('n', 'Núm. sucursales', f => f._n, { align: 'right' }), columna('piezas', 'Piezas contadas', f => f._piezas, { align: 'right' }),
  columna('precio', 'Precio', f => (num(f.precio_catalogo) > 0 ? num(f.precio_catalogo) : null), { align: 'right' }),
]

export function CodigosInternos({ filas, sedesNombre }) {
  const nav = useNavigate()
  const base = useMemo(() => (filas ?? []).filter(f => f.estado !== 'pausado' && esInterno(f) && (f.sedes ?? []).length > 0).map(f => ({
    ...f, _n: new Set(f.sedes.map(s => s.sede_id)).size, _piezas: f.sedes.reduce((t, s) => t + num(s.piezas), 0),
    _sedes: [...new Set(f.sedes.map(s => corto(sedesNombre[s.sede_id] ?? s.sede ?? 'Sucursal')))].sort().join(', '),
  })), [filas, sedesNombre])
  const t = useTablaOrdenable(base, COLS_INT)
  const [sel, setSel] = useState({})
  const elegidos = t.visibles.filter(f => sel[f.id])
  const todosMarcados = t.visibles.length > 0 && t.visibles.every(f => sel[f.id])
  const marcarTodos = () => setSel(s => { const n = { ...s }; for (const f of t.visibles) { if (todosMarcados) delete n[f.id]; else n[f.id] = true } return n })
  const imprimir = porPiezas => {
    const lista = (elegidos.length ? elegidos : t.visibles).map(f => `${f.id}:${porPiezas ? Math.max(1, Math.round(f._piezas)) : 1}`)
    nav(`/productos/etiquetas?sel=${encodeURIComponent(lista.join(','))}`)
  }
  return (
    <div className="card">
      <p style={{ marginTop: 0, fontSize: 13 }}>
        Productos que <b>no traían código del proveedor</b> y ya tienen un <b>código interno</b>. Imprime sus etiquetas y pégalas en el producto o en su anaquel:
        así la siguiente sucursal escanea esa etiqueta y el producto cae en el MISMO ID, en lugar de darlo de alta otra vez y duplicarlo.
        Antes de imprimir conviene unir los duplicados en «Equivalencias entre sucursales», para imprimir el código que se queda.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <button className="btn sm" disabled={!t.visibles.length} onClick={() => imprimir(false)}><Printer size={13} /> Imprimir 1 etiqueta de {elegidos.length ? `los ${elegidos.length} marcados` : `los ${t.visibles.length} de la lista`}</button>
        <button className="btn sm o" disabled={!t.visibles.length} onClick={() => imprimir(true)} title="Una etiqueta por pieza contada">Una por pieza contada</button>
        <LimpiarTabla tabla={t.tabla} />
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t.visibles.length} de {base.length} productos con código interno</span>
      </div>
      {!base.length ? <div style={{ textAlign: 'center', color: 'var(--muted)' }}>No hay productos con código interno capturados.</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla" style={{ width: '100%', fontSize: 13 }}>
            <thead><tr><th><input type="checkbox" aria-label="Marcar todos" checked={todosMarcados} onChange={marcarTodos} /></th>{COLS_INT.map(c => <ThCol key={c.key} t={t} k={c.key} />)}</tr></thead>
            <tbody>{t.visibles.slice(0, 500).map(f => (
              <tr key={f.id}>
                <td><input type="checkbox" aria-label={`Marcar ${f.nombre}`} checked={!!sel[f.id]} onChange={e => setSel(s => ({ ...s, [f.id]: e.target.checked }))} /></td>
                <td>{f.folio}</td><td style={{ fontFamily: 'monospace', fontSize: 12 }}>{f.codigo || f.sku}</td><td>{f.nombre}{f.estado === 'provisional' ? <span style={{ fontSize: 11, color: '#b45309' }}> · nuevo</span> : null}</td>
                <td>{f.marca ?? ''}</td><td>{f._sedes}</td><td style={{ textAlign: 'right' }}>{f._n}</td><td style={{ textAlign: 'right' }}>{f._piezas}</td>
                <td style={{ textAlign: 'right' }}>{num(f.precio_catalogo) > 0 ? moneda(f.precio_catalogo) : '—'}</td>
              </tr>))}</tbody>
          </table>
        </div>)}
    </div>
  )
}
