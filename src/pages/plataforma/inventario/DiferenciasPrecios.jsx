// Diferencias de precios · Administración decide el precio correcto cuando las sucursales capturaron precios distintos para el mismo producto,
// y liga al proveedor los productos nuevos. Cada sucursal conserva su precio en su propia hoja; nada pasa al catálogo hasta que se decide aquí.
// Migración 369 (invm_precios_diferencias / invm_precio_decidir). Un producto NUEVO se da de alta aquí mismo (402, invm_producto_nuevo_completar):
// precio + proveedor + categoría → queda activo y listo para aplicar en el inventario inicial.
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, AlertTriangle, Image as ImagenIcono } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import { useProveedores, useProductos, msgError } from './comun'
import DetalleDiferencia from './DetalleDiferencia'
import { fechaHora } from '../../../lib/formato'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const num = v => Number(v ?? 0)

function Foto({ path }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; if (path) urlFirmada(BUCKETS.invMovil, path, 600).then(u => vivo && setUrl(u)); return () => { vivo = false } }, [path])
  if (!path) return <div style={{ width: 64, height: 64, display: 'grid', placeItems: 'center', background: 'var(--bg-soft, #f3f4f6)', borderRadius: 8, color: 'var(--muted)' }}><ImagenIcono size={20} /></div>
  return <a href={url ?? '#'} target="_blank" rel="noopener noreferrer"><img src={url ?? undefined} alt="Foto del producto" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, background: 'var(--bg-soft, #f3f4f6)' }} /></a>
}

