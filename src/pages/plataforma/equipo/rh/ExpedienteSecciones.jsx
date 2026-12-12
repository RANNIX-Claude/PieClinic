// Secciones del expediente del empleado que completan el estándar de IRP (migración 390):
// Resumen, Contratos, Nómina (recibos con comisión), Comisiones, Capacitación, Evaluaciones, Beneficios e Historial (línea de tiempo).
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { FileText, Briefcase, TrendingUp, Award, AlertTriangle, LogIn, MapPin, Star, GraduationCap, Umbrella, Receipt, Gift, Repeat, Clock } from 'lucide-react'
import DataTable from '../../../../components/ui/DataTable'
import KPICard from '../../../../components/ui/KPICard'
import Modal from '../../../../components/ui/Modal'
import StatusBadge from '../../../../components/ui/StatusBadge'
import ImprimirHoja from '../../../../components/ui/ImprimirHoja'
import { useApp } from '../../../../context/AppContext'
import { urlFirmada, BUCKETS } from '../../../../lib/urlFirmada'
import { bitacoraVer } from '../../../../lib/bitacora'
import { moneda, fecha } from '../../../../lib/formato'
import { useVista, Estado, Dato, nombreMes, nombreDoc } from '../comun'
import { Contenido as ReciboContenido } from './Recibos'

const TIPO_CONTRATO = { prueba: 'Periodo de prueba', capacitacion_inicial: 'Capacitación inicial', determinado: 'Tiempo determinado', indeterminado: 'Tiempo indeterminado', honorarios: 'Prestación de servicios (honorarios)' }
const NIVEL = { sobresaliente: ['Sobresaliente', 'v'], satisfactorio: ['Satisfactorio', 'n'], en_desarrollo: ['En desarrollo', 'a'], insuficiente: ['Insuficiente', 'r'] }
const MODALIDAD = { interna: 'Interna', externa: 'Externa', en_linea: 'En línea' }

export async function abrirDocumento(path, id, extra) {
  const u = await urlFirmada(BUCKETS.documentos, path, 300)
  if (!u) { toast.error('No se pudo abrir el documento'); return }
  if (id) bitacoraVer('empleado_documentos', id, extra)
  window.open(u, '_blank', 'noopener')
}

function Barra({ valor, max = 100, color = 'var(--accent, #7B5EA7)' }) {
  return <div style={{ height: 7, background: 'var(--border)', borderRadius: 4, minWidth: 80 }}><div style={{ width: `${Math.min(100, (valor / max) * 100)}%`, height: 7, background: color, borderRadius: 4 }} /></div>
}

// ───────────── Contratos ─────────────
export function Contratos({ empleadoId }) {
  const q = useVista(['emp-contratos', empleadoId], 'prp_empleado_contratos', { filtros: { empleado_id: empleadoId }, orden: [{ columna: 'fecha_inicio', asc: false }] }, { conSede: false })
  return (
    <div className="card"><h3>Contratos</h3>
      <Estado q={q} vacio={{ title: 'Sin contratos registrados', description: 'Sube el contrato firmado en Documentos.', compacto: true }}>
        <DataTable buscador={false} sinPaginacion filas={q.data ?? []} exportarNombre="contratos_empleado"
          columnas={[
            { key: 'folio', label: 'Folio' },
            { key: 'tipo', label: 'Tipo', valor: c => TIPO_CONTRATO[c.tipo] ?? c.tipo },
            { key: 'puesto', label: 'Puesto' },
            { key: 'sede_nombre', label: 'Sucursal' },
            { key: 'fecha_inicio', label: 'Vigencia', render: c => `${fecha(c.fecha_inicio)} – ${c.fecha_fin ? fecha(c.fecha_fin) : 'sin vencimiento'}` },
            { key: 'salario_periodo', label: 'Sueldo', align: 'right', render: c => (c.salario_periodo == null ? '—' : `${moneda(c.salario_periodo)} ${c.periodicidad ?? ''}`) },
            { key: 'comisiones', label: 'Comisiones pactadas' },
            { key: 'estado', label: 'Estado', render: c => <span className={`bd ${c.estado === 'vigente' ? 'v' : 'n'}`}>{c.estado}</span> },
            { key: 'doc', label: '', sortable: false, exportar: false, render: c => (c.documento_path ? <button className="btn o sm" onClick={() => abrirDocumento(c.documento_path, c.documento_id, { contrato: c.folio })}><FileText size={12} style={{ verticalAlign: -2 }} /> Ver contrato</button> : <span className="bd a">Sin PDF</span>) },
          ]} />
      </Estado>
    </div>
  )
}

