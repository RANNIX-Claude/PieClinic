// Analítica de personal (/rh/analitica y vista «Analítica» de Personal): personal, asistencia, checadas, nómina, incidencias, vacaciones y documentos.
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../../../context/AppContext'
import { moneda, fecha, hora } from '../../../../lib/formato'
import { diaSemanaDe, dimsTiempo, rango } from '../../../../lib/analitica'
import Analitica from '../../../../components/ui/Analitica'
import { useVista, etiquetaPuesto, nombreDoc, OBLIGATORIOS } from '../comun'

const n = v => Number(v) || 0
const AL_MES = { semanal: 52 / 12, quincenal: 2, mensual: 1 }
const esquema = v => (v === 'nomina' ? 'Nómina' : v ? 'Honorarios' : null)
const alMes = e => n(e.salario_periodo) * (AL_MES[e.periodicidad_pago] ?? 1)
const edad = f => (f ? Math.floor((Date.now() - new Date(`${f}T12:00:00`)) / 31557600000) : null)
const suma = (k, label, v, tipo = 'num') => ({ k, label, tipo, agg: 'suma', v })
const cuenta = (k, label, v) => ({ k, label, tipo: 'num', agg: 'contar', v })
const personas = { k: 'personas', label: 'Personas', tipo: 'num', agg: 'distintos', v: r => r.empleado_id }
const der = (key, label, dinero) => ({ key, label, align: 'right', valor: r => n(r[key]), ...(dinero ? { render: r => moneda(r[key]) } : {}) })
const colNombre = { key: 'nombre_completo', label: 'Empleado' }, colSede = { key: 'sucursal', label: 'Sucursal' }
const ord = { orden: { columna: 'id' }, limite: 40000 }

