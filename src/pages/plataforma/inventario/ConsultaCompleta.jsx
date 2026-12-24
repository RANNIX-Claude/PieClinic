// Consulta completa de productos (dic-2026) — SOLO administrador (propietarios) y supervisora.
// Un solo lugar para ver el inventario de toda la red con fotografía, en Grid (tabla), Mosaico o QR:
//   · búsqueda por modelo, ID (SKU / código de barras / clave alterna) y descripción (todas las palabras, en cualquier orden);
//   · criterios en cascada: tipo, proveedor (mayorista que lo vende hoy), departamento, línea, fabricante (marca), color, talla, estatus, existencia y rango de precio;
//   · SUCURSAL: limita la consulta a lo que hay en esa sucursal; la tabla trae una columna de existencia por sucursal y la franja dice, por sucursal y del negocio
//     completo, cuántos productos y piezas hay y cuánto valen a precio de compra (último; si no hay, costo promedio) y a precio de venta (dic-2026);
//   · al abrir un producto: ficha con pestañas (características, precios y compras —precio de compra, costo promedio, precio de venta y margen—, existencia por sucursal y movimientos).
// Podólogo, operario y encargada NO entran aquí: ellos usan «Consulta de producto» (dónde está y solicitar traspaso), sin costos.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { leer } from '../../../lib/api'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { List, LayoutGrid, QrCode, Printer, ArrowRightLeft, FileText } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { moneda, fecha, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import DataTable from '../../../components/ui/DataTable'
import Modal from '../../../components/ui/Modal'
import Tabs from '../../../components/ui/Tabs'
import StatusBadge from '../../../components/ui/StatusBadge'
import CriteriosProductos from '../../comercial/componentes/CriteriosProductos'
import VistasProductos from '../../comercial/componentes/VistasProductos'
import GaleriaProducto from './GaleriaProducto'
import { filtrar as filtrarProductos, desdeURL, aURL } from '../../../lib/comercial/criteriosProductos'
import { alcanceExistencia } from '../../../lib/sedeActiva'
import { existenciasPorSede, resumenPorSede, totalNegocio, ultimaCompra, comprasDeReferencia, margenPct } from '../../../lib/plataforma/consultaCompleta'
import { useProductosCompra } from '../../../lib/plataforma/useProductosCompra'
import { origenTexto } from '../../../lib/plataforma/productosCompra'
import { useLectura, msgError, num, qty, TIPO_MOV } from './comun'

const SIN = []
const POR_LOTE = 1000   // la API corta cada respuesta en 1,000 filas: se lee por lotes hasta traer todo

/** Lee TODA una vista o tabla (por lotes de 1,000, ordenada por id) — el catálogo y el inventario de la red pasan de mil filas. */
function useTodo(clave, vista, columnas) {
  const q = useQuery({
    queryKey: ['consulta-completa', clave],
    staleTime: 60_000,
    queryFn: async () => {
      const todo = []
      for (let pagina = 0; pagina < 100; pagina++) {
        const r = await leer(vista, { sedeCol: false, columnas, orden: { columna: 'id' }, pagina, tamano: POR_LOTE })
        if (r.error) return { data: todo, error: r.error }
        todo.push(...r.data)
        if (r.data.length < POR_LOTE) break
      }
      return { data: todo, error: null }
    },
  })
  return { filas: q.data?.data ?? SIN, error: q.data?.error ?? q.error ?? null, cargando: q.isLoading }
}
const VISTAS = [['tabla', 'Grid', List], ['mosaico', 'Mosaico', LayoutGrid], ['qr', 'QR', QrCode]]

