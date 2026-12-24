// Temas de la analítica de proveedores: qué se compró, facturas, pagos, saldos, lotes por vencer y el catálogo de proveedores.
// Cada tema declara sus dimensiones (por qué se agrupa) y métricas (qué se mide); la tabla dinámica es components/ui/Analitica.jsx.
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { moneda, fecha } from '../../../lib/formato'
import { dimsTiempo, rango } from '../../../lib/analitica'
import { SITUACION, textoDias } from '../../../lib/plataforma/lotesCompra'
import { useLectura, CATEGORIAS_PROVEEDOR, num, qty } from './comun'

const FUENTE = { xml: 'XML (SAT)', pdf: 'PDF', imagen: 'Foto', excel: 'Excel', manual: 'Captura manual' }
const PAGO = { sin_cuenta: 'Sin cuenta por pagar', programada: 'Por pagar', parcial: 'Pago parcial', vencida: 'Vencida', pagada: 'Pagada', cancelada: 'Cancelada' }
const FORMA = { transferencia: 'Transferencia', cheque: 'Cheque', tarjeta_clinica: 'Tarjeta de la clínica', efectivo_caja: 'Efectivo de caja' }
const cat = c => CATEGORIAS_PROVEEDOR[c] ?? c
const der = (key, label, fn, fmt = moneda) => ({ key, label, align: 'right', valor: r => num(fn(r)), render: r => fmt(fn(r)) })
const f = (key, label, fn = r => r[key]) => ({ key, label, valor: r => fn(r) ?? '', render: r => (fn(r) ? fecha(fn(r)) : '—') })
const suma = (k, label, v, tipo = 'moneda') => ({ k, label, tipo, agg: 'suma', v })
const cuenta = (k, label, v, agg = 'distintos') => ({ k, label, tipo: 'num', agg, v })

