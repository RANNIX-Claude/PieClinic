// Consulta de producto: se busca por nombre, SKU, marca o código y se ve cuántas piezas hay EN TOTAL y en cada sucursal
// («10 = 3 en Centenario + 7 en Valle de Chalco»), con su precio vigente y los últimos movimientos de ese producto.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { moneda, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import { useLectura, useProductos, BadgeExist, TIPO_MOV, num, qty } from './comun'

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export default function ConsultaProducto() {
  const nav = useNavigate()
  const { sedes } = useApp()
  const verCostos = usePermiso('inventario.ver_costos')
  const { productos, cargando } = useProductos()
  const inv = useLectura('cons-inv', 'prp_inventario', { sedeId: null, limite: 20000 })
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)

  const hallados = useMemo(() => {
    const t = norm(q).trim()
    if (t.length < 2) return []
    const palabras = t.split(/\s+/)
    return productos.filter(p => { const h = norm(`${p.sku} ${p.nombre} ${p.marca ?? ''} ${p.categoria ?? ''} ${p.codigo_barras ?? ''} ${p.clave_alterna ?? ''}`); return palabras.every(w => h.includes(w)) }).slice(0, 40)
  }, [q, productos])

  return (
    <div className="pagina">
      <PageHeader titulo="Consulta de producto" subtitulo="Busca un producto y mira cuántas piezas hay en total y en cada sucursal" />
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="toolbar" style={{ gap: 8 }}>
          <Search size={16} />
          <input autoFocus style={{ flex: 1, minWidth: 280 }} placeholder="Nombre, SKU, marca o código de barras (ej. rodillera, SCN1, medipar)…" value={q} onChange={e => { setQ(e.target.value); setSel(null) }} />
        </div>
        {cargando && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Cargando catálogo…</div>}
        {!cargando && q.trim().length < 2 && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Escribe al menos 2 letras. Se pueden combinar palabras: «rodillera neopreno».</div>}
        {q.trim().length >= 2 && !hallados.length && !cargando && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Sin coincidencias.</div>}
        {hallados.length > 0 && !sel && (
          <div className="tabla-wrap" style={{ marginTop: 10 }}><table>
            <thead><tr><th>SKU</th><th>Producto</th><th>Marca</th><th>Categoría</th><th style={{ textAlign: 'right' }}>Existencia total</th><th style={{ textAlign: 'right' }}>Precio</th></tr></thead>
            <tbody>{hallados.map(p => {
              const tot = inv.filas.filter(i => i.producto_id === p.id).reduce((a, i) => a + num(i.existencia), 0)
              return <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => setSel(p)}><td>{p.sku}</td><td><b>{p.nombre}</b></td><td>{p.marca ?? '—'}</td><td>{p.categoria}</td>
                <td style={{ textAlign: 'right' }}><b>{qty(tot)}</b></td><td style={{ textAlign: 'right' }}>{p.precio_lista == null ? '—' : moneda(p.precio_lista)}</td></tr>
            })}</tbody></table></div>
        )}
      </div>
      {sel && <Ficha producto={sel} sedes={sedes} inv={inv} verCostos={verCostos} nav={nav} onVolver={() => setSel(null)} hayLista={hallados.length > 1} />}
    </div>
  )
}

function Ficha({ producto: p, sedes, inv, verCostos, nav, onVolver, hayLista }) {
  const filas = sedes.map(s => ({ s, i: inv.filas.find(i => i.producto_id === p.id && i.sede_id === s.id) }))
  const total = filas.reduce((a, f) => a + num(f.i?.existencia), 0)
  const desglose = filas.map(f => num(f.i?.existencia)).join(' + ')
  const k = useLectura('cons-kx', 'prp_kardex', { sedeId: null, filtros: { producto_id: p.id }, orden: { columna: 'fecha', asc: false }, limite: 15 })
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{p.nombre}</div>
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>{p.sku} · {p.marca ?? 'Sin marca'} · {p.categoria}{p.presentacion ? ` · ${p.presentacion}` : ''}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 26, fontWeight: 800 }}>{qty(total)} <small style={{ fontSize: 13, fontWeight: 400 }}>en total</small></div>
          {filas.length > 1 && <div style={{ color: 'var(--muted)', fontSize: 13 }}>{qty(total)} = {desglose}</div>}
          <div style={{ fontSize: 13 }}>Precio de lista: <b>{p.precio_lista == null ? 'sin precio' : moneda(p.precio_lista)}</b>{verCostos && p.costo_promedio != null && <> · costo prom. {moneda(p.costo_promedio)}</>}</div>
        </div>
      </div>
      <div className="tabla-wrap" style={{ marginTop: 12 }}><table>
        <thead><tr><th>Sucursal</th><th style={{ textAlign: 'right' }}>Existencia</th><th style={{ textAlign: 'right' }}>Mínimo</th><th style={{ textAlign: 'right' }}>Máximo</th><th>Ubicación</th><th>Estado</th></tr></thead>
        <tbody>
          {filas.map(({ s, i }) => <tr key={s.id}><td><b>{s.nombre}</b></td><td style={{ textAlign: 'right' }}><b>{i ? qty(i.existencia) : '—'}</b></td><td style={{ textAlign: 'right' }}>{i ? qty(i.minimo) : '—'}</td>
            <td style={{ textAlign: 'right' }}>{i?.maximo == null ? '—' : qty(i.maximo)}</td><td>{i?.ubicacion ?? '—'}</td><td>{i ? <BadgeExist estado={i.estado} /> : <span style={{ color: 'var(--muted)' }}>No se maneja en esta sucursal</span>}</td></tr>)}
          <tr className="tot"><td><b>Total</b></td><td style={{ textAlign: 'right' }}><b>{qty(total)}</b></td><td /><td /><td /><td /></tr>
        </tbody></table></div>
      <h4 style={{ margin: '14px 0 6px' }}>Últimos movimientos de este producto</h4>
      <div className="tabla-wrap"><table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Sucursal</th><th style={{ textAlign: 'right' }}>Cant.</th><th>Referencia</th></tr></thead>
        <tbody>{k.filas.map(m => <tr key={m.id}><td>{fechaHora(m.fecha)}</td><td>{TIPO_MOV[m.tipo] ?? m.tipo}</td><td>{m.sede_nombre}</td>
          <td style={{ textAlign: 'right', color: num(m.cantidad) < 0 ? 'var(--red)' : 'var(--green)' }}><b>{num(m.cantidad) > 0 ? '+' : ''}{qty(m.cantidad)}</b></td><td>{m.referencia_folio ?? m.referencia_tipo ?? '—'}</td></tr>)}
          {!k.cargando && !k.filas.length && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>Este producto aún no tiene movimientos.</td></tr>}</tbody></table></div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        {hayLista && <button className="btn o" onClick={onVolver}>Volver a los resultados</button>}
        <button className="btn o" onClick={() => nav(`/inventario/producto/${p.id}`)}>Expediente del producto</button>
      </div>
    </div>
  )
}
