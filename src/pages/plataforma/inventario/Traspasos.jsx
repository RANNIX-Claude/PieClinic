// Pantalla 22 · Traspasos entre sucursales (P-080, CD-21; 364; 380).
// Solicitud → AUTORIZA la supervisora o un propietario → la sucursal que surte EMPACA (imprime la nota) → ENVÍA (queda quién lo lleva) → la que pidió RECIBE.
// Traspaso directo: borrador → enviado → recibido. Las transiciones solo ocurren por RPC; cada paso queda en la bitácora (traspaso_eventos).
// Podólogo y operario ven aquí SOLO las solicitudes que ellos hicieron, con su bitácora.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Plus, Truck, FileEdit, AlertTriangle, Boxes, Inbox, ScanLine, CameraOff, Receipt, ShieldCheck, Search } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { insertar, actualizar, borrar, rpc } from '../../../lib/api'
import { moneda, fecha, fechaHora } from '../../../lib/formato'
import { sugerirTraspaso } from '../../../lib/plataforma/compras'
import PageHeader from '../../../components/ui/PageHeader'
import DataTable from '../../../components/ui/DataTable'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import StatusBadge from '../../../components/ui/StatusBadge'
import ImprimirHoja from '../../../components/ui/ImprimirHoja'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import { colCosto, columnasVisibles } from '../../../lib/plataforma/visibilidadCostos'
import { useLectura, useProductos, useAccion, msgError, num, qty } from './comun'
import BuscadorArticulos from './BuscadorArticulos'
import AltaProductoTraspaso from './AltaProductoTraspaso'
import { agregarPartida, enPartidas, restante, topePartida } from '../../../lib/plataforma/buscarArticulos'
import EscanerCamara from '../../../components/ui/EscanerCamara'
import ValeTraspaso, { folioDeCodigo } from './ValeTraspaso'
import RespaldosTraspaso from './RespaldosTraspaso'
import PorSurtir from './PorSurtir'
import RecepcionTraspaso from './RecepcionTraspaso'
import EvidenciaRecepcion from './EvidenciaRecepcion'
import QRCode from 'qrcode'
import { leer, leerUno } from '../../../lib/api'
import { imprimirHtml } from '../../comercial/componentes/ticket'
import { anchoDeSede } from '../../../lib/comercial/anchoTicket'
import { personasTraspaso, ticketTraspasoHtml } from '../../../lib/plataforma/ticketTraspaso'
import { CODIGO_QR_TRASPASO } from './ValeTraspaso'
import { VISTAS, filtrarVista, metricasTraspasos } from '../../../lib/plataforma/traspasosRegistro'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

/** Nombres de quién pidió, quién envía y quién recibe (de la tabla traspasos + perfiles, que todos los de la clínica pueden leer). */
function usePersonasTraspaso(id, version) {
  const [personas, setPersonas] = useState({})
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data: t } = await leerUno('traspasos', { id })
      if (!t) return
      const ids = [...new Set([t.solicitado_por, t.solicito_id, t.enviado_por, t.responsable_envio_id, t.recibio_por, t.autorizado_por, t.empacado_por].filter(Boolean))]
      const { data } = ids.length ? await leer('perfiles', { sedeCol: false, filtros: { id: ids }, columnas: 'id,nombre,apellidos' }) : { data: [] }
      if (vivo) setPersonas({ ...personasTraspaso(t, Object.fromEntries(data.map(p => [p.id, p]))), evidencia: t })
    })()
    return () => { vivo = false }
  }, [id, version])
  return personas
}

/** Ticket del traspaso: 80 o 58 mm según la sucursal activa (impresora de tickets de Caja). */
function BotonTicketTraspaso({ tr, lineas, mapa, personas }) {
  const { organizacion, sedeActiva } = useApp()
  const ancho = anchoDeSede(sedeActiva)
  const imprimir = async () => {
    const qr = await QRCode.toDataURL(CODIGO_QR_TRASPASO(tr.folio ?? ''), { margin: 1, width: 220 }).catch(() => '')
    const html = ticketTraspasoHtml({ org: organizacion, tr, lineas, mapa, personas, qr, logo: `${window.location.origin}${import.meta.env.BASE_URL}logo.png`, fechaHora, ancho })
    if (!imprimirHtml(html)) toast.error('El navegador bloqueó la ventana del ticket: permite las ventanas emergentes de este sitio.')
  }
  return <button className="btn o" onClick={imprimir}><Receipt size={14} style={{ verticalAlign: -3 }} /> Ticket ({ancho} mm)</button>
}

const ESTADOS = { solicitado: 'Por autorizar', autorizado: 'Autorizado (por surtir)', borrador: 'Empacado / por enviar', enviado: 'Enviado (en tránsito)', recibido_completo: 'Recibido completo', recibido_con_diferencias: 'Recibido con diferencias', cancelado: 'Cancelado' }