/** proveedorId: limita todo a un proveedor (expediente). */
export function useTemasProveedores({ proveedores = [], proveedorId = null } = {}) {
  const nav = useNavigate()
  const fil = proveedorId ? { proveedor_id: proveedorId } : undefined
  const op = { sedeCol: false, filtros: fil, orden: { columna: 'id' }, limite: 20000 }   // con orden: las tandas de 1,000 no se repiten
  const reng = useLectura('an-prov-reng', 'prp_compras_renglones', op)
  const docs = useLectura('an-prov-docs', 'prp_compras_documentos', op)
  const pagos = useLectura('an-prov-pagos', 'prp_egresos_proveedor', op)
  const venc = useLectura('an-prov-venc', 'prp_vencimientos', op)
  const resumen = useLectura('prov-resumen', 'prp_proveedores_resumen', { sedeCol: false, limite: 2000 }, !proveedorId)
  return useMemo(() => {
    const catDe = Object.fromEntries(proveedores.map(p => [p.id, cat(p.categoria)]))
    const cifras = Object.fromEntries(resumen.filas.map(r => [r.proveedor_id, r]))
    const dProv = [{ k: 'proveedor', label: 'Proveedor', v: r => r.proveedor_nombre }, { k: 'giro', label: 'Categoría del proveedor', v: r => (r.proveedor_categoria ? cat(r.proveedor_categoria) : catDe[r.proveedor_id]) }]
    const dSede = { k: 'sucursal', label: 'Sucursal', v: r => r.sede_nombre }
    const base = (x) => ({ datos: x.filas, cargando: x.cargando, error: x.error })
    const verCompra = r => r.documento_id && nav(`/compras/reporte?doc=${r.documento_id}`)
    return [
      { id: 'compras', label: 'Lo que se compró', ...base(reng), fecha: r => r.fecha, ayuda: 'Cada renglón de compra: qué producto, a quién, cuántas piezas y a qué costo. Toca un renglón de la tabla para ver los registros.',
        inicio: proveedorId ? { fila1: 'linea', medida: 'importe' } : { fila1: 'proveedor', medida: 'importe' },
        dimensiones: [...dProv, { k: 'linea', label: 'Línea de producto', v: r => r.linea }, { k: 'marca', label: 'Fabricante (marca)', v: r => r.marca }, { k: 'producto', label: 'Producto', v: r => r.producto_nombre }, dSede, ...dimsTiempo(r => r.fecha),
          { k: 'color', label: 'Color', v: r => r.color }, { k: 'talla', label: 'Talla', v: r => r.talla }, { k: 'fuente', label: 'Origen de la captura', v: r => FUENTE[r.fuente] ?? r.fuente }, { k: 'conlote', label: '¿Con lote o vencimiento?', v: r => !!r.lotes }, { k: 'costo_rango', label: 'Rango de costo', v: r => rango([50, 100, 250, 500, 1000], n => `$${n.toLocaleString('es-MX')}`)(r.costo_unitario) }],
        medidas: [suma('importe', 'Importe sin IVA', r => r.importe), suma('piezas', 'Piezas', r => r.cantidad, 'num'), cuenta('compras', 'Compras', r => r.documento_id), cuenta('productos', 'Productos distintos', r => r.producto_id), cuenta('provs', 'Proveedores', r => r.proveedor_id),
          { k: 'costo', label: 'Costo promedio por pieza', tipo: 'moneda', agg: 'calc', calc: o => (o.piezas ? o.importe / o.piezas : null) }, { k: 'max', label: 'Costo más alto', tipo: 'moneda', agg: 'max', v: r => r.costo_unitario }, suma('desc', 'Descuento', r => r.descuento)],
        detalle: [f('fecha', 'Fecha'), { key: 'folio', label: 'Factura' }, { key: 'proveedor_nombre', label: 'Proveedor' }, { key: 'producto_nombre', label: 'Producto' }, { key: 'sede_nombre', label: 'Sucursal' }, { key: 'lotes_texto', label: 'Lote', render: r => r.lotes_texto ?? '—' }, f('vence', 'Vence'), der('cantidad', 'Piezas', r => r.cantidad, qty), der('costo_unitario', 'Costo', r => r.costo_unitario), der('importe', 'Importe', r => r.importe)], abrir: verCompra },
      { id: 'facturas', label: 'Facturas de compra', ...base(docs), fecha: r => r.fecha, inicio: { fila1: proveedorId ? 'mes' : 'proveedor', medida: 'total' },
        dimensiones: [...dProv, dSede, ...dimsTiempo(r => r.fecha), { k: 'pago', label: 'Estado de pago', v: r => PAGO[r.estado_pago] ?? r.estado_pago }, { k: 'fuente', label: 'Origen de la captura', v: r => FUENTE[r.fuente] ?? r.fuente }, { k: 'monto', label: 'Rango de importe', v: r => rango([1000, 5000, 20000, 50000], n => `$${n.toLocaleString('es-MX')}`)(r.total) }],
        medidas: [suma('total', 'Total con IVA', r => r.total ?? r.subtotal), cuenta('n', 'Facturas', undefined, 'contar'), suma('subtotal', 'Subtotal', r => r.subtotal), suma('iva', 'IVA', r => r.iva), suma('pagado', 'Pagado', r => r.cxp_pagado), suma('saldo', 'Saldo por pagar', r => r.cxp_saldo), suma('piezas', 'Piezas', r => r.piezas, 'num'),
          { k: 'ticket', label: 'Promedio por factura', tipo: 'moneda', agg: 'calc', calc: o => (o.n ? o.total / o.n : null) }],
        detalle: [f('fecha', 'Fecha'), { key: 'folio', label: 'Factura', valor: r => `${r.serie ?? ''}${r.folio ?? ''}` }, { key: 'proveedor_nombre', label: 'Proveedor' }, { key: 'sede_nombre', label: 'Sucursal' }, { key: 'pago', label: 'Pago', valor: r => PAGO[r.estado_pago] ?? r.estado_pago }, der('piezas', 'Piezas', r => r.piezas, qty), der('total', 'Total', r => r.total), der('saldo', 'Saldo', r => r.cxp_saldo)], abrir: r => nav(`/compras/reporte?doc=${r.id}`) },
      { id: 'pagos', label: 'Pagos', ...base(pagos), fecha: r => r.fecha, inicio: { fila1: proveedorId ? 'mes' : 'proveedor', medida: 'monto' },
        dimensiones: [...dProv, ...dimsTiempo(r => r.fecha), { k: 'forma', label: 'Forma de pago', v: r => FORMA[r.forma_pago ?? r.metodo_pago] ?? r.forma_pago ?? r.metodo_pago }, dSede],
        medidas: [suma('monto', 'Pagado', r => r.monto), cuenta('n', 'Pagos', undefined, 'contar'), { k: 'prom', label: 'Pago promedio', tipo: 'moneda', agg: 'prom', v: r => r.monto }, { k: 'max', label: 'Pago más alto', tipo: 'moneda', agg: 'max', v: r => r.monto }],
        detalle: [f('fecha', 'Fecha'), { key: 'proveedor_nombre', label: 'Proveedor' }, { key: 'forma', label: 'Forma', valor: r => FORMA[r.forma_pago ?? r.metodo_pago] ?? r.forma_pago ?? r.metodo_pago ?? '—' }, { key: 'referencia', label: 'Referencia', render: r => r.referencia ?? '—' }, der('monto', 'Monto', r => r.monto)] },
      { id: 'lotes', label: 'Lotes y vencimientos', ...base(venc), fecha: r => r.caducidad, ayuda: 'El periodo filtra por fecha de vencimiento. «Piezas que pueden quedar» es lo menor entre lo comprado y lo que hoy hay en todas las sucursales.', inicio: { fila1: 'situacion', fila2: proveedorId ? '' : 'proveedor', medida: 'piezas' },
        dimensiones: [{ k: 'situacion', label: 'Situación', v: r => ({ vencido: '1 Vencido', 30: '2 Vence en 30 días', 60: '3 Vence en 60 días', proximo: '4 Por vencer', vigente: '5 Vigente' })[r.situacion] }, ...dProv, { k: 'linea', label: 'Línea de producto', v: r => r.linea }, { k: 'producto', label: 'Producto', v: r => r.producto_nombre }, { k: 'marca', label: 'Fabricante (marca)', v: r => r.marca }, dSede, ...dimsTiempo(r => r.caducidad, ' en que vence'), { k: 'atendido', label: '¿Atendido?', v: r => !!r.atendido_en }],
        medidas: [cuenta('n', 'Lotes', undefined, 'contar'), suma('piezas', 'Piezas que pueden quedar', r => r.piezas, 'num'), suma('comprado', 'Piezas compradas', r => r.comprado, 'num'), suma('valor', 'Valor a costo de lo que puede quedar', r => num(r.piezas) * num(r.costo_unitario)), cuenta('productos', 'Productos distintos', r => r.producto_id)],
        detalle: [f('caducidad', 'Vence'), { key: 'dias', label: 'Días', valor: r => r.dias, render: r => textoDias(r.dias) }, { key: 'situacion', label: 'Situación', valor: r => SITUACION[r.situacion]?.[0] }, { key: 'numero_lote', label: 'Lote', render: r => r.numero_lote ?? '—' }, { key: 'producto_nombre', label: 'Producto' }, { key: 'proveedor_nombre', label: 'Proveedor' }, der('piezas', 'Pueden quedar', r => r.piezas, qty)], abrir: verCompra },
      !proveedorId && { id: 'proveedores', label: 'Catálogo de proveedores', datos: proveedores.map(p => ({ ...p, c: cifras[p.id] ?? {} })), cargando: resumen.cargando, error: resumen.error, inicio: { fila1: 'giro' },
        dimensiones: [{ k: 'giro', label: 'Categoría del proveedor', v: p => cat(p.categoria) }, { k: 'estatus', label: 'Estatus', v: p => (p.activo ? 'Activo' : 'Inactivo') }, { k: 'condicion', label: 'Condiciones de pago', v: p => p.condiciones_pago }, { k: 'credito', label: 'Días de crédito', v: p => (num(p.dias_credito) ? `${p.dias_credito} días` : 'Sin crédito') }, { k: 'rfc', label: '¿Tiene RFC?', v: p => !!p.rfc }, { k: 'lab', label: '¿Es laboratorio?', v: p => !!p.es_laboratorio }, { k: 'contrato', label: '¿Contrato vigente?', v: p => num(p.c.contratos_vigentes) > 0 }, { k: 'debe', label: '¿Con saldo vencido?', v: p => num(p.c.saldo_vencido) > 0 }, { k: 'nombre', label: 'Proveedor', v: p => p.nombre }],
        medidas: [cuenta('n', 'Proveedores', undefined, 'contar'), suma('comprado', 'Comprado 12 meses', p => p.c.comprado_12m), suma('pagado', 'Pagado 12 meses', p => p.c.pagado_12m), suma('saldo', 'Por pagar', p => p.c.saldo_pagar), suma('vencido', 'Vencido', p => p.c.saldo_vencido), suma('contratos', 'Contratos vigentes', p => p.c.contratos_vigentes, 'num')],
        detalle: [{ key: 'clave', label: 'Clave' }, { key: 'nombre', label: 'Proveedor' }, { key: 'giro', label: 'Categoría', valor: p => cat(p.categoria) }, der('comprado', 'Comprado 12 m', p => p.c.comprado_12m), der('saldo', 'Por pagar', p => p.c.saldo_pagar), f('ultima', 'Última compra', p => p.c.ultima_compra)], abrir: p => nav(`/proveedores/${p.id}`) },
    ].filter(Boolean)
  }, [reng.filas, docs.filas, pagos.filas, venc.filas, resumen.filas, proveedores, reng.cargando, docs.cargando, pagos.cargando, venc.cargando, resumen.cargando, proveedorId]) // eslint-disable-line react-hooks/exhaustive-deps
}