// ───────────── Nómina (recibos con comisión) ─────────────
export function Nomina({ empleadoId, esAdmin }) {
  const { organizacion } = useApp()
  const [ver, setVer] = useState(null)
  const q = useVista(['emp-nomina', empleadoId], 'prp_prenomina', { filtros: { empleado_id: empleadoId }, orden: [{ columna: 'desde', asc: false }], limite: 200 }, { conSede: false })
  const filas = q.data ?? []
  const anio = filas.filter(r => String(r.desde).slice(0, 4) === new Date().toISOString().slice(0, 4))
  const suma = (xs, k) => xs.reduce((s, r) => s + Number(r[k] ?? 0), 0)
  return (
    <>
      <div className="grid-kpis">
        <KPICard title="Recibos" value={filas.length} subtitle={`${filas.filter(r => r.recibo_firmado).length} firmados`} loading={q.isLoading} />
        <KPICard title="Neto pagado en el año" value={moneda(suma(anio, 'neto'))} subtitle={`${anio.length} quincenas`} color="var(--green)" loading={q.isLoading} />
        <KPICard title="Comisiones en el año" value={moneda(suma(anio, 'comision'))} subtitle="Pagadas en nómina" loading={q.isLoading} />
        <KPICard title="Deducciones en el año" value={moneda(suma(anio, 'deduccion_total'))} subtitle="IMSS, ISR e incidencias" color="var(--gold)" loading={q.isLoading} />
      </div>
      <Estado q={q}>
        <DataTable exportarNombre="nomina_empleado" filas={filas} vacio={{ title: 'Sin nómina', description: 'Aparece al calcular la nómina del periodo.' }} onFila={r => { setVer(r); bitacoraVer('prenomina', r.id, { recibo: true }) }}
          columnas={[
            { key: 'desde', label: 'Periodo', render: r => `${fecha(r.desde)} – ${fecha(r.hasta)}` },
            { key: 'periodo_estado', label: 'Nómina', filtro: true, render: r => <StatusBadge estado={r.periodo_estado} /> },
            { key: 'salario_periodo', label: 'Sueldo', align: 'right', render: r => moneda(r.salario_periodo) },
            { key: 'comision', label: 'Comisión', align: 'right', render: r => (Number(r.comision) ? <b style={{ color: 'var(--green)' }}>{moneda(r.comision)}</b> : '—') },
            { key: 'bono', label: 'Bono', align: 'right', render: r => (Number(r.bono) ? moneda(r.bono) : '—') },
            { key: 'percepcion_total', label: 'Percepción', align: 'right', render: r => moneda(r.percepcion_total) },
            { key: 'deduccion_total', label: 'Deducción', align: 'right', render: r => moneda(r.deduccion_total) },
            { key: 'neto', label: 'Neto', align: 'right', render: r => <b>{moneda(r.neto)}</b> },
            { key: 'recibo_firmado', label: 'Firma', render: r => (r.recibo_firmado ? <span className="bd v">Firmado</span> : <span className="bd a">Pendiente</span>) },
          ]} />
      </Estado>
      <Modal open={!!ver} onClose={() => setVer(null)} title={ver ? `Recibo · ${fecha(ver.desde)} – ${fecha(ver.hasta)}` : ''} size="sm"
        footer={ver && <><ImprimirHoja titulo={`Recibo de nómina · ${ver.nombre_completo}`} entidad="prenomina" entidadId={ver.id}><ReciboContenido r={ver} org={organizacion} esAdmin={esAdmin} /></ImprimirHoja>
          <button className="btn o" onClick={() => setVer(null)}>Cerrar</button></>}>
        {ver && <ReciboContenido r={ver} org={organizacion} esAdmin={esAdmin} />}
      </Modal>
    </>
  )
}