export default function Traspasos() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const vista = VISTAS[params.get('vista')] ? params.get('vista') : null   // sección TRASPASOS: solicitudes | surtir | transito | cerrados
  const { sedes, rol } = useApp()
  const puedeOperar = usePermiso('inventario.operar') && rol !== 'operario'   // solo la encargada de la sucursal (y Administración) opera traspasos
  const autoriza = rol === 'administrador' || rol === 'supervisor'           // la supervisora y los propietarios autorizan las solicitudes
  const soloMias = !puedeOperar && !autoriza                                   // podólogo y operario: solo ven SUS solicitudes
  const verCostos = usePermiso('inventario.ver_costos')
  const [editor, setEditor] = useState(null)   // { id|null }
  const [detalle, setDetalleSt] = useState(() => params.get('abrir'))   // ?abrir=<id>: llega desde «En conflicto» o «Productos traspasados»
  const abrirParam = params.get('abrir')
  useEffect(() => { if (abrirParam) setDetalleSt(abrirParam) }, [abrirParam])
  const setDetalle = id => { setDetalleSt(id); if (!id && params.get('abrir')) { const p = new URLSearchParams(params); p.delete('abrir'); setParams(p, { replace: true }) } }
  const [mes, setMes] = useState('')
  const [camara, setCamara] = useState(false)
  const [errCam, setErrCam] = useState('')
  const t = useLectura('traspasos', 'prp_traspasos', { sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 1000 })
  // los artículos de cada traspaso, para verlos en la lista sin abrirlo
  const { mapa: mapaProd } = useProductos()
  const lineasTodas = useLectura('traspasos-lineas-lista', 'prp_traspaso_lineas', { sedeCol: false, limite: 5000 })
  // quién preparó cada paquete: quien lo empacó o, si no, quien lo creó/solicitó
  const quienPrepara = f => f.empacado_por || f.solicito_id || f.solicitado_por || null
  const idsPrep = useMemo(() => [...new Set(t.filas.map(quienPrepara).filter(Boolean))].sort().join(','), [t.filas])
  const [nombresPrep, setNombresPrep] = useState({})
  useEffect(() => {
    if (!idsPrep) return undefined
    let vivo = true
    leer('perfiles', { sedeCol: false, filtros: { id: idsPrep.split(',') }, columnas: 'id,nombre,apellidos', limite: 1000 }).then(({ data }) => {
      if (vivo) setNombresPrep(Object.fromEntries((data ?? []).map(x => [x.id, [x.nombre, x.apellidos].filter(Boolean).join(' ')])))
    })
    return () => { vivo = false }
  }, [idsPrep])
  const articulosDe = useMemo(() => {
    const m = {}
    for (const l of lineasTodas.filas) (m[l.traspaso_id] ??= []).push({ n: mapaProd[l.producto_id]?.nombre ?? '—', sku: mapaProd[l.producto_id]?.sku ?? '', q: num(l.cantidad_enviada) })
    return m
  }, [lineasTodas.filas, mapaProd])
  const filas = useMemo(() => filtrarVista(t.filas, vista).filter(f => !mes || (f.created_at ?? '').startsWith(mes)).map(f => ({ ...f, estadoTxt: ESTADOS[f.estado] ?? f.estado, preparoTxt: nombresPrep[quienPrepara(f)] ?? '', articulosTxt: (articulosDe[f.id] ?? []).map(a => `${a.q} ${a.n} ${a.sku}`).join(' · ') })), [t.filas, mes, vista, articulosDe, nombresPrep])
  const cols = columnasVisibles([
    { key: 'folio', label: 'Folio', render: f => <b>{f.folio}</b> },
    { key: 'created_at', label: 'Fecha de registro', render: f => (f.created_at ? fechaHora(f.created_at) : '—'), valor: f => f.created_at },
    { key: 'preparoTxt', label: 'Lo preparó', render: f => f.preparoTxt || '—' },
    { key: 'entrega', label: 'Fecha de entrega', render: f => (f.recibido_en ? fechaHora(f.recibido_en) : f.fecha_estimada ? <span style={{ color: 'var(--muted)' }} title="Fecha estimada de llegada; aún no se recibe">{fecha(f.fecha_estimada)} (est.)</span> : '—'), valor: f => f.recibido_en ?? f.fecha_estimada ?? '' },
    { key: 'fecha_requerida', label: 'Requerido para', render: f => (f.fecha_requerida ? fecha(f.fecha_requerida) : '—'), valor: f => f.fecha_requerida ?? '' },
    { key: 'sede_origen', label: 'Origen', filtro: true }, { key: 'sede_destino', label: 'Destino', filtro: true },
    { key: 'articulosTxt', label: 'Artículos', render: f => {
      const a = articulosDe[f.id] ?? []
      if (!a.length) return lineasTodas.cargando ? '…' : '—'
      return <div style={{ minWidth: 240, maxWidth: 420, fontSize: 12.5, lineHeight: 1.35 }} title={a.map(x => `${qty(x.q)} × ${x.n}`).join('\n')}>
        {a.slice(0, 4).map((x, i) => <div key={i}><b>{qty(x.q)}</b> × {x.n}</div>)}
        {a.length > 4 && <div style={{ color: 'var(--muted)' }}>+ {a.length - 4} artículo(s) más</div>}
      </div> } },
    { key: 'partidas', label: 'Partidas', align: 'right' }, { key: 'unidades', label: 'Unidades', align: 'right', render: f => qty(f.unidades) },
    colCosto({ key: 'valor_total', label: 'Valor (costo prom.)', align: 'right', render: f => moneda(f.valor_total) }),
    { key: 'estadoTxt', label: 'Estado', filtro: true, render: f => <><StatusBadge estado={f.estado} label={ESTADOS[f.estado]} variante={f.estado === 'enviado' ? 'b' : undefined} />{num(f.partidas_con_diferencia) > 0 && <span className="bd r" style={{ marginLeft: 4 }}>{f.partidas_con_diferencia} dif.</span>}</> },
  ], verCostos)
  return (
    <div className="pagina">
      <PageHeader titulo={vista ? VISTAS[vista].titulo : 'Traspasos entre sucursales'} subtitulo={vista ? VISTAS[vista].sub : 'Solicitud → autorización → surtir e imprimir vale → envío → recepción firmada; al enviar sale del origen y al recibir entra al destino. Lo que no llega queda «en conflicto» hasta aclararse'}
        acciones={<><button className="btn o" onClick={() => { setErrCam(''); setCamara(c => !c) }}>{camara ? <><CameraOff size={14} /> Cerrar cámara</> : <><ScanLine size={14} /> Escanear vale</>}</button>{puedeOperar && <button className="btn" onClick={() => setEditor({ id: null })}><Plus size={14} /> Nuevo traspaso</button>}<button className={`btn ${puedeOperar ? 'o' : ''}`} onClick={() => nav('/inventario/consulta?vista=sucursales')}><Search size={14} /> Solicitar un producto</button></>} />
      {camara && <div className="card" style={{ marginBottom: 12 }}><div style={{ fontSize: 13 }}>Apunta al QR del vale que viene en el paquete: se abre el traspaso para recibirlo.</div><EscanerCamara onError={m => { setErrCam(m); setCamara(false) }} onCodigo={txt => { const folio = folioDeCodigo(txt); const hit = t.filas.find(f => (f.folio ?? '').toUpperCase() === folio); if (hit) { setCamara(false); setDetalle(hit.id) } else toast.error(`No encontré el traspaso ${folio} entre los de tus sucursales`) }} />{errCam && <div style={{ color: 'var(--red)', fontSize: 13 }}>{errCam}</div>}</div>}
      {autoriza && (!vista || vista === 'solicitudes') && <PorAutorizar filas={t.filas} onAbrir={setDetalle} />}
      {autoriza && !vista && <MonitoreoTraspasos filas={t.filas} onAbrir={setDetalle} />}
      {!soloMias && (!vista || vista === 'surtir') && <PorSurtir traspasos={t.filas} onAbrir={setDetalle} />}
      {soloMias && <div className="card" style={{ marginBottom: 12, fontSize: 13 }}>Aquí ves <b>las solicitudes de traspaso que tú hiciste</b> y cada uno de sus movimientos (quién autorizó, quién empacó, quién lo lleva y cuándo llegó). Para pedir un producto: «Solicitar un producto», búscalo y escribe cuántas piezas necesitas.</div>}
      <DataTable columnas={cols} filas={filas} cargando={t.cargando} error={msgError(t.error)} exportarNombre="traspasos" placeholderBusqueda="Buscar folio…"
        resumen={visibles => <MetricasTraspasos filas={visibles} vista={vista} cargando={t.cargando} verCostos={verCostos} onConflictos={() => nav('/traspasos/conflictos')} />}
        onFila={f => setDetalle(f.id)} acciones={<input type="month" value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes" />}
        vacio={{ title: 'Sin traspasos', description: 'Crea un traspaso para mover producto de una sucursal a otra.' }} />
      {editor && <Editor id={editor.id} sedes={sedes} onClose={() => setEditor(null)} onVer={id => { setEditor(null); setDetalle(id) }} />}
      {detalle && <Detalle id={detalle} sedes={sedes} onClose={() => setDetalle(null)} onEliminado={() => t.refrescar?.()} onEditar={() => { const i = detalle; setDetalle(null); setEditor({ id: i }) }} />}
    </div>
  )
}

