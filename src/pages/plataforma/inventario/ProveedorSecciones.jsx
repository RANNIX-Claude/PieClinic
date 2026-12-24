// Secciones del expediente del proveedor (migración 397): contratos, documentos (n por compra, orden o pago), detalle de una compra,
// estado de cuenta (cargos y abonos con saldo corrido) y pagos realizados (egresos). Solo Administración: las tablas ya filtran por rol.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText, Upload, Paperclip, ExternalLink } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { insertar, borrar } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { rutaStorage, urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { moneda, fecha, hoyISO } from '../../../lib/formato'
import { TIPOS_DOC_PROVEEDOR, GRUPOS_DOC, VIGENCIA, DOCS_REQUERIDOS, faltantesExpediente, estadoCuenta, rangoMes } from '../../../lib/plataforma/proveedorExpediente'
import DataTable from '../../../components/ui/DataTable'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import StatusBadge from '../../../components/ui/StatusBadge'
import KPICard from '../../../components/ui/KPICard'
import EmptyState from '../../../components/ui/EmptyState'
import { CeldaLotes, ModalLotes } from './LotesCompra'
import { useLectura, msgError, num, qty } from './comun'

const FORMAS = { transferencia: 'Transferencia', cheque: 'Cheque', tarjeta_clinica: 'Tarjeta de la clínica' }

export async function abrirArchivo(bucket, ruta) {
  const u = await urlFirmada(bucket, ruta, 300)
  if (u) window.open(u, '_blank', 'noopener'); else window.alert('No se pudo abrir el archivo.')
}

const ligaDe = d => (d.compra_folio ? `Compra ${d.compra_folio}` : d.orden_folio ? `Orden ${d.orden_folio}` : d.pago_id ? `Pago ${fecha(d.pago_fecha)} · ${moneda(d.pago_monto)}` : '—')

function accionesDoc(d, { confirmar, correr }) {
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      <button className="btn o sm" onClick={e => { e.stopPropagation(); abrirArchivo(BUCKETS.documentos, d.archivo_path) }}>Abrir</button>
      <button className="btn o sm" onClick={async e => {
        e.stopPropagation()
        if (await confirmar({ titulo: 'Eliminar documento', peligro: true, textoConfirmar: 'Eliminar', mensaje: d.nombre })) {
          await supabase.storage.from(BUCKETS.documentos).remove([d.archivo_path]); correr(() => borrar('proveedor_documentos', d.id), 'Documento eliminado')
        }
      }}>Eliminar</button>
    </div>)
}

/** Contratos y convenios: n contratos con folio, objeto, monto y vigencia. */
export function SeccionContratos({ docs, onSubir, confirmar, correr }) {
  const contratos = docs.filas.filter(d => GRUPOS_DOC.contratos.includes(d.tipo))
  const vig = contratos.filter(d => ['vigente', 'por_vencer', 'sin_vigencia'].includes(d.vigencia)).length
  const porVencer = contratos.filter(d => d.vigencia === 'por_vencer')
  return <>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
      <div style={{ fontSize: 13 }}><b>{contratos.length}</b> contrato(s) · <b>{vig}</b> vigente(s){porVencer.length ? <span style={{ color: 'var(--gold)' }}> · {porVencer.length} por vencer en 30 días</span> : null}</div>
      <button className="btn" onClick={() => onSubir({ tipo: 'contrato' })}><Upload size={13} /> Agregar contrato</button>
    </div>
    <DataTable sinPaginacion cargando={docs.cargando} error={msgError(docs.error)} filas={contratos} exportarNombre="contratos_proveedor"
      columnas={[
        { key: 'folio', label: 'Folio', render: d => <b>{d.folio ?? '—'}</b> }, { key: 'nombre', label: 'Contrato' },
        { key: 'tipo', label: 'Tipo', valor: d => TIPOS_DOC_PROVEEDOR[d.tipo] },
        { key: 'descripcion', label: 'Objeto', render: d => <span style={{ fontSize: 12 }}>{d.descripcion ?? '—'}</span> },
        { key: 'monto', label: 'Monto', align: 'right', valor: d => num(d.monto), render: d => (d.monto == null ? '—' : moneda(d.monto)) },
        { key: 'vigente_desde', label: 'Desde', render: d => (d.vigente_desde ? fecha(d.vigente_desde) : '—') },
        { key: 'vigente_hasta', label: 'Hasta', render: d => (d.vigente_hasta ? fecha(d.vigente_hasta) : '—') },
        { key: 'vigencia', label: 'Vigencia', filtro: true, valor: d => VIGENCIA[d.vigencia], render: d => <StatusBadge estado={d.vigencia} label={`${VIGENCIA[d.vigencia]}${d.vigencia === 'por_vencer' ? ` (${d.dias_para_vencer} d)` : ''}`} /> },
        { key: 'acc', label: '', sortable: false, exportar: false, render: d => accionesDoc(d, { confirmar, correr }) },
      ]} vacio={{ title: 'Sin contratos', description: 'Sube cada contrato o convenio con su folio, monto y vigencia; el sistema avisa cuando está por vencer.' }} />
  </>
}

