// Revisión de atributos del producto (/productos/atributos): una cuadrícula tipo Excel con la descripción y, al lado, talla,
// color, marca y modelo editables. Cada celda se valida contra lo que dice la descripción (src/lib/plataforma/atributosProducto.js,
// reglas sin IA): verde = coincide, azul = escrito distinto (G → GD), ámbar = falta, rojo = no coincide, morado = dos valores.
// La sugerencia se acepta con un clic, una por una o todas las de la página; nada se guarda hasta «Guardar cambios».
// Teclado: Enter o ↓ baja a la misma columna del renglón siguiente, ↑ sube (como en Excel).
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Save, Wand2, Undo2, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import LimpiarBusqueda from '../../../components/ui/LimpiarBusqueda'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'
import { usePermiso } from '../../../lib/permisos'
import { actualizar } from '../../../lib/api'
import { CAT_TALLA, CAT_COLOR, CAT_ZONA } from '../../../lib/catalogosClinica'
import { validarAtributos, marcasDelCatalogo, resumen, ESTADOS } from '../../../lib/plataforma/atributosProducto'
import { validarZona } from '../../../lib/plataforma/zonaCuerpo'
import { useQuery } from '@tanstack/react-query'
import { leer } from '../../../lib/api'
import { useApp } from '../../../context/AppContext'
import { msgError } from './comun'

// El servidor entrega como máximo 1,000 filas por consulta: se lee el catálogo por páginas hasta traerlo completo.
function useCatalogoCompleto() {
  const { organizacion } = useApp()
  const r = useQuery({
    queryKey: ['atributos-producto', organizacion?.id],
    enabled: !!organizacion?.id,
    queryFn: async () => {
      const todo = []
      for (let pagina = 0; pagina < 30; pagina++) {
        const x = await leer('prp_productos', { sedeCol: false, columnas: 'id,folio,sku,codigo_barras,nombre,talla,color,marca,modelo,estado', orden: [{ columna: 'nombre' }, { columna: 'id' }], pagina, tamano: 1000 })
        if (x.error) throw x.error
        todo.push(...x.data)
        if (x.data.length < 1000) break
      }
      return todo
    },
  })
  // Zona del cuerpo (434): se lee directo de productos (la vista prp_productos no la trae). Si la columna aún no existe, la columna se oculta.
  const z = useQuery({
    queryKey: ['atributos-zona', organizacion?.id],
    enabled: !!organizacion?.id,
    queryFn: async () => {
      const m = {}
      for (let pagina = 0; pagina < 30; pagina++) {
        const x = await leer('productos', { sedeCol: false, columnas: 'id,zona_cuerpo', orden: { columna: 'id' }, pagina, tamano: 1000 })
        if (x.error) return null
        for (const f of x.data) m[f.id] = f.zona_cuerpo
        if (x.data.length < 1000) break
      }
      return m
    },
  })
  const filas = useMemo(() => (z.data ? (r.data ?? []).map(p => ({ ...p, zona_cuerpo: z.data[p.id] ?? null })) : r.data ?? []), [r.data, z.data])
  return { filas, conZona: !!z.data, error: r.error ?? null, cargando: r.isLoading || z.isLoading, refrescar: () => Promise.all([r.refetch(), z.refetch()]) }
}

const CAMPOS = ['nombre', 'talla', 'color', 'marca', 'modelo']
const POR_PAGINA = 25
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function Marca({ v }) {
  const e = ESTADOS[v.estado]
  if (!e?.texto) return null
  const txt = v.estado === 'ambigua' ? `Dos valores: ${v.opciones.join(' / ')}` : e.texto
  return <span style={{ fontSize: 11, color: e.color, fontWeight: 600 }}>{txt}</span>
}

function Celda({ v, children, onSugerencia }) {
  const e = ESTADOS[v.estado]
  return (
    <td style={{ background: e?.fondo, verticalAlign: 'top', minWidth: 130 }}>
      {children}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 2, flexWrap: 'wrap' }}>
        <Marca v={v} />
        {v.sugerida && <button type="button" className="btn o" style={{ padding: '0 6px', fontSize: 11, minHeight: 0 }} title="Usar lo que dice la descripción" onClick={() => onSugerencia(v.sugerida)}>→ {v.sugerida}</button>}
        {v.estado === 'ambigua' && v.opciones.map(o => <button key={o} type="button" className="btn o" style={{ padding: '0 6px', fontSize: 11, minHeight: 0 }} onClick={() => onSugerencia(o)}>{o}</button>)}
      </div>
    </td>
  )
}

