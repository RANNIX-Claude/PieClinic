// Analítica de gastos (/gastos/analitica y vista «Analítica» de Gastos): gastos capturados y renglones del estado de resultados.
import { useMemo } from 'react'
import { moneda, fecha } from '../../lib/formato'
import { diaSemanaDe, dimsTiempo, rango } from '../../lib/analitica'
import Analitica from '../../components/ui/Analitica'
import { useVista } from './componentes/comunes.jsx'
import { MESES } from '../../lib/finanzas/constantes.js'

const METODO = { efectivo_fondo: 'Efectivo (fondo)', tarjeta_clinica: 'Tarjeta de la clínica', transferencia: 'Transferencia', pagado_por_empleado: 'Pagado por empleado', efectivo_caja: 'Efectivo de caja', cheque: 'Cheque' }
const ORIGEN = { manual: 'Capturado a mano', nomina: 'Nómina', compra: 'Pago a proveedor', compras: 'Pago a proveedor', caja: 'Caja' }
const TIPO = { ingreso: '1 Ingreso', gasto: '2 Gasto variable', fijo: '3 Gasto fijo', memo: '4 IVA (informativo)' }
const n = v => Number(v) || 0
const der = (key, label, fn) => ({ key, label, align: 'right', valor: r => n(fn(r)), render: r => moneda(fn(r)) })

export default function AnaliticaGastos() {
  const g = useVista('an-gastos', 'prp_gastos', { filtros: { estado: 'guardado' }, orden: { columna: 'id' }, limite: 40000 })
  const e = useVista('an-edr', 'prp_edr', { orden: { columna: 'id' }, limite: 20000 })
  const temas = useMemo(() => [
    { id: 'gastos', label: 'Gastos', datos: g.filas, cargando: g.cargando, error: g.error, fecha: r => r.fecha, inicio: { fila1: 'grupo', fila2: 'concepto' },
      dimensiones: [{ k: 'grupo', label: 'Grupo', v: r => r.grupo_nombre }, { k: 'concepto', label: 'Concepto', v: r => r.concepto_nombre }, { k: 'renglon', label: 'Renglón del estado de resultados', v: r => r.renglon_nombre }, { k: 'tipo', label: 'Fijo o variable', v: r => ({ fijo: 'Fijo', gasto: 'Variable' })[r.renglon_tipo] },
        { k: 'sucursal', label: 'Sucursal', v: r => (r.compartido ? 'Compartido (clínica)' : r.sede_nombre) }, { k: 'proveedor', label: 'Proveedor', v: r => r.proveedor_nombre }, ...dimsTiempo(r => r.fecha), { k: 'dia', label: 'Día de la semana', v: r => diaSemanaDe(r.fecha) },
        { k: 'metodo', label: 'Método de pago', v: r => METODO[r.metodo_pago] ?? r.metodo_pago }, { k: 'origen', label: 'De dónde viene', v: r => ORIGEN[r.origen_modulo] ?? r.origen_modulo }, { k: 'comp', label: '¿Con factura?', v: r => !!r.comprobante_ok }, { k: 'recurrente', label: '¿Es gasto fijo programado?', v: r => !!r.recurrente_id },
        { k: 'monto', label: 'Rango de importe', v: r => rango([500, 2000, 10000, 50000], x => `$${x.toLocaleString('es-MX')}`)(r.total) }],
      medidas: [{ k: 'total', label: 'Total con IVA', tipo: 'moneda', agg: 'suma', v: r => r.total }, { k: 'subtotal', label: 'Sin IVA', tipo: 'moneda', agg: 'suma', v: r => r.subtotal }, { k: 'iva', label: 'IVA', tipo: 'moneda', agg: 'suma', v: r => r.iva }, { k: 'n', label: 'Gastos', tipo: 'num', agg: 'contar' },
        { k: 'prom', label: 'Gasto promedio', tipo: 'moneda', agg: 'prom', v: r => r.total }, { k: 'max', label: 'Gasto más alto', tipo: 'moneda', agg: 'max', v: r => r.total }, { k: 'provs', label: 'Proveedores', tipo: 'num', agg: 'distintos', v: r => r.proveedor_nombre },
        { k: 'sinfac', label: 'Sin factura', tipo: 'num', agg: 'contar', v: r => !r.comprobante_ok }],
      detalle: [{ key: 'fecha', label: 'Fecha', render: r => fecha(r.fecha) }, { key: 'grupo_nombre', label: 'Grupo' }, { key: 'concepto_nombre', label: 'Concepto', render: r => r.concepto_nombre ?? '—' }, { key: 'proveedor_nombre', label: 'Proveedor', render: r => r.proveedor_nombre ?? '—' }, { key: 'sede', label: 'Sucursal', valor: r => (r.compartido ? 'Compartido' : r.sede_nombre) }, { key: 'descripcion', label: 'Descripción', render: r => r.descripcion ?? '—' }, der('total', 'Total', r => r.total)] },
    { id: 'resultados', label: 'Estado de resultados', datos: e.filas, cargando: e.cargando, error: e.error, inicio: { fila1: 'tipo', fila2: 'renglon' },
      dimensiones: [{ k: 'tipo', label: 'Sección', v: r => TIPO[r.renglon_tipo] }, { k: 'renglon', label: 'Renglón', v: r => r.renglon_nombre }, { k: 'sucursal', label: 'Sucursal', v: r => r.sede_nombre }, { k: 'mes', label: 'Mes', v: r => `${r.anio}-${String(r.mes).padStart(2, '0')} ${MESES[r.mes - 1].slice(0, 3)}` }, { k: 'anio', label: 'Año', v: r => r.anio }],
      medidas: [{ k: 'real', label: 'Real', tipo: 'moneda', agg: 'suma', v: r => r.real_importe }, { k: 'proy', label: 'Proyectado', tipo: 'moneda', agg: 'suma', v: r => r.proy_importe }, { k: 'dif', label: 'Diferencia', tipo: 'moneda', agg: 'calc', calc: o => o.real - o.proy }, { k: 'cump', label: 'Real contra proyectado', tipo: 'pct', agg: 'calc', calc: o => (o.proy ? (o.real / o.proy) * 100 : null) }, { k: 'ajustes', label: 'Ajustes', tipo: 'moneda', agg: 'suma', v: r => r.real_ajustes }],
      ayuda: 'El total suma ingresos y gastos juntos: agrupa o filtra por Sección para leerlo.',
      detalle: [{ key: 'mes', label: 'Mes', valor: r => `${r.anio}-${String(r.mes).padStart(2, '0')}` }, { key: 'sede_nombre', label: 'Sucursal' }, { key: 'renglon_nombre', label: 'Renglón' }, der('real_importe', 'Real', r => r.real_importe), der('proy_importe', 'Proyectado', r => r.proy_importe)] },
  ], [g.filas, g.cargando, g.error, e.filas, e.cargando, e.error])
  return <Analitica temas={temas} nombre="gastos" />
}
