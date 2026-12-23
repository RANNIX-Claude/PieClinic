import LimpiarBusqueda, { teclaLimpiar } from './LimpiarBusqueda'
import { useMemo, useState, useEffect } from 'react'
import { ArrowUp, ArrowDown, Search, ChevronLeft, ChevronRight, X } from 'lucide-react'
import LoadingSpinner from './LoadingSpinner'
import EmptyState from './EmptyState'
import { useOrdenFiltro, ThOrdenable, LimpiarTabla } from './EncabezadoOrdenable'
import MenuExportar from './MenuExportar'
import { useApp } from '../../context/AppContext'
import { puedeExportar } from '../../lib/exportarPermiso'

/**
 * Tabla de datos estándar: orden por columna, búsqueda, filtro por lista en columnas, paginación y exportar (Excel, CSV y PDF)
 * del UNIVERSO FILTRADO: todas las filas que cumplen búsqueda y filtros, no solo la página visible. Siempre está disponible
 * (nombre de archivo = `exportarNombre` o el título de la pantalla); `exportar={false}` lo quita y `criterios` agrega texto
 * de los filtros externos de la pantalla al encabezado del PDF y a la hoja «Criterios» del Excel.
 *
 * columnas: [{ key, label, render?(fila), valor?(fila) → texto/número para ordenar, buscar y exportar,
 *              align: 'left'|'right'|'center', filtro: true (lista de valores distintos), ancho, anchoMin, sortable=true, exportar=true,
 *              junto: 'clave' (columnas seguidas con la misma clave comparten UNA celda, en dos columnas de datos; cada dato conserva
 *              su orden, su filtro y su columna al exportar), corto: etiqueta breve para esa celda,
 *              sumar: true = su total sale al pie del PDF, moneda: true = en el PDF va con signo de pesos,
 *              clase: clase CSS de su encabezado y sus celdas, soloExportar: true = no se ve en pantalla pero sale al exportar }]
 * resumen(filasVisibles) → franja entre los filtros y la tabla, calculada con TODO lo filtrado (no solo la página). Solo modo cliente.
 * clase: clase CSS de la tabla. filaTotales(columna) → contenido de un renglón de totales fijo bajo los encabezados.
 *
 * MODO CLIENTE (por defecto): recibe todas las filas y ordena/filtra/pagina en el navegador (hasta unos miles).
 * MODO SERVIDOR: pasa `servidor={{ total, pagina, onPagina, orden, onOrden, buscar, onBuscar }}`; la tabla solo muestra lo
 *   que llegó y avisa los cambios (el módulo consulta con `leer()` de lib/api.js). Exportar baja SOLO las filas visibles
 *   (o llama a `servidor.onExportar` si el módulo prepara el archivo completo).
 *
 * <DataTable columnas={cols} filas={filas} cargando={isLoading} exportarNombre="pacientes" onFila={f => nav(`/pacientes/${f.id}`)}
 *            vacio={{ title: 'Sin pacientes', description: '…' }} />
 */
const valorDe = (c, f) => (c.valor ? c.valor(f) : f[c.key])
const txt = v => (v == null ? '' : String(v))
const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : txt(a).localeCompare(txt(b), 'es', { numeric: true }))