/** Todos los documentos del proveedor, agrupados por tipo, con la liga a la compra, orden o pago al que pertenecen. */
export function SeccionDocumentos({ docs, onSubir, confirmar, correr }) {
  const [grupo, setGrupo] = useState('')
  const hoy = hoyISO()
  const faltan = faltantesExpediente(docs.filas, hoy)
  const filas = grupo ? docs.filas.filter(d => GRUPOS_DOC[grupo]?.includes(d.tipo) || (grupo === 'otros' && !Object.values(GRUPOS_DOC).flat().includes(d.tipo))) : docs.filas
  return <>
    <div className="card" style={{ marginBottom: 10, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      <b style={{ fontSize: 13 }}>Documentación requerida:</b>
      {DOCS_REQUERIDOS.map(t => <StatusBadge key={t} estado={faltan.includes(t) ? 'pendiente' : 'vigente'} label={`${faltan.includes(t) ? '✗' : '✓'} ${TIPOS_DOC_PROVEEDOR[t]}`} />)}
      {!faltan.length && <span style={{ fontSize: 12, color: 'var(--green)' }}>Expediente completo</span>}
    </div>
    <DataTable cargando={docs.cargando} error={msgError(docs.error)} filas={filas} exportarNombre="documentos_proveedor"
      acciones={<>
        <select value={grupo} onChange={e => setGrupo(e.target.value)}>
          <option value="">Todos los documentos</option><option value="contratos">Contratos y convenios</option><option value="legales">Fiscales y legales</option>
          <option value="comerciales">Cotizaciones, listas y garantías</option><option value="compras">Facturas y notas de compra</option><option value="pagos">Comprobantes de pago</option><option value="otros">Otros</option>
        </select>
        <button className="btn" onClick={() => onSubir({})}><Upload size={13} /> Subir documento</button></>}
      columnas={[
        { key: 'nombre', label: 'Documento', render: d => <><b>{d.nombre}</b>{d.folio && <div style={{ fontSize: 11, color: 'var(--muted)' }}>Folio {d.folio}</div>}</> },
        { key: 'tipo', label: 'Tipo', filtro: true, valor: d => TIPOS_DOC_PROVEEDOR[d.tipo] ?? d.tipo },
        { key: 'liga', label: 'Pertenece a', valor: ligaDe },
        { key: 'monto', label: 'Monto', align: 'right', valor: d => num(d.monto), render: d => (d.monto == null ? '—' : moneda(d.monto)) },
        { key: 'vigente_hasta', label: 'Vigente hasta', render: d => (d.vigente_hasta ? fecha(d.vigente_hasta) : '—') },
        { key: 'vigencia', label: 'Vigencia', filtro: true, valor: d => VIGENCIA[d.vigencia], render: d => (d.vigencia === 'sin_vigencia' ? '—' : <StatusBadge estado={d.vigencia} label={VIGENCIA[d.vigencia]} />) },
        { key: 'created_at', label: 'Subido', valor: d => d.created_at, render: d => <span style={{ fontSize: 12 }}>{fecha(d.created_at?.slice(0, 10))}{d.subido_por_nombre ? ` · ${d.subido_por_nombre}` : ''}</span> },
        { key: 'acc', label: '', sortable: false, exportar: false, render: d => accionesDoc(d, { confirmar, correr }) },
      ]} vacio={{ title: 'Sin documentos', description: 'Sube contratos, constancia fiscal, opinión de cumplimiento, cotizaciones, facturas o notas de compra y comprobantes de pago.' }} />
  </>
}

/** Alta de un documento. `preset` fija tipo y liga (compra, orden o pago) cuando se sube desde una compra o un pago. */
export function ModalDocProveedor({ proveedorId, preset = {}, compras = [], ordenes = [], pagos = [], onClose, correr, ocupado }) {
  const { organizacion } = useApp()
  const [f, setF] = useState({ tipo: preset.tipo ?? 'contrato', nombre: '', folio: '', descripcion: '', monto: '', vigente_desde: '', vigente_hasta: '',
    liga: preset.compra_documento_id ? `c:${preset.compra_documento_id}` : preset.orden_compra_id ? `o:${preset.orden_compra_id}` : preset.pago_id ? `p:${preset.pago_id}` : '' })
  const [archivos, setArchivos] = useState([])
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const errVig = f.vigente_desde && f.vigente_hasta && f.vigente_desde > f.vigente_hasta ? 'La vigencia termina antes de empezar' : null
  const conVigencia = ['contrato', 'convenio', 'constancia_fiscal', 'opinion_cumplimiento', 'comprobante_domicilio', 'poder_representante', 'identificacion', 'cotizacion', 'lista_precios', 'garantia'].includes(f.tipo)
  const guardar = async () => {
    const [t, id] = f.liga ? f.liga.split(':') : []
    const ok = await correr(async () => {
      for (const [i, archivo] of archivos.entries()) {
        const ruta = rutaStorage(organizacion.id, 'proveedores', proveedorId, `${Date.now()}_${i}_${archivo.name.replace(/[^\w.-]+/g, '_')}`)
        const { error } = await supabase.storage.from(BUCKETS.documentos).upload(ruta, archivo, { contentType: archivo.type || undefined })
        if (error) return { error }
        const nombre = f.nombre.trim() ? (archivos.length > 1 ? `${f.nombre.trim()} (${i + 1})` : f.nombre.trim()) : archivo.name
        const r = await insertar('proveedor_documentos', {
          proveedor_id: proveedorId, tipo: f.tipo, nombre, archivo_path: ruta, folio: f.folio.trim() || null, descripcion: f.descripcion.trim() || null,
          monto: f.monto === '' ? null : num(f.monto), vigente_desde: f.vigente_desde || null, vigente_hasta: f.vigente_hasta || null,
          compra_documento_id: t === 'c' ? id : null, orden_compra_id: t === 'o' ? id : null, pago_id: t === 'p' ? id : null,
          mime: archivo.type || null, tamano_kb: Math.ceil(archivo.size / 1024),
        })
        if (r?.error) return r
      }
      return { data: true }
    }, archivos.length > 1 ? `${archivos.length} documentos subidos` : 'Documento subido')
    if (ok) onClose()
  }
  return (
    <Modal open onClose={onClose} title="Subir documento del proveedor" size="wide" cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado || !archivos.length || !!errVig} onClick={guardar}>Subir {archivos.length > 1 ? `${archivos.length} archivos` : ''}</button></>}>
      <div className="grid2">
        <FormField label="Tipo de documento" as="select" value={f.tipo} onChange={e => set('tipo', e.target.value)} options={Object.entries(TIPOS_DOC_PROVEEDOR).map(([value, label]) => ({ value, label }))} />
        <FormField label="Nombre" value={f.nombre} onChange={e => set('nombre', e.target.value)} placeholder={f.tipo === 'contrato' ? 'Contrato de suministro 2027' : 'vacío = nombre del archivo'} />
        <FormField label="Folio o número" value={f.folio} onChange={e => set('folio', e.target.value)} placeholder={f.tipo === 'factura' ? 'Serie y folio de la factura' : ''} />
        <FormField label="Monto" type="number" min="0" step="any" value={f.monto} onChange={e => set('monto', e.target.value)} hint="Opcional: monto del contrato, nota o pago" />
        {conVigencia && <FormField label="Vigente desde" type="date" value={f.vigente_desde} onChange={e => set('vigente_desde', e.target.value)} />}
        {conVigencia && <FormField label="Vigente hasta" type="date" value={f.vigente_hasta} onChange={e => set('vigente_hasta', e.target.value)} error={errVig ?? undefined} />}
        <FormField label="Pertenece a" as="select" value={f.liga} onChange={e => set('liga', e.target.value)}
          options={[{ value: '', label: 'Al expediente (sin liga)' },
            ...compras.map(c => ({ value: `c:${c.id}`, label: `Compra ${c.serie ?? ''}${c.folio ?? ''} · ${fecha(c.fecha)} · ${moneda(c.total)}` })),
            ...ordenes.map(o => ({ value: `o:${o.id}`, label: `Orden ${o.folio} · ${fecha(o.fecha)} · ${moneda(o.total)}` })),
            ...pagos.map(p => ({ value: `p:${p.id}`, label: `Pago ${fecha(p.fecha)} · ${moneda(p.monto)} · ${FORMAS[p.forma_pago] ?? p.forma_pago}` }))]} />
        <FormField label="Archivos" required hint="Puedes elegir varios (PDF, XML, fotos)"><input type="file" multiple onChange={e => setArchivos([...(e.target.files ?? [])])} /></FormField>
      </div>
      <FormField label={f.tipo === 'contrato' || f.tipo === 'convenio' ? 'Objeto del contrato' : 'Descripción'} as="textarea" value={f.descripcion} onChange={e => set('descripcion', e.target.value)} />
    </Modal>
  )
}

