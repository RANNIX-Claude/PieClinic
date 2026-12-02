// Captura de precios: un grid con todos los productos del catálogo único, una columna de PRECIO DE COMPRA (costo, sin IVA) y otra, separada,
// de PRECIO DE VENTA (con IVA incluido, P-056). Solo administración. Qué hace cada guardado:
//  · compra → productos.costo_promedio (es el costo de arranque; las compras posteriores lo promedian) y deja de ser «costo estimado».
//  · venta  → una versión nueva en `precios` (el anterior queda en el histórico; nunca se sobrescribe).
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Save, RotateCcw } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { actualizar, insertar, leer } from '../../../lib/api'
import { hoyISO } from '../../../lib/formato'
import { nuevaVersionPrecio } from '../../../lib/comercial/precios'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import { useProductos, msgError, num } from './comun'

const POR_PAGINA = 50
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const aNum = v => (v === '' || v == null ? null : Number(String(v).replace(/[$,\s]/g, '')))
const margen = (venta, compra, iva) => {
  if (!(venta > 0) || compra == null || compra < 0) return null
  const base = iva === '16' ? venta / 1.16 : venta
  return base > 0 ? ((base - compra) / base) * 100 : null
}

export default function CapturaPrecios() {
  const qc = useQueryClient()
  const puedeEditar = usePermiso('catalogo.editar')
  const verCostos = usePermiso('inventario.ver_costos')
  const { productos, cargando, error } = useProductos()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [marca, setMarca] = useState('')
  const [solo, setSolo] = useState('')           // '' | sin_compra | sin_venta | modificados
  const [pag, setPag] = useState(0)
  const [ed, setEd] = useState({})               // { [producto_id]: { compra?, venta? } } solo lo que se tocó
  const [guardando, setGuardando] = useState(false)
  const [errores, setErrores] = useState({})

  const activos = useMemo(() => productos.filter(p => p.estado !== 'pausado'), [productos])
  const categorias = useMemo(() => [...new Set(activos.map(p => p.categoria))].sort(), [activos])
  const marcas = useMemo(() => [...new Set(activos.map(p => (p.marca ?? '').trim()).filter(Boolean))].sort(), [activos])

  const valor = (p, campo) => (ed[p.id]?.[campo] !== undefined ? ed[p.id][campo] : campo === 'compra' ? (num(p.costo_promedio) > 0 ? String(p.costo_promedio) : '') : (num(p.precio_lista) > 0 ? String(p.precio_lista) : ''))
  const tocado = p => ed[p.id] && (ed[p.id].compra !== undefined || ed[p.id].venta !== undefined)

  const filtrados = useMemo(() => {
    const t = norm(q).trim().split(/\s+/).filter(Boolean)
    return activos.filter(p => {
      if (cat && p.categoria !== cat) return false
      if (marca && (p.marca ?? '').trim() !== marca) return false
      if (t.length) { const h = norm(`${p.sku} ${p.modelo ?? ''} ${p.talla ?? ''} ${p.color ?? ''} ${p.nombre} ${p.marca ?? ''} ${p.categoria ?? ''} ${p.codigo_barras ?? ''} ${p.clave_alterna ?? ''}`); if (!t.every(w => h.includes(w))) return false }
      if (solo === 'sin_compra') return !(num(p.costo_promedio) > 0)
      if (solo === 'sin_venta') return !(num(p.precio_lista) > 0)
      if (solo === 'modificados') return tocado(p)
      return true
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activos, q, cat, marca, solo, ed])
  const paginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA))
  const pagina = Math.min(pag, paginas - 1)
  const visibles = filtrados.slice(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA)

  const nTocados = activos.filter(tocado).length
  const sinCompra = activos.filter(p => !(num(p.costo_promedio) > 0)).length
  const sinVenta = activos.filter(p => !(num(p.precio_lista) > 0)).length
  const set = (id, campo, v) => { setEd(x => ({ ...x, [id]: { ...x[id], [campo]: v } })); setErrores(e => ({ ...e, [id]: undefined })) }
  const revertir = id => setEd(x => { const n = { ...x }; delete n[id]; return n })

  const guardar = async () => {
    const lista = activos.filter(tocado)
    if (!lista.length) return
    setGuardando(true)
    let ok = 0; const mal = {}
    for (const p of lista) {
      const c = ed[p.id].compra, v = ed[p.id].venta
      try {
        if (c !== undefined) {
          const n = aNum(c)
          if (c !== '' && !(n >= 0)) throw new Error('Precio de compra inválido')
          if (n != null && n !== num(p.costo_promedio)) {
            const r = await actualizar('productos', p.id, { costo_promedio: n, costo_estimado: false })
            if (r.error) throw new Error(r.error.message)
          }
        }
        if (v !== undefined) {
          const n = aNum(v)
          if (v !== '' && !(n >= 0)) throw new Error('Precio de venta inválido')
          if (n != null && n !== num(p.precio_lista)) {
            const previos = await leer('precios', { sedeCol: false, filtros: { item_tipo: 'producto', producto_id: p.id }, limite: 500 })
            if (previos.error) throw new Error(previos.error.message)
            const ver = nuevaVersionPrecio(previos.data.filter(x => x.sede_id == null), { vigente_desde: hoyISO(), precio: n, motivo: 'Captura en inventario' })
            if (!ver.ok) throw new Error(ver.error.includes('traslapada') ? 'Este producto ya cambió de precio hoy: corrígelo en el catálogo o espera a mañana' : ver.error)
            const r = await insertar('precios', { item_tipo: 'producto', producto_id: p.id, sede_id: null, vigente_desde: ver.nueva.vigente_desde, precio: ver.nueva.precio, tipo_precio: 'fijo', motivo: ver.nueva.motivo })
            if (r.error) throw new Error(r.error.message)
          }
        }
        ok++
      } catch (e) { mal[p.id] = e.message || 'No se pudo guardar' }
    }
    setGuardando(false)
    qc.invalidateQueries()
    setErrores(mal)
    // lo guardado sale de «modificados»; lo que falló se queda para corregirlo
    setEd(x => Object.fromEntries(Object.entries(x).filter(([id]) => mal[id])))
    const nMal = Object.keys(mal).length
    if (ok) toast.success(`${ok} producto${ok === 1 ? '' : 's'} guardado${ok === 1 ? '' : 's'}`)
    if (nMal) toast.error(`${nMal} sin guardar: revisa las filas marcadas`)
  }

  if (!verCostos) return <div className="pagina"><div className="card">Los precios de compra solo los ve y captura administración.</div></div>
  return (
    <div className="pagina">
      <PageHeader titulo="Captura de precios" subtitulo="Precio de compra (costo, sin IVA) y precio de venta (IVA incluido) de cada producto del catálogo"
        acciones={puedeEditar && <>
          <button className="btn o" disabled={!nTocados || guardando} onClick={() => { setEd({}); setErrores({}) }}><RotateCcw size={14} /> Descartar</button>
          <button className="btn" disabled={!nTocados || guardando} onClick={guardar}><Save size={14} /> {guardando ? 'Guardando…' : `Guardar cambios (${nTocados})`}</button></>} />
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Productos activos" value={activos.length} loading={cargando} />
        <KPICard title="Sin precio de compra" value={sinCompra} color="var(--gold)" loading={cargando} onClick={() => { setSolo('sin_compra'); setPag(0) }} activo={solo === 'sin_compra'} />
        <KPICard title="Sin precio de venta" value={sinVenta} color="var(--red)" loading={cargando} onClick={() => { setSolo('sin_venta'); setPag(0) }} activo={solo === 'sin_venta'} />
        <KPICard title="Cambios sin guardar" value={nTocados} color="var(--green)" onClick={() => { setSolo('modificados'); setPag(0) }} activo={solo === 'modificados'} />
      </div>
      <div className="card">
        <div className="toolbar" style={{ marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
          <input style={{ minWidth: 260 }} placeholder="Buscar SKU, producto, marca o código…" value={q} onChange={e => { setQ(e.target.value); setPag(0) }} />
          <select value={cat} onChange={e => { setCat(e.target.value); setPag(0) }}><option value="">Línea (categoría): todas</option>{categorias.map(c => <option key={c}>{c}</option>)}</select>
          <select value={marca} onChange={e => { setMarca(e.target.value); setPag(0) }}><option value="">Marca: todas</option>{marcas.map(m => <option key={m}>{m}</option>)}</select>
          <select value={solo} onChange={e => { setSolo(e.target.value); setPag(0) }}><option value="">Todos</option><option value="sin_compra">Sin precio de compra</option><option value="sin_venta">Sin precio de venta</option><option value="modificados">Con cambios sin guardar</option></select>
          <span style={{ color: 'var(--muted)', fontSize: 12 }}>{filtrados.length} producto{filtrados.length === 1 ? '' : 's'}</span>
        </div>
        {error && <div style={{ color: 'var(--red)', marginBottom: 8 }}>{msgError(error)}</div>}
        <div className="tabla-wrap"><table>
          <thead><tr><th>SKU (ID)</th><th>Modelo</th><th>Producto</th><th>Color</th><th>Talla</th><th>Línea</th><th>Marca</th>
            <th style={{ textAlign: 'right' }}>Precio de compra</th><th style={{ textAlign: 'right' }}>Precio de venta</th><th style={{ textAlign: 'right' }}>Margen</th><th /></tr></thead>
          <tbody>
            {visibles.map(p => {
              const c = aNum(valor(p, 'compra')), v = aNum(valor(p, 'venta')), m = margen(v, c, p.iva_tipo)
              const fondo = errores[p.id] ? 'color-mix(in srgb, var(--red) 10%, transparent)' : tocado(p) ? 'color-mix(in srgb, var(--gold) 14%, transparent)' : undefined
              return (
                <tr key={p.id} style={{ background: fondo }}>
                  <td>{p.sku}</td><td>{p.modelo ?? '—'}</td><td><b>{p.nombre}</b>{errores[p.id] && <div style={{ color: 'var(--red)', fontSize: 12 }}>{errores[p.id]}</div>}</td>
                  <td>{p.color ?? '—'}</td><td>{p.talla ?? '—'}</td><td>{p.categoria}</td><td>{p.marca ?? '—'}</td>
                  <td style={{ textAlign: 'right' }}><input inputMode="decimal" disabled={!puedeEditar} style={{ width: 100, textAlign: 'right' }} placeholder="0.00" value={valor(p, 'compra')} onChange={e => set(p.id, 'compra', e.target.value)} /></td>
                  <td style={{ textAlign: 'right' }}><input inputMode="decimal" disabled={!puedeEditar} style={{ width: 100, textAlign: 'right' }} placeholder="0.00" value={valor(p, 'venta')} onChange={e => set(p.id, 'venta', e.target.value)} /></td>
                  <td style={{ textAlign: 'right', color: m != null && m < 0 ? 'var(--red)' : undefined }}>{m == null ? '—' : `${Math.round(m)} %`}</td>
                  <td>{tocado(p) && <button className="btn o sm" title="Deshacer" onClick={() => revertir(p.id)}><RotateCcw size={12} /></button>}</td>
                </tr>)
            })}
            {!cargando && !visibles.length && <tr><td colSpan={11} style={{ color: 'var(--muted)' }}>Sin productos con ese filtro.</td></tr>}
          </tbody></table></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
          <button className="btn o sm" disabled={pagina === 0} onClick={() => setPag(pagina - 1)}>Anterior</button>
          <span style={{ fontSize: 13 }}>Página {pagina + 1} de {paginas}</span>
          <button className="btn o sm" disabled={pagina >= paginas - 1} onClick={() => setPag(pagina + 1)}>Siguiente</button>
          <span style={{ color: 'var(--muted)', fontSize: 12, marginLeft: 'auto' }}>Compra sin IVA · Venta con IVA incluido · El precio de venta anterior queda en el histórico · Los cambios se guardan juntos con el botón de arriba</span>
        </div>
      </div>
    </div>
  )
}