export default function DataTable({
  columnas, filas = [], cargando, error, vacio, tamanoPagina = 25, buscador = true, placeholderBusqueda = 'Buscar…',
  exportarNombre, onFila, filaKey = 'id', servidor, sinPaginacion, acciones, compacto, exportar = true, criterios, titulo, clase, filaTotales, resumen,
}) {
  const [orden, setOrden] = useState(null)       // { key, dir }
  const [busqueda, setBusqueda] = useState('')
  const [filtros, setFiltros] = useState({})     // key -> valor
  const [pagina, setPagina] = useState(0)
  const { rol } = useApp()
  exportar = exportar && puedeExportar(rol)   // Operario y Podólogo no exportan

  // Orden y filtro por columna estilo Excel (flechas + embudo con lista de valores y rango numérico) en TODAS las columnas.
  const colsOF = useMemo(() => columnas.map(c => ({
    key: c.key, label: c.label, align: c.align, filtrable: c.filtrable !== false && c.sortable !== false, ayuda: c.ayuda,
    valor: f => { const v = valorDe(c, f); return v == null || v === '' ? '(vacío)' : typeof v === 'number' ? v.toLocaleString('es-MX', { maximumFractionDigits: 2 }) : String(v) },
    orden: f => { const v = valorDe(c, f); return v == null || v === '' ? null : v },
  })), [columnas])
  const tabla = useOrdenFiltro(colsOF)

  useEffect(() => { setPagina(0) }, [busqueda, filtros, orden, filas.length, tabla.filtros, tabla.rangos, tabla.orden])

  const opciones = useMemo(() => Object.fromEntries(columnas.filter(c => c.filtro).map(c =>
    [c.key, [...new Set(filas.map(f => txt(valorDe(c, f))).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))])), [columnas, filas])

  const baseCol = useMemo(() => {
    if (servidor) return filas
    let r = filas
    const q = busqueda.trim().toLowerCase()
    if (q) r = r.filter(f => columnas.some(c => txt(valorDe(c, f)).toLowerCase().includes(q)))
    for (const [k, v] of Object.entries(filtros)) if (v) { const c = columnas.find(x => x.key === k); r = r.filter(f => txt(valorDe(c, f)) === v) }
    return r
  }, [filas, columnas, busqueda, filtros, servidor])

  const visibles = useMemo(() => {
    if (servidor) return filas
    let r = tabla.aplicar(baseCol)
    if (orden && !tabla.orden) {
      const c = columnas.find(x => x.key === orden.key), s = orden.dir === 'asc' ? 1 : -1
      r = [...r].sort((a, b) => {
        const x = valorDe(c, a), y = valorDe(c, b)
        if (x == null && y == null) return 0
        if (x == null) return 1
        if (y == null) return -1
        return s * cmp(x, y)
      })
    }
    return r
  }, [filas, columnas, orden, servidor, tabla, baseCol])

  const total = servidor ? servidor.total ?? filas.length : visibles.length
  const pagActual = servidor ? servidor.pagina ?? 0 : pagina
  const paginas = Math.max(1, Math.ceil(total / (servidor?.tamano ?? tamanoPagina)))
  const tam = servidor?.tamano ?? tamanoPagina
  const pagina_filas = servidor || sinPaginacion ? visibles : visibles.slice(pagina * tam, pagina * tam + tam)
  const irAPagina = p => (servidor ? servidor.onPagina?.(p) : setPagina(p))

  const alternarOrden = c => {
    if (c.sortable === false) return
    const nuevo = !orden || orden.key !== c.key ? { key: c.key, dir: 'asc' } : orden.dir === 'asc' ? { key: c.key, dir: 'desc' } : null
    if (servidor) servidor.onOrden?.(nuevo ? { columna: c.key, asc: nuevo.dir === 'asc' } : null)
    setOrden(nuevo)
  }

  const colsExp = columnas.filter(c => c.exportar !== false && c.label)
  const obtenerExport = () => ({ columnas: colsExp.map(c => c.label), filas: visibles.map(f => colsExp.map(c => valorDe(c, f))),
    moneda: colsExp.map(c => !!c.moneda), totales: colsExp.some(c => c.sumar) ? colsExp.map(c => (c.sumar ? visibles.reduce((t, f) => t + (Number(valorDe(c, f)) || 0), 0) : null)) : null })
  const textoCriterios = () => [
    criterios,
    (servidor ? servidor.buscar : busqueda)?.trim() && `búsqueda «${(servidor ? servidor.buscar : busqueda).trim()}»`,
    ...Object.entries(filtros).filter(([, v]) => v).map(([k, v]) => `${columnas.find(c => c.key === k)?.label ?? k}: ${v}`),
    ...Object.entries(tabla.filtros).map(([k, set]) => `${columnas.find(c => c.key === k)?.label ?? k}: ${[...set].slice(0, 6).join(', ')}${set.size > 6 ? '…' : ''}`),
    ...Object.entries(tabla.rangos).map(([k, r]) => `${columnas.find(c => c.key === k)?.label ?? k}: ${r.min ?? '…'} a ${r.max ?? '…'}`),
  ].filter(Boolean).join(' · ')

  const padY = compacto ? 6 : undefined
  // Celdas visibles: una por columna, o una sola para las columnas seguidas que comparten `junto`.
  const celdas = []
  columnas.forEach((c, i) => {
    if (c.soloExportar) return
    const previa = celdas[celdas.length - 1]
    if (c.junto && previa?.junto === c.junto) previa.cols.push([c, i])
    else celdas.push({ key: c.junto ?? c.key, junto: c.junto, cols: [[c, i]] })
  })
  const contenido = (c, f) => (c.render ? c.render(f) : (valorDe(c, f) ?? '—'))
  const rejilla = { display: 'grid', gridTemplateColumns: 'minmax(96px, auto) auto', justifyContent: 'start', columnGap: 14, rowGap: 2 }
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }} data-exportable>
      {(buscador || exportar || acciones || tabla.hayCambios || Object.keys(opciones).length > 0) && (
        <div className="toolbar" style={{ padding: '12px 14px 0', marginBottom: 12 }}>
          {buscador && (
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
              <input value={servidor ? servidor.buscar ?? '' : busqueda} placeholder={placeholderBusqueda} style={{ paddingLeft: 30, paddingRight: 34, minWidth: 220 }}
                onChange={e => (servidor ? servidor.onBuscar?.(e.target.value) : setBusqueda(e.target.value))}
                onKeyDown={teclaLimpiar(() => (servidor ? servidor.onBuscar?.('') : setBusqueda('')))} />
              <LimpiarBusqueda valor={servidor ? servidor.buscar : busqueda} onLimpiar={() => (servidor ? servidor.onBuscar?.('') : setBusqueda(''))} />
            </div>
          )}
          {columnas.filter(c => c.filtro).map(c => (
            <select key={c.key} value={filtros[c.key] ?? ''} onChange={e => setFiltros(f => ({ ...f, [c.key]: e.target.value }))} aria-label={`Filtrar ${c.label}`}>
              <option value="">{c.label}: todos</option>
              {(opciones[c.key] ?? []).map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          ))}
          {Object.values(filtros).some(Boolean) && (
            <button type="button" className="btn sm ghost" onClick={() => setFiltros({})}><X size={12} style={{ verticalAlign: -2 }} /> Quitar filtros</button>
          )}
          {!servidor && <LimpiarTabla tabla={tabla} />}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            {acciones}
            {exportar && (
              <MenuExportar obtener={obtenerExport} nombre={exportarNombre} titulo={titulo} criterios={textoCriterios} entidad={exportarNombre || undefined}
                onExcel={servidor?.onExportar} deshabilitado={!visibles.length} />
            )}
          </div>
        </div>
      )}
      {resumen && !servidor && !error && resumen(visibles)}
      {error ? (
        <EmptyState title="No se pudo cargar" description={typeof error === 'string' ? error : error.message} />
      ) : cargando ? (
        <LoadingSpinner />
      ) : !visibles.length ? (
        <EmptyState {...(vacio ?? {})} />
      ) : (
        <div className="tabla-wrap">
          <table className={clase}>
            <thead>
              <tr>
                {celdas.map(({ key, junto, cols }) => junto ? (
                  <th key={key} style={{ padding: padY ? `${padY}px 14px` : undefined }}>
                    <div style={rejilla}>
                      {cols.map(([c, i]) => servidor || c.sortable === false ? <div key={c.key}>{c.corto ?? c.label}</div> : (
                        <ThOrdenable key={c.key} como="div" col={{ ...colsOF[i], label: c.corto ?? c.label, align: 'left' }} tabla={tabla} filasBase={baseCol} heredar />
                      ))}
                    </div>
                  </th>
                ) : cols.map(([c, i]) => !servidor && c.label && c.sortable !== false ? (
                  <ThOrdenable key={c.key} col={colsOF[i]} tabla={tabla} filasBase={baseCol} heredar className={c.clase}
                    style={{ width: c.ancho, minWidth: c.anchoMin, padding: padY ? `${padY}px 14px` : undefined }} />
                ) : (
                  <th key={c.key} className={c.clase} onClick={() => alternarOrden(c)} style={{ textAlign: c.align ?? 'left', width: c.ancho, cursor: c.sortable === false ? 'default' : 'pointer', userSelect: 'none', padding: padY ? `${padY}px 14px` : undefined }}
                    aria-sort={orden?.key === c.key ? (orden.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    {c.label}
                    {orden?.key === c.key && (orden.dir === 'asc' ? <ArrowUp size={11} style={{ marginLeft: 4, verticalAlign: -1 }} /> : <ArrowDown size={11} style={{ marginLeft: 4, verticalAlign: -1 }} />)}
                  </th>
                )))}
              </tr>
              {filaTotales && <tr className="fila-totales">{celdas.map(({ key, cols }) => <td key={key} className={cols[0][0].clase} style={{ textAlign: cols[0][0].align ?? 'left' }}>{filaTotales(cols[0][0])}</td>)}</tr>}
            </thead>
            <tbody>
              {pagina_filas.map((f, i) => (
                <tr key={f[filaKey] ?? i} className={onFila ? 'clickable' : undefined} onClick={onFila ? () => onFila(f) : undefined}>
                  {celdas.map(({ key, junto, cols }) => junto ? (
                    <td key={key} style={{ padding: padY ? `${padY}px 14px` : undefined }}>
                      <div style={{ ...rejilla, lineHeight: 1.35 }}>
                        {cols.map(([c]) => (
                          <div key={c.key} style={{ whiteSpace: 'nowrap' }}>
                            <small style={{ color: 'var(--muted)' }}>{c.corto ?? c.label}: </small>{contenido(c, f)}
                          </div>
                        ))}
                      </div>
                    </td>
                  ) : cols.map(([c]) => (
                    <td key={c.key} className={c.clase} style={{ textAlign: c.align ?? 'left', padding: padY ? `${padY}px 14px` : undefined }}>
                      {contenido(c, f)}
                    </td>
                  )))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!error && !cargando && total > 0 && !sinPaginacion && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: '1px solid var(--row-line)', fontSize: 12, color: 'var(--muted)' }}>
          <span>{total} registro{total === 1 ? '' : 's'}</span>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn o sm" disabled={pagActual <= 0} onClick={() => irAPagina(pagActual - 1)} aria-label="Página anterior"><ChevronLeft size={12} /></button>
            <span>Página {pagActual + 1} de {paginas}</span>
            <button type="button" className="btn o sm" disabled={pagActual >= paginas - 1} onClick={() => irAPagina(pagActual + 1)} aria-label="Página siguiente"><ChevronRight size={12} /></button>
          </div>
        </div>
      )}
    </div>
  )
}
