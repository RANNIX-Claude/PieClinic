// Nuevo pedido especial: la sucursal describe el producto por PARÁMETROS (familia · concepto · talla · variante) y el precio sale del tarifario (migración 338).
// Todavía NO se cobra nada: el pedido queda «Por aprobar»; el propietario lo aprueba y fija el monto (en los casos abiertos, el importe lo pone él) y solo entonces el
// cliente abona en Caja eligiendo este pedido (migración 339). Una nota con varios proveedores se separa en UN pedido por proveedor.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Trash2, SlidersHorizontal } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { rpc } from '../../../lib/api'
import PageHeader from '../../../components/ui/PageHeader'
import FormField from '../../../components/ui/FormField'
import PacienteBuscador from '../../comercial/componentes/PacienteBuscador'
import CajaCaracteristicas, { fraseCaracteristica } from '../../comercial/componentes/CajaCaracteristicas'
import { useLeer } from '../../comercial/componentes/comun'
import { moneda, hoyISO } from '../../../lib/formato'
import { TIPOS_ITEM, agruparPorProveedor } from '../../../lib/plataforma/pedidosEspeciales'
import {
  FAMILIAS, familiasDisponibles, conceptosDe, pideTalla, variantesDe, buscarTarifa, precioDeTarifa, esCotizable, importeTarifa, descripcionDe, etiquetaVariante, rangoTalla, tipoDeFamilia, UNIDADES, CASO_ABIERTO,
} from '../../../lib/plataforma/tarifasPedido'
import { useAccionPedido } from './comun'

const sumarDias = (iso, d) => { const x = new Date(iso + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10) }
let contador = 0
const nuevaLinea = () => ({ k: ++contador, familia: '', concepto: '', talla: '', variante: '', cantidad: 1, proveedor_id: '', notas: '', propuesta: '', caracteristicas: [], abierta: false, costo: '' })