// ───────────── Comisiones ─────────────
export function ComisionesEmpleado({ empleadoId }) {
  const q = useVista(['emp-comisiones', empleadoId], 'prp_comisiones', { filtros: { empleado_id: empleadoId }, orden: [{ columna: 'desde', asc: false }], limite: 60 }, { conSede: false })
  const filas = q.data ?? []
  const max = Math.max(1, ...filas.map(c => Number(c.comision_total)))
  const total = filas.reduce((s, c) => s + Number(c.comision_total), 0)
  const prom = filas.length ? total / filas.length : 0
  return (
    <>
      <div className="grid-kpis">
        <KPICard title="Comisión acumulada" value={moneda(total)} subtitle={`${filas.length} meses`} color="var(--green)" loading={q.isLoading} />
        <KPICard title="Promedio mensual" value={moneda(prom)} loading={q.isLoading} />
        <KPICard title="Servicios atendidos" value={moneda(filas.reduce((s, c) => s + Number(c.ingreso_servicios), 0))} subtitle={`${filas.reduce((s, c) => s + Number(c.citas ?? 0), 0)} citas`} loading={q.isLoading} />
        <KPICard title="Venta de productos" value={moneda(filas.reduce((s, c) => s + Number(c.venta_productos), 0))} loading={q.isLoading} />
      </div>
      {filas.length > 0 && <div className="card" style={{ marginBottom: 12 }}><h3>Comisión por mes</h3>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 150, padding: '6px 0' }}>
          {[...filas].reverse().map(c => (
            <div key={c.id} title={`${nombreMes(String(c.desde).slice(0, 10))}: ${moneda(c.comision_total)}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, height: '100%', justifyContent: 'flex-end' }}>
              <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>{Math.round(Number(c.comision_total) / 100) / 10}k</span>
              <div style={{ width: '100%', maxWidth: 34, height: `${(Number(c.comision_total) / max) * 100}%`, minHeight: 2, background: c.estado === 'cerrado' ? 'var(--accent, #7B5EA7)' : 'var(--gold)', borderRadius: '4px 4px 0 0' }} />
              <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>{new Date(`${String(c.desde).slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-MX', { month: 'short', timeZone: 'UTC' })}</span>
            </div>))}
        </div>
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Morado: mes cerrado · dorado: por cerrar. Esquema vigente: {filas[0]?.esquema ?? '—'}</div>
      </div>}
      <Estado q={q}>
        <DataTable exportarNombre="comisiones_empleado" filas={filas} vacio={{ title: 'Sin comisiones', description: 'Aparecen al cerrar el periodo de comisiones.' }}
          columnas={[
            { key: 'desde', label: 'Mes', render: c => nombreMes(String(c.desde).slice(0, 10)) },
            { key: 'citas', label: 'Citas', align: 'right' },
            { key: 'ingreso_servicios', label: 'Servicios', align: 'right', render: c => moneda(c.ingreso_servicios) },
            { key: 'venta_productos', label: 'Productos', align: 'right', render: c => moneda(c.venta_productos) },
            { key: 'comision_servicios', label: 'Com. servicios', align: 'right', render: c => moneda(c.comision_servicios) },
            { key: 'comision_productos', label: 'Com. productos', align: 'right', render: c => moneda(c.comision_productos) },
            { key: 'viatico', label: 'Viático', align: 'right', render: c => (Number(c.viatico) ? moneda(c.viatico) : '—') },
            { key: 'comision_total', label: 'Total', align: 'right', render: c => <b>{moneda(c.comision_total)}</b> },
            { key: 'estado', label: 'Estado', render: c => <StatusBadge estado={c.estado} /> },
          ]} />
      </Estado>
    </>
  )
}