function Fila({ f, sedes, proveedores, categorias, esAdmin, onDecidido, onVer }) {
  const precios = useMemo(() => [...new Set((f.sedes ?? []).map(s => num(s.precio)).filter(p => p > 0))].sort((a, b) => a - b), [f])
  const [elegido, setElegido] = useState(f.conflicto ? '' : String(precios[0] ?? f.precio_catalogo ?? ''))
  const [prov, setProv] = useState(f.proveedor_id ?? '')
  const [categoria, setCategoria] = useState(f.categoria ?? '')
  const [costo, setCosto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const precioNum = num(elegido)
  const falta = f.nuevo && !prov ? 'Elige el proveedor' : f.nuevo && !categoria ? 'Elige la categoría' : precioNum <= 0 ? 'Elige o escribe el precio' : null
  const decidir = async () => {
    setOcupado(true)
    const { data, error } = f.nuevo
      ? await rpc('invm_producto_nuevo_completar', { p_producto: f.producto_id, p_precio: precioNum, p_proveedor: prov, p_categoria: categoria, p_costo: costo === '' ? null : num(costo) })
      : await rpc('invm_precio_decidir', { p_producto: f.producto_id, p_precio: precioNum, p_proveedor: prov || null })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(f.nuevo ? `«${f.producto}» dado de alta: ya se puede aplicar` : data?.catalogo ? 'Precio aplicado al catálogo' : 'Listo: precio guardado')
    onDecidido()
  }
  const porSede = Object.fromEntries((f.sedes ?? []).map(s => [s.sede_id, s]))
  return (
    <tr style={{ borderTop: '1px solid var(--border, #e5e7eb)', verticalAlign: 'top', background: f.conflicto ? 'rgba(220,38,38,.06)' : undefined }}>
      <td><Foto path={f.foto_path} /></td>
      <td style={{ minWidth: 220 }}>
        <b>{f.producto}</b>{f.nuevo && <b style={{ color: 'var(--bd-a-fg, #b45309)', marginLeft: 6, fontSize: 11 }}>NUEVO</b>}
        <div style={{ fontSize: 11.5, lineHeight: 1.45, marginTop: 2 }}>
          <div><span style={{ color: 'var(--muted)' }}>ID:</span> <b>{f.folio ?? '—'}</b></div>
          <div><span style={{ color: 'var(--muted)' }}>SKU:</span> {f.sku || '—'}</div>
          <div><span style={{ color: 'var(--muted)' }}>Código de barras:</span> <b style={{ fontFamily: 'ui-monospace, monospace' }}>{f.codigo || '—'}</b></div>
          {(f.marca || f.modelo) && <div style={{ color: 'var(--muted)' }}>{[f.marca, f.modelo].filter(Boolean).join(' · ')}</div>}
        </div>
        {f.conflicto && <div style={{ color: 'var(--red, #b91c1c)', fontWeight: 700, fontSize: 11, marginTop: 4 }}>PRECIO DISTINTO ENTRE SUCURSALES: {precios.map(p => moneda(p)).join(' vs ')}</div>}
        <button className="btn sm o" style={{ marginTop: 6 }} onClick={() => onVer(f)}>Ver registros y fotos</button>
      </td>
      <td style={{ textAlign: 'right' }}>{f.precio_catalogo != null ? moneda(f.precio_catalogo) : '—'}</td>
      {sedes.map(s => { const x = porSede[s.id]; return (
        <td key={s.id} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          {x ? <><b style={{ color: f.conflicto ? 'var(--red, #b91c1c)' : undefined }}>{x.precio != null ? moneda(x.precio) : 'sin precio'}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{num(x.piezas)} pzas</div>
            <div style={{ fontSize: 11, color: 'var(--muted)', whiteSpace: 'normal' }}>{x.persona ?? '—'}{x.hora ? ` · ${fechaHora(x.hora)}` : ''}</div></> : <span style={{ color: 'var(--muted)' }}>—</span>}
        </td>) })}
      {esAdmin && <td style={{ minWidth: 210 }}>
        {precios.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
          {precios.map(p => <label key={p} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}><input type="radio" name={`p-${f.producto_id}`} checked={precioNum === p} onChange={() => setElegido(String(p))} />{moneda(p)}</label>)}
        </div>}
        <input aria-label="Precio correcto" inputMode="decimal" placeholder="Otro precio $" value={elegido} onChange={e => setElegido(e.target.value)} style={{ width: 120 }} />
        {f.nuevo && <select aria-label="Proveedor" value={prov} onChange={e => setProv(e.target.value)} style={{ display: 'block', marginTop: 6, width: '100%' }}>
          <option value="">Proveedor…</option>{proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>}
        {f.nuevo && <select aria-label="Categoría" value={categoria} onChange={e => setCategoria(e.target.value)} style={{ display: 'block', marginTop: 6, width: '100%' }}>
          <option value="">Categoría…</option>{categorias.map(c => <option key={c} value={c}>{c}</option>)}
        </select>}
        {f.nuevo && <input aria-label="Costo unitario" inputMode="decimal" placeholder="Costo $ (opcional)" value={costo} onChange={e => setCosto(e.target.value)} style={{ display: 'block', marginTop: 6, width: 140 }} />}
        <button className="btn sm" style={{ marginTop: 6 }} disabled={ocupado || !!falta} title={falta ?? ''} onClick={decidir}>{f.nuevo ? 'Guardar y dar de alta' : 'Aplicar al catálogo'}</button>
      </td>}
    </tr>
  )
}

export default function DiferenciasPrecios() {
  const esAdmin = usePermiso('inventario.autorizar')
  const { proveedores } = useProveedores()
  const { productos } = useProductos()
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState(null)
  const [filtro, setFiltro] = useState(null)   // todos | conflictos | nuevos · al cargar: «conflictos» si los hay (lo que pidió el dueño)
  const [ver, setVer] = useState(null)
  const categorias = useMemo(() => [...new Set([...(productos ?? []).map(p => p.categoria), ...(filas ?? []).map(f => f.categoria)].filter(c => c && c !== 'Por clasificar'))].sort((a, b) => a.localeCompare(b, 'es')), [productos, filas])
  const cargar = async () => {
    const { data, error: e } = await rpc('invm_precios_diferencias')
    if (e) setError(msgError(e)); else { setError(null); setFilas(data ?? []); setFiltro(fl => fl ?? ((data ?? []).some(f => f.conflicto) ? 'conflictos' : 'todos')) }
  }
  useEffect(() => { cargar() }, [])   // eslint-disable-line react-hooks/exhaustive-deps

  const sedes = useMemo(() => {
    const m = new Map()
    for (const f of filas ?? []) for (const s of f.sedes ?? []) m.set(s.sede_id, { id: s.sede_id, nombre: s.sede })
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [filas])
  const visibles = useMemo(() => (filas ?? []).filter(f => !filtro || filtro === 'todos' || (filtro === 'conflictos' ? f.conflicto : f.nuevo)), [filas, filtro])
  const cols = useMemo(() => [
    columna('producto', 'Producto', f => f.producto),
    columna('catalogo', 'Catálogo', f => (f.precio_catalogo != null ? num(f.precio_catalogo) : null), { align: 'right', texto: v => moneda(v) }),
    ...sedes.map(s => columna(`s_${s.id}`, s.nombre.replace(/^Pie Clinic\s*/i, ''), f => { const x = (f.sedes ?? []).find(z => z.sede_id === s.id); return x?.precio != null ? num(x.precio) : null }, { align: 'right', texto: v => moneda(v) })),
  ], [sedes])
  const t = useTablaOrdenable(visibles, cols)
  const nConf = (filas ?? []).filter(f => f.conflicto).length, nNuevos = (filas ?? []).filter(f => f.nuevo).length

  if (error) return <div className="card" style={{ color: 'var(--red)' }}>{error}</div>
  return (
    <div className="pagina">
      <PageHeader titulo="Diferencias de precios" subtitulo="Cada sucursal conserva el precio que capturó. Cuando un mismo producto tiene precios distintos, usted elige el correcto y se aplica al catálogo; a los productos nuevos se les asigna el proveedor." />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Con precios distintos" value={nConf} subtitle={nConf ? 'deben resolverse antes de aplicar' : 'ninguno: las sucursales coinciden'} />
        <KPICard title="Productos nuevos" value={nNuevos} subtitle="capturados en sucursal: dar de alta con proveedor, categoría y precio" />
      </div>
      {filas && nConf === 0 && nNuevos > 0 && (
        <div className="card" style={{ marginBottom: 12, fontSize: 13.5, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <CheckCircle2 size={16} style={{ color: '#15803d', flex: 'none', marginTop: 2 }} />
          <div><b>No hay precios distintos entre sucursales.</b> Lo que ves abajo NO son diferencias: son los <b>{nNuevos} productos nuevos</b> que las sucursales dieron de alta al contar.
            A cada uno elígele proveedor y categoría, confirma el precio (el que capturó la sucursal ya viene marcado) y «Guardar y dar de alta»: queda activo y listo para aplicar en el inventario inicial.</div>
        </div>)}
      <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <select aria-label="Mostrar" value={filtro ?? 'todos'} onChange={e => setFiltro(e.target.value)}>
          <option value="todos">Todos ({(filas ?? []).length})</option><option value="conflictos">Solo precios distintos ({nConf})</option><option value="nuevos">Solo productos nuevos ({nNuevos})</option>
        </select>
        <LimpiarTabla tabla={t.tabla} />
        {nConf > 0 && <span style={{ color: '#b45309', display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}><AlertTriangle size={14} /> «Aplicar» del inventario inicial no avanza en las sucursales con precios distintos.</span>}
      </div>
      {filas && !visibles.length ? <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}><CheckCircle2 size={18} style={{ color: '#15803d' }} /> Sin diferencias por resolver.</div> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse', minWidth: 760 }}>
            <thead><tr style={{ textAlign: 'left' }}><th />{cols.map(c => <ThCol key={c.key} t={t} k={c.key} />)}{esAdmin && <th>Decisión</th>}</tr></thead>
            <tbody>{t.visibles.map(f => <Fila key={f.producto_id + (f.sedes ?? []).map(s => s.precio).join()} f={f} sedes={sedes} proveedores={proveedores} categorias={categorias} esAdmin={esAdmin} onDecidido={cargar} onVer={setVer} />)}
              {!t.visibles.length && <tr><td colSpan={cols.length + 1 + (esAdmin ? 1 : 0)} style={{ color: 'var(--muted)', padding: 8 }}>Ningún producto con esos filtros de columna.</td></tr>}</tbody>
          </table>
        </div>
      )}
      {ver && <DetalleDiferencia sedesNombre={Object.fromEntries(sedes.map(s => [s.id, s.nombre]))} onCerrar={() => setVer(null)} onCorregido={() => { setVer(null); cargar() }}
        f={{ ...ver, id: ver.producto_id, nombre: ver.producto,
             sedes: (ver.sedes ?? []).map(x => ({ ...x, capturo: x.persona, fecha: x.hora })) }} />}
    </div>
  )
}
