// VENTAS › Importar fotos de notas: un paquete de fotos de notas de venta en papel (de una o varias sucursales y días).
// 1) Se leen (IA con llave · lectura de prueba incrustada · o a mano) y cada renglón se busca en el catálogo (nv_buscar).
// 2) La persona revisa lo que se leyó junto a la foto; lo dudoso queda «por revisar» y no se guarda hasta corregirlo.
// 3) «¿Es correcto?» con el resumen por sucursal y día → cada nota se guarda con su foto en el reporte de su sucursal y día.
// 4) «Revisar y aplicar»: vista previa de todos los días del paquete (salidas de inventario, ingresos, avisos) → nv_aplicar día por día.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, FileBarChart, FolderOpen, ImagePlus, Search, Type, CheckCircle2, AlertTriangle, ShieldAlert, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Modal from '../../../components/ui/Modal'
import StatusBadge from '../../../components/ui/StatusBadge'
import { useApp } from '../../../context/AppContext'
import { rpc, leer } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { moneda, fecha, hoyISO } from '../../../lib/formato'
import { BUCKETS, rutaStorage } from '../../../lib/urlFirmada'
import { diaSemana } from '../../../lib/comercial/notasVenta'
import {
  notaDesdeLectura, elegirCoincidencia, ligarRenglon, comoOtro, revisarNota, estadoRevision, repetidas, notaParaNv, resumenPaquete,
  totalRenglones, sumaPagosNota, folioNorm, ESTADO_IMPORT,
} from '../../../lib/comercial/importarNotas'
import { leerNotaFoto, MODO_LECTURA } from '../../../lib/adaptadores/lecturaNota'

const n = v => Number(v ?? 0)
const FORMA = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' }
const derecha = { textAlign: 'right' }

async function reducir(file, maxPx = 1600, calidad = 0.82) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, maxPx / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise(res => c.toBlob(res, 'image/jpeg', calidad))
}

/** Busca lo escrito en el catálogo de la sucursal y liga los renglones (con caché por sucursal y texto). */
async function ligarNota(nota, cache) {
  if (!nota.sede_id) return nota
  const renglones = []
  for (const g of nota.renglones) {
    if (g.tipo === 'otro' || g.producto_id || g.servicio_id || !g.legible || !String(g.texto).trim()) { renglones.push(g); continue }
    const k = `${nota.sede_id}|${g.texto.toLowerCase()}`
    if (!cache.has(k)) {
      const { data } = await rpc('nv_buscar', { p_texto: g.texto, p_sede: nota.sede_id, p_limite: 10 })
      cache.set(k, data ?? [])
    }
    renglones.push(ligarRenglon(g, elegirCoincidencia({ descripcion: g.texto, precio: g.precio_unitario }, cache.get(k))))
  }
  return { ...nota, renglones }
}

