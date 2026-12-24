// Estados financieros de la organización, armados con lo que ya registra el sistema (gerenciales, no contables ni fiscales):
//   resultadosAnuales: estado de resultados del año, mes por mes (filas de prp_edr, importes sin IVA).
//   flujoAnual: entradas y salidas de dinero por mes (cobros y gastos con IVA, por fecha de pago).
//   posicion: lo que se tiene y lo que se debe hoy.
import { SECCIONES_EDR } from './edr.js'

const r2 = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100
const n = v => Number(v) || 0
const ceros = () => Array(12).fill(0)
const suma = a => r2(a.reduce((x, y) => x + y, 0))

export function resultadosAnuales(filas) {
  const secciones = SECCIONES_EDR.map(s => {
    const m = new Map()
    for (const f of filas ?? []) {
      if (f.renglon_tipo !== s.tipo) continue
      const x = m.get(f.renglon_clave) ?? { clave: f.renglon_clave, nombre: f.renglon_nombre, orden: n(f.orden), meses: ceros() }
      x.meses[f.mes - 1] = r2(x.meses[f.mes - 1] + n(f.real_importe)); m.set(f.renglon_clave, x)
    }
    const fs = [...m.values()].sort((a, b) => a.orden - b.orden).map(x => ({ ...x, total: suma(x.meses) }))
    const meses = ceros().map((_, i) => suma(fs.map(f => f.meses[i])))
    return { ...s, filas: fs, meses, total: suma(meses) }
  })
  const t = tipo => secciones.find(s => s.tipo === tipo)
  const utilidad = ceros().map((_, i) => r2(t('ingreso').meses[i] - t('gasto').meses[i] - t('fijo').meses[i]))
  const margen = utilidad.map((u, i) => (t('ingreso').meses[i] > 0 ? Math.round((u / t('ingreso').meses[i]) * 1000) / 10 : null))
  const total = suma(utilidad)
  return { secciones, utilidad, margen, utilidadTotal: total, margenTotal: t('ingreso').total > 0 ? Math.round((total / t('ingreso').total) * 1000) / 10 : null }
}

function porMes(filas, fecha, importe, etiqueta) {
  const m = new Map()
  for (const f of filas ?? []) {
    const mes = Number(String(fecha(f) ?? '').slice(5, 7))
    if (!mes) continue
    const k = etiqueta(f) || 'Sin clasificar'
    const x = m.get(k) ?? { clave: k, nombre: k, meses: ceros() }
    x.meses[mes - 1] = r2(x.meses[mes - 1] + n(importe(f))); m.set(k, x)
  }
  const fs = [...m.values()].map(x => ({ ...x, total: suma(x.meses) })).sort((a, b) => b.total - a.total)
  const meses = ceros().map((_, i) => suma(fs.map(f => f.meses[i])))
  return { filas: fs, meses, total: suma(meses) }
}
export function flujoAnual(ingresos, gastos) {
  const entradas = porMes(ingresos, f => f.fecha_pago, f => f.importe_neto, f => f.forma_pago)
  const salidas = porMes(gastos.filter(g => g.estado !== 'anulado'), f => f.fecha, f => f.total, f => f.grupo_nombre)
  const neto = entradas.meses.map((e, i) => r2(e - salidas.meses[i]))
  let a = 0
  return { entradas, salidas, neto, acumulado: neto.map(x => (a = r2(a + x))), netoTotal: suma(neto) }
}

/** Posición de hoy. cuentas: cuentas_bancarias; movimientos: movimientos_bancarios; kpis: prp_kpis_finanzas (una por sucursal). */
export function posicion({ cuentas = [], movimientos = [], kpis = [], porCobrarTickets = [], monedero = [], anticipos = [] }) {
  const de = Object.fromEntries(cuentas.filter(c => c.activa !== false).map(c => [c.id, { ...c, saldo: n(c.saldo_inicial) }]))
  for (const m of movimientos) if (de[m.cuenta_id]) de[m.cuenta_id].saldo += n(m.monto)
  const bancos = Object.values(de).filter(c => (c.moneda ?? 'MXN') === 'MXN').map(c => ({ nombre: `${c.banco} · ${c.alias} ··${c.terminacion}`, importe: r2(c.saldo) }))
  const k = campo => suma(kpis.map(x => n(x[campo])))
  const activos = [...bancos, { nombre: 'Inventario (a costo)', importe: k('valor_inventario') }, { nombre: 'Cuentas por cobrar', importe: k('por_cobrar') },
    { nombre: 'Saldos de tickets con anticipo', importe: suma(porCobrarTickets.map(x => n(x.saldo))) }]
  const pasivos = [{ nombre: 'Cuentas por pagar a proveedores', importe: k('por_pagar') }, { nombre: 'Monedero de clientes', importe: suma(monedero.map(x => n(x.saldo))) },
    { nombre: 'Anticipos cobrados sin aplicar', importe: suma(anticipos.filter(a => a.estado === 'pagado').map(a => n(a.monto))) }]
  const totalActivos = suma(activos.map(a => a.importe)), totalPasivos = suma(pasivos.map(a => a.importe))
  return { activos, pasivos, totalActivos, totalPasivos, diferencia: r2(totalActivos - totalPasivos), otrasMonedas: Object.values(de).filter(c => c.moneda && c.moneda !== 'MXN').length }
}