/** Detalle de una compra capturada desde documento: renglones con producto, cantidades y costo, y los n documentos ligados. */
export function ModalCompraDetalle({ compra, docs, prods, onClose, onSubir, confirmar, correr }) {
  const nav = useNavigate()
  const reng = useLectura(`prov-reng-${compra.id}`, 'compras_renglones', { sedeCol: false, filtros: { documento_id: compra.id }, orden: { columna: 'orden' } })
  const lot = useLectura(`prov-lotes-${compra.id}`, 'prp_compras_renglones', { sedeCol: false, filtros: { documento_id: compra.id }, columnas: 'id,lotes' })
  const lotesDe = useMemo(() => Object.fromEntries(lot.filas.map(r => [r.id, r.lotes ?? []])), [lot.filas])
  const [lotear, setLotear] = useState(null)
  const adjuntos = docs.filas.filter(d => d.compra_documento_id === compra.id)
  const total = reng.filas.reduce((a, r) => a + num(r.importe), 0)
  return (
    <Modal open onClose={onClose} size="wide" title={`Compra ${compra.serie ?? ''}${compra.folio ?? ''} · ${fecha(compra.fecha)}`}
      footer={<><button className="btn o" onClick={() => nav(`/compras/reporte?doc=${compra.id}`)}><ExternalLink size={13} /> Abrir en Compras</button><button className="btn" onClick={onClose}>Cerrar</button></>}>
      <div className="grid-kpis" style={{ marginBottom: 10 }}>
        <KPICard title="Entró en" value={compra.sede_nombre ?? '—'} />
        <KPICard title="Productos · piezas" value={`${compra.renglones ?? reng.filas.length} · ${qty(compra.piezas)}`} />
        <KPICard title="Subtotal · IVA" value={`${moneda(compra.subtotal)} · ${moneda(compra.iva)}`} />
        <KPICard title="Total" value={moneda(compra.total)} color="var(--accent)" subtitle={compra.uuid_fiscal ? `UUID ${compra.uuid_fiscal.slice(0, 8)}…` : `fuente: ${compra.fuente}`} />
      </div>
      <h4 style={{ margin: '4px 0 6px' }}>Detalle</h4>
      <DataTable sinPaginacion buscador={false} exportarNombre={`compra_${compra.folio ?? compra.id.slice(0, 8)}`} cargando={reng.cargando} error={msgError(reng.error)} filas={reng.filas}
        columnas={[
          { key: 'orden', label: '#', align: 'right' },
          { key: 'producto', label: 'Producto', valor: r => prods[r.producto_id]?.nombre ?? r.descripcion, render: r => { const nom = prods[r.producto_id]?.nombre ?? r.descripcion; return <><b>{nom}</b>{r.descripcion && r.descripcion !== nom && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.descripcion}</div>}</> } },
          { key: 'clave_proveedor', label: 'Clave proveedor', render: r => r.clave_proveedor ?? '—' },
          { key: 'cantidad', label: 'Cantidad', align: 'right', valor: r => num(r.cantidad), render: r => qty(r.cantidad) },
          { key: 'lotes', label: 'Lote y vencimiento', valor: r => (lotesDe[r.id] ?? []).map(l => `${l.numero_lote ?? 'sin número'}${l.caducidad ? ` vence ${l.caducidad}` : ''}`).join('; '), render: r => <CeldaLotes lotes={lotesDe[r.id]} onEditar={lot.error ? null : () => setLotear(r)} /> },
          { key: 'costo_unitario', label: 'Costo unitario', align: 'right', valor: r => num(r.costo_unitario), render: r => moneda(r.costo_unitario) },
          { key: 'descuento', label: 'Descuento', align: 'right', valor: r => num(r.descuento), render: r => (num(r.descuento) ? moneda(r.descuento) : '—') },
          { key: 'importe', label: 'Importe', align: 'right', valor: r => num(r.importe), render: r => <b>{moneda(r.importe)}</b> },
        ]} vacio={{ title: 'Sin renglones', description: 'Esta compra no tiene renglones ligados a productos.' }} />
      {!!reng.filas.length && <div style={{ textAlign: 'right', fontSize: 13, margin: '6px 0' }}>Suma de renglones (sin IVA): <b>{moneda(total)}</b>{compra.renglones_omitidos ? ` · ${compra.renglones_omitidos} renglón(es) del documento sin ligar` : ''}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '12px 0 6px' }}>
        <h4 style={{ margin: 0 }}><Paperclip size={13} /> Documentos de esta compra ({adjuntos.length + (compra.archivo_path ? 1 : 0)})</h4>
        <button className="btn o sm" onClick={() => onSubir({ tipo: 'nota_compra', compra_documento_id: compra.id })}><Upload size={12} /> Agregar documento</button>
      </div>
      {compra.archivo_path && <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, padding: '8px 10px' }}>
        <span><FileText size={13} /> Documento con que se capturó la compra ({compra.fuente})</span>
        <button className="btn o sm" onClick={() => abrirArchivo(BUCKETS.comprobantes, compra.archivo_path)}>Abrir</button></div>}
      {adjuntos.map(d => <div key={d.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, padding: '8px 10px' }}>
        <span><FileText size={13} /> <b>{d.nombre}</b> · {TIPOS_DOC_PROVEEDOR[d.tipo]}{d.folio ? ` · folio ${d.folio}` : ''}{d.monto != null ? ` · ${moneda(d.monto)}` : ''}</span>{accionesDoc(d, { confirmar, correr })}</div>)}
      {!compra.archivo_path && !adjuntos.length && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Sin documentos. Agrega la factura, la nota de compra o fotos.</div>}
      {lotear && <ModalLotes renglon={lotear} producto={prods[lotear.producto_id]} lotes={lotesDe[lotear.id]} onClose={() => setLotear(null)} />}
    </Modal>
  )
}

