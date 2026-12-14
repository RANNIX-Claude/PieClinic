// Productos · Etiquetas: imprimir etiquetas con código de barras para pegar en la mercancía y poder leerla con el escáner o la cámara.
// El código es el del fabricante si existe; si no, el SKU (ID interno) en Code 128 — así se etiquetan los productos que llegan sin código o con código
// repetido de fábrica. Caja, Conteo inicial y Consulta de producto reconocen el SKU igual que un código de barras.
// Formatos: hoja carta de 30 o 65 etiquetas, o etiquetadora térmica (una etiqueta por página). «Probar lectura»: cámara o lector USB → qué producto encuentra el sistema.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import LimpiarBusqueda, { teclaLimpiar } from '../../../components/ui/LimpiarBusqueda'
import JsBarcode from 'jsbarcode'
import toast from 'react-hot-toast'
import { Printer, Search, ScanBarcode, CheckSquare, Square, X } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { codigoEtiqueta, varianteTexto, armarEtiquetas, paginar, FORMATOS } from '../../../lib/plataforma/etiquetas'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import EscanerCamara from '../../../components/ui/EscanerCamara'
import { useLectura, msgError } from './comun'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const sinAcentos = t => (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const POR_PAGINA = 100
const COLS_ETQ = [
  columna('producto', 'Producto', p => p.nombre),
  columna('variante', 'Modelo · color · talla', p => varianteTexto(p) || null),
  columna('codigo', 'Código que se imprime', p => codigoEtiqueta(p).valor || null),
  columna('precio', 'Precio', p => p.precio_lista == null ? null : Number(p.precio_lista), { align: 'right' }),
]

function Barras({ codigo, alto, grosor = 2, texto = true, fuente = 14 }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!ref.current || !codigo?.valor) return
    try { JsBarcode(ref.current, codigo.valor, { format: codigo.formato, height: alto, width: grosor, fontSize: fuente, margin: 0, textMargin: 1, displayValue: texto, background: '#ffffff', lineColor: '#000000' }) }
    catch { try { JsBarcode(ref.current, codigo.valor, { format: 'CODE128', height: alto, width: grosor, fontSize: fuente, margin: 0, displayValue: texto }) } catch { /* no representable */ } }
  }, [codigo?.valor, codigo?.formato, alto, grosor, texto, fuente])
  return <svg ref={ref} role="img" aria-label={`Código ${codigo?.valor}`} style={{ maxWidth: '100%', maxHeight: '100%', display: 'block' }} />
}