const METRICAS = {
  solicitado: { label: 'Por autorizar', ayuda: 'Las autoriza la supervisora o un propietario', icon: ShieldCheck, color: 'var(--accent2)' },
  autorizado: { label: 'Por surtir', ayuda: 'Autorizadas: la sucursal que tiene el producto lo empaca', icon: Inbox, color: 'var(--accent)' },
  borrador: { label: 'Por enviar', ayuda: 'Ya empacados, falta enviarlos', icon: FileEdit, color: 'var(--accent)' },
  enviado: { label: 'En tránsito', ayuda: 'Salieron del origen y aún no se reciben', icon: Truck, color: 'var(--gold)' },
  recibido_con_diferencias: { label: 'Con diferencias', ayuda: 'Se aclaran en Traspasos › En conflicto (clic para ir)', icon: AlertTriangle, color: 'var(--red)' },
  total: { label: 'Total', ayuda: 'Todos los traspasos que cumplen los filtros', icon: Boxes, color: 'var(--green)' },
}

/** Franja compacta de cifras, debajo de los filtros: cuenta solo los traspasos que cumplen lo filtrado. */
function MetricasTraspasos({ filas, vista, cargando, verCostos, onConflictos }) {
  return (
    <div className="franja-metricas">
      {metricasTraspasos(filas, vista).map(m => {
        const { label, ayuda, icon: Icon, color } = METRICAS[m.clave]
        const extra = m.clave === 'enviado' && !cargando && m.cantidad > 0 ? (verCostos ? moneda(m.valor) : `${qty(m.unidades)} unidades`) : null
        const irA = m.clave === 'recibido_con_diferencias' ? onConflictos : undefined
        const Caja = irA ? 'button' : 'div'
        return (
          <Caja key={m.clave} className="fm" title={ayuda} onClick={irA} {...(irA ? { type: 'button' } : {})}>
            <Icon size={16} color={color} style={{ flexShrink: 0 }} />
            <b>{cargando ? '…' : m.cantidad}</b>
            <span>{label}{extra && <small>{extra}</small>}</span>
          </Caja>
        )
      })}
    </div>
  )
}