/** Estado de cuenta del proveedor: cargos (facturas) y abonos (pagos) con saldo corrido, por periodo. */
export function SeccionEstadoCuenta({ proveedorId, clave }) {
  const mov = useLectura('prov-edocta', 'prp_proveedor_estado_cuenta', { sedeCol: false, filtros: { proveedor_id: proveedorId }, orden: { columna: 'fecha' }, limite: 5000 })
  const [periodo, setPeriodo] = useState('')
  const rango = periodo ? rangoMes(periodo) : {}
  const e = useMemo(() => estadoCuenta(mov.filas, rango), [mov.filas, periodo]) // eslint-disable-line react-hooks/exhaustive-deps
  const meses = useMemo(() => [...new Set(mov.filas.map(m => String(m.fecha).slice(0, 7)))].sort().reverse(), [mov.filas])
  const filas = useMemo(() => [...(periodo ? [{ id: 'ini', fecha: rango.desde, movimiento: 'inicial', documento: 'Saldo inicial', concepto: '', cargo: 0, abono: 0, saldo: e.inicial }] : []),
    ...e.filas.map((f, i) => ({ ...f, id: `${f.movimiento}-${f.pago_id ?? f.cuenta_pagar_id}-${i}` }))].reverse(), [e, periodo]) // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <div className="grid-kpis" style={{ marginBottom: 10 }}>
      {periodo && <KPICard title="Saldo inicial" value={moneda(e.inicial)} />}
      <KPICard title="Cargos (facturas)" value={moneda(e.cargos)} color="var(--gold)" loading={mov.cargando} />
      <KPICard title="Abonos (pagos)" value={moneda(e.abonos)} color="var(--green)" loading={mov.cargando} />
      <KPICard title={periodo ? 'Saldo al cierre del mes' : 'Saldo actual'} value={moneda(e.final)} color={e.final > 0 ? 'var(--red)' : 'var(--green)'} loading={mov.cargando} />
    </div>
    <DataTable cargando={mov.cargando} error={msgError(mov.error)} filas={filas} exportarNombre={`estado_cuenta_${clave}${periodo ? `_${periodo}` : ''}`}
      acciones={<select value={periodo} onChange={ev => setPeriodo(ev.target.value)}><option value="">Todo el historial</option>{meses.map(m => <option key={m} value={m}>{m}</option>)}</select>}
      columnas={[
        { key: 'fecha', label: 'Fecha', render: m => fecha(m.fecha) },
        { key: 'movimiento', label: 'Movimiento', filtro: true, valor: m => ({ cargo: 'Factura (cargo)', abono: 'Pago (abono)', inicial: 'Saldo inicial' })[m.movimiento], render: m => (m.movimiento === 'inicial' ? <i>Saldo inicial</i> : <StatusBadge estado={m.movimiento === 'cargo' ? 'pendiente' : 'pagada'} label={m.movimiento === 'cargo' ? 'Factura' : 'Pago'} />) },
        { key: 'documento', label: 'Documento', render: m => <b>{m.documento}</b> }, { key: 'concepto', label: 'Concepto', render: m => <span style={{ fontSize: 12 }}>{m.concepto ?? ''}{m.forma_pago ? ` · ${FORMAS[m.forma_pago] ?? m.forma_pago}` : ''}</span> },
        { key: 'cargo', label: 'Cargo', align: 'right', valor: m => m.cargo, render: m => (m.cargo ? moneda(m.cargo) : '') },
        { key: 'abono', label: 'Abono', align: 'right', valor: m => m.abono, render: m => (m.abono ? <span style={{ color: 'var(--green)' }}>{moneda(m.abono)}</span> : '') },
        { key: 'saldo', label: 'Saldo', align: 'right', valor: m => m.saldo, render: m => <b>{moneda(m.saldo)}</b> },
      ]} vacio={{ title: 'Sin movimientos', description: 'Las facturas (cuentas por pagar) son cargos y los pagos son abonos.' }} />
  </>
}