export default function ConsultaCompleta() {
  const [sp, setSp] = useSearchParams()
  const criterios = useMemo(() => desdeURL(sp), [sp])
  const suc = sp.get('suc') ?? ''
  const setCriterios = c => setSp({ ...aURL(c), ...(suc ? { suc } : {}) }, { replace: true })
  const setSuc = v => setSp({ ...aURL(criterios), ...(v ? { suc: v } : {}) }, { replace: true })
  const { sedes, perfil } = useApp()
  const [vista, setVistaEstado] = useState(() => localStorage.getItem('pf-consulta-completa-vista') || 'tabla')
  const setVista = v => { setVistaEstado(v); localStorage.setItem('pf-consulta-completa-vista', v) }
  const [ficha, setFicha] = useState(null)

  const prodBase = useTodo('prod', 'prp_productos', '*')
  const prodTipo = useTodo('prod-tipo', 'productos', 'id,tipo_producto_id')
  const tiposProd = useTodo('tipos', 'tipos_producto', 'id,nombre')
  const inv = useTodo('inv', 'prp_inventario', 'id,producto_id,existencia,minimo,sede_id')
  const provProd = useTodo('provprod', 'proveedor_productos', 'id,producto_id,proveedor_id,ultimo_costo,ultima_compra,updated_at,sku_proveedor')
  const ref = useProductosCompra({ soloPrecio: true })   // 612-613: precio de compra de referencia
  const refs = { filas: ref.productos, error: ref.error }
  const provs = useTodo('provs', 'prp_proveedores', 'id,nombre')
  const deptos = useTodo('deptos', 'departamentos', 'id,nombre')

  const productos = useMemo(() => {
    const tipoDe = Object.fromEntries(prodTipo.filas.map(x => [x.id, x.tipo_producto_id]))
    const nombreTipo = Object.fromEntries(tiposProd.filas.map(t => [t.id, t.nombre]))
    return prodBase.filas.map(p => { const t = tipoDe[p.id] ?? p.tipo_producto_id ?? null; return { ...p, tipo_producto_id: t, tipo_producto: t ? nombreTipo[t] ?? p.tipo_producto ?? null : null } })
      .sort((a, b) => String(a.sku ?? '').localeCompare(String(b.sku ?? ''), 'es'))
  }, [prodBase.cargando ? SIN : prodBase.filas, prodTipo.cargando ? SIN : prodTipo.filas, tiposProd.cargando ? SIN : tiposProd.filas]) // eslint-disable-line react-hooks/exhaustive-deps

  const alcance = alcanceExistencia(sedes, perfil?.sedes, suc ? sedes.find(s => s.id === suc)?.nombre : null)
  const porSede = useMemo(() => existenciasPorSede(inv.filas), [inv.filas])
  const nomProv = useMemo(() => Object.fromEntries(provs.filas.map(x => [x.id, x.nombre])), [provs.filas])
  const compra = useMemo(() => (refs.error || !refs.filas.length ? ultimaCompra(provProd.filas, nomProv) : comprasDeReferencia(refs.filas)), [refs.error, refs.filas, provProd.filas, nomProv])
  const deptoNom = useMemo(() => Object.fromEntries(deptos.filas.map(d => [d.id, d.nombre])), [deptos.filas])

  const existenciaDe = p => (suc ? num(porSede[p.id]?.[suc]) : Object.values(porSede[p.id] ?? {}).reduce((a, b) => a + num(b), 0))
  const ctx = useMemo(() => ({
    precio: p => p.precio_lista, existencia: existenciaDe, existenciaSede: p => num(porSede[p.id]?.[suc]),
    proveedores: p => (compra[p.id]?.proveedor ? [compra[p.id].proveedor] : []), departamento: p => deptoNom[p.departamento_id] ?? '',
  }), [porSede, compra, deptoNom, suc]) // eslint-disable-line react-hooks/exhaustive-deps

  // Con sucursal elegida, el universo es lo que esa sucursal maneja con existencia.
  const universo = useMemo(() => (suc ? productos.filter(p => num(porSede[p.id]?.[suc]) > 0) : productos), [productos, porSede, suc])
  const filtradas = useMemo(() => filtrarProductos(universo, criterios, ctx), [universo, criterios, ctx])
  // Precio de compra de cada pieza: el de referencia (última factura con precio); si no hay, el costo promedio. Un costo en cero es «sin precio», no gratis.
  const costoDe = p => (num(compra[p.id]?.costo) > 0 ? compra[p.id].costo : num(p.costo_promedio) > 0 ? Number(p.costo_promedio) : null)
  const resumen = useMemo(() => resumenPorSede(filtradas, porSede, sedes, { costoDe, ventaDe: p => p.precio_lista }), [filtradas, porSede, sedes, compra]) // eslint-disable-line react-hooks/exhaustive-deps
  const total = useMemo(() => totalNegocio(suc ? resumen.filter(r => r.id === suc) : resumen, filtradas.filter(p => existenciaDe(p) > 0).length), [resumen, filtradas, suc]) // eslint-disable-line react-hooks/exhaustive-deps
  // Columnas de sucursal en el Grid: la elegida, o las que tienen piezas de lo consultado (con 20+ sucursales, las vacías solo estorban).
  const sedesRed = useMemo(() => { if (suc) return sedes.filter(s => s.id === suc); const con = new Set(resumen.filter(r => r.piezas > 0).map(r => r.id)); return con.size ? sedes.filter(s => con.has(s.id)) : sedes }, [sedes, suc, resumen])
  const resumenVisible = useMemo(() => { const con = resumen.filter(r => r.piezas > 0 || r.id === suc); return con.length ? con : resumen }, [resumen, suc])
  const cargando = prodBase.cargando || inv.cargando

  const cols = [
    { key: 'sku', label: 'ID (SKU)', render: p => <code>{p.sku}</code> },
    { key: 'modelo', label: 'Modelo' },
    { key: 'nombre', label: 'Descripción', render: p => <span style={{ display: 'inline-block', minWidth: 220 }}>{p.nombre}</span> },
    { key: 'tipo_producto', label: 'Tipo', valor: p => p.tipo_producto ?? '' },
    { key: 'marca', label: 'Fabricante' },
    { key: 'proveedor', label: 'Proveedor', valor: p => compra[p.id]?.proveedor ?? '', render: p => compra[p.id]?.proveedor ?? '—' },
    { key: 'categoria', label: 'Línea' },
    { key: 'color', label: 'Color' }, { key: 'talla', label: 'Talla' },
    { key: 'compra', label: 'Precio de compra', align: 'right', valor: p => num(compra[p.id]?.costo), render: p => (num(compra[p.id]?.costo) > 0 ? <span title={origenTexto(compra[p.id].origen)}>{moneda(compra[p.id].costo)}</span> : '—') },
    { key: 'costo_promedio', label: 'Costo prom.', align: 'right', valor: p => num(p.costo_promedio), render: p => (p.costo_promedio != null ? moneda(p.costo_promedio) : '—') },
    { key: 'precio_lista', label: 'Precio de venta', align: 'right', valor: p => num(p.precio_lista), render: p => (num(p.precio_lista) > 0 ? moneda(p.precio_lista) : <span style={{ color: 'var(--red)' }}>Sin precio</span>) },
    { key: 'margen', label: 'Margen', align: 'right', valor: p => margenPct(p.precio_lista, p.costo_promedio) ?? -1, render: p => { const m = margenPct(p.precio_lista, p.costo_promedio); return m == null ? '—' : `${m.toFixed(0)} %` } },
    ...sedesRed.map(s => ({ key: `s_${s.id}`, label: s.nombre, align: 'right', valor: p => num(porSede[p.id]?.[s.id]), render: p => { const e = porSede[p.id]?.[s.id]; return e == null ? <span style={{ color: 'var(--muted)' }}>—</span> : <b style={{ color: num(e) <= 0 ? 'var(--muted)' : undefined }}>{qty(e)}</b> } })),
    { key: 'total', label: suc ? 'Existencia' : 'Total red', align: 'right', valor: existenciaDe, render: p => <b>{qty(existenciaDe(p))}</b> },
    { key: 'estado', label: 'Estatus', render: p => <StatusBadge estado={p.estado} /> },
  ]

  return (
    <div className="pagina">
      <PageHeader titulo="Consulta completa de productos" subtitulo="Cómo están tus sucursales: piezas y valor a precio de compra y de venta, por sucursal y de todo el negocio. Elige una sucursal para ver cuántas piezas tiene de cada producto · solo propietarios y supervisión" />
      <div className="card" style={{ padding: 10, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 13 }}>Sucursal{' '}
          <select value={suc} onChange={e => setSuc(e.target.value)} aria-label="Filtrar por sucursal" data-testid="cc-sucursal">
            <option value="">Todas las sucursales</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>{suc ? 'Solo productos con existencia en esta sucursal.' : 'En el Grid, una columna por cada sucursal que tiene piezas de lo consultado.'}</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {VISTAS.map(([v, l, Ic]) => <button key={v} type="button" className={`btn ${vista === v ? '' : 'o'} sm`} aria-pressed={vista === v} onClick={() => setVista(v)}><Ic size={13} style={{ verticalAlign: -2 }} /> {l}</button>)}
        </div>
      </div>
      <CriteriosProductos filas={universo} filtradas={filtradas} criterios={criterios} onCambio={setCriterios} ctx={ctx} conProveedor
        sedeNombre={suc ? sedes.find(s => s.id === suc)?.nombre : null} alcance={alcance} />
      <div className="card" style={{ padding: 10, marginBottom: 10 }} data-testid="cc-por-sucursal">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 10 }} data-testid="cc-total">
          {[[suc ? 'Productos en la sucursal' : 'Productos con existencia', total.productos.toLocaleString('es-MX')], ['Piezas', qty(total.piezas)],
            ['Valor a precio de compra', moneda(total.valorCompra)], ['Valor a precio de venta', moneda(total.valorVenta)],
            ['Utilidad esperada', `${moneda(total.valorVenta - total.valorCompra)}${total.valorVenta > 0 ? ` · ${(((total.valorVenta - total.valorCompra) / total.valorVenta) * 100).toFixed(0)} %` : ''}`]].map(([k, v]) => (
            <div key={k} style={{ background: 'var(--bg-soft, #f6f7f9)', borderRadius: 10, padding: '8px 10px' }}><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{k}</div><div style={{ fontWeight: 800, fontSize: 17 }}>{v}</div></div>))}
        </div>
        {(total.sinCosto > 0 || total.sinPrecio > 0) && <div style={{ fontSize: 12, color: '#b45309', marginBottom: 8 }}>Valores incompletos: {total.sinCosto > 0 && `${total.sinCosto} producto(s) con existencia sin precio de compra`}{total.sinCosto > 0 && total.sinPrecio > 0 && ' · '}{total.sinPrecio > 0 && `${total.sinPrecio} sin precio de venta`} (se suman en cero).</div>}
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.03em' }}>Lo consultado, por sucursal{resumenVisible.length < resumen.length ? ` · ${resumen.length - resumenVisible.length} sucursal(es) sin piezas de lo consultado` : ''}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {resumenVisible.map(r => (
            <button key={r.id} type="button" className="card" onClick={() => setSuc(suc === r.id ? '' : r.id)} title={suc === r.id ? 'Ver todas' : `Ver solo ${r.nombre}`}
              style={{ padding: '6px 10px', minWidth: 170, textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit', border: suc === r.id ? '2px solid var(--accent)' : '1px solid var(--border, #e5e5e5)' }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{r.nombre}</div>
              <div style={{ fontSize: 12 }}><b>{r.productos.toLocaleString('es-MX')}</b> productos · <b>{qty(r.piezas)}</b> pzas</div>
              <div style={{ fontSize: 12 }}>Compra <b>{moneda(r.valorCompra)}</b></div>
              <div style={{ fontSize: 12 }}>Venta <b>{moneda(r.valorVenta)}</b></div>
            </button>))}
        </div>
      </div>
      <div className="card" style={{ padding: 0 }}>
        {vista !== 'tabla'
          ? <VistasProductos vista={vista} productos={filtradas} cargando={cargando} precio={p => p.precio_lista} existencia={existenciaDe} alcance={alcance} onAbrir={setFicha} />
          : <DataTable buscador={false} columnas={cols} filas={filtradas} cargando={cargando} error={msgError(prodBase.error ?? inv.error)} exportarNombre="consulta_completa_productos" onFila={setFicha}
            vacio={{ title: 'Ningún producto cumple los criterios', description: 'Quita o cambia algún criterio.' }} />}
      </div>
      {ficha && <FichaCompleta p={ficha} sedes={sedes} porSede={porSede[ficha.id] ?? {}} minimos={inv.filas.filter(i => i.producto_id === ficha.id)} compra={compra[ficha.id]}
        provProd={provProd.filas.filter(x => x.producto_id === ficha.id)} nomProv={nomProv} depto={deptoNom[ficha.departamento_id]} onClose={() => setFicha(null)} />}
    </div>
  )
}