function Editor({ id, sedes, onClose, onVer }) {
  const verCostos = usePermiso('inventario.ver_costos')
  const { sedeActivaId } = useApp()
  const { mapa, productos } = useProductos()
  const puedeAlta = usePermiso('inventario.autorizar')   // «¿No está? Darlo de alta» mueve inventario: solo Administración (522)
  const [alta, setAlta] = useState(null)   // { inicial } = ventana de alta abierta
  const [version, setVersion] = useState(0)
  const { correr, ocupado } = useAccion()
  const inv = useLectura('tr-inv', 'prp_inventario', { sedeId: null })
  const lotes = useLectura('tr-lotes', 'prp_lotes', { sedeId: null })
  const existente = useLectura('tr-uno', 'prp_traspasos', { sedeCol: false, filtros: { id: id ?? '00000000-0000-0000-0000-000000000000' } }, !!id)
  const lineasEx = useLectura('tr-lineas-ed', 'prp_traspaso_lineas', { sedeCol: false, filtros: { traspaso_id: id ?? '00000000-0000-0000-0000-000000000000' } }, !!id)
  const [f, setF] = useState(null)
  const [cantNueva, setCantNueva] = useState('1')   // piezas que se agregan al elegir un artículo en el buscador
  const buscador = useRef(null)
  const [ultimo, setUltimo] = useState(null)   // último artículo agregado al paquete: se resalta y se lleva a la vista
  useEffect(() => {
    if (!ultimo) return undefined
    document.getElementById(`trp-l-${ultimo.id}`)?.scrollIntoView({ block: 'nearest' })
    const t = setTimeout(() => setUltimo(null), 1300)
    return () => clearTimeout(t)
  }, [ultimo])

  // Estado inicial (nuevo o cargado desde el borrador)
  if (!f && (!id || (existente.filas[0] && !lineasEx.cargando))) {
    const e = existente.filas[0]
    setF(id ? {
      origen: e.sede_origen_id, destino: e.sede_destino_id, fecha_estimada: e.fecha_estimada ?? '', transporte: e.transporte ?? '', comentarios: e.comentarios ?? '',
      lineas: lineasEx.filas.map(l => ({ producto_id: l.producto_id, lote_id: l.lote_id ?? '', cantidad: l.cantidad_enviada, lineaId: l.id })),
    } : { origen: sedeActivaId ?? sedes[0]?.id ?? '', destino: '', fecha_estimada: '', transporte: '', comentarios: '', lineas: [] })
  }
  if (!f) return <Modal open onClose={onClose} title="Traspaso"><LoadingSpinner /></Modal>

  // existencia en el origen: la que trajo el buscador (del servidor, exacta) o, en borradores cargados, la de la lectura de inventario
  const exOrigen = pid => { const l = f.lineas.find(x => x.producto_id === pid && x.existencia != null); return l ? num(l.existencia) : num(inv.filas.find(i => i.sede_id === f.origen && i.producto_id === pid)?.existencia) }
  const filaDest = pid => inv.filas.find(i => i.sede_id === f.destino && i.producto_id === pid)
  const lotesDe = pid => lotes.filas.filter(l => l.sede_id === f.origen && l.producto_id === pid && num(l.existencia) > 0 && l.estado === 'vigente')
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  // Elegir un artículo en el buscador lo agrega a las partidas (si ya estaba, suma la cantidad) sin pasarse de la existencia del origen
  const agregarArticulo = (art, piezas = cantNueva) => {
    const cant = num(piezas) > 0 ? num(piezas) : 1
    const r = agregarPartida(f.lineas, { producto_id: art.producto_id, lote_id: '', cantidad: cant, sku: art.sku, nombre: art.nombre, existencia: art.existencia }, art.existencia)
    if (r.error) { toast.error(r.error); return }
    setF(x => ({ ...x, lineas: r.lineas }))
    setUltimo({ id: art.producto_id, t: Date.now() })
  }
  // Recién dado de alta: entra al paquete con las «piezas por clic», sin pasarse de lo que hay
  const altaLista = art => { setAlta(null); setVersion(v => v + 1); agregarArticulo(art, Math.min(num(cantNueva) > 0 ? num(cantNueva) : 1, num(art.existencia))) }
  const restantes = art => restante(art.existencia, f.lineas, art.producto_id)
  const enLista = Object.fromEntries(f.lineas.map(l => [l.producto_id, enPartidas(f.lineas, l.producto_id)]))
  // Cambiar el lote de una partida; si ya hay otra del mismo producto y lote, se juntan (no se duplica)
  const cambiarLote = (i, lote) => setF(x => {
    const ls = x.lineas.map((y, j) => (j === i ? { ...y, lote_id: lote } : y))
    const k = ls[i]; const otra = ls.findIndex((y, j) => j !== i && y.producto_id === k.producto_id && (y.lote_id || '') === (k.lote_id || ''))
    if (otra < 0) return { ...x, lineas: ls }
    return { ...x, lineas: ls.map((y, j) => (j === otra ? { ...y, cantidad: num(y.cantidad) + num(k.cantidad) } : y)).filter((_, j) => j !== i) }
  })
  const cambiarCantidad = (i, v) => {
    const tope = topePartida(f.lineas, i, exOrigen(f.lineas[i].producto_id))
    if (v !== '' && num(v) > tope) { toast.error(`Solo hay ${qty(tope)} disponible(s) en el origen para este artículo`); v = String(tope) }
    setF(x => ({ ...x, lineas: x.lineas.map((y, j) => (j === i ? { ...y, cantidad: v } : y)) }))
  }
  const sugerir = () => {
    const dest = inv.filas.filter(i => i.sede_id === f.destino)
    const orig = Object.fromEntries(inv.filas.filter(i => i.sede_id === f.origen).map(i => [i.producto_id, num(i.existencia)]))
    const sug = sugerirTraspaso(dest, orig)
    setF(x => ({ ...x, lineas: [...x.lineas.filter(l => !sug.some(s => s.producto_id === l.producto_id)), ...sug.map(s => ({ producto_id: s.producto_id, lote_id: '', cantidad: s.cantidad }))] }))
  }
  const errores = []
  if (!f.origen || !f.destino) errores.push('Elige sucursal de origen y de destino')
  if (f.origen && f.origen === f.destino) errores.push('El origen y el destino deben ser distintos')
  if (!f.lineas.length) errores.push('Agrega al menos un producto')
  ;[...new Set(f.lineas.map(l => l.producto_id))].forEach(pid => { if (enPartidas(f.lineas, pid) > exOrigen(pid)) errores.push(`${mapa[pid]?.nombre ?? f.lineas.find(l => l.producto_id === pid)?.nombre ?? 'Producto'}: pides más de lo que hay en el origen (${qty(exOrigen(pid))})`) })
  const costo = f.lineas.reduce((s, l) => s + num(l.cantidad) * num(mapa[l.producto_id]?.costo_promedio), 0)

  const guardar = async enviar => {
    const res = await correr(async () => {
      let tid = id
      const cab = { sede_origen_id: f.origen, sede_destino_id: f.destino, fecha_estimada: f.fecha_estimada || null, transporte: f.transporte || null, comentarios: f.comentarios || null }
      if (tid) {
        const r = await actualizar('traspasos', tid, cab); if (r.error) return r
        for (const l of lineasEx.filas) { const b = await borrar('traspaso_lineas', l.id); if (b.error) return b }
      } else {
        const r = await insertar('traspasos', cab); if (r.error) return r
        tid = r.data?.[0]?.id
      }
      const r2 = await insertar('traspaso_lineas', f.lineas.map(l => ({ traspaso_id: tid, producto_id: l.producto_id, lote_id: l.lote_id || null, cantidad_enviada: num(l.cantidad) })))
      if (r2.error) return r2
      if (enviar) { const r3 = await rpc('traspaso_enviar', { p_traspaso: tid }); if (r3.error) return r3 }
      return { data: tid }
    }, enviar ? 'Traspaso enviado: el stock salió del origen' : 'Borrador guardado')
    if (res) onVer(typeof res === 'string' ? res : id)
  }
  const origenNombre = sedes.find(s => s.id === f.origen)?.nombre
  const destinoNombre = sedes.find(s => s.id === f.destino)?.nombre
  const piezas = f.lineas.reduce((s, l) => s + num(l.cantidad), 0)
  const erroresVisibles = f.lineas.length ? errores : errores.filter(e => !e.startsWith('Agrega al menos'))
  return (
    <Modal open onClose={onClose} title={id ? 'Editar borrador de traspaso' : 'Nuevo traspaso'} size="xl" cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onClose}>Cerrar</button>
        <button className="btn o" disabled={ocupado || errores.length > 0} onClick={() => guardar(false)}>Guardar borrador</button>
        <button className="btn" disabled={ocupado || errores.length > 0} onClick={() => guardar(true)}>Enviar traspaso{f.lineas.length ? ` (${qty(piezas)} pzas)` : ''}</button></>}>
      <div className="trp-cab">
        <FormField label="Sucursal origen" as="select" required value={f.origen} onChange={e => setF({ ...f, origen: e.target.value, lineas: [] })} options={sedes.map(s => ({ value: s.id, label: s.nombre }))} disabled={!!id} />
        <FormField label="Sucursal destino" as="select" required value={f.destino} onChange={e => set('destino', e.target.value)} options={sedes.filter(s => s.id !== f.origen).map(s => ({ value: s.id, label: s.nombre }))} disabled={!!id} />
        <FormField label="Fecha estimada de llegada" type="date" value={f.fecha_estimada} onChange={e => set('fecha_estimada', e.target.value)} />
        <FormField label="Transporte" value={f.transporte} onChange={e => set('transporte', e.target.value)} placeholder="Mensajería interna, podólogo itinerante…" />
      </div>
      <div className="trp-cols">
        {/* IZQUIERDA: se elige lo que hay en el origen */}
        <section className="trp-izq" aria-label="Artículos disponibles en el origen">
          <div className="trp-tit">1 · Elige los artículos <small>{origenNombre ? `con existencia en ${origenNombre}` : 'del origen'} · clic o ↑↓ + Enter; cada clic suma piezas</small></div>
          <div className="trp-herr">
            <label title="Piezas que se suman al paquete en cada clic; después se ajustan a la derecha">Piezas por clic <input type="number" min="1" step="any" value={cantNueva} onChange={e => setCantNueva(e.target.value)} aria-label="Piezas al agregar" /></label>
            <button className="btn o sm" onClick={sugerir} disabled={!f.origen || !f.destino || f.origen === f.destino} title="Productos del destino por debajo del mínimo que el origen puede surtir">Sugerir según mínimos del destino</button>
            {puedeAlta && <button className="btn o sm" onClick={() => setAlta({ inicial: '' })} disabled={!f.origen} title="Producto que se omitió en el inventario: se da de alta con su existencia en el origen" data-testid="alta-traspaso">¿No está? Darlo de alta</button>}
          </div>
          <BuscadorArticulos ref={buscador} modo="panel" sedeId={f.origen || null} sedeNombre={origenNombre} disabled={!f.origen} enLista={enLista} restantes={restantes} version={version} onSeleccionar={art => agregarArticulo(art)} onNoEsta={puedeAlta ? t => setAlta({ inicial: t }) : undefined} />
          {alta && <AltaProductoTraspaso sedeId={f.origen} sedeNombre={origenNombre} productos={productos} inicial={alta.inicial} onListo={altaLista} onClose={() => setAlta(null)} />}
        </section>
        {/* DERECHA: el paquete que se va a enviar, como un ticket que se va llenando */}
        <section className="trp-der" aria-label="Paquete a enviar">
          <div className="trp-tit">2 · Paquete a enviar <small>{origenNombre && destinoNombre ? `${origenNombre} → ${destinoNombre}` : 'elige origen y destino'}</small></div>
          <div className="trp-ticket" data-testid="paquete">
            {f.lineas.length === 0 && <div className="trp-vacio">El paquete está vacío.<br />Elige artículos de la lista de la izquierda y se irán sumando aquí.</div>}
            {f.lineas.map((l, i) => { const d = filaDest(l.producto_id); const tope = topePartida(f.lineas, i, exOrigen(l.producto_id)); const lts = lotesDe(l.producto_id); return (
              <div key={`${l.producto_id}|${l.lote_id || ''}`} id={`trp-l-${l.producto_id}`} className={`trp-linea${ultimo?.id === l.producto_id ? ' nuevo' : ''}`}>
                <div className="trp-n">{i + 1}</div>
                <div className="trp-info">
                  <div className="trp-nombre">{mapa[l.producto_id]?.nombre ?? l.nombre}</div>
                  <div className="trp-sub">{mapa[l.producto_id]?.sku ?? l.sku} · Origen {qty(exOrigen(l.producto_id))}{d ? ` · Destino ${qty(d.existencia)} (mín. ${qty(d.minimo)})` : ''}</div>
                  {lts.length > 0
                    ? <select value={l.lote_id || ''} onChange={e => cambiarLote(i, e.target.value)} aria-label="Lote"><option value="">Sin lote</option>{lts.map(x => <option key={x.id} value={x.id}>{x.numero_lote ?? 'sin núm.'} · {qty(x.existencia)} · {x.caducidad ? fecha(x.caducidad) : 's/c'}</option>)}</select>
                    : l.lote_id ? <div className="trp-sub">Lote {lotes.filas.find(x => x.id === l.lote_id)?.numero_lote ?? '—'}</div> : null}
                </div>
                <div className="trp-cant">
                  <button type="button" className="btn o sm" aria-label="Una pieza menos" disabled={num(l.cantidad) <= 1} onClick={() => cambiarCantidad(i, String(num(l.cantidad) - 1))}>−</button>
                  <input type="number" min="0" max={tope} step="any" value={l.cantidad} aria-label="Cantidad a enviar" onChange={e => cambiarCantidad(i, e.target.value)} />
                  <button type="button" className="btn o sm" aria-label="Una pieza más" disabled={num(l.cantidad) >= tope} onClick={() => cambiarCantidad(i, String(num(l.cantidad) + 1))}>+</button>
                </div>
                <button type="button" className="btn o sm" aria-label="Quitar del paquete" onClick={() => setF(x => ({ ...x, lineas: x.lineas.filter((_, j) => j !== i) }))}>✕</button>
              </div>) })}
          </div>
          <div className="trp-tot"><span><b>{f.lineas.length}</b> {f.lineas.length === 1 ? 'partida' : 'partidas'}</span><span><b>{qty(piezas)}</b> {piezas === 1 ? 'pieza' : 'piezas'}</span>{verCostos && <span>Costo (prom.) <b>{moneda(costo)}</b></span>}</div>
          <input className="trp-coment" value={f.comentarios} onChange={e => set('comentarios', e.target.value)} placeholder="Comentarios (opcional)" aria-label="Comentarios" />
          {erroresVisibles.length > 0 && <ul className="trp-err">{erroresVisibles.map((e, i) => <li key={i}>{e}</li>)}</ul>}
        </section>
      </div>
    </Modal>
  )
}