// ───────────── Capacitación ─────────────
export function Capacitacion({ empleadoId }) {
  const q = useVista(['emp-cap', empleadoId], 'prp_empleado_capacitaciones', { filtros: { empleado_id: empleadoId }, orden: [{ columna: 'fecha_inicio', asc: false }] }, { conSede: false })
  const filas = q.data ?? []
  const conc = filas.filter(c => c.estado === 'concluida')
  return (
    <>
      <div className="grid-kpis">
        <KPICard title="Cursos concluidos" value={conc.length} subtitle={`${filas.length - conc.length} programado(s)`} loading={q.isLoading} />
        <KPICard title="Horas de capacitación" value={conc.reduce((s, c) => s + Number(c.horas ?? 0), 0)} loading={q.isLoading} />
        <KPICard title="Calificación promedio" value={conc.length ? (conc.reduce((s, c) => s + Number(c.calificacion ?? 0), 0) / conc.length).toFixed(1) : '—'} color="var(--green)" loading={q.isLoading} />
        <KPICard title="Inversión" value={moneda(filas.reduce((s, c) => s + Number(c.costo ?? 0), 0))} loading={q.isLoading} />
      </div>
      <Estado q={q}>
        <DataTable buscador={false} exportarNombre="capacitacion_empleado" filas={filas} vacio={{ title: 'Sin capacitación', description: 'Aún no hay cursos registrados.' }}
          columnas={[
            { key: 'curso', label: 'Curso', render: c => <b>{c.curso}</b> },
            { key: 'institucion', label: 'Institución' },
            { key: 'modalidad', label: 'Modalidad', filtro: true, valor: c => MODALIDAD[c.modalidad] ?? c.modalidad },
            { key: 'fecha_inicio', label: 'Fecha', render: c => fecha(c.fecha_inicio) },
            { key: 'horas', label: 'Horas', align: 'right' },
            { key: 'calificacion', label: 'Calificación', align: 'right', render: c => (c.calificacion == null ? '—' : Number(c.calificacion).toFixed(0)) },
            { key: 'constancia', label: 'Constancia', render: c => (c.constancia ? <span className="bd v">Entregada</span> : '—') },
            { key: 'estado', label: 'Estado', render: c => <span className={`bd ${c.estado === 'concluida' ? 'v' : 'a'}`}>{c.estado}</span> },
          ]} />
      </Estado>
    </>
  )
}