/** Pagos realizados al proveedor (egresos): cómo se le pagó, desde qué cuenta, quién autorizó y sus comprobantes. */
export function SeccionPagos({ proveedorId, clave, docs, onSubir }) {
  const nav = useNavigate()
  const pagos = useLectura('prov-egresos', 'prp_egresos_proveedor', { sedeCol: false, filtros: { proveedor_id: proveedorId }, orden: { columna: 'fecha', asc: false }, limite: 3000 })
  const porPago = useMemo(() => { const m = {}; for (const d of docs.filas) if (d.pago_id) (m[d.pago_id] ??= []).push(d); return m }, [docs.filas])
  const total = pagos.filas.reduce((a, x) => a + num(x.monto), 0)
  if (!pagos.cargando && !pagos.filas.length && !pagos.error) return <EmptyState title="Sin pagos realizados" description="Los pagos a este proveedor se registran en Finanzas › Cuentas por pagar y aparecen también en Egresos a proveedores." />
  return <>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
      <div style={{ fontSize: 13 }}><b>{pagos.filas.length}</b> pago(s) por <b>{moneda(total)}</b></div>
      <button className="btn o sm" onClick={() => nav(`/egresos-proveedores?proveedor=${proveedorId}`)}><ExternalLink size={12} /> Ver en Egresos a proveedores</button>
    </div>
    <DataTable cargando={pagos.cargando} error={msgError(pagos.error)} filas={pagos.filas} exportarNombre={`pagos_${clave}`}
      columnas={[
        { key: 'fecha', label: 'Fecha', render: x => fecha(x.fecha) }, { key: 'folio_factura', label: 'Factura', render: x => x.folio_factura ?? 'pendiente' },
        { key: 'monto', label: 'Monto', align: 'right', valor: x => num(x.monto), render: x => <b>{moneda(x.monto)}</b> },
        { key: 'forma_pago', label: 'Forma de pago', filtro: true, valor: x => FORMAS[x.forma_pago] ?? x.forma_pago },
        { key: 'cuenta_origen', label: 'Desde la cuenta', render: x => x.cuenta_origen ?? '—' },
        { key: 'referencia', label: 'Referencia', render: x => x.referencia ?? '—' },
        { key: 'autorizado_por_nombre', label: 'Autorizó', render: x => x.autorizado_por_nombre ?? '—' },
        { key: 'pagado_tarde', label: 'A tiempo', valor: x => (x.pagado_tarde ? 'Tarde' : 'A tiempo'), render: x => (x.pagado_tarde ? <StatusBadge estado="vencida" label="Tarde" /> : <StatusBadge estado="pagada" label="A tiempo" />) },
        { key: 'conciliado', label: 'Conciliado', valor: x => (x.conciliado ? 'Sí' : 'No'), render: x => (x.conciliado ? 'Sí' : 'No') },
        { key: 'comp', label: 'Comprobante', sortable: false, exportar: false, render: x => (porPago[x.id]?.length
          ? <button className="btn o sm" onClick={() => abrirArchivo(BUCKETS.documentos, porPago[x.id][0].archivo_path)}><FileText size={12} /> Ver{porPago[x.id].length > 1 ? ` (${porPago[x.id].length})` : ''}</button>
          : <button className="btn o sm" onClick={() => onSubir({ tipo: 'comprobante_pago', pago_id: x.id })}><Upload size={12} /> Subir</button>) },
      ]} vacio={{ title: 'Sin pagos', description: '' }} />
  </>
}