export default function ImportarNotas() {
  const nav = useNavigate()
  const { sedes, organizacion, rol } = useApp()
  const [items, setItems] = useState([])
  const [sedeOmision, setSedeOmision] = useState('')
  const [ya, setYa] = useState(new Set())            // sede|folio_norm ya reportados en la base
  const [filtro, setFiltro] = useState('todas')
  const [abierto, setAbierto] = useState(null)       // id de la foto en revisión
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(null)   // { hechas, total }
  const [aplicar, setAplicar] = useState(null)       // { cargando, dias: [...] }
  const [aplicados, setAplicados] = useState(null)
  const cache = useRef(new Map())
  const inputFotos = useRef(null), inputCarpeta = useRef(null)
  const hoy = hoyISO()
  const puedeAplicar = ['administrador', 'supervisor', 'encargado'].includes(rol)

  useEffect(() => () => items.forEach(it => URL.revokeObjectURL(it.url)), []) // eslint-disable-line react-hooks/exhaustive-deps
  const cambiar = (id, cambios) => setItems(xs => xs.map(x => (x.id === id ? { ...x, ...cambios } : x)))

  async function folioYaReportados(lista) {
    const sedesIds = [...new Set(lista.map(x => x.nota?.sede_id).filter(Boolean))]
    const folios = [...new Set(lista.map(x => folioNorm(x.nota?.folio)).filter(Boolean))]
    if (!sedesIds.length || !folios.length) return
    const { data, error } = await leer('nv_notas', { sedeCol: false, columnas: 'sede_id,folio_norm', filtros: { sede_id: sedesIds, folio_norm: folios, estado: { neq: 'anulada' } }, limite: 5000 })
    if (!error) setYa(new Set(data.map(r => `${r.sede_id}|${r.folio_norm}`)))
  }

  async function agregar(archivos) {
    const fotos = [...archivos].filter(f => f.type.startsWith('image/'))
    if (!fotos.length) return toast.error('Elige fotos (PNG o JPG)')
    const nuevos = fotos.map(f => ({ id: crypto.randomUUID(), file: f, nombre: f.webkitRelativePath || f.name, url: URL.createObjectURL(f), estado: 'leyendo', modo: null, nota: null, incluir: true }))
    setItems(xs => [...xs, ...nuevos])
    const cola = [...nuevos]; const listos = []
    const trabajador = async () => {
      for (let it = cola.shift(); it; it = cola.shift()) {
        try {
          const { modo, lectura } = await leerNotaFoto(it.file)
          let nota = notaDesdeLectura(lectura, { sedes, sedePorOmision: sedeOmision || null })
          nota = await ligarNota(nota, cache.current)
          const listo = { ...it, estado: 'leida', modo, nota }
          listos.push(listo); cambiar(it.id, { estado: 'leida', modo, nota })
        } catch (e) { cambiar(it.id, { estado: 'error', error: e.message }) }
      }
    }
    await Promise.all([trabajador(), trabajador(), trabajador()])
    await folioYaReportados([...items, ...listos])
    toast.success(`${listos.length} foto(s) leída(s)`)
  }

  // revisión de todo el paquete (repetidas, ya reportadas, problemas de cada nota)
  const vista = useMemo(() => {
    const rep = repetidas(items.filter(x => x.nota))   // las guardadas cuentan: una foto repetida de una nota ya guardada sigue siendo repetida
    return items.map(it => {
      if (!it.nota) return { ...it, problemas: [], est: it.estado === 'error' ? 'error' : 'leyendo' }
      if (it.estado === 'guardada') return { ...it, problemas: [], est: 'guardada' }
      const sedeNombre = sedes.find(s => s.id === it.nota.sede_id)?.nombre
      const problemas = revisarNota(it.nota, { hoy, repetidaDe: rep[it.id], yaReportada: ya.has(`${it.nota.sede_id}|${folioNorm(it.nota.folio)}`), sedeNombre })
      return { ...it, problemas, est: estadoRevision(problemas) }
    }).sort((a, b) => (a.nota?.fecha ?? '').localeCompare(b.nota?.fecha ?? '') || String(a.nota?.sede_id).localeCompare(String(b.nota?.sede_id)) || String(a.nota?.folio).localeCompare(String(b.nota?.folio)))
  }, [items, ya, sedes, hoy])

  const cuenta = useMemo(() => vista.reduce((m, x) => ({ ...m, [x.est]: (m[x.est] ?? 0) + 1 }), {}), [vista])
  const listas = vista.filter(x => x.est === 'lista' && x.incluir)
  const resumen = useMemo(() => resumenPaquete(listas, sedes), [listas, sedes])
  const guardadas = vista.filter(x => x.est === 'guardada')
  const visibles = vista.filter(x => filtro === 'todas' || (filtro === 'otras' ? ['repetida', 'ya_reportada', 'error'].includes(x.est) : x.est === filtro))
  const modoPaquete = [...new Set(vista.map(x => x.modo).filter(Boolean))]

  async function guardar() {
    setConfirmar(false)
    const lista = listas
    setGuardando({ hechas: 0, total: lista.length })
    const reportes = new Map(); let ok = 0
    for (const it of lista) {
      try {
        const k = `${it.nota.sede_id}|${it.nota.fecha}`
        if (!reportes.has(k)) {
          const { data, error } = await rpc('nv_reporte_abrir', { p_sede: it.nota.sede_id, p_fecha: it.nota.fecha })
          if (error) throw error
          reportes.set(k, data)
        }
        const blob = await reducir(it.file)
        const ruta = rutaStorage(organizacion.id, `notas-venta/${it.nota.sede_id}/${it.nota.fecha}`, `${crypto.randomUUID()}.jpg`)
        const up = await supabase.storage.from(BUCKETS.comprobantes).upload(ruta, blob, { contentType: 'image/jpeg', upsert: false })
        if (up.error) throw up.error
        const { data: notaId, error } = await rpc('nv_nota_guardar', { p_reporte: reportes.get(k), p_nota: notaParaNv(it.nota, ruta) })
        if (error) throw error
        cambiar(it.id, { estado: 'guardada', nota_id: notaId, reporte_id: reportes.get(k) }); ok++
      } catch (e) { cambiar(it.id, { estado: 'error', error: e.message }) }
      setGuardando(g => ({ ...g, hechas: g.hechas + 1 }))
    }
    setGuardando(null)
    await folioYaReportados(items)
    toast.success(`${ok} nota(s) guardada(s) con su foto en ${reportes.size} reporte(s) del día`, { duration: 6000 })
  }

  async function prepararAplicar() {
    const ids = [...new Set(guardadas.map(x => x.reporte_id))]
    setAplicar({ cargando: true, dias: [] })
    const dias = []
    for (const id of ids) {
      const { data, error } = await rpc('nv_reporte_detalle', { p_reporte: id })
      if (error) { dias.push({ id, error: error.message }); continue }
      const pv = data.previa
      const notas = pv.notas.filter(x => x.estado === 'capturada')
      const ingresos = notas.flatMap(x => x.ingresos).reduce((m, i) => ({ ...m, [i.forma]: n(m[i.forma]) + n(i.importe) }), {})
      const salidas = notas.flatMap(x => x.movimientos)
      const alertas = notas.flatMap(x => x.alertas.map(a => ({ ...a, folio: x.folio })))
      dias.push({ id, sede: data.reporte.sede, fecha: data.reporte.fecha, notas: notas.length, concilia: notas.filter(x => x.modo === 'concilia').length,
        piezas: salidas.reduce((s, m) => s - n(m.cantidad), 0), negativos: salidas.filter(m => n(m.existencia_despues) < 0).length,
        ingresos, entra: Object.values(ingresos).reduce((a, b) => a + b, 0), bloqueados: pv.bloqueados, pendientes: pv.pendientes,
        avisos: alertas.filter(a => a.nivel === 'aviso'), bloqueos: alertas.filter(a => a.nivel === 'bloquea'), revisado: !!data.reporte.revisado_en })
    }
    dias.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.sede).localeCompare(String(b.sede)))
    setAplicar({ cargando: false, dias })
  }

  async function aplicarTodo() {
    const dias = aplicar.dias.filter(d => !d.error && !d.bloqueados && d.pendientes > 0)
    setAplicar(a => ({ ...a, aplicando: 0 }))
    const res = { dias: 0, notas: 0, conciliadas: 0, movimientos: 0, errores: [] }
    for (const d of dias) {
      const { data, error } = await rpc('nv_aplicar', { p_reporte: d.id })
      if (error) res.errores.push(`${d.sede} ${fecha(d.fecha)}: ${error.message}`)
      else { res.dias++; res.notas += n(data.notas_aplicadas); res.conciliadas += n(data.notas_conciliadas); res.movimientos += n(data.movimientos) }
      setAplicar(a => ({ ...a, aplicando: (a.aplicando ?? 0) + 1 }))
    }
    setAplicar(null); setAplicados(res)
    toast.success(`Aplicado: ${res.dias} día(s), ${res.notas} nota(s), ${res.movimientos} salida(s) de inventario`, { duration: 7000 })
  }

  const it = vista.find(x => x.id === abierto)
  const mes = (vista.find(x => x.nota?.fecha)?.nota.fecha ?? hoy).slice(0, 7)

  return (
    <div className="pagina">
      <PageHeader titulo="Importar fotos de notas" subtitulo="Sube el paquete de fotos de las notas de venta; revisa lo que se leyó, confírmalo y aplícalo por día"
        acciones={<>
          <button className="btn o" onClick={() => nav('/notas-venta')}><ArrowLeft size={15} /> Calendario</button>
          <button className="btn o" onClick={() => nav(`/notas-venta/mes?mes=${mes}`)}><FileBarChart size={15} /> Reporte del mes</button>
        </>} />

      <div className="card form-suelto" style={{ marginBottom: 12, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); agregar(e.dataTransfer.files) }} data-testid="zona-fotos">
        <div style={{ flex: '1 1 320px' }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>1 · Elige las fotos</div>
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>Arrastra aquí las fotos o elige varias a la vez (o una carpeta completa). Cada foto es una nota; la sucursal, la fecha y el folio salen de la nota.</div>
        </div>
        <label style={{ width: 260 }}>Si la nota no dice la sucursal, usar
          <select value={sedeOmision} onChange={e => setSedeOmision(e.target.value)}>
            <option value="">— Ninguna (revisar a mano) —</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select></label>
        <input ref={inputFotos} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { agregar(e.target.files); e.target.value = '' }} data-testid="input-fotos" />
        <input ref={inputCarpeta} type="file" multiple webkitdirectory="" style={{ display: 'none' }} onChange={e => { agregar(e.target.files); e.target.value = '' }} />
        <button className="btn" onClick={() => inputFotos.current?.click()}><ImagePlus size={15} /> Elegir fotos</button>
        <button className="btn o" onClick={() => inputCarpeta.current?.click()}><FolderOpen size={15} /> Elegir carpeta</button>
        {items.length > 0 && !guardando && <button className="btn ghost" onClick={() => { items.forEach(x => URL.revokeObjectURL(x.url)); setItems([]); setYa(new Set()); setAplicados(null) }}><Trash2 size={14} /> Vaciar</button>}
      </div>

      {modoPaquete.length > 0 && <div className="card" style={{ marginBottom: 12, fontSize: 13, background: modoPaquete.includes('activo') ? undefined : '#eff6ff' }} data-testid="modo-lectura">
        <b>Cómo se leyeron:</b> {modoPaquete.map(m => MODO_LECTURA[m]).join(' · ')}. Revisa cada nota contra su foto antes de guardar.</div>}

      {items.length > 0 && <>
        <div className="grid-kpis" style={{ marginBottom: 12 }}>
          <KPICard title="Fotos" value={vista.length} subtitle={cuenta.leyendo ? `${cuenta.leyendo} leyéndose…` : `${cuenta.guardada ?? 0} guardada(s)`} />
          <KPICard title="Listas para guardar" value={listas.length} color="var(--green, #059669)" subtitle={moneda(resumen.total)} />
          <KPICard title="Por revisar" value={cuenta.revisar ?? 0} color={cuenta.revisar ? 'var(--amber, #d97706)' : undefined} subtitle="Ábrelas y corrige lo marcado" />
          <KPICard title="Repetidas o ya reportadas" value={(cuenta.repetida ?? 0) + (cuenta.ya_reportada ?? 0)} color="var(--muted)" subtitle="No se guardan" />
        </div>

        {resumen.notas > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 560px), 1fr))', gap: 12, marginBottom: 12 }}>
            <div className="card">
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Lo que se va a guardar, por sucursal</div>
              <TablaSedes sedes={resumen.sedes} total={resumen.total} />
            </div>
            <div className="card">
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Por día</div>
              <div className="tabla-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}><table data-testid="paquete-dias"><thead><tr><th>Fecha</th><th>Sucursal</th><th style={derecha}>Notas</th><th style={derecha}>Total</th></tr></thead>
                <tbody>{resumen.dias.map(d => <tr key={d.sede_id + d.fecha}><td>{diaSemana(d.fecha)} {fecha(d.fecha)}</td><td>{d.sede}</td><td style={derecha}>{d.notas}</td><td style={{ ...derecha, fontWeight: 600 }}>{moneda(d.total)}</td></tr>)}</tbody></table></div>
            </div>
          </div>)}

        <div className="card" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <div style={{ fontWeight: 700, marginRight: 'auto' }}>2 · Revisa las notas</div>
            {[['todas', 'Todas', vista.length], ['revisar', 'Por revisar', cuenta.revisar ?? 0], ['lista', 'Listas', cuenta.lista ?? 0], ['otras', 'Repetidas / ya reportadas', (cuenta.repetida ?? 0) + (cuenta.ya_reportada ?? 0) + (cuenta.error ?? 0)], ['guardada', 'Guardadas', cuenta.guardada ?? 0]].map(([k, l, c]) =>
              <button key={k} className={`btn sm ${filtro === k ? '' : 'o'}`} onClick={() => setFiltro(k)}>{l} ({c})</button>)}
          </div>
          <div className="tabla-wrap" style={{ maxHeight: 620, overflowY: 'auto' }}>
            <table data-testid="tabla-fotos">
              <thead><tr><th style={{ width: 28 }} /><th>Foto</th><th>Fecha</th><th>Sucursal</th><th>Folio</th><th>Lo que dice</th><th style={derecha}>Total</th><th>Pago</th><th>Estado</th></tr></thead>
              <tbody>{visibles.map(x => {
                const e = ESTADO_IMPORT[x.est] ?? ESTADO_IMPORT.leyendo
                const t = x.nota ? totalRenglones(x.nota) : 0
                const pagos = x.nota ? Object.entries({ efectivo: x.nota.pago_efectivo, tarjeta: x.nota.pago_tarjeta, transferencia: x.nota.pago_transferencia }).filter(([, v]) => n(v) > 0) : []
                return (
                  <tr key={x.id} style={{ cursor: x.nota && x.est !== 'guardada' ? 'pointer' : undefined, opacity: x.est === 'lista' && !x.incluir ? 0.5 : 1 }} onClick={() => x.nota && x.est !== 'guardada' && setAbierto(x.id)} data-testid="fila-foto">
                    <td onClick={ev => ev.stopPropagation()}>{x.est === 'lista' && <input type="checkbox" checked={x.incluir} onChange={ev => cambiar(x.id, { incluir: ev.target.checked })} aria-label="Incluir en el paquete" />}</td>
                    <td><img src={x.url} alt="" style={{ width: 44, height: 58, objectFit: 'cover', borderRadius: 4, border: '1px solid var(--border)' }} /></td>
                    <td>{x.nota?.fecha ? `${diaSemana(x.nota.fecha)} ${fecha(x.nota.fecha)}` : '—'}</td>
                    <td>{sedes.find(s => s.id === x.nota?.sede_id)?.nombre ?? <span style={{ color: 'var(--red)' }}>{x.nota?.sucursal_texto || '—'}</span>}</td>
                    <td><b>{x.nota?.folio || '—'}</b>{x.nota?.cliente ? <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{x.nota.cliente}</div> : null}</td>
                    <td style={{ fontSize: 12.5, maxWidth: 380 }}>{x.nota?.renglones.map((g, i) => <div key={i}>{n(g.cantidad)} × {g.nombre || g.texto || <i style={{ color: 'var(--red)' }}>ilegible</i>}{g.tipo === 'otro' ? ' (otro)' : ''}</div>)}
                      {x.error && <div style={{ color: 'var(--red)' }}>{x.error}</div>}</td>
                    <td style={{ ...derecha, fontWeight: 600 }}>{x.nota ? moneda(t) : ''}</td>
                    <td style={{ fontSize: 12 }}>{pagos.length ? pagos.map(([f, v]) => <div key={f}>{FORMA[f]} {moneda(v)}</div>) : x.nota ? 'Efectivo' : ''}</td>
                    <td><StatusBadge estado={x.est} label={e.label} variante={e.v} />
                      {x.problemas[0] && <div style={{ fontSize: 11.5, marginTop: 3, color: x.problemas[0].nivel === 'bloquea' ? 'var(--red)' : '#b45309', maxWidth: 240 }}>{x.problemas[0].texto}{x.problemas.length > 1 ? ` (+${x.problemas.length - 1})` : ''}</div>}</td>
                  </tr>)
              })}</tbody>
            </table>
          </div>
        </div>

        <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ marginRight: 'auto' }}>
            <div style={{ fontWeight: 700 }}>3 · Guardar y aplicar</div>
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>
              {guardando ? `Guardando ${guardando.hechas} de ${guardando.total}…` : listas.length ? `${listas.length} nota(s) lista(s) por ${moneda(resumen.total)} en ${resumen.dias.length} reporte(s) del día.` : 'No hay notas listas para guardar.'}
              {(cuenta.revisar ?? 0) > 0 && ` ${cuenta.revisar} por revisar se quedan fuera hasta corregirlas.`}</div>
          </div>
          <button className="btn" disabled={!listas.length || !!guardando || !!cuenta.leyendo} onClick={() => setConfirmar(true)} data-testid="guardar-paquete"><CheckCircle2 size={15} /> Guardar {listas.length} nota(s)</button>
          <button className="btn" disabled={!guardadas.length || !puedeAplicar || !!guardando} onClick={prepararAplicar} title={puedeAplicar ? '' : 'Aplica la encargada, la supervisora o el propietario'} data-testid="aplicar-paquete">
            Revisar y aplicar ({new Set(guardadas.map(x => x.reporte_id)).size} día(s))</button>
        </div>
        {aplicados && <div className="card" style={{ marginBottom: 12, background: '#ecfdf5' }} data-testid="resultado-aplicar">
          <b>Aplicado:</b> {aplicados.dias} día(s), {aplicados.notas} nota(s), {aplicados.conciliadas} conciliada(s) con Caja, {aplicados.movimientos} salida(s) de inventario.
          {aplicados.errores.map((e, i) => <div key={i} style={{ color: 'var(--red)', fontSize: 12.5 }}>{e}</div>)}
          <div style={{ marginTop: 6 }}><button className="btn sm" onClick={() => nav(`/notas-venta/mes?mes=${mes}`)}><FileBarChart size={14} /> Ver el reporte del mes</button></div>
        </div>}
      </>}

      {!items.length && <div className="card" style={{ fontSize: 13.5, lineHeight: 1.6 }}>
        <b>Cómo funciona.</b> Cada foto es una nota de venta en papel. El sistema lee la sucursal, la fecha, el folio, los renglones, el total y la forma de pago, y busca cada renglón en el catálogo.
        Lo que no está claro (un renglón que no se lee, un producto que puede ser varios, una sucursal que no se reconoce, un folio repetido) queda <b>por revisar</b>: ábrelo y corrígelo viendo la foto.
        Al guardar, cada nota entra con su foto al reporte de su sucursal y su día; después, <b>Revisar y aplicar</b> muestra lo que sale del inventario y lo que entra por día y pregunta <b>«¿Es correcto?»</b>.
      </div>}

      {it && <RevisarFoto item={it} sedes={sedes} cache={cache.current} onCerrar={() => setAbierto(null)}
        onCambio={nota => cambiar(it.id, { nota })} onQuitar={() => { cambiar(it.id, { incluir: false }); setAbierto(null) }} />}

      <Modal open={confirmar} onClose={() => setConfirmar(false)} size="wide" title="¿Es correcto? Esto es lo que se va a guardar"
        footer={<><button className="btn o" onClick={() => setConfirmar(false)}>Corregir antes</button><button className="btn" onClick={guardar} data-testid="confirmar-guardar">Sí, es correcto: guardar {listas.length} nota(s)</button></>}>
        <p style={{ marginTop: 0, fontSize: 13.5 }}>Cada nota se guarda con su foto en el reporte del día de su sucursal, <b>todavía sin aplicar</b>: el inventario y los ingresos se mueven en el siguiente paso.</p>
        <TablaSedes sedes={resumen.sedes} total={resumen.total} />
        <div className="tabla-wrap" style={{ maxHeight: 300, overflowY: 'auto', marginTop: 10 }}><table><thead><tr><th>Fecha</th><th>Sucursal</th><th style={derecha}>Notas</th><th style={derecha}>Total</th></tr></thead>
          <tbody>{resumen.dias.map(d => <tr key={d.sede_id + d.fecha}><td>{diaSemana(d.fecha)} {fecha(d.fecha)}</td><td>{d.sede}</td><td style={derecha}>{d.notas}</td><td style={derecha}>{moneda(d.total)}</td></tr>)}</tbody></table></div>
      </Modal>

      <Modal open={!!aplicar} onClose={() => !aplicar?.aplicando && setAplicar(null)} size="wide" title="¿Es correcto? Esto es lo que se va a aplicar"
        footer={aplicar && !aplicar.cargando && <>
          <button className="btn o" onClick={() => setAplicar(null)} disabled={aplicar.aplicando != null}>Corregir antes</button>
          <button className="btn" onClick={aplicarTodo} disabled={aplicar.aplicando != null || !aplicar.dias.some(d => !d.error && !d.bloqueados && d.pendientes > 0)} data-testid="confirmar-aplicar-paquete">
            {aplicar.aplicando != null ? `Aplicando ${aplicar.aplicando}…` : `Sí, es correcto: aplicar ${aplicar.dias.filter(d => !d.error && !d.bloqueados && d.pendientes > 0).length} día(s)`}</button></>}>
        {aplicar?.cargando ? <div>Preparando la vista previa de cada día…</div> : aplicar && <PreviaPaquete dias={aplicar.dias} />}
      </Modal>
    </div>
  )
}