function Detalle({ id, sedes, onClose, onEditar, onEliminado }) {
  const verCostos = usePermiso('inventario.ver_costos')
  const { mapa } = useProductos()
  const { correr, ocupado } = useAccion()
  const { confirmar, dialogo } = useConfirmacion()
  const { rol, sedeActivaId } = useApp()
  const puedeOperar = usePermiso('inventario.operar') && rol !== 'operario'   // encargada de la sucursal y Administración
  const esAdmin = usePermiso('inventario.autorizar')
  const autoriza = rol === 'administrador' || rol === 'supervisor'
  const puedeResolver = puedeOperar
  const [enviando, setEnviando] = useState(false)
  const [version, setVersion] = useState(0)
  const t = useLectura('tr-det', 'prp_traspasos', { sedeCol: false, filtros: { id } })
  const l = useLectura('tr-det-lineas', 'prp_traspaso_lineas', { sedeCol: false, filtros: { traspaso_id: id } })
  const [recibiendo, setRecibiendo] = useState(false)
  const [resolviendo, setResolviendo] = useState(null)   // partida con diferencia por formalizar
  const tr = t.filas[0]
  const personas = usePersonasTraspaso(id, `${tr?.estado}|${tr?.enviado_en}|${tr?.recibido_en}|${tr?.autorizado_en}`)
  if (!tr) return <Modal open onClose={onClose} title="Traspaso">{t.cargando ? <LoadingSpinner /> : <div style={{ color: 'var(--muted)' }}>{msgError(t.error) ?? 'No se encontró el traspaso.'}</div>}</Modal>

  const refrescar = () => { t.refrescar?.(); l.refrescar?.(); setVersion(v => v + 1) }
  const autorizar = async () => { if (await confirmar({ titulo: 'Autorizar solicitud', mensaje: `${tr.sede_destino} pide ${qty(tr.unidades)} pieza(s) a ${tr.sede_origen}${tr.fecha_requerida ? ` para el ${fecha(tr.fecha_requerida)}` : ''}. Al autorizar, ${tr.sede_origen} la verá para empacarla y enviarla.`, textoConfirmar: 'Autorizar' })) { if (await correr(() => rpc('traspaso_autorizar', { p_traspaso: id }), 'Solicitud autorizada')) refrescar() } }
  const atender = async () => { if (await confirmar({ titulo: 'Empacar la solicitud', mensaje: `${tr.sede_destino} pidió ${qty(tr.unidades)} unidades para el ${tr.fecha_requerida ? fecha(tr.fecha_requerida) : 'día que indique'}. Empácalo e imprime la nota de traspaso (dos copias) para la firma. Si no alcanzas a surtir todo, ajusta las cantidades con «Editar» antes de enviar.`, textoConfirmar: 'Empacar' })) { if (await correr(() => rpc('traspaso_atender', { p_traspaso: id }), 'Empacado: imprime la nota de traspaso y envíalo')) refrescar() } }
  const rechazo = ['solicitado', 'autorizado'].includes(tr.estado)
  const cancelar = async () => { const m = await confirmar({ titulo: rechazo ? (tr.es_mia && !autoriza && !puedeOperar ? 'Retirar mi solicitud' : 'Rechazar solicitud') : 'Cancelar traspaso', mensaje: tr.estado === 'enviado' ? 'El stock regresará al origen (solo Administración).' : rechazo ? 'La solicitud quedará rechazada y quien la pidió verá el motivo.' : 'El traspaso empacado quedará cancelado.', pedirMotivo: true, peligro: true, textoConfirmar: rechazo ? 'Rechazar' : 'Cancelar traspaso' })
    if (m && await correr(() => rpc('traspaso_cancelar', { p_traspaso: id, p_motivo: m }), rechazo ? 'Solicitud rechazada' : 'Traspaso cancelado')) refrescar() }
  const recibido = ['recibido_completo', 'recibido_con_diferencias'].includes(tr.estado)
  // Eliminar: Administración en cualquier estado menos en tránsito (ese se cancela primero). Un traspaso ya recibido también se elimina (487), pero el inventario NO se revierte.
  const puedeEliminar = rol === 'administrador' && tr.estado !== 'enviado'
  const eliminar = async () => {
    const m = await confirmar({ titulo: `Eliminar traspaso ${tr.folio}`, peligro: true, pedirMotivo: true, textoConfirmar: 'Eliminar',
      mensaje: recibido ? 'Este traspaso YA movió inventario al destino. Se borra el registro, sus partidas y su historial, pero las existencias NO se revierten: lo que ya llegó al destino se queda allí (los movimientos de kardex conservan el folio). Si necesitas corregir existencias, usa un ajuste o el conteo inicial. Queda en bitácora. No se puede deshacer.'
        : tr.estado === 'cancelado' ? 'Se borra el registro, sus partidas y su historial. No se puede deshacer.'
        : 'Se borra el registro, sus partidas y su historial. No ha movido inventario. No se puede deshacer.' })
    if (m && await correr(() => rpc('traspaso_eliminar', { p_traspaso: id, p_motivo: m }), 'Traspaso eliminado')) { onEliminado?.(); onClose() } }
  const esDestino = !!sedeActivaId && sedeActivaId === tr.sede_destino_id   // solo quien trabaja en la sucursal destino recibe y firma; quien envió no se recibe a sí mismo
  const puedeCancelar = (tr.estado === 'borrador' && puedeOperar) || (rechazo && (puedeOperar || autoriza)) || (tr.estado === 'solicitado' && tr.es_mia) || (tr.estado === 'enviado' && esAdmin)
  return (
    <Modal open onClose={onClose} title={`Traspaso ${tr.folio}`} size="wide"
      footer={<>
        {!rechazo && tr.estado !== 'cancelado' && <ImprimirHoja titulo={`Nota de traspaso ${tr.folio}`} entidad="traspasos" entidadId={id} etiqueta="Imprimir nota de traspaso (2 copias)" className="btn o">
          <ValeTraspaso tr={tr} lineas={l.filas} mapa={mapa} personas={personas} />
          {verCostos && <p style={{ fontSize: 11 }}>Costo (a costo promedio): {moneda(tr.valor_total)}</p>}
        </ImprimirHoja>}
        {!rechazo && tr.estado !== 'cancelado' && <BotonTicketTraspaso tr={tr} lineas={l.filas} mapa={mapa} personas={personas} />}
        {tr.estado === 'solicitado' && autoriza && <button className="btn" disabled={ocupado} onClick={autorizar}><ShieldCheck size={14} style={{ verticalAlign: -3 }} /> Autorizar</button>}
        {tr.estado === 'autorizado' && puedeOperar && <button className="btn" disabled={ocupado} onClick={atender}>Empacar</button>}
        {tr.estado === 'borrador' && puedeOperar && <><button className="btn o" onClick={onEditar}>Editar</button><button className="btn" disabled={ocupado} onClick={() => setEnviando(true)}>Enviar</button></>}
        {tr.estado === 'enviado' && puedeOperar && esDestino && <button className="btn" disabled={ocupado} onClick={() => setRecibiendo(true)}>Recibir en destino</button>}
        {tr.estado === 'enviado' && puedeOperar && !esDestino && <span style={{ fontSize: 12, color: 'var(--muted)', alignSelf: 'center', maxWidth: 360 }}>En tránsito: lo recibe y firma {tr.sede_destino}, desde su sucursal. Aquí solo se consulta.</span>}
        {puedeEliminar && <button className="btn red o" disabled={ocupado} onClick={eliminar}>Eliminar</button>}
        {puedeCancelar && <button className="btn red" disabled={ocupado} onClick={cancelar}>{rechazo ? (tr.es_mia && !autoriza && !puedeOperar ? 'Retirar solicitud' : 'Rechazar') : 'Cancelar'}</button>}
      </>}>
      {dialogo}
      <div className="grid2" style={{ marginBottom: 8 }}>
        <div><small>Origen → Destino</small><div><b>{tr.sede_origen} → {tr.sede_destino}</b></div></div>
        <div><small>Estado</small><div><StatusBadge estado={tr.estado} label={ESTADOS[tr.estado]} /></div></div>
        <div><small>Enviado</small><div>{tr.enviado_en ? fechaHora(tr.enviado_en) : '—'}</div></div>
        <div><small>Recibido</small><div>{tr.recibido_en ? fechaHora(tr.recibido_en) : '—'}</div></div>
        <div><small>Envía</small><div>{personas.envia || '—'}</div></div>
        <div><small>Recibe</small><div>{personas.recibe || (tr.estado === 'enviado' ? 'Pendiente' : '—')}</div></div>
      </div>
      {tr.estado === 'solicitado' && <div className="bd" style={{ marginBottom: 8, display: 'block' }}>Esperando que la supervisora o un propietario autoricen la solicitud. Hasta entonces {tr.sede_origen} no la ve para surtir.</div>}
      {tr.estado === 'autorizado' && <div style={{ fontSize: 13, marginBottom: 8 }}>Autorizada{personas.autorizo ? ` por ${personas.autorizo}` : ''}{tr.autorizado_en ? ` el ${fechaHora(tr.autorizado_en)}` : ''}{tr.nota_autorizacion ? ` · ${tr.nota_autorizacion}` : ''}. Sigue: {tr.sede_origen} la empaca e imprime la nota de traspaso.</div>}
      {personas.lleva && ['enviado', 'recibido_completo', 'recibido_con_diferencias'].includes(tr.estado) && <div style={{ fontSize: 13, marginBottom: 8 }}>Lo lleva: <b>{personas.lleva}</b>{tr.transporte ? ` · ${tr.transporte}` : ''}</div>}
      {tr.fecha_requerida && <div style={{ fontSize: 13, marginBottom: 8 }}>Solicitado por {tr.sede_destino}{personas.pidio ? ` (${personas.pidio})` : ''}{tr.solicitado_en ? ` el ${fechaHora(tr.solicitado_en)}` : ''} · <b>requerido para el {fecha(tr.fecha_requerida)}</b>{tr.nota_solicitud ? ` · ${tr.nota_solicitud}` : ''}</div>}
      {tr.comentarios && <div style={{ fontSize: 13, marginBottom: 8 }}>{tr.comentarios}</div>}
      {tr.cancelado_motivo && <div className="bd r" style={{ marginBottom: 8 }}>Cancelado: {tr.cancelado_motivo}</div>}
      <DataTable sinPaginacion buscador={false} cargando={l.cargando} error={msgError(l.error)} filas={l.filas}
        columnas={columnasVisibles([
          { key: 'p', label: 'Producto', valor: x => mapa[x.producto_id]?.nombre ?? '—' }, { key: 'sku', label: 'SKU', valor: x => mapa[x.producto_id]?.sku ?? '' },
          { key: 'cantidad_enviada', label: 'Enviada', align: 'right', render: x => qty(x.cantidad_enviada) },
          { key: 'cantidad_recibida', label: 'Recibida', align: 'right', render: x => (x.cantidad_recibida == null ? '—' : qty(x.cantidad_recibida)) },
          { key: 'diferencia', label: 'Diferencia', align: 'right', render: x => (num(x.diferencia) ? <b style={{ color: 'var(--red)' }}>−{qty(x.diferencia)}</b> : '—') },
          { key: 'motivo_diferencia', label: 'Motivo' },
          { key: 'pendiente_diferencia', label: 'Por resolver', align: 'right', render: x => (num(x.pendiente_diferencia) > 0 ? <b style={{ color: 'var(--red)' }}>{qty(x.pendiente_diferencia)}</b> : num(x.diferencia) > 0 ? <span className="bd g">resuelta</span> : '—') },
          ...(tr.estado === 'recibido_con_diferencias' && puedeResolver ? [{ key: 'acc', label: '', render: x => (num(x.pendiente_diferencia) > 0 ? <button className="btn o sm" onClick={e => { e.stopPropagation(); setResolviendo(x) }}>Resolver</button> : null) }] : []),
          colCosto({ key: 'valor', label: 'Valor', align: 'right', render: x => moneda(x.valor) }),
        ], verCostos)} vacio={{ title: 'Sin partidas' }} />
      {personas.evidencia?.recibio_firma_path && <EvidenciaRecepcion t={personas.evidencia} lineas={l.filas} mapa={mapa} />}
      {['enviado', 'recibido_completo', 'recibido_con_diferencias'].includes(tr.estado) && <RespaldosTraspaso tr={tr} puedeSubir={puedeOperar} firmadoDigital={!!personas.evidencia?.recibio_firma_path} />}
      {tr.estado === 'recibido_con_diferencias' && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>{num(tr.diferencias_abiertas) > 0 ? <>Quedan <b>{num(tr.diferencias_abiertas)}</b> partida(s) con diferencia por formalizar: «Resolver» → llegó después (entra al destino), regresa al origen (vuelve a quien envió) o pérdida (solo Administración).</> : 'Todas las diferencias están resueltas.'}</div>}
      {resolviendo && <ResolverDiferencia tr={tr} linea={resolviendo} producto={mapa[resolviendo.producto_id]} esAdmin={esAdmin} correr={correr} ocupado={ocupado} onClose={() => { setResolviendo(null); t.refrescar?.(); l.refrescar?.() }} />}
      <BitacoraTraspaso id={id} version={`${tr.estado}|${version}`} />
      {recibiendo && <RecepcionTraspaso tr={tr} lineas={l.filas} mapa={mapa} lleva={personas.lleva} onClose={ok => { setRecibiendo(false); if (ok) refrescar() }} />}
      {enviando && <EnviarTraspaso tr={tr} correr={correr} ocupado={ocupado} onClose={ok => { setEnviando(false); if (ok) refrescar() }} />}
    </Modal>
  )
}