// ───────────── Evaluaciones ─────────────
export function Evaluaciones({ empleadoId }) {
  const q = useVista(['emp-eval', empleadoId], 'prp_empleado_evaluaciones', { filtros: { empleado_id: empleadoId }, orden: [{ columna: 'fecha', asc: false }] }, { conSede: false })
  const filas = q.data ?? []
  const ult = filas[0]
  return (
    <Estado q={q} vacio={{ title: 'Sin evaluaciones', description: 'Las evaluaciones de desempeño son semestrales.' }} esVacio={d => !d.length}>
      {ult && <div className="grid2" style={{ marginBottom: 12 }}>
        <div className="card"><h3>Última evaluación · {ult.periodo}</h3>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}><span style={{ fontSize: 34, fontWeight: 800 }}>{Number(ult.calificacion).toFixed(1)}</span><span className={`bd ${NIVEL[ult.nivel]?.[1] ?? 'n'}`}>{NIVEL[ult.nivel]?.[0] ?? ult.nivel}</span></div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>Evaluó: {ult.evaluador ?? '—'} · {fecha(ult.fecha)}</div>
          {Object.entries(ult.competencias ?? {}).map(([k, v]) => <div key={k} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 34px', gap: 8, alignItems: 'center', fontSize: 12, marginBottom: 5 }}><span>{k}</span><Barra valor={v} color={v >= 90 ? 'var(--green)' : v >= 75 ? 'var(--accent, #7B5EA7)' : 'var(--gold)'} /><b style={{ textAlign: 'right' }}>{v}</b></div>)}
        </div>
        <div className="card"><h3>Retroalimentación</h3><Dato k="Fortalezas" v={ult.fortalezas} /><Dato k="Áreas de mejora" v={ult.areas_mejora} /><Dato k="Metas del siguiente periodo" v={ult.metas} />
          <h3 style={{ marginTop: 14 }}>Tendencia</h3>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 80 }}>{[...filas].reverse().map(e => <div key={e.id} title={`${e.periodo}: ${e.calificacion}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}><div style={{ width: '100%', maxWidth: 28, height: `${Math.max(5, (Number(e.calificacion) - 50) * 2)}%`, background: 'var(--accent, #7B5EA7)', borderRadius: '3px 3px 0 0' }} /><span style={{ fontSize: 9, color: 'var(--muted)' }}>{e.periodo.replace('20', '')}</span></div>)}</div>
        </div>
      </div>}
      <DataTable buscador={false} sinPaginacion exportarNombre="evaluaciones_empleado" filas={filas}
        columnas={[
          { key: 'periodo', label: 'Periodo' }, { key: 'fecha', label: 'Fecha', render: e => fecha(e.fecha) }, { key: 'evaluador', label: 'Evaluador' },
          { key: 'calificacion', label: 'Calificación', align: 'right', render: e => <b>{Number(e.calificacion).toFixed(1)}</b> },
          { key: 'nivel', label: 'Nivel', valor: e => NIVEL[e.nivel]?.[0] ?? e.nivel, render: e => <span className={`bd ${NIVEL[e.nivel]?.[1] ?? 'n'}`}>{NIVEL[e.nivel]?.[0] ?? e.nivel}</span> },
          { key: 'fortalezas', label: 'Fortalezas' }, { key: 'areas_mejora', label: 'Áreas de mejora' },
        ]} />
    </Estado>
  )
}

// ───────────── Beneficios ─────────────
export function Beneficios({ empleadoId }) {
  const q = useVista(['emp-ben', empleadoId], 'prp_empleado_beneficios', { filtros: { empleado_id: empleadoId }, orden: [{ columna: 'fecha_inicio' }] }, { conSede: false })
  return (
    <Estado q={q} vacio={{ title: 'Sin beneficios', description: 'No tiene beneficios adicionales a los de ley.' }} esVacio={d => !d.length}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
        {(q.data ?? []).map(b => (
          <div key={b.id} className="card" style={{ padding: 14, opacity: b.activo ? 1 : 0.6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}><Gift size={16} color="var(--accent, #7B5EA7)" /><b>{b.tipo}</b>{!b.activo && <span className="bd n">Inactivo</span>}</div>
            <div style={{ fontSize: 12.5, marginBottom: 6 }}>{b.descripcion}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{b.monto != null ? `${moneda(b.monto)} · ` : ''}{b.periodicidad ?? ''} · desde {fecha(b.fecha_inicio)}</div>
          </div>))}
      </div>
    </Estado>
  )
}

// ───────────── Historial (línea de tiempo con TODO lo que pasó) ─────────────
const ICONO = { ingreso: [LogIn, 'var(--green)'], cambio_puesto: [Briefcase, 'var(--accent, #7B5EA7)'], cambio_sede: [MapPin, 'var(--accent, #7B5EA7)'], promocion: [TrendingUp, 'var(--green)'], reconocimiento: [Award, 'var(--gold)'], acta_administrativa: [AlertTriangle, 'var(--red)'], cambio_esquema: [Repeat, 'var(--accent, #7B5EA7)'], baja: [AlertTriangle, 'var(--red)'], reingreso: [LogIn, 'var(--green)'], otro: [Clock, 'var(--muted)'], sueldo: [TrendingUp, 'var(--green)'], contrato: [FileText, 'var(--accent, #7B5EA7)'], curso: [GraduationCap, 'var(--accent, #7B5EA7)'], evaluacion: [Star, 'var(--gold)'], vacaciones: [Umbrella, 'var(--green)'], incidencia: [AlertTriangle, 'var(--gold)'], documento: [FileText, 'var(--muted)'], comision: [Receipt, 'var(--green)'] }
const FILTROS = [['todo', 'Todo'], ['laboral', 'Laboral'], ['sueldo', 'Sueldo y comisiones'], ['desarrollo', 'Capacitación y evaluaciones'], ['ausencias', 'Vacaciones e incidencias'], ['documentos', 'Documentos']]
const GRUPO = { sueldo: 'sueldo', comision: 'sueldo', curso: 'desarrollo', evaluacion: 'desarrollo', vacaciones: 'ausencias', incidencia: 'ausencias', documento: 'documentos', contrato: 'laboral' }

export function Historial({ empleadoId }) {
  const [filtro, setFiltro] = useState('todo')
  const f = { filtros: { empleado_id: empleadoId }, limite: 500 }, o = { conSede: false }
  const qH = useVista(['emp-hist', empleadoId], 'prp_empleado_historial', f, o)
  const qS = useVista(['emp-hist-sue', empleadoId], 'prp_historico_sueldos', f, o)
  const qC = useVista(['emp-hist-ctr', empleadoId], 'prp_empleado_contratos', f, o)
  const qK = useVista(['emp-hist-cap', empleadoId], 'prp_empleado_capacitaciones', f, o)
  const qE = useVista(['emp-hist-ev', empleadoId], 'prp_empleado_evaluaciones', f, o)
  const qV = useVista(['emp-hist-vac', empleadoId], 'prp_vacaciones_detalle', f, o)
  const qI = useVista(['emp-hist-inc', empleadoId], 'prp_incidencias_rh', f, o)
  const qD = useVista(['emp-hist-doc', empleadoId], 'prp_empleado_documentos', f, o)
  const qM = useVista(['emp-hist-com', empleadoId], 'prp_comisiones', f, o)
  const cargando = [qH, qS, qC, qK, qE, qV, qI, qD, qM].some(q => q.isLoading)
  const eventos = useMemo(() => {
    const ev = []
    const d10 = x => String(x).slice(0, 10)
    for (const h of qH.data ?? []) ev.push({ f: d10(h.fecha), t: h.tipo, titulo: h.descripcion, det: h.valor_anterior || h.valor_nuevo ? `${h.valor_anterior ?? '—'} → ${h.valor_nuevo ?? '—'}` : null })
    for (const s of qS.data ?? []) if (s.tipo !== 'alta') ev.push({ f: d10(s.fecha_inicio), t: 'sueldo', titulo: `Sueldo: ${moneda(s.sueldo_anterior)} → ${moneda(s.monto)}`, det: s.motivo })
    for (const c of qC.data ?? []) ev.push({ f: d10(c.fecha_inicio), t: 'contrato', titulo: `Firma contrato ${c.folio ?? ''}: ${TIPO_CONTRATO[c.tipo] ?? c.tipo}`, det: c.fecha_fin ? `Vigente hasta ${fecha(c.fecha_fin)}` : 'Sin vencimiento', doc: c.documento_path, docId: c.documento_id })
    for (const k of qK.data ?? []) ev.push({ f: d10(k.fecha_inicio), t: 'curso', titulo: `${k.estado === 'programada' ? 'Programado' : 'Curso'}: ${k.curso}`, det: [k.institucion, k.horas && `${k.horas} h`, k.calificacion != null && `calif. ${Number(k.calificacion).toFixed(0)}`].filter(Boolean).join(' · ') })
    for (const e of qE.data ?? []) ev.push({ f: d10(e.fecha), t: 'evaluacion', titulo: `Evaluación ${e.periodo}: ${Number(e.calificacion).toFixed(1)} (${NIVEL[e.nivel]?.[0] ?? e.nivel})`, det: e.fortalezas })
    for (const v of qV.data ?? []) ev.push({ f: d10(v.fecha_inicio), t: 'vacaciones', titulo: `Vacaciones: ${Number(v.dias)} día(s)`, det: `${fecha(v.fecha_inicio)} – ${fecha(v.fecha_fin)} · ${v.estado}` })
    for (const i of qI.data ?? []) ev.push({ f: d10(i.fecha), t: 'incidencia', titulo: `Incidencia: ${i.tipo ?? i.tipo_descripcion ?? ''}`, det: String(i.motivo ?? '').replace('[semilla-rh] ', '') })
    for (const d of qD.data ?? []) if (d.tipo !== 'contrato') ev.push({ f: d10(d.created_at), t: 'documento', titulo: `Documento: ${nombreDoc(d.tipo)}`, det: d.nombre, doc: d.storage_path, docId: d.id })
    for (const m of qM.data ?? []) ev.push({ f: d10(m.hasta), t: 'comision', titulo: `Comisión de ${nombreMes(d10(m.desde))}: ${moneda(m.comision_total)}`, det: `${m.citas ?? 0} citas · servicios ${moneda(m.ingreso_servicios)} · productos ${moneda(m.venta_productos)}` })
    return ev.sort((a, b) => b.f.localeCompare(a.f))
  }, [qH.data, qS.data, qC.data, qK.data, qE.data, qV.data, qI.data, qD.data, qM.data])
  const visibles = eventos.filter(e => filtro === 'todo' || (GRUPO[e.t] ?? 'laboral') === filtro)
  let anio = null
  return (
    <div className="card">
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {FILTROS.map(([id, l]) => <button key={id} className={`btn sm ${filtro === id ? '' : 'o'}`} onClick={() => setFiltro(id)}>{l}</button>)}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--muted)', alignSelf: 'center' }}>{visibles.length} evento(s)</span>
      </div>
      {cargando ? <div style={{ color: 'var(--muted)' }}>Cargando historial…</div> : !visibles.length ? <div style={{ color: 'var(--muted)' }}>Sin eventos.</div> :
        <div style={{ position: 'relative', paddingLeft: 26 }}>
          <div style={{ position: 'absolute', left: 10, top: 4, bottom: 4, width: 2, background: 'var(--border)' }} />
          {visibles.map((e, i) => {
            const [I, col] = ICONO[e.t] ?? ICONO.otro
            const a = e.f.slice(0, 4), cabecera = a !== anio; anio = a
            return (
              <div key={i}>
                {cabecera && <div style={{ fontWeight: 800, fontSize: 13, margin: '10px 0 6px -26px', color: 'var(--accent-dark, #5A4080)' }}>{a}</div>}
                <div style={{ position: 'relative', padding: '5px 0 9px' }}>
                  <div style={{ position: 'absolute', left: -25, top: 5, width: 20, height: 20, borderRadius: '50%', background: 'var(--surface, white)', border: `2px solid ${col}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><I size={11} color={col} /></div>
                  <div style={{ fontSize: 12.5 }}><b>{e.titulo}</b> <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>· {fecha(e.f)}</span></div>
                  {e.det && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{e.det}</div>}
                  {e.doc && <button className="btn ghost sm" style={{ padding: '1px 6px', marginTop: 2 }} onClick={() => abrirDocumento(e.doc, e.docId)}><FileText size={11} style={{ verticalAlign: -2 }} /> Abrir</button>}
                </div>
              </div>)
          })}
        </div>}
    </div>
  )
}