function TablaSedes({ sedes, total }) {
  return (
    <div className="tabla-wrap"><table data-testid="paquete-sedes" style={{ fontSize: 12.5 }}>
      <thead><tr><th>Sucursal</th><th style={derecha}>Días</th><th style={derecha}>Notas</th><th style={derecha}>Efectivo</th><th style={derecha}>Tarjeta</th><th style={derecha}>Transf.</th><th style={derecha}>Total</th></tr></thead>
      <tbody>{sedes.map(s => <tr key={s.sede_id}><td><b>{s.sede}</b></td><td style={derecha}>{s.dias}</td><td style={derecha}>{s.notas}</td><td style={derecha}>{moneda(s.efectivo)}</td><td style={derecha}>{moneda(s.tarjeta)}</td><td style={derecha}>{moneda(s.transferencia)}</td><td style={{ ...derecha, fontWeight: 700 }}>{moneda(s.total)}</td></tr>)}
        <tr><td><b>Total</b></td><td /><td style={derecha}><b>{sedes.reduce((a, s) => a + s.notas, 0)}</b></td><td style={derecha}>{moneda(sedes.reduce((a, s) => a + s.efectivo, 0))}</td><td style={derecha}>{moneda(sedes.reduce((a, s) => a + s.tarjeta, 0))}</td><td style={derecha}>{moneda(sedes.reduce((a, s) => a + s.transferencia, 0))}</td><td style={{ ...derecha, fontWeight: 800 }}>{moneda(total)}</td></tr>
      </tbody></table></div>)
}