export default function PedidoNuevo() {
  const nav = useNavigate()
  const { rol, sedeActivaId, sedeActiva } = useApp()
  const esAdmin = rol === 'administrador'
  const hoy = hoyISO()
  const [paciente, setPaciente] = useState(null)
  const [prometida, setPrometida] = useState(sumarDias(hoy, 14))
  const [plazo, setPlazo] = useState(sumarDias(hoy, 30))
  const [nota, setNota] = useState('')
  const [lineas, setLineas] = useState([nuevaLinea()])
  const [proveedores, setProveedores] = useState([])
  const [errorProv, setErrorProv] = useState(null)
  const [hecho, setHecho] = useState(null)
  const { correr, ocupado } = useAccionPedido()
  const carQ = useLeer('caracteristicas-activas', 'caracteristicas_producto', { sedeCol: false, filtros: { activa: true }, orden: { columna: 'grupo' }, limite: 300 })
  const tarQ = useLeer('pedido-tarifas', 'pedido_tarifas', { sedeCol: false, filtros: { activa: true }, orden: { columna: 'orden' }, limite: 1000 })
  const tarifas = tarQ.filas

  useEffect(() => { rpc('pedido_proveedores').then(r => { if (r.error) setErrorProv(r.error.message); else setProveedores(r.data ?? []) }) }, [])
  const provDe = id => proveedores.find(p => p.id === id)
  const opcionesProv = tipo => proveedores.filter(p => !(p.tipos?.length) || p.tipos.includes(tipo)).map(p => ({ value: p.id, label: `${p.nombre}${p.whatsapp ? '' : ' (sin grupo de WhatsApp)'}` }))
  const set = (k, c) => setLineas(ls => ls.map(l => (l.k === k ? { ...l, ...c } : l)))
  const familias = useMemo(() => familiasDisponibles(tarifas), [tarifas])

  /** Todo lo que se deduce de lo elegido en una partida. */
  const calc = l => {
    const conTalla = l.familia && l.concepto && pideTalla(tarifas, l.familia, l.concepto)
    const variantes = l.familia && l.concepto ? variantesDe(tarifas, l.familia, l.concepto, conTalla ? l.talla : null) : []
    const tarifa = l.familia && l.concepto ? buscarTarifa(tarifas, { familia: l.familia, concepto: l.concepto, variante: variantes.length ? l.variante : null, talla: conTalla ? l.talla : null }) : null
    const abierto = !!tarifa && esCotizable(tarifa)
    const unidad = tarifa?.unidad ?? 'pieza'
    const precio = tarifa ? (abierto ? Number(l.propuesta) || 0 : precioDeTarifa(tarifa)) : 0
    return { conTalla, variantes, tarifa, abierto, unidad, precio, importe: abierto ? null : importeTarifa(tarifa, l.cantidad), tipo: tipoDeFamilia(l.familia), esCaso: l.concepto === CASO_ABIERTO }
  }
  const descripcion = l => {
    const c = calc(l)
    if (!c.tarifa) return ''
    const base = c.esCaso ? l.notas.trim() : descripcionDe(c.tarifa, { talla: l.talla, cantidad: l.cantidad })
    return c.esCaso ? base : `${base}${l.notas.trim() ? ` — ${l.notas.trim()}` : ''}`
  }

  const resumen = useMemo(() => {
    const items = lineas.filter(l => l.proveedor_id && calc(l).tarifa).map(l => { const c = calc(l); return { proveedor_id: l.proveedor_id, cantidad: Number(l.cantidad) || 0, precio_unitario: c.precio, abierta: c.abierto } })
    const g = agruparPorProveedor(items)
    return { ...g, pedidos: g.pedidos.map(p => ({ ...p, abiertas: p.lineas.filter(x => x.abierta).length })) }
  }, [lineas, tarifas]) // eslint-disable-line

  const errores = []
  if (!paciente) errores.push('Elige al cliente')
  if (!(prometida >= hoy)) errores.push('La fecha prometida no puede estar en el pasado')
  if (!(plazo >= hoy)) errores.push('El plazo del saldo no puede estar en el pasado')
  lineas.forEach((l, i) => {
    const c = calc(l), n = `Partida ${i + 1}`
    if (!l.familia) errores.push(`${n}: elige qué se pide`)
    else if (!l.concepto) errores.push(`${n}: elige el concepto`)
    else if (c.conTalla && !(Number(l.talla) > 0)) errores.push(`${n}: captura la talla`)
    else if (c.conTalla && !c.variantes.length) errores.push(`${n}: no hay tarifa para la talla ${l.talla}`)
    else if (c.variantes.length && !l.variante) errores.push(`${n}: elige la variante`)
    else if (!c.tarifa) errores.push(`${n}: no existe una tarifa para esa combinación`)
    if (c.esCaso && !l.notas.trim()) errores.push(`${n}: describe el caso especial`)
    if (!l.proveedor_id) errores.push(`${n}: elige el proveedor`)
    if (!(Number(l.cantidad) > 0)) errores.push(`${n}: cantidad inválida`)
  })

  const guardar = async () => {
    const p_lineas = lineas.map(l => {
      const c = calc(l)
      return {
        proveedor_id: l.proveedor_id, tarifa_id: c.tarifa.id, tipo_item: c.tipo, descripcion: descripcion(l), cantidad: Number(l.cantidad),
        ...(c.abierto && c.precio > 0 ? { precio_unitario: c.precio } : {}),
        parametros: { ...(c.conTalla ? { talla: Number(l.talla) } : {}), ...(l.variante ? { variante: l.variante } : {}) },
        ...(esAdmin && Number(l.costo) > 0 ? { costo_estimado: Number(l.costo) } : {}),
        caracteristicas: (l.caracteristicas ?? []).map(x => ({ id: x.id, grupo: x.grupo, nombre: x.nombre, frase: fraseCaracteristica(x), valor: x.tipo_valor === 'numero' ? Number(x.valor) : null, unidad: x.unidad ?? null })),
      }
    })
    const r = await correr('pedido_crear', { p_sede: sedeActivaId, p_paciente: paciente.id, p_lineas: p_lineas, p_fecha_prometida: prometida, p_plazo_saldo: plazo, p_nota: nota || null }, 'Pedido solicitado')
    if (r) setHecho(r)
  }

  if (hecho) {
    return (
      <div className="pagina">
        <PageHeader titulo="Pedido solicitado" subtitulo={`Nota ${hecho.folio} · ${hecho.pedidos.length} pedido${hecho.pedidos.length === 1 ? '' : 's'} (uno por proveedor)`} />
        <div className="card" style={{ maxWidth: 640 }}>
          {hecho.pedidos.map(p => (
            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13.5 }}>
              <button type="button" className="btn o sm" onClick={() => nav(`/pedidos/${p.id}`)}>{p.folio}</button>
              <span>{Number(p.partidas_abiertas) > 0 ? <>monto por fijar por el propietario{Number(p.total) > 0 ? ` · ${moneda(p.total)} + partidas abiertas` : ''}</> : <>{moneda(p.total)}</>}</span></div>))}
          <div className="text-muted" style={{ fontSize: 13, margin: '10px 0' }}>El pedido queda <b>«Por aprobar»</b>. El propietario lo revisa, fija el monto y lo aprueba; después el cliente paga su abono en Caja eligiendo este pedido, y entonces se pide al proveedor.</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {esAdmin && hecho.pedidos.length === 1 && <button className="btn" onClick={() => nav(`/pedidos/${hecho.pedidos[0].id}`)}>Aprobar ahora</button>}
            <button className="btn o" onClick={() => nav('/pedidos')}>Ir a Pedidos</button>
            <button className="btn o" onClick={() => { setHecho(null); setLineas([nuevaLinea()]); setPaciente(null) }}>Otro pedido</button>
          </div>
        </div>
      </div>)
  }

  return (
    <div className="pagina">
      <PageHeader titulo="Nuevo pedido" subtitulo={`Nota del cliente · sucursal ${sedeActiva?.nombre ?? '—'}`} acciones={<button className="btn o" onClick={() => nav('/pedidos')}>Cancelar</button>} />
      {!sedeActivaId && <div className="card" role="alert" style={{ borderLeft: '4px solid var(--red)', marginBottom: 10 }}>Elige una sucursal en el encabezado.</div>}
      {errorProv && <div className="card text-red" role="alert" style={{ marginBottom: 10 }}>No se pudo leer la lista de proveedores: {errorProv}</div>}
      {!tarQ.cargando && familias.length === 0 && <div className="card text-red" role="alert" style={{ marginBottom: 10 }}>No hay tarifas cargadas. {esAdmin ? 'Entra a Ventas › Tarifas de pedidos y pulsa «Cargar tarifas base».' : 'Pide al administrador que cargue las tarifas de pedidos.'}</div>}
      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ marginBottom: 8 }}>Cliente y fechas</h3>
        <FormField label="Cliente" required><PacienteBuscador valor={paciente} onElegir={setPaciente} /></FormField>
        <div className="grid3" style={{ marginTop: 8 }}>
          <FormField label="Fecha prometida de entrega al cliente" type="date" min={hoy} value={prometida} onChange={e => setPrometida(e.target.value)} />
          <FormField label="Plazo límite para pagar el saldo" type="date" min={hoy} value={plazo} onChange={e => setPlazo(e.target.value)} />
        </div>
        <FormField label="Notas del pedido" as="textarea" value={nota} onChange={e => setNota(e.target.value)} placeholder="Pie derecho/izquierdo, observaciones del cliente…" />
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}><h3>Qué se pide</h3>
          <button type="button" className="btn o sm" onClick={() => setLineas(ls => [...ls, nuevaLinea()])}><Plus size={13} /> Agregar partida</button></div>
        {lineas.map((l, i) => {
          const c = calc(l)
          return (
            <div key={l.k} style={{ borderTop: i ? '1px dashed var(--border)' : 0, paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0 }}>
              <div className="grid3">
                <FormField label="Producto" as="select" value={l.familia} onChange={e => set(l.k, { familia: e.target.value, concepto: '', talla: '', variante: '', proveedor_id: '', propuesta: '' })} options={familias.map(f => ({ value: f, label: FAMILIAS[f] }))} placeholder="Elige…" />
                <FormField label="Concepto" as="select" value={l.concepto} onChange={e => set(l.k, { concepto: e.target.value, talla: '', variante: '', propuesta: '' })} options={l.familia ? conceptosDe(tarifas, l.familia).map(v => ({ value: v, label: v })) : []} placeholder={l.familia ? 'Elige…' : '—'} />
                {c.conTalla && <FormField label="Talla (mexicana)" type="number" min="12" max="30" step="0.5" value={l.talla} onChange={e => set(l.k, { talla: e.target.value, variante: '' })} hint={c.tarifa || c.variantes.length ? `Rango de precio ${rangoTalla(buscarTarifa(tarifas, { familia: l.familia, concepto: l.concepto, variante: c.variantes[0], talla: l.talla }) ?? {})}` : (Number(l.talla) > 0 ? 'Fuera de las tallas de la tarifa' : undefined)} />}
              </div>
              <div className="grid3">
                {c.variantes.length > 0 && <FormField label="Variante" as="select" value={l.variante} onChange={e => set(l.k, { variante: e.target.value })} options={c.variantes.map(v => ({ value: v, label: etiquetaVariante(v) }))} placeholder="Elige…" />}
                <FormField label={c.unidad === 'centimetro' ? 'Centímetros' : 'Cantidad'} type="number" min={c.unidad === 'centimetro' ? '0.5' : '1'} step={c.unidad === 'centimetro' ? '0.5' : '1'} value={l.cantidad} onChange={e => set(l.k, { cantidad: e.target.value })} />
                <FormField label="Proveedor" as="select" value={l.proveedor_id} onChange={e => set(l.k, { proveedor_id: e.target.value })} options={opcionesProv(c.tipo)} placeholder="Elige…" />
              </div>
              {c.tarifa && (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0 6px' }}>
                  <span className="bd n">{TIPOS_ITEM[c.tipo]}</span>
                  {c.abierto
                    ? <span className="bd a">Monto abierto: lo fija el propietario al aprobar{c.tarifa.liquida_100 ? ' · se liquida al 100 %' : ''}</span>
                    : <span style={{ fontSize: 13 }}>Tarifa <b>{moneda(c.precio)}</b> por {UNIDADES[c.unidad] ?? c.unidad}{c.tarifa.liquida_100 ? ' · se liquida al 100 %' : ''}</span>}
                  <span style={{ marginLeft: 'auto', fontSize: 13 }}>Importe <b>{c.importe == null ? 'por fijar' : moneda(c.importe)}</b></span>
                </div>)}
              {c.tarifa && c.abierto && (
                <FormField label="Monto sugerido c/u (opcional; el propietario decide)" type="number" min="0" step="0.01" value={l.propuesta} onChange={e => set(l.k, { propuesta: e.target.value })} />)}
              {c.tarifa && (
                <FormField label={c.esCaso ? 'Descripción del caso (con tus palabras)' : 'Detalles de la partida (opcional)'} required={c.esCaso} as="textarea" rows={c.esCaso ? 3 : 2} value={l.notas} onChange={e => set(l.k, { notas: e.target.value })}
                  placeholder={c.esCaso ? 'Qué necesita el cliente, medidas, material, lado, observaciones…' : 'Color, pie derecho/izquierdo, medidas, observaciones…'} />)}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn o sm" onClick={() => set(l.k, { abierta: !l.abierta })}><SlidersHorizontal size={13} /> Características ({l.caracteristicas.length})</button>
                {esAdmin && <FormField label="Costo estimado c/u (solo propietario)" type="number" min="0" step="0.01" value={l.costo} onChange={e => set(l.k, { costo: e.target.value })} style={{ maxWidth: 240 }} />}
                {lineas.length > 1 && <button type="button" className="btn o sm" style={{ marginLeft: 'auto' }} aria-label={`Quitar partida ${i + 1}`} onClick={() => setLineas(ls => ls.filter(x => x.k !== l.k))}><Trash2 size={13} /></button>}
              </div>
              {l.abierta && <CajaCaracteristicas linea={{ ...l, precio_base: 0 }} catalogo={carQ.filas} onCambio={nl => set(l.k, { caracteristicas: nl.caracteristicas })} />}
              {l.caracteristicas.length > 0 && !l.abierta && <div className="text-muted" style={{ fontSize: 12.5 }}>{l.caracteristicas.map(fraseCaracteristica).join(' · ')}</div>}
            </div>)
        })}
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ marginBottom: 6 }}>Resumen</h3>
        {resumen.pedidos.map(p => (
          <div key={p.proveedor_id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, padding: '4px 0', borderBottom: '1px solid var(--border)', flexWrap: 'wrap', gap: 6 }}>
            <span>Pedido a <b>{provDe(p.proveedor_id)?.nombre}</b> ({p.lineas.length} partida{p.lineas.length === 1 ? '' : 's'})</span>
            <span>{moneda(p.total)}{p.abiertas > 0 ? ` + ${p.abiertas} partida${p.abiertas === 1 ? '' : 's'} de monto abierto` : ''}</span></div>))}
        {resumen.pedidos.length > 1 && <div className="text-muted" style={{ fontSize: 12.5, marginTop: 4 }}>La nota se separa en {resumen.pedidos.length} pedidos (uno por proveedor), cada uno con su propia aprobación, etapa y fecha.</div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 15 }}><b>Total conocido</b><b>{moneda(resumen.total)}</b></div>
        <div className="text-muted" style={{ fontSize: 12.5, marginTop: 6 }}>No se cobra nada ahora. El propietario aprueba el pedido y fija el monto; después el cliente abona en Caja (puede ser en varios pagos) y el saldo se paga al entregar{plazo ? ` (hasta ${plazo})` : ''}.</div>
      </div>
      {errores.length > 0 && <ul className="text-red" style={{ fontSize: 12.5, margin: '0 0 8px 18px' }}>{errores.slice(0, 4).map(e => <li key={e}>{e}</li>)}</ul>}
      <button className="btn" disabled={ocupado || !sedeActivaId || errores.length > 0} onClick={guardar}>Solicitar pedido</button>
    </div>
  )
}