/** Formaliza la diferencia de una partida: llegó después / regresa al origen / pérdida (solo Administración). */
function ResolverDiferencia({ tr, linea, producto, esAdmin, correr, ocupado, onClose }) {
  const pend = num(linea.pendiente_diferencia)
  const [res, setRes] = useState('llego_despues')
  const [cant, setCant] = useState(pend)
  const [nota, setNota] = useState('')
  const invalido = !(num(cant) > 0 && num(cant) <= pend) || !nota.trim()
  const guardar = async () => {
    const ok = await correr(() => rpc('traspaso_resolver_diferencia', { p_linea: linea.id, p_resolucion: res, p_cantidad: num(cant), p_nota: nota.trim() }), 'Diferencia resuelta')
    if (ok) onClose()
  }
  const dest = res === 'llego_despues' ? `entra a ${tr.sede_destino}` : res === 'regresa_origen' ? `vuelve a ${tr.sede_origen}` : 'no mueve inventario (ya había salido del origen)'
  return (
    <Modal open onClose={onClose} title={`Resolver diferencia · ${producto?.nombre ?? ''}`}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado || invalido} onClick={guardar}>Registrar resolución</button></>}>
      <div style={{ fontSize: 13, marginBottom: 8 }}>Enviadas {qty(linea.cantidad_enviada)} · recibidas {qty(linea.cantidad_recibida)} · <b>por resolver {qty(pend)}</b></div>
      <FormField label="¿Qué pasó con lo que faltó?" as="select" value={res} onChange={e => setRes(e.target.value)}
        options={[{ value: 'llego_despues', label: 'Llegó después (entra a la sucursal que recibe)' }, { value: 'regresa_origen', label: 'Regresa a la sucursal que envió' }, ...(esAdmin ? [{ value: 'perdida', label: 'Se perdió o dañó (pérdida)' }] : [])]} />
      <FormField label="Cantidad" type="number" min="0" max={pend} step="any" value={cant} onChange={e => setCant(e.target.value)} />
      <FormField label="Nota (obligatoria)" as="textarea" value={nota} onChange={e => setNota(e.target.value)} placeholder="Qué pasó, quién lo trajo, dónde se encontró…" />
      <div style={{ fontSize: 12, color: 'var(--muted)' }}>Efecto: {dest}. Queda registrado con tu nombre y no se puede editar.</div>
    </Modal>
  )
}