function PreviaPaquete({ dias }) {
  const ok = dias.filter(d => !d.error && !d.bloqueados && d.pendientes > 0)
  const tot = ok.reduce((m, d) => ({ notas: m.notas + d.notas, piezas: m.piezas + d.piezas, entra: m.entra + d.entra, avisos: m.avisos + d.avisos.length,
    ef: m.ef + n(d.ingresos.efectivo), ta: m.ta + n(d.ingresos.tarjeta), tr: m.tr + n(d.ingresos.transferencia) }), { notas: 0, piezas: 0, entra: 0, avisos: 0, ef: 0, ta: 0, tr: 0 })
  const fuera = dias.filter(d => d.error || d.bloqueados || !d.pendientes)
  return <>
    <div className="grid-kpis" style={{ marginBottom: 12 }}>
      <KPICard title="Días que se aplican" value={ok.length} subtitle={fuera.length ? `${fuera.length} se quedan fuera` : 'Todos los del paquete'} />
      <KPICard title="Notas" value={tot.notas} subtitle={`${tot.piezas} pieza(s) salen del inventario`} />
      <KPICard title="Entra" value={moneda(tot.entra)} subtitle={`Efectivo ${moneda(tot.ef)} · Tarjeta ${moneda(tot.ta)} · Transf. ${moneda(tot.tr)}`} />
      <KPICard title="Avisos" value={tot.avisos} color={tot.avisos ? 'var(--amber, #d97706)' : undefined} subtitle="Se aplican igual; quedan a la vista" />
    </div>
    <div className="tabla-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}><table data-testid="previa-paquete">
      <thead><tr><th>Fecha</th><th>Sucursal</th><th style={derecha}>Notas</th><th style={derecha}>Piezas</th><th style={derecha}>Entra</th><th>Avisos</th><th>Se aplica</th></tr></thead>
      <tbody>{dias.map(d => (
        <tr key={d.id}>
          <td>{d.fecha ? `${diaSemana(d.fecha)} ${fecha(d.fecha)}` : '—'}</td><td>{d.sede ?? '—'}</td>
          <td style={derecha}>{d.notas ?? ''}{d.concilia ? <div style={{ fontSize: 11, color: '#2563eb' }}>{d.concilia} solo concilia</div> : null}</td>
          <td style={derecha}>{d.piezas ?? ''}{d.negativos ? <div style={{ fontSize: 11, color: 'var(--red)' }}>{d.negativos} quedan negativas</div> : null}</td>
          <td style={{ ...derecha, fontWeight: 600 }}>{d.entra != null ? moneda(d.entra) : ''}</td>
          <td style={{ fontSize: 11.5, maxWidth: 300 }}>{(d.avisos ?? []).slice(0, 2).map((a, i) => <div key={i} style={{ color: '#b45309' }}><AlertTriangle size={11} style={{ verticalAlign: -1 }} /> {a.folio}: {a.texto}</div>)}{(d.avisos?.length ?? 0) > 2 ? <div style={{ color: 'var(--muted)' }}>+{d.avisos.length - 2} más</div> : null}</td>
          <td>{d.error ? <span style={{ color: 'var(--red)' }}>{d.error}</span> : d.bloqueados ? <span style={{ color: 'var(--red)' }} title={d.bloqueos.map(b => `${b.folio}: ${b.texto}`).join('\n')}><ShieldAlert size={13} style={{ verticalAlign: -2 }} /> No: {d.bloqueos[0]?.folio} {d.bloqueos[0]?.texto}</span>
            : d.revisado ? 'Ya revisado' : !d.pendientes ? 'Nada pendiente' : <span style={{ color: 'var(--green, #047857)' }}>Sí</span>}</td>
        </tr>))}</tbody>
    </table></div>
  </>
}