// ───────────── Resumen ─────────────
export function Resumen({ e, x, irA }) {
  const o = { conSede: false }
  const qC = useVista(['emp-res-ctr', e.id], 'prp_empleado_contratos', { filtros: { empleado_id: e.id, estado: 'vigente' }, limite: 1 }, o)
  const qN = useVista(['emp-res-nom', e.id], 'prp_prenomina', { filtros: { empleado_id: e.id }, orden: [{ columna: 'desde', asc: false }], limite: 24 }, o)
  const qM = useVista(['emp-res-com', e.id], 'prp_comisiones', { filtros: { empleado_id: e.id }, orden: [{ columna: 'desde', asc: false }], limite: 12 }, o)
  const qV = useVista(['emp-res-vac', e.id], 'prp_vacaciones_anio', { filtros: { empleado_id: e.id }, orden: [{ columna: 'anio', asc: false }], limite: 1 }, o)
  const qE = useVista(['emp-res-ev', e.id], 'prp_empleado_evaluaciones', { filtros: { empleado_id: e.id }, orden: [{ columna: 'fecha', asc: false }], limite: 1 }, o)
  const qD = useVista(['emp-res-doc', e.id], 'prp_empleado_documentos', { filtros: { empleado_id: e.id } }, o)
  const qI = useVista(['emp-res-inc', e.id], 'prp_incidencias_rh', { filtros: { empleado_id: e.id, fecha: { gte: new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10) } } }, o)
  const c = qC.data?.[0], vac = qV.data?.[0], ev = qE.data?.[0]
  const nom = qN.data ?? [], com = qM.data ?? []
  const ingreso12 = nom.reduce((s, r) => s + Number(r.neto), 0)
  const edad = e.fecha_nacimiento ? Math.floor((Date.now() - new Date(`${e.fecha_nacimiento}T12:00:00`)) / (365.25 * 864e5)) : null
  const proximas = [
    e.fecha_nacimiento && (() => { const h = new Date(); const cumple = new Date(`${h.getFullYear()}-${String(e.fecha_nacimiento).slice(5, 10)}T12:00:00`); if (cumple < h) cumple.setFullYear(h.getFullYear() + 1); return { f: cumple.toISOString().slice(0, 10), l: `Cumpleaños (${edad + 1} años)` } })(),
    e.fecha_ingreso && (() => { const h = new Date(); const a = new Date(`${h.getFullYear()}-${String(e.fecha_ingreso).slice(5, 10)}T12:00:00`); if (a < h) a.setFullYear(h.getFullYear() + 1); return { f: a.toISOString().slice(0, 10), l: `Aniversario (${a.getFullYear() - Number(String(e.fecha_ingreso).slice(0, 4))} años) · revisión de sueldo` } })(),
    c?.fecha_fin && { f: String(c.fecha_fin).slice(0, 10), l: `Vence contrato ${c.folio}` },
    ...(qD.data ?? []).filter(d => d.vence_el).map(d => ({ f: String(d.vence_el).slice(0, 10), l: `Vence ${nombreDoc(d.tipo)}${d.vencido ? ' (VENCIDO)' : ''}`, mal: d.vencido })),
  ].filter(Boolean).sort((a, b) => a.f.localeCompare(b.f)).slice(0, 6)
  return (
    <>
      <div className="grid-kpis">
        <KPICard title="Antigüedad" value={e.antiguedad_anios != null ? `${e.antiguedad_anios} año(s)` : '—'} subtitle={`Desde ${fecha(e.fecha_ingreso)}`} />
        <KPICard title="Neto últimas 24 quincenas" value={moneda(ingreso12)} subtitle={`${nom.length} recibos`} color="var(--green)" loading={qN.isLoading} />
        <KPICard title="Comisión últimos 12 meses" value={moneda(com.reduce((s, m) => s + Number(m.comision_total), 0))} subtitle={com.length ? `Último mes ${moneda(com[0].comision_total)}` : 'Sin comisiones'} loading={qM.isLoading} />
        <KPICard title="Vacaciones disponibles" value={vac ? `${Number(vac.dias_disponibles)} días` : e.esquema_contratacion === 'honorarios' ? 'No aplica' : '—'} subtitle={vac ? `${vac.anio}: ${Number(vac.dias_tomados)} de ${Number(vac.dias_derecho)} tomados` : 'Honorarios'} loading={qV.isLoading} />
      </div>
      <div className="grid2">
        <div className="card"><h3>Datos generales</h3>
          <Dato k="Nombre completo" v={e.nombre_completo} /><Dato k="Nacimiento" v={e.fecha_nacimiento ? `${fecha(e.fecha_nacimiento)} · ${edad} años · ${e.lugar_nacimiento ?? ''}` : null} />
          <Dato k="Estado civil" v={e.estado_civil} /><Dato k="Escolaridad" v={e.escolaridad} /><Dato k="RFC · CURP" v={[e.rfc, e.curp].filter(Boolean).join(' · ') || null} />
          <Dato k="Celular" v={e.telefono} /><Dato k="Correo" v={e.email} />
          <button className="btn ghost sm" onClick={() => irA('datos')}>Ver datos personales completos</button>
        </div>
        <div className="card"><h3>Contrato vigente</h3>
          {c ? <><Dato k="Tipo" v={TIPO_CONTRATO[c.tipo] ?? c.tipo} /><Dato k="Folio" v={c.folio} /><Dato k="Vigencia" v={`${fecha(c.fecha_inicio)} – ${c.fecha_fin ? fecha(c.fecha_fin) : 'sin vencimiento'}`} />
            <Dato k="Sueldo actual" v={`${moneda(e.salario_periodo)} ${e.periodicidad_pago}${Number(e.bono_periodo) ? ` + bono ${moneda(e.bono_periodo)}` : ''}`} /><Dato k="Comisiones" v={c.comisiones} /><Dato k="Jornada" v={c.jornada} />
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>{c.documento_path && <button className="btn o sm" onClick={() => abrirDocumento(c.documento_path, c.documento_id, { contrato: c.folio })}><FileText size={12} style={{ verticalAlign: -2 }} /> Ver contrato firmado</button>}<button className="btn ghost sm" onClick={() => irA('contrato')}>Historial de contratos y sueldo</button></div></>
            : <div style={{ color: 'var(--muted)', fontSize: 13 }}>Sin contrato registrado. <button className="btn ghost sm" onClick={() => irA('documentos')}>Subir contrato</button></div>}
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 14 }}>
        <div className="card"><h3>Próximas fechas</h3>
          {proximas.length ? proximas.map((p, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, padding: '5px 0', borderBottom: '1px solid var(--border)', color: p.mal ? 'var(--red)' : undefined }}><span>{p.l}</span><b>{fecha(p.f)}</b></div>) : <div style={{ color: 'var(--muted)' }}>Sin fechas próximas.</div>}
        </div>
        <div className="card"><h3>Desempeño y asistencia</h3>
          <Dato k="Última evaluación" v={ev ? `${Number(ev.calificacion).toFixed(1)} · ${NIVEL[ev.nivel]?.[0] ?? ev.nivel} (${ev.periodo})` : null} />
          <Dato k="Incidencias (90 días)" v={qI.data ? `${qI.data.length}` : null} />
          <Dato k="Expediente" v={x ? `${x.datos_presentes}/${x.datos_total} datos · ${x.documentos_presentes}/${x.documentos_total} documentos obligatorios` : null} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}><button className="btn ghost sm" onClick={() => irA('evaluaciones')}>Evaluaciones</button><button className="btn ghost sm" onClick={() => irA('historial')}>Historia completa</button></div>
        </div>
      </div>
    </>
  )
}