const Dato = ({ k, v }) => <div><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{k}</div><div style={{ fontWeight: 600 }}>{v ?? '—'}</div></div>

/** Ficha del producto con pestañas: todas sus características, precios y compras, existencia por sucursal y movimientos. */
function FichaCompleta({ p, sedes, porSede, minimos, compra, provProd, nomProv, depto, onClose }) {
  const nav = useNavigate()
  const [tab, setTab] = useState('caracteristicas')
  const total = Object.values(porSede).reduce((a, b) => a + num(b), 0)
  const margen = margenPct(p.precio_lista, p.costo_promedio)
  const minDe = sid => minimos.find(m => m.sede_id === sid)?.minimo
  return (
    <Modal open onClose={onClose} title={`${p.sku} · ${p.nombre}`} size="wide"
      footer={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: '100%' }}>
        <button className="btn o" onClick={() => nav(`/productos/etiquetas?sku=${encodeURIComponent(p.sku)}`)}><Printer size={14} /> Etiqueta</button>
        <button className="btn o" onClick={() => nav('/inventario/consulta?vista=sucursales')}><ArrowRightLeft size={14} /> Solicitar traspaso</button>
        <button className="btn o" onClick={() => nav(`/inventario/producto/${p.id}`)}><FileText size={14} /> Expediente completo</button>
        <span style={{ flex: 1 }} /><button className="btn" onClick={onClose}>Cerrar</button>
      </div>}>
      <Tabs value={tab} onChange={setTab} items={[
        { id: 'caracteristicas', label: 'Características' }, { id: 'precios', label: 'Precios y compras' },
        { id: 'sucursales', label: 'Existencia por sucursal', badge: qty(total) }, { id: 'movimientos', label: 'Movimientos' },
      ]} />
      <div style={{ paddingTop: 12 }} data-testid="cc-ficha">
        {tab === 'caracteristicas' && (
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ flex: '0 0 240px', maxWidth: '100%' }}><GaleriaProducto producto={p} editable={false} alto={220} /></div>
            <div style={{ flex: '1 1 320px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              <Dato k="ID (SKU)" v={<code>{p.sku}</code>} /><Dato k="Código de barras" v={p.codigo_barras ? <code>{p.codigo_barras}</code> : 'Sin código de fábrica'} />
              <Dato k="Clave alterna" v={p.clave_alterna} /><Dato k="Modelo" v={p.modelo} />
              <Dato k="Tipo de producto" v={p.tipo_producto ?? 'Sin tipo'} /><Dato k="Fabricante (marca)" v={p.marca} />
              <Dato k="Proveedor actual" v={compra?.proveedor} /><Dato k="Departamento" v={depto} />
              <Dato k="Línea" v={p.categoria} /><Dato k="Color" v={p.color} /><Dato k="Talla / tamaño" v={p.talla} />
              <Dato k="Presentación" v={p.presentacion} /><Dato k="Unidad de compra / venta" v={[p.unidad_compra, p.unidad_venta].filter(Boolean).join(' / ') || null} />
              <Dato k="IVA" v={p.iva_tipo} /><Dato k="Maneja lote / caducidad" v={`${p.maneja_lote ? 'Sí' : 'No'} / ${p.maneja_caducidad ? 'Sí' : 'No'}`} />
              <Dato k="Estatus" v={<StatusBadge estado={p.estado} />} />
              {p.descripcion_web && <div style={{ gridColumn: '1 / -1' }}><Dato k="Descripción" v={<span style={{ fontWeight: 400 }}>{p.descripcion_web}</span>} /></div>}
            </div>
          </div>)}
        {tab === 'precios' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14 }}>
              <Dato k="Precio de venta (lista)" v={num(p.precio_lista) > 0 ? moneda(p.precio_lista) : 'Sin precio'} />
              <Dato k="Precio de compra (última)" v={num(compra?.costo) > 0 ? `${moneda(compra.costo)}${compra.fecha ? ` · ${fecha(compra.fecha)}` : ''}${compra.origen && compra.origen !== 'compra' ? ` · ${origenTexto(compra.origen)}` : ''}` : 'Sin compras registradas'} />
              <Dato k="Costo promedio (sin IVA)" v={p.costo_promedio != null ? moneda(p.costo_promedio) : '—'} />
              <Dato k="Margen sobre precio de venta" v={margen == null ? '—' : `${margen.toFixed(1)} %`} />
              <Dato k="Precio por sucursal" v={p.precio_por_sede ? 'Sí, hay precios propios' : 'No: precio único'} />
              <Dato k="Valor de la existencia (a costo)" v={p.costo_promedio != null ? moneda(total * num(p.costo_promedio)) : '—'} />
            </div>
            <h4 style={{ marginBottom: 6 }}>Proveedores que lo han vendido</h4>
            {!provProd.length ? <div style={{ color: 'var(--muted)', fontSize: 13 }}>Sin compras registradas.</div> : (
              <div className="tabla-wrap"><table>
                <thead><tr><th>Proveedor</th><th>Clave del proveedor</th><th style={{ textAlign: 'right' }}>Último precio de compra</th><th>Última compra</th></tr></thead>
                <tbody>{[...provProd].sort((a, b) => String(b.ultima_compra ?? '').localeCompare(String(a.ultima_compra ?? ''))).map((x, i) => (
                  <tr key={i}><td>{nomProv[x.proveedor_id] ?? '—'}{i === 0 && <span className="bd g" style={{ marginLeft: 6 }}>actual</span>}</td><td>{x.sku_proveedor ?? '—'}</td>
                    <td style={{ textAlign: 'right' }}>{x.ultimo_costo != null ? moneda(x.ultimo_costo) : '—'}</td><td>{x.ultima_compra ? fecha(String(x.ultima_compra).slice(0, 10)) : '—'}</td></tr>))}</tbody>
              </table></div>)}
          </>)}
        {tab === 'sucursales' && (
          <div className="tabla-wrap"><table>
            <thead><tr><th>Sucursal</th><th style={{ textAlign: 'right' }}>Existencia</th><th style={{ textAlign: 'right' }}>Mínimo</th><th /></tr></thead>
            <tbody>
              {sedes.map(s => { const e = porSede[s.id]; const m = minDe(s.id); return (
                <tr key={s.id}><td>{s.nombre}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{e == null ? '—' : qty(e)}</td><td style={{ textAlign: 'right' }}>{num(m) || '—'}</td>
                  <td>{e == null ? <span style={{ color: 'var(--muted)', fontSize: 12 }}>No se maneja</span> : num(e) <= 0 ? <span style={{ color: 'var(--red)', fontSize: 12 }}>Sin existencia</span> : num(m) > 0 && num(e) <= num(m) ? <span style={{ color: 'var(--gold)', fontSize: 12 }}>En el mínimo</span> : null}</td></tr>) })}
              <tr><td><b>Total de la red</b></td><td style={{ textAlign: 'right' }}><b>{qty(total)}</b></td><td /><td /></tr>
            </tbody></table></div>)}
        {tab === 'movimientos' && <Movimientos productoId={p.id} />}
      </div>
    </Modal>
  )
}