/** Revisión de una foto: la foto a la izquierda, lo que se leyó (editable) a la derecha. */
function RevisarFoto({ item, sedes, cache, onCerrar, onCambio, onQuitar }) {
  const nota = item.nota
  const [busca, setBusca] = useState({})
  const set = c => onCambio({ ...nota, ...c })
  const setR = (i, g) => onCambio({ ...nota, renglones: nota.renglones.map((r, k) => (k === i ? g : r)) })
  async function buscar(i) {
    const g = nota.renglones[i]
    const texto = (busca[i] ?? g.texto ?? '').trim()
    if (!nota.sede_id) return toast.error('Primero elige la sucursal')
    if (texto.length < 2) return
    const { data, error } = await rpc('nv_buscar', { p_texto: texto, p_sede: nota.sede_id, p_limite: 10 })
    if (error) return toast.error(error.message)
    cache.set(`${nota.sede_id}|${texto.toLowerCase()}`, data ?? [])
    const r = elegirCoincidencia({ descripcion: texto, precio: g.precio_unitario }, data ?? [])
    setR(i, ligarRenglon({ ...g, texto, legible: true, tipo: g.tipo === 'otro' ? 'producto' : g.tipo }, r.item ? r : { ...r, opciones: (data ?? []).slice(0, 8) }))
  }
  const total = totalRenglones(nota), pagos = sumaPagosNota(nota)
  return (
    <Modal open onClose={onCerrar} size="wide" cerrarAlClicFuera={false} title={`Revisar nota ${nota.folio || '(sin folio)'}`}
      footer={<><button className="btn o" onClick={onQuitar}>Dejar fuera del paquete</button><button className="btn" onClick={onCerrar} data-testid="listo-revision">Listo</button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 7fr)', gap: 16 }}>
        <div><a href={item.url} target="_blank" rel="noreferrer"><img src={item.url} alt="Foto de la nota" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--border)' }} /></a>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>{item.nombre} · {MODO_LECTURA[item.modo] ?? ''}</div></div>
        <div className="form-suelto">
          {item.problemas.length > 0 && <div style={{ marginBottom: 10 }}>{item.problemas.map((p, i) => <div key={i} style={{ fontSize: 12.5, color: p.nivel === 'bloquea' ? 'var(--red)' : '#b45309' }}>
            {p.nivel === 'bloquea' ? <ShieldAlert size={12} style={{ verticalAlign: -2 }} /> : <AlertTriangle size={12} style={{ verticalAlign: -2 }} />} {p.texto}</div>)}</div>}
          <div className="grid2" style={{ marginBottom: 8 }}>
            <label>Sucursal {nota.sucursal_texto ? <span style={{ fontWeight: 400 }}>(dice «{nota.sucursal_texto}»)</span> : null}
              <select value={nota.sede_id ?? ''} onChange={e => set({ sede_id: e.target.value || null, renglones: nota.renglones.map(g => (g.tipo === 'otro' ? g : { ...g, producto_id: null, servicio_id: null, nombre: '', confianza: null })) })}>
                <option value="">— Elegir —</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
            <label>Fecha<input type="date" value={nota.fecha} onChange={e => set({ fecha: e.target.value })} /></label>
            <label>Folio<input value={nota.folio} onChange={e => set({ folio: e.target.value })} /></label>
            <label>Cliente<input value={nota.cliente} onChange={e => set({ cliente: e.target.value })} /></label>
          </div>
          {nota.renglones.map((g, i) => (
            <div key={i} style={{ borderTop: '1px solid var(--border)', padding: '8px 0' }} data-testid="renglon-importado">
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 70px 100px', gap: 6, alignItems: 'end' }}>
                <label>Renglón {i + 1}: lo que dice
                  <div style={{ display: 'flex', gap: 4 }}>
                    <input value={g.tipo === 'otro' ? g.texto : (busca[i] ?? g.texto)} onChange={e => (g.tipo === 'otro' ? setR(i, { ...g, texto: e.target.value }) : setBusca(b => ({ ...b, [i]: e.target.value })))} onKeyDown={e => e.key === 'Enter' && g.tipo !== 'otro' && buscar(i)} placeholder={g.legible ? '' : 'No se lee: escribe lo que dice'} aria-label={`Texto del renglón ${i + 1}`} />
                    {g.tipo !== 'otro' && <button type="button" className="btn o sm" onClick={() => buscar(i)} title="Buscar en el catálogo"><Search size={13} /></button>}
                  </div></label>
                <label>Cant.<input type="number" min="0" step="1" value={g.cantidad} onChange={e => setR(i, { ...g, cantidad: e.target.value })} /></label>
                <label>Precio<input type="number" min="0" step="0.01" value={g.precio_unitario} onChange={e => setR(i, { ...g, precio_unitario: e.target.value })} /></label>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 5, flexWrap: 'wrap', fontSize: 12.5 }}>
                {g.tipo === 'otro' ? <span>Otro concepto: <b>{g.texto}</b> (no mueve inventario)</span>
                  : g.producto_id || g.servicio_id ? <span style={{ color: 'var(--green, #047857)' }}><CheckCircle2 size={12} style={{ verticalAlign: -2 }} /> {g.nombre}{g.precio_lista != null ? ` · lista ${moneda(g.precio_lista)}` : ''}</span>
                  : <span style={{ color: 'var(--red)' }}>Sin ligar al catálogo</span>}
                {g.tipo !== 'otro' && g.opciones?.length > 1 && (
                  <select value={g.producto_id || g.servicio_id || ''} style={{ maxWidth: 330 }} aria-label={`Elegir producto del renglón ${i + 1}`}
                    onChange={e => { const o = g.opciones.find(x => x.id === e.target.value); setR(i, ligarRenglon(g, { item: o ?? null, confianza: o ? 'manual' : g.confianza, opciones: g.opciones })) }}>
                    <option value="">— Elegir entre {g.opciones.length} —</option>
                    {g.opciones.map(o => <option key={o.id} value={o.id}>{o.nombre}{o.talla ? ` · ${o.talla}` : ''} · {o.precio != null ? moneda(o.precio) : 'sin precio'}</option>)}
                  </select>)}
                <button type="button" className="btn ghost sm" onClick={() => setR(i, g.tipo === 'otro' ? { ...g, tipo: 'producto', confianza: null } : comoOtro({ ...g, texto: (busca[i] ?? g.texto) || 'Concepto', legible: true }))}>
                  <Type size={12} /> {g.tipo === 'otro' ? 'Buscar en catálogo' : 'Es otro concepto'}</button>
              </div>
            </div>))}
          <div className="grid3" style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <label>Efectivo<input type="number" min="0" step="0.01" value={nota.pago_efectivo} onChange={e => set({ pago_efectivo: e.target.value })} /></label>
            <label>Tarjeta<input type="number" min="0" step="0.01" value={nota.pago_tarjeta} onChange={e => set({ pago_tarjeta: e.target.value })} /></label>
            <label>Transferencia<input type="number" min="0" step="0.01" value={nota.pago_transferencia} onChange={e => set({ pago_transferencia: e.target.value })} /></label>
          </div>
          <div style={{ marginTop: 8, fontSize: 13 }}>Suma de renglones <b style={{ fontSize: 16 }}>{moneda(total)}</b>
            {nota.total_escrito != null && <> · total escrito {moneda(nota.total_escrito)}</>}
            {' · '}{pagos === 0 ? 'sin forma de pago: todo en efectivo' : Math.abs(pagos - total) < 0.005 ? <span style={{ color: 'var(--green, #047857)' }}>pagos cuadran</span> : <span style={{ color: 'var(--red)' }}>pagos suman {moneda(pagos)}</span>}</div>
        </div>
      </div>
    </Modal>
  )
}