// Enter / ↓ / ↑ mueven el foco a la misma columna del renglón vecino.
function mover(e) {
  const k = e.key
  if (!(k === 'Enter' || (k === 'ArrowDown' && e.target.tagName !== 'SELECT') || (k === 'ArrowUp' && e.target.tagName !== 'SELECT'))) return
  const r = Number(e.target.dataset.r), c = e.target.dataset.c
  const sig = document.querySelector(`[data-r="${k === 'ArrowUp' ? r - 1 : r + 1}"][data-c="${c}"]`)
  if (sig) { e.preventDefault(); sig.focus(); sig.select?.() }
}

export default function RevisionAtributos() {
  const puedeEditar = usePermiso('catalogo.editar')
  const q = useCatalogoCompleto()
  const [cambios, setCambios] = useState({})   // id -> { campo: valor }
  const [situacion, setSituacion] = useState('pendientes')
  const [buscar, setBuscar] = useState('')
  const [pagina, setPagina] = useState(0)
  const [guardando, setGuardando] = useState(false)

  const productos = useMemo(() => q.filas.filter(p => p.estado !== 'pausado'), [q.filas])
  const marcas = useMemo(() => marcasDelCatalogo(productos), [productos])
  const filas = useMemo(() => productos.map(p => {
    const d = { ...p, ...(cambios[p.id] ?? {}) }
    const v = validarAtributos(d, marcas)
    if (q.conZona) v.zona = validarZona(d)
    return { ...d, _v: v, _peor: resumen(v), _sucio: !!cambios[p.id] }
  }), [productos, cambios, marcas, q.conZona])

  const conteo = useMemo(() => { const c = {}; for (const f of filas) for (const k of ['talla', 'color', 'marca', 'zona']) if (f._v[k]) c[f._v[k].estado] = (c[f._v[k].estado] ?? 0) + 1; return c }, [filas])
  const porPeor = useMemo(() => { const c = {}; for (const f of filas) c[f._peor] = (c[f._peor] ?? 0) + 1; return c }, [filas])
  const pendientes = (porPeor.distinta ?? 0) + (porPeor.ambigua ?? 0) + (porPeor.falta ?? 0) + (porPeor.formato ?? 0)

  const base = useMemo(() => {
    const b = norm(buscar).trim()
    return filas.filter(f => (situacion === 'todos' || (situacion === 'pendientes' ? !['ok', 'sin_dato'].includes(f._peor) : situacion === 'sucios' ? f._sucio : f._peor === situacion))
      && (!b || norm(`${f.nombre} ${f.folio} ${f.codigo_barras} ${f.sku} ${f.marca}`).includes(b)))
  }, [filas, situacion, buscar])

  const COLS = useMemo(() => [
    columna('folio', 'ID', f => f.folio),
    columna('nombre', 'Descripción', f => f.nombre),
    columna('talla', 'Talla', f => f.talla, { texto: (x, f) => `${x} · ${ESTADOS[f._v.talla.estado].texto || 'sin dato'}` }),
    columna('color', 'Color', f => f.color),
    columna('marca', 'Marca / fabricante', f => f.marca),
    columna('zona_cuerpo', 'Zona del cuerpo', f => f.zona_cuerpo),
    columna('modelo', 'Modelo', f => f.modelo),
    columna('peor', 'Revisión', f => ESTADOS[f._peor].texto || 'Sin dato que validar', { orden: f => ['distinta', 'ambigua', 'falta', 'formato', 'ok', 'sin_dato'].indexOf(f._peor) }),
  ], [])
  const t = useTablaOrdenable(base, COLS)
  const visibles = t.visibles
  const paginas = Math.max(1, Math.ceil(visibles.length / POR_PAGINA))
  useEffect(() => { setPagina(0) }, [situacion, buscar, visibles.length])
  const pag = Math.min(pagina, paginas - 1)
  const enPagina = visibles.slice(pag * POR_PAGINA, (pag + 1) * POR_PAGINA)

  const original = useMemo(() => new Map(productos.map(p => [p.id, p])), [productos])
  const fijar = (id, campo, valor) => setCambios(c => {
    const o = original.get(id), prev = { ...(c[id] ?? {}) }
    if (String(o?.[campo] ?? '') === String(valor ?? '')) delete prev[campo]; else prev[campo] = valor
    const n = { ...c }
    if (Object.keys(prev).length) n[id] = prev; else delete n[id]
    return n
  })
  const aceptarPagina = () => {
    let n = 0
    for (const f of enPagina) for (const k of ['talla', 'color', 'marca', 'zona']) { const v = f._v[k]; if (v?.sugerida && ['falta', 'formato', 'distinta'].includes(v.estado)) { fijar(f.id, k === 'zona' ? 'zona_cuerpo' : k, v.sugerida); n++ } }
    toast(n ? `${n} sugerencias puestas en esta página: revísalas y guarda` : 'No hay sugerencias en esta página')
  }
  const nCambios = Object.keys(cambios).length

  async function guardar() {
    setGuardando(true)
    let ok = 0, error = null
    for (const [id, c] of Object.entries(cambios)) {
      const datos = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v ?? '').trim() || (k === 'nombre' ? original.get(id)?.nombre : null)]))
      const r = await actualizar('productos', id, datos).catch(e => ({ error: e }))
      if (r.error) { error = r.error; break }
      ok++
    }
    setGuardando(false)
    if (error) toast.error(`Se guardaron ${ok}; falló uno: ${msgError(error)}`)
    else toast.success(`${ok} producto${ok === 1 ? '' : 's'} actualizado${ok === 1 ? '' : 's'}`)
    await q.refrescar()
    setCambios({})
  }

  const Boton = ({ id, label, n }) => (
    <button type="button" className={`btn ${situacion === id ? '' : 'o'}`} onClick={() => setSituacion(id)} style={id in ESTADOS ? { borderColor: ESTADOS[id].color, color: situacion === id ? undefined : ESTADOS[id].color } : undefined}>
      {label} <b style={{ marginLeft: 4 }}>{(n ?? 0).toLocaleString('es-MX')}</b>
    </button>
  )

  return (
    <div className="pagina">
      <PageHeader titulo="Revisión de talla, color, marca y zona del cuerpo" subtitulo="Cada producto con su descripción y sus datos lado a lado, editables como en Excel. El sistema lee la descripción («CHICA», «XL», «NEGRA», «MARCA: SUPER CONFORT», «RODILLERA») y marca lo que no cuadra; también sugiere la zona del cuerpo en que va." />

      <div className="card" style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Boton id="pendientes" label="Por revisar" n={pendientes} />
          <Boton id="distinta" label="No coincide" n={porPeor.distinta} />
          <Boton id="ambigua" label="Dos valores" n={porPeor.ambigua} />
          <Boton id="falta" label="Falta el dato" n={porPeor.falta} />
          <Boton id="formato" label="Escrito distinto" n={porPeor.formato} />
          <Boton id="ok" label="Correctos" n={porPeor.ok} />
          <Boton id="todos" label="Todos" n={filas.length} />
          {nCambios > 0 && <Boton id="sucios" label="Con cambios sin guardar" n={nCambios} />}
        </div>
        <small style={{ color: 'var(--muted)' }}>
          Contando talla, color y marca por separado: {(conteo.distinta ?? 0).toLocaleString('es-MX')} no coinciden con la descripción · {(conteo.falta ?? 0).toLocaleString('es-MX')} faltan · {(conteo.formato ?? 0).toLocaleString('es-MX')} están escritos distinto al catálogo.
          Un producto cuya descripción no dice talla, color ni marca no se marca: no hay contra qué validar.
        </small>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="field" style={{ margin: 0, minWidth: 260, flex: 1 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 8, top: 10, color: 'var(--muted)' }} />
              <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar por nombre, ID, código o marca" style={{ paddingLeft: 28 }} />
              <LimpiarBusqueda valor={buscar} onLimpiar={() => setBuscar('')} />
            </div>
          </div>
          <LimpiarTabla tabla={t.tabla} />
          {puedeEditar && <button type="button" className="btn o" onClick={aceptarPagina} title="Pone en esta página lo que dice la descripción donde falta, está escrito distinto o no coincide"><Wand2 size={14} /> Aceptar sugerencias de esta página</button>}
          {nCambios > 0 && <button type="button" className="btn o" onClick={() => setCambios({})}><Undo2 size={14} /> Deshacer</button>}
          {puedeEditar && <button type="button" className="btn" disabled={!nCambios || guardando} onClick={guardar}><Save size={14} /> {guardando ? 'Guardando…' : `Guardar cambios (${nCambios})`}</button>}
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        {q.error && <p style={{ color: 'var(--danger)', padding: 12 }}>{msgError(q.error)}</p>}
        <table className="tabla" style={{ fontSize: 13 }}>
          <thead><tr>
            <ThCol t={t} k="folio" /><ThCol t={t} k="nombre" /><ThCol t={t} k="talla" /><ThCol t={t} k="color" /><ThCol t={t} k="marca" />{q.conZona && <ThCol t={t} k="zona_cuerpo" />}<ThCol t={t} k="modelo" /><ThCol t={t} k="peor" />
          </tr></thead>
          <tbody>
            {q.cargando && <tr><td colSpan={8}>Cargando…</td></tr>}
            {!q.cargando && enPagina.length === 0 && <tr><td colSpan={8} style={{ color: 'var(--muted)' }}>No hay productos con este criterio.</td></tr>}
            {enPagina.map((f, i) => {
              const sucio = cambios[f.id] ?? {}
              const estiloSucio = c => (c in sucio ? { outline: '2px solid #f59e0b' } : undefined)
              const txt = (c, extra = {}) => <input data-r={i} data-c={c} value={f[c] ?? ''} disabled={!puedeEditar} onKeyDown={mover} onChange={e => fijar(f.id, c, e.target.value)} style={{ width: '100%', ...estiloSucio(c) }} {...extra} />
              return (
                <tr key={f.id} style={f._sucio ? { background: '#fffbeb' } : undefined}>
                  <td style={{ verticalAlign: 'top', whiteSpace: 'nowrap' }}><b>{f.folio}</b><br /><small style={{ color: 'var(--muted)' }}>{f.codigo_barras || f.sku || 'sin código'}</small></td>
                  <td style={{ verticalAlign: 'top', minWidth: 320 }}>
                    <textarea data-r={i} data-c="nombre" rows={2} value={f.nombre ?? ''} disabled={!puedeEditar} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) mover(e) }} onChange={e => fijar(f.id, 'nombre', e.target.value)} style={{ width: '100%', resize: 'vertical', ...estiloSucio('nombre') }} />
                  </td>
                  <Celda v={f._v.talla} onSugerencia={x => fijar(f.id, 'talla', x)}>
                    <ComboCatalogo catalogo={CAT_TALLA} conCampo={false} value={f.talla ?? ''} disabled={!puedeEditar} data-r={i} data-c="talla" onKeyDown={mover} onChange={e => fijar(f.id, 'talla', e.target.value)} style={{ width: '100%', ...estiloSucio('talla') }} placeholder="—" />
                  </Celda>
                  <Celda v={f._v.color} onSugerencia={x => fijar(f.id, 'color', x)}>
                    <ComboCatalogo catalogo={CAT_COLOR} conCampo={false} value={f.color ?? ''} disabled={!puedeEditar} data-r={i} data-c="color" onKeyDown={mover} onChange={e => fijar(f.id, 'color', e.target.value)} style={{ width: '100%', ...estiloSucio('color') }} placeholder="—" />
                  </Celda>
                  <Celda v={f._v.marca} onSugerencia={x => fijar(f.id, 'marca', x)}>
                    {txt('marca', { list: 'pf-marcas', placeholder: 'Elige o escribe' })}
                  </Celda>
                  {q.conZona && <Celda v={f._v.zona} onSugerencia={x => fijar(f.id, 'zona_cuerpo', x)}>
                    <ComboCatalogo catalogo={CAT_ZONA} conCampo={false} value={f.zona_cuerpo ?? ''} disabled={!puedeEditar} data-r={i} data-c="zona" onKeyDown={mover} onChange={e => fijar(f.id, 'zona_cuerpo', e.target.value)} style={{ width: '100%', ...estiloSucio('zona_cuerpo') }} placeholder="—" />
                  </Celda>}
                  <td style={{ verticalAlign: 'top', minWidth: 110 }}>{txt('modelo')}</td>
                  <td style={{ verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                    <span style={{ color: ESTADOS[f._peor].color, fontWeight: 600 }}>{ESTADOS[f._peor].texto || 'Sin dato que validar'}</span>
                    {f._sucio && <div><small style={{ color: '#b45309' }}>sin guardar</small></div>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <datalist id="pf-marcas">{marcas.lista.map(m => <option key={m.nombre} value={m.nombre}>{m.n} productos</option>)}</datalist>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end', padding: 10 }}>
          <small style={{ color: 'var(--muted)' }}>{visibles.length.toLocaleString('es-MX')} productos · página {pag + 1} de {paginas}</small>
          <button type="button" className="btn o" disabled={pag === 0} onClick={() => setPagina(pag - 1)} aria-label="Página anterior"><ChevronLeft size={14} /></button>
          <button type="button" className="btn o" disabled={pag >= paginas - 1} onClick={() => setPagina(pag + 1)} aria-label="Página siguiente"><ChevronRight size={14} /></button>
        </div>
      </div>
    </div>
  )
}