function Movimientos({ productoId }) {
  const k = useLectura('cc-kardex', 'prp_kardex', { sedeId: null, sedeCol: false, filtros: { producto_id: productoId }, orden: { columna: 'fecha', asc: false }, limite: 300 })
  if (k.cargando) return <div style={{ color: 'var(--muted)' }}>Cargando…</div>
  if (k.error) return <div style={{ color: 'var(--red)' }}>{msgError(k.error)}</div>
  if (!k.filas.length) return <div style={{ color: 'var(--muted)' }}>Sin movimientos.</div>
  return (
    <div className="tabla-wrap"><table>
      <thead><tr><th>Fecha</th><th>Tipo</th><th>Sucursal</th><th style={{ textAlign: 'right' }}>Cant.</th><th style={{ textAlign: 'right' }}>Costo unit.</th><th>Referencia</th><th>Nota</th></tr></thead>
      <tbody>{k.filas.map(m => <tr key={m.id}><td>{fechaHora(m.fecha)}</td><td>{TIPO_MOV[m.tipo] ?? m.tipo}</td><td>{m.sede_nombre}</td>
        <td style={{ textAlign: 'right' }}><b style={{ color: num(m.cantidad) < 0 ? 'var(--red)' : 'var(--green)' }}>{num(m.cantidad) > 0 ? '+' : ''}{qty(m.cantidad)}</b></td>
        <td style={{ textAlign: 'right' }}>{m.costo_unitario != null ? moneda(m.costo_unitario) : '—'}</td><td>{m.referencia_folio ?? m.referencia_tipo ?? '—'}</td><td>{m.nota ?? ''}</td></tr>)}</tbody>
    </table></div>
  )
}