const EVENTOS = {
  solicitado: 'Solicitó', creado: 'Armó el traspaso', autorizado: 'Autorizó', rechazado: 'Rechazó la solicitud', empacado: 'Empacó (nota de traspaso lista)',
  enviado: 'Envió', recibido_completo: 'Recibió completo', recibido_con_diferencias: 'Recibió con diferencias', cancelado: 'Canceló',
  diferencia_resuelta: 'Resolvió una diferencia', vale_envio: 'Subió el vale firmado (envío)', vale_recepcion: 'Subió el vale firmado (recepción)', borrador: 'Pasó a borrador',
}

/** Bitácora del traspaso: cada movimiento con quién, cuándo y la nota (traspaso_eventos, 380). */
function BitacoraTraspaso({ id, version }) {
  const [filas, setFilas] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data, error } = await leer('traspaso_eventos', { sedeCol: false, filtros: { traspaso_id: id }, orden: { columna: 'created_at', asc: true }, limite: 200 })
      if (error) { if (vivo) setFilas({ error }); return }
      const ids = [...new Set((data ?? []).map(e => e.por).filter(Boolean))]
      const { data: ps } = ids.length ? await leer('perfiles', { sedeCol: false, filtros: { id: ids }, columnas: 'id,nombre,apellidos,rol' }) : { data: [] }
      const m = Object.fromEntries((ps ?? []).map(p => [p.id, p]))
      if (vivo) setFilas((data ?? []).map(e => ({ ...e, quien: m[e.por] ? `${m[e.por].nombre ?? ''} ${m[e.por].apellidos ?? ''}`.trim() : '' })))
    })()
    return () => { vivo = false }
  }, [id, version])
  return (
    <div style={{ marginTop: 14 }}>
      <h4 style={{ marginBottom: 6 }}>Movimientos del traspaso</h4>
      {!filas ? <div style={{ color: 'var(--muted)', fontSize: 13 }}>Cargando…</div>
        : filas.error ? <div style={{ color: 'var(--red)', fontSize: 13 }}>{msgError(filas.error)}</div>
          : !filas.length ? <div style={{ color: 'var(--muted)', fontSize: 13 }}>Sin movimientos registrados.</div>
            : <ol style={{ listStyle: 'none', margin: 0, padding: 0 }} data-testid="bitacora-traspaso">
              {filas.map((e, i) => (
                <li key={e.id} style={{ display: 'flex', gap: 10, padding: '6px 0', borderTop: i ? '1px solid var(--border, #eee)' : 'none', fontSize: 13 }}>
                  <span style={{ width: 22, height: 22, borderRadius: 11, background: e.evento === 'rechazado' || e.evento === 'cancelado' ? 'var(--red)' : 'var(--accent)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, flex: '0 0 22px' }}>{i + 1}</span>
                  <div style={{ flex: 1 }}>
                    <div><b>{EVENTOS[e.evento] ?? e.evento}</b>{e.quien ? ` · ${e.quien}` : ''}</div>
                    {e.nota && <div style={{ color: 'var(--muted)' }}>{e.nota}</div>}
                  </div>
                  <div style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{fechaHora(e.created_at)}</div>
                </li>))}
            </ol>}
    </div>
  )
}

/** Enviar: queda quién lo lleva (un propietario o la supervisora) y cómo. */
function EnviarTraspaso({ tr, correr, ocupado, onClose }) {
  const [gente, setGente] = useState([])
  const [lleva, setLleva] = useState(tr.responsable_envio_id ?? '')
  const [transporte, setTransporte] = useState(tr.transporte ?? '')
  useEffect(() => { leer('perfiles', { sedeCol: false, filtros: { rol: ['administrador', 'supervisor'], activo: true }, columnas: 'id,nombre,apellidos,rol', orden: { columna: 'nombre' }, limite: 200 }).then(r => setGente(r.data ?? [])) }, [])
  const enviar = async () => {
    const ok = await correr(() => rpc('traspaso_enviar_con', { p_traspaso: tr.id, p_lleva: lleva || null, p_transporte: transporte || null }), 'Traspaso enviado: salió del inventario de ' + tr.sede_origen)
    if (ok) onClose(true)
  }
  return (
    <Modal open onClose={() => onClose(false)} title={`Enviar ${tr.folio}`}
      footer={<><button className="btn o" onClick={() => onClose(false)}>Cancelar</button><button className="btn" disabled={ocupado} onClick={enviar}><Truck size={14} style={{ verticalAlign: -3 }} /> Enviar</button></>}>
      <div style={{ fontSize: 13, marginBottom: 8 }}>Se descontarán <b>{qty(tr.unidades)}</b> unidades de {tr.sede_origen} y quedarán en tránsito hasta que {tr.sede_destino} acepte haberlas recibido. Las partidas ya no se podrán modificar.</div>
      <FormField label="¿Quién lo lleva?" as="select" value={lleva} onChange={e => setLleva(e.target.value)}
        options={[{ value: '', label: 'Sin indicar' }, ...gente.map(p => ({ value: p.id, label: `${p.nombre ?? ''} ${p.apellidos ?? ''}`.trim() + (p.rol === 'supervisor' ? ' (supervisora)' : ' (propietario)') }))]} />
      <FormField label="Transporte o nota de entrega (opcional)" value={transporte} onChange={e => setTransporte(e.target.value)} placeholder="En su auto, mensajería, junto con el pedido del jueves…" />
      <div style={{ fontSize: 12, color: 'var(--muted)' }}>Que la nota de traspaso firmada viaje con el paquete: quien recibe firma y la sube como respaldo.</div>
    </Modal>
  )
}

const COLS_POR_AUTORIZAR = [
  columna('folio', 'Folio', f => f.folio), columna('pide', 'Pide', f => f.sede_destino), columna('surte', 'Que surta', f => f.sede_origen),
  columna('piezas', 'Piezas', f => num(f.unidades), { align: 'right' }),
  columna('para', 'Para', f => f.fecha_requerida || null, { texto: v => fecha(v) }), columna('nota', 'Nota', f => f.nota_solicitud || null),
]

/** Solicitudes por autorizar (supervisora y propietarios). */
function PorAutorizar({ filas, onAbrir }) {
  const pend = useMemo(() => filas.filter(f => f.estado === 'solicitado'), [filas])
  const t = useTablaOrdenable(pend, COLS_POR_AUTORIZAR)
  if (!pend.length) return null
  return (
    <div className="card" style={{ marginBottom: 12, border: '1px solid var(--accent)' }} data-testid="por-autorizar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}><h4 style={{ margin: 0 }}><ShieldCheck size={15} style={{ verticalAlign: -3 }} /> Solicitudes de traspaso por autorizar · {pend.length}</h4><LimpiarTabla tabla={t.tabla} /></div>
      <div className="tabla-wrap"><table>
        <thead><tr><ThCol t={t} k="folio" /><ThCol t={t} k="pide" /><ThCol t={t} k="surte" /><ThCol t={t} k="piezas" style={{ textAlign: 'right' }} /><ThCol t={t} k="para" /><ThCol t={t} k="nota" /><th /></tr></thead>
        <tbody>{t.visibles.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--muted)', textAlign: 'center', padding: 14 }}>Sin resultados con los filtros de columna</td></tr>}
          {t.visibles.map(f => <tr key={f.id}><td><b>{f.folio}</b></td><td>{f.sede_destino}</td><td>{f.sede_origen}</td><td style={{ textAlign: 'right' }}>{qty(f.unidades)}</td><td>{f.fecha_requerida ? fecha(f.fecha_requerida) : '—'}</td><td>{f.nota_solicitud ?? ''}</td>
          <td><button className="btn sm" onClick={() => onAbrir(f.id)}>Revisar</button></td></tr>)}</tbody>
      </table></div>
    </div>
  )
}

const COLS_MONITOREO = [
  columna('folio', 'Folio', a => a.f.folio), columna('ruta', 'Origen → Destino', a => `${a.f.sede_origen} → ${a.f.sede_destino}`),
  columna('tipo', 'Situación', a => a.tipo), columna('dias', 'Días', a => a.d, { align: 'right' }),
]

/** Monitoreo para propietarios y supervisión: lo que está atorado, con antigüedad. */
function MonitoreoTraspasos({ filas, onAbrir }) {
  const alertas = useMemo(() => {
  const dias = d => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : 0)
  const alertas = []
  for (const f of filas) {
    if (f.estado === 'solicitado' && dias(f.solicitado_en ?? f.created_at) >= 1) alertas.push({ f, tipo: 'Solicitud sin autorizar', d: dias(f.solicitado_en ?? f.created_at) })
    if (f.estado === 'autorizado' && dias(f.autorizado_en ?? f.created_at) >= 1) alertas.push({ f, tipo: 'Autorizada sin empacar', d: dias(f.autorizado_en ?? f.created_at) })
    if (f.estado === 'borrador' && dias(f.empacado_en ?? f.created_at) >= 1) alertas.push({ f, tipo: 'Empacado sin enviar', d: dias(f.empacado_en ?? f.created_at) })
    if (f.estado === 'enviado' && dias(f.enviado_en) >= 2) alertas.push({ f, tipo: 'En tránsito sin recibir', d: dias(f.enviado_en) })
    if (f.estado === 'enviado' && num(f.vales_envio) === 0) alertas.push({ f, tipo: 'Enviado sin vale firmado', d: dias(f.enviado_en) })
    if (f.estado === 'recibido_con_diferencias' && num(f.diferencias_abiertas) > 0) alertas.push({ f, tipo: 'Diferencia sin resolver', d: dias(f.recibido_en) })
  }
  return alertas
  }, [filas])
  const t = useTablaOrdenable(alertas, COLS_MONITOREO)
  if (!alertas.length) return <div className="card" style={{ marginBottom: 12, fontSize: 13 }}>Monitoreo: ningún traspaso atorado.</div>
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}><h4 style={{ margin: 0 }}>Monitoreo · {alertas.length} por atender</h4><LimpiarTabla tabla={t.tabla} /></div>
      <div className="tabla-wrap"><table>
        <thead><tr><ThCol t={t} k="folio" /><ThCol t={t} k="ruta" /><ThCol t={t} k="tipo" /><ThCol t={t} k="dias" style={{ textAlign: 'right' }} /></tr></thead>
        <tbody>{t.visibles.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--muted)', textAlign: 'center', padding: 14 }}>Sin resultados con los filtros de columna</td></tr>}
          {t.visibles.map(a => <tr key={`${a.f.id}-${a.tipo}`} style={{ cursor: 'pointer' }} onClick={() => onAbrir(a.f.id)}><td><b>{a.f.folio}</b></td><td>{a.f.sede_origen} → {a.f.sede_destino}</td><td>{a.tipo}</td><td style={{ textAlign: 'right' }}>{a.d}</td></tr>)}</tbody>
      </table></div>
    </div>
  )
}