/** Una etiqueta física: nombre (2 líneas máx.), variante, código de barras y, opcional, precio. Medidas en mm. */
function Etiqueta({ e, ancho, alto, conPrecio, conNombre }) {
  if (!e) return <div style={{ width: `${ancho}mm`, height: `${alto}mm` }} />
  const { producto: p, codigo } = e
  const chica = ancho < 45
  return (
    <div style={{ width: `${ancho}mm`, height: `${alto}mm`, padding: '1.2mm 2mm', boxSizing: 'border-box', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', color: '#000', background: '#fff', fontFamily: 'Arial, sans-serif' }}>
      {conNombre && <div style={{ fontSize: chica ? '5.5pt' : '6.5pt', fontWeight: 700, lineHeight: 1.1, maxHeight: chica ? '4.4mm' : '5mm', overflow: 'hidden' }}>{p.nombre}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: chica ? '5pt' : '6pt', lineHeight: 1.1 }}>
        <span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{varianteTexto(p) || p.sku}</span>
        {conPrecio && p.precio_lista != null && <b style={{ marginLeft: 4, whiteSpace: 'nowrap' }}>{moneda(p.precio_lista)}</b>}
      </div>
      <div className="etq-barras" style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
        <Barras codigo={codigo} alto={chica ? 28 : 34} grosor={2} fuente={chica ? 11 : 13} />
      </div>
    </div>
  )
}

/** Hojas a imprimir, con @page del formato. Se monta fuera de #root en .hoja-print (theme.css oculta lo demás al imprimir). */
function HojasImpresion({ paginas, formato, conPrecio, conNombre, nodo }) {
  const f = FORMATOS[formato]
  const [pw, ph] = f.pagina, [mt, ml] = f.margen, [ew, eh] = f.etiqueta, [sx, sy] = f.separacion
  return createPortal(
    <>
      <style>{`@media print { @page { size: ${pw}mm ${ph}mm; margin: 0; } body.imprimiendo-hoja .hoja-print { font-size: 8pt; } .etq-barras svg { max-width: 100%; height: 100%; } }`}</style>
      {paginas.map((pag, i) => (
        <div key={i} style={{ width: `${pw}mm`, height: `${ph}mm`, padding: `${mt}mm 0 0 ${ml}mm`, boxSizing: 'border-box', pageBreakAfter: i < paginas.length - 1 ? 'always' : 'auto', breakAfter: i < paginas.length - 1 ? 'page' : 'auto', overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${f.columnas}, ${ew}mm)`, gridAutoRows: `${eh}mm`, columnGap: `${sx}mm`, rowGap: `${sy}mm` }}>
            {pag.map((e, j) => <Etiqueta key={j} e={e} ancho={ew} alto={eh} conPrecio={conPrecio} conNombre={conNombre} />)}
          </div>
        </div>
      ))}
    </>, nodo)
}

function ProbarLectura({ onCerrar }) {
  const [camara, setCamara] = useState(false)
  const [texto, setTexto] = useState('')
  const [resultados, setResultados] = useState([])
  const buscar = async codigo => {
    const v = String(codigo ?? '').trim(); if (!v) return
    const { data, error } = await rpc('producto_por_codigo', { p_codigo: v })
    setResultados(r => [{ codigo: v, producto: data, error: error?.message, hora: new Date().toLocaleTimeString('es-MX') }, ...r].slice(0, 10))
    if (error) toast.error(error.message); else if (!data) toast.error(`«${v}» no corresponde a ningún producto`); else toast.success(`Leído: ${data.nombre}`)
  }
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Probar lectura</h3>
        <button className="btn o sm" onClick={onCerrar}><X size={13} /> Cerrar</button>
      </div>
      <div style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 8px' }}>Escanea una etiqueta con el lector USB (se escribe aquí y da Enter) o con la cámara. El sistema busca igual que en Caja y en Conteo inicial: código de barras, SKU o clave alterna.</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input autoFocus placeholder="Escanea o escribe el código y Enter…" value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { buscar(texto); setTexto('') } }} style={{ flex: '1 1 260px' }} />
        <button className="btn o" onClick={() => setCamara(c => !c)}><ScanBarcode size={14} /> {camara ? 'Apagar cámara' : 'Usar cámara'}</button>
      </div>
      {camara && <EscanerCamara onCodigo={buscar} onError={m => { toast.error(m); setCamara(false) }} />}
      {resultados.length > 0 && (
        <table className="tabla" style={{ width: '100%', marginTop: 10 }}>
          <thead><tr><th>Hora</th><th>Código leído</th><th>Producto encontrado</th><th>SKU</th></tr></thead>
          <tbody>{resultados.map((r, i) => <tr key={i}><td>{r.hora}</td><td><code>{r.codigo}</code></td>
            <td style={{ color: r.producto ? undefined : 'var(--danger, #b91c1c)' }}>{r.producto ? r.producto.nombre : r.error ?? 'No encontrado'}{r.producto?.coincidencias > 1 ? ` (⚠ ${r.producto.coincidencias} productos con ese código)` : ''}</td>
            <td>{r.producto?.sku ?? '—'}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  )
}

export default function EtiquetasProductos() {
  const puedeLeer = usePermiso('compras.ver') || usePermiso('catalogo.editar')
  const q = useLectura('etiquetas-productos', 'prp_productos', { sedeCol: false, filtros: { estado: ['activo', 'provisional'] }, orden: [{ columna: 'categoria' }, { columna: 'nombre' }], limite: 6000,
    columnas: 'id,sku,codigo_barras,nombre,categoria,marca,modelo,color,talla,precio_lista' })
  const [texto, setTexto] = useState('')
  const [linea, setLinea] = useState('')
  const [soloSinCodigo, setSoloSinCodigo] = useState(false)
  const [sel, setSel] = useState({})          // { producto_id: cantidad }
  const [cantidad, setCantidad] = useState(1)
  const [formato, setFormato] = useState('carta30')
  const [saltar, setSaltar] = useState(0)
  const [conPrecio, setConPrecio] = useState(true)
  const [conNombre, setConNombre] = useState(true)
  const [pagina, setPagina] = useState(0)
  const [probar, setProbar] = useState(false)
  // ?sku=… (desde la ficha del producto): abre con ese producto elegido
  const [sp] = useSearchParams()
  const skuInicial = sp.get('sku')
  useEffect(() => {
    if (!skuInicial || !q.filas.length) return
    const p = q.filas.find(x => x.sku === skuInicial)
    if (p) { setTexto(skuInicial); setSel(s => (s[p.id] ? s : { ...s, [p.id]: 1 })) }
  }, [skuInicial, q.filas])
  // ?sel=id:n,id:n (desde «Alta sin código de barras»): llega con la tanda armada; se refresca el catálogo para ver los productos recién creados
  const selInicial = sp.get("sel")
  const refrescado = useRef(false)
  useEffect(() => { if (selInicial && !refrescado.current) { refrescado.current = true; q.refrescar() } }, [selInicial]) // eslint-disable-line react-hooks/exhaustive-deps
  const aplicadoSel = useRef(false)
  useEffect(() => {
    if (!selInicial || aplicadoSel.current || !q.filas.length) return
    const pares = selInicial.split(",").map(x => x.split(":")).filter(([id, n]) => id && Number(n) > 0)
    if (!pares.every(([id]) => q.filas.some(p => p.id === id))) return   // aún no llega el catálogo actualizado
    aplicadoSel.current = true
    setSel(Object.fromEntries(pares.map(([id, n]) => [id, Math.min(500, Math.floor(Number(n)))])))
  }, [selInicial, q.filas])
  const [nodo, setNodo] = useState(null)
  const [imprimiendo, setImprimiendo] = useState(false)
  useEffect(() => { const d = document.createElement('div'); d.className = 'hoja-print'; document.body.appendChild(d); setNodo(d); return () => d.remove() }, [])
  // Las hojas se montan solo al imprimir (pueden ser cientos de códigos); se espera a que JsBarcode los dibuje y se abre el diálogo de impresión.
  useEffect(() => {
    if (!imprimiendo) return
    document.body.classList.add('imprimiendo-hoja')
    const quitar = () => { document.body.classList.remove('imprimiendo-hoja'); window.removeEventListener('afterprint', quitar); setImprimiendo(false) }
    window.addEventListener('afterprint', quitar)
    const t = setTimeout(() => window.print(), 400)
    return () => clearTimeout(t)
  }, [imprimiendo])

  const lineas = useMemo(() => [...new Set(q.filas.map(p => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [q.filas])
  const filas = useMemo(() => {
    const t = sinAcentos(texto.trim())
    return q.filas.filter(p => (!linea || p.categoria === linea) && (!soloSinCodigo || !p.codigo_barras)
      && (!t || sinAcentos(`${p.nombre} ${p.sku} ${p.codigo_barras} ${p.modelo} ${p.color} ${p.talla} ${p.marca}`).includes(t)))
  }, [q.filas, texto, linea, soloSinCodigo])
  const t = useTablaOrdenable(filas, COLS_ETQ)
  useEffect(() => { setPagina(0) }, [texto, linea, soloSinCodigo, t.tabla.orden, t.tabla.filtros, t.tabla.rangos])
  const visibles = t.visibles.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)
  const { etiquetas, omitidos } = useMemo(() => armarEtiquetas(q.filas, sel, { saltar: FORMATOS[formato].tipo === 'hoja' ? saltar : 0 }), [q.filas, sel, saltar, formato])
  const paginas = useMemo(() => paginar(etiquetas, formato), [etiquetas, formato])
  const elegidos = Object.values(sel).filter(n => n > 0).length
  const sinCodigo = q.filas.filter(p => !p.codigo_barras).length

  const alternar = p => setSel(s => { const n = { ...s }; if (n[p.id]) delete n[p.id]; else n[p.id] = cantidad; return n })
  const marcarFiltrados = () => setSel(s => { const n = { ...s }; for (const p of t.visibles) n[p.id] = n[p.id] || cantidad; return n })
  const imprimir = () => {
    if (!etiquetas.some(Boolean)) return toast.error('Elige al menos un producto')
    setImprimiendo(true)
  }
  const f = FORMATOS[formato]

  if (!puedeLeer) return <div className="card">Sin acceso a las etiquetas de productos.</div>
  return (
    <div className="pagina">
      <PageHeader titulo="Etiquetas de productos" subtitulo="Imprime etiquetas con código de barras para pegarlas en la mercancía. Si el producto no trae código de fábrica (o el de fábrica está repetido), la etiqueta lleva su SKU, que Caja, Conteo inicial y Consulta de producto leen igual."
        acciones={<button className="btn o" onClick={() => setProbar(v => !v)}><ScanBarcode size={14} /> Probar lectura</button>} />
      {probar && <ProbarLectura onCerrar={() => setProbar(false)} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Productos activos" value={q.filas.length} />
        <KPICard title="Sin código de barras (llevarán su SKU)" value={sinCodigo} onClick={() => setSoloSinCodigo(true)} activo={soloSinCodigo} />
        <KPICard title="Productos elegidos" value={elegidos} />
        <KPICard title="Etiquetas a imprimir" value={`${etiquetas.filter(Boolean).length} · ${paginas.length} ${f.tipo === 'hoja' ? 'hoja(s)' : 'etiqueta(s)'}`} />
      </div>
      {q.error && <div className="card" style={{ color: 'var(--red)', marginBottom: 10 }}>{msgError(q.error)}</div>}

      <div className="card" style={{ marginBottom: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, alignItems: 'end' }}>
        <label>Formato<select value={formato} onChange={e => setFormato(e.target.value)}>{Object.entries(FORMATOS).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}</select></label>
        {f.tipo === 'hoja' && <label>Saltar etiquetas al inicio (hoja ya usada)<input type="number" min="0" max={f.columnas * f.filas - 1} value={saltar} onChange={e => setSaltar(Math.max(0, Number(e.target.value) || 0))} /></label>}
        <label>Etiquetas por producto al marcar<input type="number" min="1" max="500" value={cantidad} onChange={e => setCantidad(Math.max(1, Number(e.target.value) || 1))} /></label>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
          <label><input type="checkbox" checked={conNombre} onChange={e => setConNombre(e.target.checked)} /> Nombre</label>
          <label><input type="checkbox" checked={conPrecio} onChange={e => setConPrecio(e.target.checked)} /> Precio</label>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={imprimir} disabled={!elegidos || imprimiendo}><Printer size={14} /> Imprimir etiquetas</button>
          {elegidos > 0 && <button className="btn o" onClick={() => setSel({})}>Quitar selección</button>}
        </div>
      </div>
      {omitidos > 0 && <div className="card" style={{ color: '#b45309', marginBottom: 10 }}>⚠ {omitidos} producto(s) elegidos no tienen ni código ni SKU y no se imprimirán.</div>}

      <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
          <input aria-label="Buscar producto" placeholder="Buscar por nombre, SKU, código, modelo, color o talla…" value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={teclaLimpiar(() => setTexto(''))} onFocus={e => e.target.select()} style={{ width: '100%', paddingLeft: 32, paddingRight: 36 }} />
          <LimpiarBusqueda valor={texto} onLimpiar={() => setTexto('')} />
        </div>
        <select value={linea} onChange={e => setLinea(e.target.value)} aria-label="Línea"><option value="">Todas las líneas</option>{lineas.map(l => <option key={l}>{l}</option>)}</select>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={soloSinCodigo} onChange={e => setSoloSinCodigo(e.target.checked)} /> Solo sin código de barras</label>
        <button className="btn o sm" onClick={marcarFiltrados} disabled={!t.visibles.length}><CheckSquare size={13} /> Marcar los {t.visibles.length} filtrados</button>
      </div>

      {q.cargando ? <div className="card">Cargando…</div> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          {t.tabla.hayCambios && <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}><LimpiarTabla tabla={t.tabla} /></div>}
          <table className="tabla" style={{ width: '100%', minWidth: 820 }}>
            <thead><tr><th />{COLS_ETQ.map(c => <ThCol key={c.key} t={t} k={c.key} />)}<th style={{ width: 110 }}>Etiquetas</th></tr></thead>
            <tbody>
              {visibles.map(p => { const c = codigoEtiqueta(p), n = sel[p.id] ?? 0; return (
                <tr key={p.id} style={n ? { background: 'var(--accent-light)' } : undefined}>
                  <td><button type="button" className="btn o sm" aria-label={n ? 'Quitar' : 'Elegir'} onClick={() => alternar(p)}>{n ? <CheckSquare size={14} /> : <Square size={14} />}</button></td>
                  <td><div style={{ fontWeight: 600 }}>{p.nombre}</div><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{[p.sku, p.categoria, p.marca].filter(Boolean).join(' · ')}</div></td>
                  <td style={{ fontSize: 13 }}>{varianteTexto(p) || '—'}</td>
                  <td>{c.valor ? <><code>{c.valor}</code><div style={{ fontSize: 11, color: c.origen === 'sku' ? '#b45309' : 'var(--muted)' }}>{c.origen === 'sku' ? 'SKU (sin código de fábrica) · Code 128' : c.formato === 'EAN13' ? 'EAN-13 de fábrica' : `${c.formato} de fábrica`}</div></> : <span style={{ color: 'var(--danger, #b91c1c)' }}>Sin código ni SKU</span>}</td>
                  <td>{p.precio_lista != null ? moneda(p.precio_lista) : '—'}</td>
                  <td><input type="number" min="0" max="500" value={n || ''} placeholder="0" onChange={e => { const v = Math.max(0, Number(e.target.value) || 0); setSel(s => { const x = { ...s }; if (v) x[p.id] = v; else delete x[p.id]; return x }) }} style={{ width: 70 }} /></td>
                </tr>) })}
              {!visibles.length && <tr><td colSpan={6}>Sin productos con ese criterio.</td></tr>}
            </tbody>
          </table>
          {t.visibles.length > POR_PAGINA && (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', marginTop: 8, fontSize: 13 }}>
              <button className="btn o sm" disabled={!pagina} onClick={() => setPagina(p => p - 1)}>Anterior</button>
              <span>{pagina * POR_PAGINA + 1}–{Math.min(t.visibles.length, (pagina + 1) * POR_PAGINA)} de {t.visibles.length}</span>
              <button className="btn o sm" disabled={(pagina + 1) * POR_PAGINA >= t.visibles.length} onClick={() => setPagina(p => p + 1)}>Siguiente</button>
            </div>
          )}
        </div>
      )}

      {etiquetas.some(Boolean) && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>Vista previa {paginas.length > 1 ? `(primera de ${paginas.length} ${f.tipo === 'hoja' ? 'hojas' : 'etiquetas'})` : ''}</h3>
          <div style={{ overflowX: 'auto', background: '#e5e7eb', padding: 10, borderRadius: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${f.columnas}, ${f.etiqueta[0]}mm)`, gridAutoRows: `${f.etiqueta[1]}mm`, columnGap: `${f.separacion[0]}mm`, rowGap: '1mm', width: 'max-content' }}>
              {(paginas[0] ?? []).slice(0, f.tipo === 'hoja' ? f.columnas * 4 : 1).map((e, j) => <div key={j} style={{ outline: '1px dashed #9ca3af' }}><Etiqueta e={e} ancho={f.etiqueta[0]} alto={f.etiqueta[1]} conPrecio={conPrecio} conNombre={conNombre} /></div>)}
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Al imprimir: tamaño real (100 %, sin «ajustar a la página») y sin encabezados del navegador. Para etiquetadora térmica elige la impresora de etiquetas y el papel del mismo tamaño.</div>
        </div>
      )}

      {nodo && imprimiendo && <HojasImpresion paginas={paginas} formato={formato} conPrecio={conPrecio} conNombre={conNombre} nodo={nodo} />}
    </div>
  )
}