export default function AnaliticaRH() {
  const nav = useNavigate()
  const { sedes, sedeActivaId } = useApp()
  const emp = useVista('an-emp', 'prp_empleados', ord)
  const exp = useVista('expedientes', 'prp_expediente_empleado', { limite: 1000 }, { conSede: false })
  const asi = useVista('an-asi', 'prp_asistencia', ord)
  const che = useVista('an-che', 'prp_checadas', ord)
  const nom = useVista('an-nom', 'prp_prenomina', ord)
  const inc = useVista('an-inc', 'prp_incidencias_rh', ord)
  const vac = useVista('an-vac', 'prp_vacaciones_detalle', ord)
  const doc = useVista('an-doc', 'prp_empleado_documentos', ord, { conSede: false })

  const temas = useMemo(() => {
    const sede = Object.fromEntries(sedes.map(s => [s.id, s.nombre]))
    const de = Object.fromEntries((emp.data ?? []).map(e => [e.id, e]))
    const ex = Object.fromEntries((exp.data ?? []).map(e => [e.empleado_id, e]))
    // la sucursal es la del registro (dónde pasó); en documentos, la de contrato
    const con = q => (q.data ?? []).map(r => { const e = de[r.empleado_id]; return { ...r, sucursal: sede[r.sede_id] ?? e?.sede_nombre, puesto: r.puesto ?? e?.puesto, nombre_completo: r.nombre_completo ?? e?.nombre_completo, supervisor: e?.supervisor } })
    const est = q => ({ cargando: q.isLoading || emp.isLoading, error: q.error ?? emp.error })
    const base = [{ k: 'sucursal', label: 'Sucursal', v: r => r.sucursal }, { k: 'puesto', label: 'Puesto', v: r => (r.puesto ? etiquetaPuesto(r.puesto) : null) }, { k: 'persona', label: 'Empleado', v: r => r.nombre_completo }, { k: 'supervisor', label: 'Supervisor', v: r => r.supervisor }]
    const abrir = r => r.empleado_id && nav(`/rh/empleado/${r.empleado_id}`)
    const personal = (emp.data ?? []).map(e => ({ ...e, empleado_id: e.id, sucursal: e.sede_nombre, x: ex[e.id] }))
    const documentos = con(doc).filter(r => de[r.empleado_id] || !sedeActivaId)
    return [
      { id: 'personal', label: 'Personal', datos: personal, cargando: emp.isLoading || exp.isLoading, error: emp.error ?? exp.error, fecha: r => r.fecha_ingreso, abrir, inicio: { fila1: 'sucursal', fila2: 'puesto' },
        ayuda: 'El periodo filtra por fecha de ingreso. Sueldo y bono son los vigentes, llevados a mes.',
        dimensiones: [...base, { k: 'estado', label: 'Estatus', v: r => r.estado }, { k: 'esquema', label: 'Esquema', v: r => esquema(r.esquema_contratacion) }, { k: 'jornada', label: 'Jornada', v: r => r.tipo_jornada }, { k: 'pago', label: 'Periodicidad de pago', v: r => r.periodicidad_pago },
          { k: 'antig', label: 'Antigüedad', v: r => rango([1, 3, 5, 10], x => `${x} años`)(r.antiguedad_anios) }, { k: 'edad', label: 'Edad', v: r => rango([25, 35, 45, 55], x => `${x} años`)(edad(r.fecha_nacimiento)) }, { k: 'sueldo', label: 'Rango de sueldo al mes', v: r => rango([8000, 12000, 18000, 30000], x => `$${x.toLocaleString('es-MX')}`)(alMes(r)) },
          { k: 'escolaridad', label: 'Escolaridad', v: r => r.escolaridad }, { k: 'civil', label: 'Estado civil', v: r => r.estado_civil }, { k: 'motivo', label: 'Motivo de baja', v: r => r.motivo_baja }, { k: 'banco', label: 'Banco', v: r => r.banco }, { k: 'sesion', label: '¿Usa el sistema?', v: r => !!r.tiene_sesion }, ...dimsTiempo(r => r.fecha_ingreso, ' de ingreso')],
        medidas: [cuenta('n', 'Personas'), cuenta('activos', 'Activos', r => r.estado === 'activo'), cuenta('bajas', 'Bajas', r => r.estado === 'baja'), suma('sueldo', 'Sueldo al mes', alMes, 'moneda'), { k: 'prom', label: 'Sueldo promedio', tipo: 'moneda', agg: 'prom', v: alMes }, suma('bono', 'Bono al mes', r => n(r.bono_periodo) * (AL_MES[r.periodicidad_pago] ?? 1), 'moneda'),
          { k: 'antig', label: 'Antigüedad promedio (años)', tipo: 'num', agg: 'prom', v: r => r.antiguedad_anios }, cuenta('incompletos', 'Expedientes incompletos', r => !r.x || n(r.x.documentos_presentes) < n(r.x.documentos_total))],
        detalle: [{ key: 'numero_empleado', label: 'No.' }, colNombre, { key: 'puesto', label: 'Puesto', valor: r => etiquetaPuesto(r.puesto) }, colSede, { key: 'estado', label: 'Estatus' }, { key: 'fecha_ingreso', label: 'Ingreso', render: r => fecha(r.fecha_ingreso) }, der('salario_periodo', 'Sueldo por periodo', true)] },
      { id: 'asistencia', label: 'Asistencia', datos: con(asi), ...est(asi), fecha: r => r.fecha, abrir, inicio: { fila1: 'persona', columna: 'estado', medida: 'n' },
        dimensiones: [...base, { k: 'estado', label: 'Resultado del día', v: r => r.estado }, ...dimsTiempo(r => r.fecha), { k: 'dia', label: 'Día de la semana', v: r => diaSemanaDe(r.fecha) }, { k: 'fecha', label: 'Fecha', v: r => r.fecha }, { k: 'fuente', label: 'Fuente', v: r => r.fuente }],
        medidas: [cuenta('n', 'Días'), cuenta('asist', 'Asistencias', r => ['presente', 'retardo'].includes(r.estado)), cuenta('ret', 'Retardos', r => r.estado === 'retardo'), cuenta('fal', 'Faltas', r => r.estado === 'falta'), suma('min', 'Minutos de retardo', r => r.minutos_retardo), { k: 'horas', label: 'Horas trabajadas', tipo: 'horas', agg: 'suma', v: r => r.horas }, { k: 'prom', label: 'Horas por día', tipo: 'horas', agg: 'prom', v: r => r.horas },
          { k: 'pctret', label: '% de retardos', tipo: 'pct', agg: 'calc', calc: o => (o.asist ? (o.ret / o.asist) * 100 : null) }, { k: 'pctfal', label: '% de faltas', tipo: 'pct', agg: 'calc', calc: o => (o.asist + o.fal ? (o.fal / (o.asist + o.fal)) * 100 : null) }, personas],
        detalle: [{ key: 'fecha', label: 'Fecha', render: r => fecha(r.fecha) }, colNombre, colSede, { key: 'estado', label: 'Resultado' }, { key: 'hora_entrada', label: 'Entrada', render: r => (r.hora_entrada ? hora(r.hora_entrada) : '—') }, { key: 'hora_salida', label: 'Salida', render: r => (r.hora_salida ? hora(r.hora_salida) : '—') }, der('horas', 'Horas'), der('minutos_retardo', 'Min. de retardo')] },
      { id: 'checadas', label: 'Checadas', datos: con(che), ...est(che), fecha: r => r.fecha, abrir, inicio: { fila1: 'sucursal', columna: 'operacion' },
        dimensiones: [...base, { k: 'operacion', label: 'Entrada o salida', v: r => r.operacion }, { k: 'origen', label: 'Origen', v: r => r.origen }, ...dimsTiempo(r => r.fecha), { k: 'dia', label: 'Día de la semana', v: r => diaSemanaDe(r.fecha) }, { k: 'zona', label: '¿Fuera de zona?', v: r => !!r.fuera_de_zona }, { k: 'gps', label: '¿Sin ubicación?', v: r => !!r.sin_ubicacion }, { k: 'dif', label: '¿Enviada después?', v: r => !!r.diferida }],
        medidas: [cuenta('n', 'Checadas'), cuenta('fuera', 'Fuera de zona', r => r.fuera_de_zona), cuenta('sin', 'Sin ubicación', r => r.sin_ubicacion), { k: 'dist', label: 'Distancia promedio (m)', tipo: 'num', agg: 'prom', v: r => r.distancia_m }, personas],
        detalle: [{ key: 'fecha_hora', label: 'Fecha y hora', render: r => `${fecha(r.fecha)} ${hora(r.fecha_hora)}` }, colNombre, colSede, { key: 'operacion', label: 'Operación' }, { key: 'origen', label: 'Origen' }] },
      { id: 'nomina', label: 'Nómina', datos: con(nom), ...est(nom), fecha: r => r.hasta, abrir, inicio: { fila1: 'sucursal', fila2: 'persona', medida: 'neto' },
        dimensiones: [...base, { k: 'esquema', label: 'Esquema', v: r => esquema(r.esquema_contratacion) }, { k: 'periodo', label: 'Periodo', v: r => `${r.desde} a ${r.hasta}` }, { k: 'estado', label: 'Estatus del periodo', v: r => r.periodo_estado }, ...dimsTiempo(r => r.hasta), { k: 'firmado', label: '¿Recibo firmado?', v: r => !!r.recibo_firmado }],
        medidas: [suma('neto', 'Neto', r => r.neto, 'moneda'), suma('perc', 'Percepciones', r => r.percepcion_total, 'moneda'), suma('sueldo', 'Sueldo', r => r.salario_periodo, 'moneda'), suma('com', 'Comisiones', r => r.comision, 'moneda'), suma('bono', 'Bonos', r => r.bono, 'moneda'), suma('ded', 'Deducciones', r => r.deduccion_total, 'moneda'), suma('imss', 'IMSS', r => r.imss, 'moneda'), suma('isr', 'ISR', r => r.isr, 'moneda'), suma('incid', 'Descuento por incidencias', r => r.desc_incidencias, 'moneda'),
          suma('dias', 'Días trabajados', r => r.dias_trabajados), { k: 'prom', label: 'Neto promedio por recibo', tipo: 'moneda', agg: 'prom', v: r => r.neto }, cuenta('n', 'Recibos'), personas],
        detalle: [{ key: 'periodo', label: 'Periodo', valor: r => r.hasta, render: r => `${fecha(r.desde)} – ${fecha(r.hasta)}` }, colNombre, colSede, der('percepcion_total', 'Percepciones', true), der('deduccion_total', 'Deducciones', true), der('neto', 'Neto', true)] },
      { id: 'incidencias', label: 'Incidencias', datos: con(inc), ...est(inc), fecha: r => r.fecha, abrir, inicio: { fila1: 'tipo', fila2: 'persona' },
        dimensiones: [...base, { k: 'tipo', label: 'Tipo', v: r => r.tipo }, { k: 'estado', label: 'Estatus', v: r => r.estado }, { k: 'desc', label: '¿Descuenta?', v: r => !!r.descuenta }, ...dimsTiempo(r => r.fecha), { k: 'dia', label: 'Día de la semana', v: r => diaSemanaDe(r.fecha) }],
        medidas: [cuenta('n', 'Incidencias'), suma('dias', 'Días', r => r.dias), suma('monto', 'Monto', r => r.monto, 'moneda'), personas],
        detalle: [{ key: 'fecha', label: 'Fecha', render: r => fecha(r.fecha) }, colNombre, colSede, { key: 'tipo', label: 'Tipo' }, der('dias', 'Días'), der('monto', 'Monto', true), { key: 'motivo', label: 'Motivo' }] },
      { id: 'vacaciones', label: 'Vacaciones', datos: con(vac), ...est(vac), fecha: r => r.fecha_inicio, abrir, inicio: { fila1: 'persona' },
        dimensiones: [...base, { k: 'estado', label: 'Estatus', v: r => r.estado }, { k: 'ciclo', label: 'Año al que corresponden', v: r => r.anio }, ...dimsTiempo(r => r.fecha_inicio)],
        medidas: [suma('dias', 'Días', r => r.dias), suma('monto', 'Monto', r => r.monto, 'moneda'), suma('prima', 'Prima vacacional', r => r.prima, 'moneda'), cuenta('n', 'Solicitudes'), personas],
        detalle: [{ key: 'fecha_inicio', label: 'Del', render: r => fecha(r.fecha_inicio) }, { key: 'fecha_fin', label: 'Al', render: r => fecha(r.fecha_fin) }, colNombre, colSede, der('dias', 'Días'), { key: 'estado', label: 'Estatus' }] },
      { id: 'documentos', label: 'Documentos', datos: documentos, ...est(doc), fecha: r => r.created_at, abrir, inicio: { fila1: 'tipo' },
        dimensiones: [...base, { k: 'tipo', label: 'Tipo de documento', v: r => nombreDoc(r.tipo) }, { k: 'oblig', label: '¿Obligatorio?', v: r => OBLIGATORIOS.includes(r.tipo) }, { k: 'vencido', label: '¿Vencido?', v: r => !!r.vencido }, { k: 'vence', label: 'Mes en que vence', v: r => dimsTiempo(x => x.vence_el)[0].v(r) }, ...dimsTiempo(r => r.created_at, ' en que se subió')],
        medidas: [cuenta('n', 'Documentos'), cuenta('venc', 'Vencidos', r => r.vencido), personas],
        detalle: [colNombre, colSede, { key: 'tipo', label: 'Tipo', valor: r => nombreDoc(r.tipo) }, { key: 'nombre', label: 'Archivo' }, { key: 'vence_el', label: 'Vence', render: r => (r.vence_el ? fecha(r.vence_el) : '—') }] },
    ]
  }, [sedes, sedeActivaId, nav, ...[emp, exp, asi, che, nom, inc, vac, doc].flatMap(q => [q.data, q.isLoading, q.error])])   // eslint-disable-line react-hooks/exhaustive-deps
  return <Analitica temas={temas} nombre="personal" />
}
