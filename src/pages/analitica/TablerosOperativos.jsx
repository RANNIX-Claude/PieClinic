// Tableros (portal global de variables del negocio). Dos filtros mandan en todo: PERÍODO (hoy, ayer, antier, semana, mes, un mes cualquiera…) y SUCURSAL (todas o una).
//   · Consolidado: todas las variables importantes juntas y comparadas por sucursal; con el combo de métrica se cambia qué se compara (tickets, importe, servicios, inventario, compras).
//   · Ventas = TICKETS EMITIDOS (notas de venta / comprobantes de ingreso): cuántos y por cuánto, sin cancelados.
//   · Servicios: cuántos de cada tipo se dieron y cuánto ingresaron.   · Inventario: piezas, artículos y valor a precio de venta y de compra, por sucursal, línea, proveedor y tipo.
//   · Compras: cuánto, cuántos productos y piezas, a qué proveedores.  · Captura inicial: avance del conteo de arranque.
// Clic en cualquier barra, fila, rebanada, celda o cifra del consolidado → ventana con el grid de detalle. RPC tablero_resumen / tablero_detalle (migración 505).
import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { rpc } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import PageHeader from '../../components/ui/PageHeader'
import { msgError } from '../plataforma/inventario/comun'
import { Combo, ConTooltip, Dona, Filas, Calor, Kpi, Leyenda, Tarjeta, dia, diasRango, ent, fcorta, mon, num, sumar } from '../../components/ui/GraficasTablero'
import { SeccionDetalle, TIPO_DETALLE, VentanaDetalle, useDetalle } from './DetalleTablero'
import './tableros.css'

const COL_SEDE = ['#7b5ea7', '#1565c0', '#f5a623', '#0a8a4a', '#d32f2f', '#8e24aa']
const corto = s => String(s ?? '').replace(/^Pie Clinic\s*/i, '').replace(' (matriz)', '')
const F = (k, v) => `${k}:${String(v ?? '').replace(/;/g, ' ')}`
const mapa = a => Object.fromEntries((a ?? []).map(r => [dia(r.d), r]))
const uno = a => (a ?? [])[0] ?? {}
const prom = (a, b) => (num(b) ? num(a) / num(b) : 0)

// ───────────── Períodos ─────────────
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const mas = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const lunes = d => mas(d, -((d.getDay() + 6) % 7))
function meses12() {
  const h = new Date(), out = []
  for (let i = 0; i < 12; i++) { const m = new Date(h.getFullYear(), h.getMonth() - i, 1); out.push([`m:${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, `${MES[m.getMonth()]} ${m.getFullYear()}`]) }
  return out
}
function rango(clave, a, b) {
  const h = new Date()
  if (clave.startsWith('m:')) { const [y, m] = clave.slice(2).split('-').map(Number); return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))] }
  switch (clave) {
    case 'hoy': return [iso(h), iso(h)]
    case 'ayer': return [iso(mas(h, -1)), iso(mas(h, -1))]
    case 'antier': return [iso(mas(h, -2)), iso(mas(h, -2))]
    case 'semana': return [iso(lunes(h)), iso(h)]
    case 'semana_pasada': { const l = mas(lunes(h), -7); return [iso(l), iso(mas(l, 6))] }
    case '7': return [iso(mas(h, -6)), iso(h)]
    case '30': return [iso(mas(h, -29)), iso(h)]
    case 'mes': return [iso(new Date(h.getFullYear(), h.getMonth(), 1)), iso(h)]
    case 'mes_pasado': return [iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)), iso(new Date(h.getFullYear(), h.getMonth(), 0))]
    case 'anio': return [iso(new Date(h.getFullYear(), 0, 1)), iso(h)]
    case 'libre': return [a || null, b || null]
    default: return [null, null]
  }
}

/** Serie por día; si el período es largo (> 62 días) se agrupa por mes. Devuelve claves de filtro (d:fecha o d:^aaaa-mm), etiquetas y los valores sumados. */
function serie(rows, campos) {
  const ds = (rows ?? []).map(r => dia(r.d)).sort()
  if (!ds.length) return { claves: [], labels: [], v: Object.fromEntries(campos.map(c => [c, []])) }
  const largo = (new Date(ds[ds.length - 1]) - new Date(ds[0])) / 864e5 > 62
  const claves = largo ? [...new Set(diasRango(ds).map(d => d.slice(0, 7)))] : diasRango(ds)
  const suma = k => claves.map(c => sumar((rows ?? []).filter(r => (largo ? dia(r.d).slice(0, 7) === c : dia(r.d) === c)), r => r[k]))
  return { claves: largo ? claves.map(c => '^' + c) : claves, labels: largo ? claves.map(c => `${MES[+c.slice(5) - 1].slice(0, 3)} ${c.slice(2, 4)}`) : claves.map(fcorta), v: Object.fromEntries(campos.map(c => [c, suma(c)])) }
}

// ───────────── Consolidado ─────────────
const METRICAS = [
  ['Ventas (tickets emitidos)', [['vt_imp', 'Importe de tickets emitidos', 'ventas', 'dinero'], ['vt_n', 'Tickets emitidos', 'ventas', 'num'], ['vt_prom', 'Ticket promedio', 'ventas', 'dinero']]],
  ['Ingresos (dinero recibido)', [['ing_imp', 'Ingresos recibidos', 'ingresos', 'dinero'], ['ing_efe', 'Ingresos en efectivo', 'ingresos', 'dinero'], ['ing_tar', 'Ingresos con tarjeta', 'ingresos', 'dinero']]],
  ['Servicios', [['sv_n', 'Servicios prestados', 'servicios', 'num'], ['sv_imp', 'Ingresos por servicios', 'servicios', 'dinero']]],
  ['Inventario', [['in_pzas', 'Piezas en inventario', 'inventario', 'num'], ['in_art', 'Artículos con existencia', 'inventario', 'num'], ['in_vv', 'Valor a precio de venta', 'inventario', 'dinero'], ['in_vc', 'Valor a precio de compra', 'inventario', 'dinero', true]]],
  ['Compras', [['cp_tot', 'Total comprado', 'compras', 'dinero'], ['cp_docs', 'Documentos de compra', 'compras', 'num']]],
]
const TODAS_METRICAS = METRICAS.flatMap(g => g[1])
function porSucursal(D) {
  const idx = {}
  const g = n => (idx[n] ??= { nombre: n })
  ;(D.vt_sede ?? []).forEach(r => Object.assign(g(r.nombre), { vt_n: num(r.tickets), vt_imp: num(r.importe) }))
  ;(D.ing_sede_metodo ?? []).forEach(r => { const o = g(r.nombre); o.ing_imp = (o.ing_imp ?? 0) + num(r.monto); if (r.metodo === 'efectivo') o.ing_efe = (o.ing_efe ?? 0) + num(r.monto); if (r.metodo === 'tarjeta') o.ing_tar = (o.ing_tar ?? 0) + num(r.monto) })
  ;(D.sv_sede ?? []).forEach(r => Object.assign(g(r.nombre), { sv_n: num(r.servicios), sv_imp: num(r.importe) }))
  ;(D.inv_sede ?? []).forEach(r => Object.assign(g(r.nombre), { in_pzas: num(r.piezas), in_art: num(r.articulos), in_vv: num(r.valor_venta), in_vc: r.valor_compra == null ? null : num(r.valor_compra) }))
  ;(D.cp_sede ?? []).forEach(r => Object.assign(g(r.nombre), { cp_tot: num(r.total), cp_docs: num(r.docs) }))
  return Object.values(idx).map(s => ({ ...s, vt_prom: prom(s.vt_imp, s.vt_n) }))
}
const fm = (def, v) => (def[3] === 'dinero' ? mon(v, 0) : ent(v))

function Consolidado({ D, metrica, setMetrica }) {
  const defs = TODAS_METRICAS.filter(m => !m[4] || D.ve_costos !== false)
  const def = defs.find(m => m[0] === metrica) ?? defs[0]
  const sedes = porSucursal(D).sort((a, b) => num(b[def[0]]) - num(a[def[0]]))
  const vt = uno(D.vt_tot), ig = uno(D.ing_tot), sv = uno(D.sv_tot), inv = uno(D.inv_tot), cp = uno(D.cp_tot)
  const verCostos = D.ve_costos !== false && inv.valor_compra != null
  const tend = { vt_imp: ['vt_dia', 'importe'], vt_n: ['vt_dia', 'tickets'], sv_n: ['sv_dia', 'servicios'], sv_imp: ['sv_dia', 'importe'], cp_tot: ['cp_dia', 'total'], cp_docs: ['cp_dia', 'docs'] }[def[0]]
  const T = tend ? serie(D[tend[0]], [tend[1]]) : null
  const colMat = defs.filter(m => m[0] !== 'vt_prom' || true)
  return <>
    <div className="tb-tit"><span className="tb-vivo" /><h2>Consolidado de la operación</h2><span className="sub">Todas las variables importantes en un solo lugar · toca una cifra o una barra para ver el detalle</span></div>
    <div className="tb-kpis">
      <Kpi res c="n" l="Tickets emitidos" v={ent(vt.tickets)} s={`${mon(vt.importe, 0)} en total`} />
      <Kpi c="g" l="Ingresos recibidos" v={mon(ig.ingresos, 0)} s={`${mon(ig.efectivo, 0)} efectivo · ${mon(ig.tarjeta, 0)} tarjeta`} />
      <Kpi c="a" l="Servicios prestados" v={ent(sv.servicios)} s={`${mon(sv.importe, 0)} ingresados · ${sv.distintos || 0} tipos`} />
      <Kpi l="Piezas en inventario" v={ent(inv.piezas)} s={`${ent(inv.articulos)} artículos`} />
      <Kpi c="n" l="Inventario a precio de venta" v={mon(inv.valor_venta, 0)} s={verCostos ? `${mon(inv.valor_compra, 0)} a precio de compra` : 'valor de lista'} />
      <Kpi c="r" l="Compras del período" v={mon(cp.total, 0)} s={`${ent(cp.docs)} documentos · ${ent(cp.piezas)} piezas`} />
    </div>
    <div className="tb-barra" style={{ margin: '4px 0 12px' }}>
      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--mu)', letterSpacing: '.05em' }}>COMPARAR SUCURSALES POR</label>
      <select aria-label="Métrica a comparar" value={def[0]} onChange={e => setMetrica(e.target.value)} style={{ minWidth: 260 }}>
        {METRICAS.map(([g, ms]) => <optgroup key={g} label={g}>{ms.filter(m => !m[4] || D.ve_costos !== false).map(m => <option key={m[0]} value={m[0]}>{m[1]}</option>)}</optgroup>)}
      </select>
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t={`${def[1]} por sucursal`} d="Compara todas las sucursales · toca una barra para ver su detalle">
        <Combo claves={sedes.map(s => s.nombre)} campo={`@${def[2]}|sede`} labels={sedes.map(s => corto(s.nombre))} barras={[{ n: def[1], v: sedes.map(s => s[def[0]] ?? 0), color: '#7b5ea7' }]} fmtB={v => (def[3] === 'dinero' ? mon(v, 0) : ent(v))} />
      </Tarjeta>
      <Tarjeta t="Participación" d="Qué parte aporta cada sucursal">
        <Filas rows={sedes.map(s => ({ n: corto(s.nombre), v: s[def[0]] ?? 0, f: `@${def[2]}|${F('sede', s.nombre)}` }))} color={COL_SEDE} fmt={v => fm(def, v)} />
      </Tarjeta>
    </div>
    {T && T.claves.length > 0 && <Tarjeta t={`${def[1]} en el tiempo`} d="Evolución del período elegido (por mes si el período es largo)">
      <Combo claves={T.claves} campo={`@${def[2]}|d`} labels={T.labels} barras={[{ n: def[1], v: T.v[tend[1]], color: '#1565c0' }]} fmtB={v => (def[3] === 'dinero' ? mon(v, 0) : ent(v))} etiqueta={T.claves.length <= 16} h={260} />
    </Tarjeta>}
    <Tarjeta t="Todas las variables por sucursal" d="Matriz comparativa · toca cualquier cifra para ver su detalle">
      <div className="tb-sc" style={{ maxHeight: 'none' }}>
        <table className="tb-tabla"><thead><tr><th>Sucursal</th>{colMat.map(m => <th key={m[0]} className="r">{m[1]}</th>)}</tr></thead>
          <tbody>{sedes.map(s => <tr key={s.nombre} style={{ cursor: 'default' }}><td><b>{corto(s.nombre)}</b></td>
            {colMat.map(m => <td key={m[0]} className="r" data-f={`@${m[2]}|${F('sede', s.nombre)}`} data-t={`${corto(s.nombre)} · ${m[1]}\nToca para ver el detalle`} style={{ cursor: 'pointer' }}>{s[m[0]] == null ? '—' : fm(m, s[m[0]])}</td>)}</tr>)}
            {sedes.length > 1 && <tr style={{ cursor: 'default', background: '#f7f5fc' }}><td><b>Todas</b></td>{colMat.map(m => {
              const t = m[0] === 'vt_prom' ? prom(vt.importe, vt.tickets) : sumar(sedes, s => s[m[0]])
              return <td key={m[0]} className="r im" data-f={`@${m[2]}|d:^`} data-t={`Todas · ${m[1]}\nToca para ver el detalle`} style={{ cursor: 'pointer' }}>{fm(m, t)}</td>
            })}</tr>}
          </tbody></table>
      </div>
    </Tarjeta>
  </>
}

// ───────────── Ventas = tickets emitidos ─────────────
function Ventas({ D }) {
  const T = uno(D.vt_tot), dias = serie(D.vt_dia, ['importe', 'tickets'])
  if (!num(T.tickets)) return <div className="tb-card tb-vacio">No hay tickets emitidos en este período y sucursal.</div>
  const pico = (D.vt_dia ?? []).reduce((a, b) => (num(b.importe) > num(a?.importe) ? b : a), null)
  const hs = [...Array(17)].map((_, i) => i + 6), horas = D.vt_hora ?? []
  const NEST = { cobrada: 'Cobrados', por_cobrar: 'Por cobrar', cuenta_abierta: 'Cuenta abierta' }, CEST = { cobrada: '#0a8a4a', por_cobrar: '#7b5ea7', cuenta_abierta: '#1565c0' }
  return <>
    <div className="tb-tit"><span className="tb-vivo" /><h2>Ventas · tickets emitidos</h2><span className="sub">Notas de venta / comprobantes de ingreso, sin cancelados</span></div>
    <div className="tb-kpis">
      <Kpi res c="n" l="Tickets emitidos" v={ent(T.tickets)} s="en el período" />
      <Kpi c="a" l="Importe total" v={mon(T.importe)} s="suma de los tickets" />
      <Kpi c="g" l="Ticket promedio" v={mon(prom(T.importe, T.tickets))} s="por ticket" />
      <Kpi l="Mejor día" v={pico ? fcorta(pico.d) : '—'} s={pico ? `${mon(pico.importe, 0)} · ${pico.tickets} tickets` : ''} />
      <Kpi c="r" l="Pendientes de cobro" v={num(T.por_cobrar) + num(T.abiertos)} s={`${T.abiertos || 0} abiertos · ${T.por_cobrar || 0} por cobrar · ${T.cobrados || 0} cobrados`} />
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Tickets e importe por día" d="Importe emitido (barras) y número de tickets (línea)">
        <Leyenda items={[['Importe de tickets', '#7b5ea7'], ['Tickets emitidos', '#f5a623']]} />
        <Combo claves={dias.claves} labels={dias.labels} barras={[{ n: 'Importe', v: dias.v.importe }]} linea={dias.v.tickets} nomL="Tickets" fmtB={v => mon(v, 0)} etiqueta={dias.claves.length <= 16} />
      </Tarjeta>
      <Tarjeta t="Por sucursal" d="Importe emitido"><Filas rows={(D.vt_sede ?? []).map(r => ({ n: corto(r.nombre), v: r.importe, t: r.tickets, f: F('sede', r.nombre) }))} color={COL_SEDE} sub={r => r.t + ' tickets'} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g3">
      <Tarjeta t="Estado de los tickets" d="Cobrados, por cobrar y cuentas abiertas"><Filas rows={(D.vt_estado ?? []).map(r => ({ n: NEST[r.estado] || r.estado, v: r.tickets, m: r.importe, c: CEST[r.estado], f: `estado:${r.estado}` }))} sub={r => mon(r.m, 0)} fmt={v => ent(v) + ' tickets'} /></Tarjeta>
      <Tarjeta t="Método de pago" d="Monto recibido en estos tickets"><Dona rows={(D.vt_metodo ?? []).map(r => ({ n: r.metodo === 'efectivo' ? 'Efectivo' : r.metodo === 'tarjeta' ? 'Tarjeta' : r.metodo, v: r.monto, c: r.metodo === 'efectivo' ? '#0a8a4a' : '#1565c0', f: F('metodos', '~' + r.metodo) }))} fmt={v => mon(v, 0)} /></Tarjeta>
      <Tarjeta t="Servicios vs. productos" d="Importe de los renglones"><Dona rows={(D.vt_tipo ?? []).map(r => ({ n: r.tipo === 'servicio' ? 'Servicios' : r.tipo === 'producto' ? 'Productos' : r.tipo, v: r.importe, c: r.tipo === 'servicio' ? '#7b5ea7' : '#f5a623', f: F('tipos', '~' + r.tipo) }))} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Tickets por hora" d="Hora de emisión (Ciudad de México)">
        <Combo claves={hs} campo="h" labels={hs.map(h => h + ':00')} barras={[{ n: 'Tickets', v: hs.map(h => num(horas.find(r => r.h === h)?.tickets)) }]} linea={hs.map(h => num(horas.find(r => r.h === h)?.importe))} nomL="Importe" fmtL={v => mon(v, 0)} h={270} />
      </Tarjeta>
      <Tarjeta t="Por cajero" d="Tickets emitidos e importe"><Filas rows={(D.vt_cajero ?? []).map(r => ({ n: r.nombre, v: r.importe, t: r.tickets, f: F('persona', r.nombre === 'Sin cajero' ? '—' : r.nombre) }))} color={['#1565c0', '#7b5ea7']} sub={r => r.t + ' tickets'} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
  </>
}


// ───────────── Ingresos: el dinero que entró ─────────────
const FORMAS = [['efectivo', 'Efectivo', '#0a8a4a'], ['tarjeta', 'Tarjeta', '#1565c0'], ['transferencia', 'Transferencia', '#f5a623']]
const NOM_FORMA = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', clip: 'Clip', gift_card: 'Gift card', monedero: 'Monedero', cortesia: 'Cortesía' }
const esOtro = m => !FORMAS.some(f => f[0] === m)
const NOM_TIPO = { servicio: 'Servicios', producto: 'Productos', plan: 'Planes', paquete: 'Paquetes', gift_card: 'Gift cards', membresia: 'Membresías' }
/** Matriz de ingresos: filas por dimensión × columnas por forma de pago (Efectivo, Tarjeta, Transferencia, Otros, Total). Cada cifra abre su detalle. */
function MatrizIngresos({ filas, campo, titulo, descripcion, anidar }) {
  const idx = {}
  filas.forEach(r => {
    const k = anidar ? `${r.tipo}|${r.rubro}` : r.nombre
    const o = (idx[k] ??= { k, nombre: anidar ? r.rubro : r.nombre, tipo: r.tipo, efectivo: 0, tarjeta: 0, transferencia: 0, otros: 0, total: 0 })
    const col = esOtro(r.metodo) ? 'otros' : r.metodo
    o[col] += num(r.monto); o.total += num(r.monto)
  })
  let lista = Object.values(idx)
  const celda = (o, col) => {
    const f = [anidar ? F('tipo', o.tipo) + (o.esTipo ? '' : ';' + F('rubro', o.nombre)) : F(campo, o.nombre), col === 'total' ? '' : col === 'otros' ? 'metodo:!efectivo,tarjeta,transferencia' : `metodo:${col}`].filter(Boolean).join(';')
    return <td key={col} className={`r${col === 'total' ? ' im' : ''}`} data-f={`@ingresos|${f}`} data-t={`${o.nombre}\nToca para ver el detalle`} style={{ cursor: 'pointer' }}>{o[col] ? mon(o[col], 0) : '—'}</td>
  }
  let cuerpo
  if (anidar) {
    const tipos = {}
    lista.forEach(o => { const t = (tipos[o.tipo] ??= { k: 'T' + o.tipo, nombre: NOM_TIPO[o.tipo] || o.tipo, tipo: o.tipo, esTipo: true, efectivo: 0, tarjeta: 0, transferencia: 0, otros: 0, total: 0, hijos: [] }); ['efectivo', 'tarjeta', 'transferencia', 'otros', 'total'].forEach(c => { t[c] += o[c] }); t.hijos.push(o) })
    cuerpo = Object.values(tipos).sort((a, b) => b.total - a.total).flatMap(t => [t, ...t.hijos.sort((a, b) => b.total - a.total).map(h => ({ ...h, hijo: true }))])
  } else cuerpo = lista.sort((a, b) => b.total - a.total)
  const tot = { nombre: 'Total', efectivo: 0, tarjeta: 0, transferencia: 0, otros: 0, total: 0 }
  ;(anidar ? cuerpo.filter(o => o.esTipo) : cuerpo).forEach(o => ['efectivo', 'tarjeta', 'transferencia', 'otros', 'total'].forEach(c => { tot[c] += o[c] }))
  return <Tarjeta t={titulo} d={descripcion}>
    {!cuerpo.length ? <div className="tb-vacio">Sin ingresos en este período y sucursal</div> : <div className="tb-sc" style={{ maxHeight: 'none' }}>
      <table className="tb-tabla"><thead><tr><th>{anidar ? 'Concepto' : 'Nombre'}</th>{FORMAS.map(f => <th key={f[0]} className="r">{f[1]}</th>)}<th className="r">Otros</th><th className="r">Total</th></tr></thead>
        <tbody>{cuerpo.map(o => <tr key={o.k} style={{ cursor: 'default', background: o.esTipo ? '#f7f5fc' : undefined }}>
          <td style={{ paddingLeft: o.hijo ? 28 : undefined, fontWeight: o.esTipo ? 800 : o.hijo ? 400 : 700 }}>{o.nombre}</td>
          {['efectivo', 'tarjeta', 'transferencia', 'otros', 'total'].map(c => celda(o, c))}</tr>)}
          <tr style={{ cursor: 'default', background: '#ece6f8' }}><td><b>Total</b></td>{['efectivo', 'tarjeta', 'transferencia', 'otros', 'total'].map(c => <td key={c} className="r im">{mon(tot[c], 0)}</td>)}</tr>
        </tbody></table>
    </div>}
  </Tarjeta>
}

function Ingresos({ D }) {
  const T = uno(D.ing_tot), dm = D.ing_dia_metodo ?? []
  if (!num(T.ingresos)) return <div className="tb-card tb-vacio">No entró dinero en este período y sucursal.</div>
  const porDia = Object.values(dm.reduce((a, r) => { const k = dia(r.d); (a[k] ??= { d: k, efectivo: 0, tarjeta: 0, transferencia: 0, otros: 0 })[esOtro(r.metodo) ? 'otros' : r.metodo] += num(r.monto); return a }, {}))
  const dias = serie(porDia, ['efectivo', 'tarjeta', 'transferencia', 'otros'])
  const pct = v => (num(T.ingresos) ? Math.round(num(v) / num(T.ingresos) * 100) + '%' : '—')
  const mejor = Object.values(dm.reduce((a, r) => { const k = dia(r.d); a[k] = { d: k, m: (a[k]?.m ?? 0) + num(r.monto) }; return a }, {})).reduce((a, b) => (b.m > (a?.m ?? 0) ? b : a), null)
  return <>
    <div className="tb-tit"><span className="tb-vivo" style={{ background: 'var(--vd)', boxShadow: '0 0 0 4px rgba(10,138,74,.15)' }} /><h2>Ingresos · dinero recibido</h2><span className="sub">Lo que entró por los tickets, por concepto, forma de pago, sucursal y persona</span></div>
    <div className="tb-kpis">
      <Kpi res c="g" l="Ingresos recibidos" v={mon(T.ingresos)} s={`en ${ent(T.tickets)} tickets con pago`} />
      <Kpi c="g" l="Efectivo" v={mon(T.efectivo, 0)} s={`${pct(T.efectivo)} del ingreso`} />
      <Kpi c="a" l="Tarjeta" v={mon(T.tarjeta, 0)} s={`${pct(T.tarjeta)} del ingreso`} />
      <Kpi c="n" l="Transferencia" v={mon(T.transferencia, 0)} s={`${pct(T.transferencia)} del ingreso`} />
      <Kpi l="Otros medios" v={mon(T.otros, 0)} s="Clip, gift card, monedero, cortesía" />
      <Kpi c="r" l="Mejor día" v={mejor ? fcorta(mejor.d) : '—'} s={mejor ? mon(mejor.m, 0) : ''} />
    </div>
    <Tarjeta t="Ingresos por día y forma de pago" d="Cada color es una forma de pago · toca una barra para ver los ingresos de ese día">
      <Leyenda items={[...FORMAS.map(f => [f[1], f[2]]), ['Otros', '#8e24aa']]} />
      <Combo claves={dias.claves} labels={dias.labels} barras={[...FORMAS.map(f => ({ n: f[1], color: f[2], f: `metodo:${f[0]}`, v: dias.v[f[0]] })), { n: 'Otros', color: '#8e24aa', f: 'metodo:!efectivo,tarjeta,transferencia', v: dias.v.otros }]} apilar etiqueta={false} fmtB={v => mon(v, 0)} campo="@ingresos|d" />
    </Tarjeta>
    <MatrizIngresos anidar filas={D.ing_tipo_metodo ?? []} titulo="Por concepto y forma de pago" descripcion="De qué se ingresó (servicios, productos…) y cómo se pagó · cada pago se reparte entre los renglones del ticket" />
    <MatrizIngresos campo="sede" filas={D.ing_sede_metodo ?? []} titulo="Por sucursal y forma de pago" descripcion="Cuánto ingresó cada sucursal y en qué medio" />
    <div className="tb-grid tb-g2">
      <MatrizIngresos campo="atendio" filas={D.ing_podologo_metodo ?? []} titulo="Por podólogo que atendió" descripcion="Ingreso de los renglones que atendió cada persona" />
      <MatrizIngresos campo="vendedor" filas={D.ing_vendedor_metodo ?? []} titulo="Por quien vendió" descripcion="Vendedor del ticket (o el cajero si no hay vendedor)" />
    </div>
  </>
}

// ───────────── Servicios ─────────────
function Servicios({ D }) {
  const T = uno(D.sv_tot), dias = serie(D.sv_dia, ['servicios', 'importe'])
  if (!num(T.servicios)) return <div className="tb-card tb-vacio">No hay servicios prestados en este período y sucursal.</div>
  const top = (D.sv_servicio ?? [])[0]
  return <>
    <div className="tb-tit"><span className="tb-vivo" style={{ background: 'var(--mo)', boxShadow: '0 0 0 4px rgba(123,94,167,.18)' }} /><h2>Servicios prestados</h2><span className="sub">Cuántos de cada tipo se dieron y cuánto ingresaron</span></div>
    <div className="tb-kpis">
      <Kpi res l="Servicios prestados" v={ent(T.servicios)} s={`en ${ent(T.tickets)} tickets`} />
      <Kpi c="n" l="Ingresos por servicios" v={mon(T.importe)} s="importe de los renglones" />
      <Kpi c="a" l="Tipos de servicio" v={ent(T.distintos)} s="distintos en el período" />
      <Kpi c="g" l="Ingreso promedio" v={mon(prom(T.importe, T.servicios), 0)} s="por servicio" />
      <Kpi l="Servicio más frecuente" v={top ? top.nombre : '—'} s={top ? `${ent(top.servicios)} veces · ${mon(top.importe, 0)}` : ''} />
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Servicios por día" d="Servicios prestados (barras) e ingresos (línea)">
        <Leyenda items={[['Servicios', '#7b5ea7'], ['Ingresos', '#f5a623']]} />
        <Combo claves={dias.claves} labels={dias.labels} barras={[{ n: 'Servicios', v: dias.v.servicios }]} linea={dias.v.importe} nomL="Ingresos" fmtL={v => mon(v, 0)} etiqueta={dias.claves.length <= 16} />
      </Tarjeta>
      <Tarjeta t="Por sucursal" d="Servicios prestados"><Filas rows={(D.sv_sede ?? []).map(r => ({ n: corto(r.nombre), v: r.servicios, m: r.importe, f: F('sede', r.nombre) }))} color={COL_SEDE} sub={r => mon(r.m, 0)} fmt={v => ent(v) + ' serv.'} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Qué servicios se dieron" d="Los más frecuentes · cantidad e ingreso"><Filas rows={(D.sv_servicio ?? []).map(r => ({ n: r.nombre, v: r.servicios, m: r.importe, f: F('servicio', r.nombre) }))} color={['#7b5ea7', '#1565c0']} sub={r => mon(r.m, 0)} fmt={v => ent(v) + ' veces'} /></Tarjeta>
      <div>
        <Tarjeta t="Por categoría" d="Familia del servicio"><Filas rows={(D.sv_categoria ?? []).map(r => ({ n: r.nombre, v: r.servicios, m: r.importe, f: F('categoria', r.nombre) }))} color={['#1565c0', '#f5a623', '#0a8a4a']} sub={r => mon(r.m, 0)} fmt={v => ent(v) + ' serv.'} /></Tarjeta>
        <div style={{ height: 14 }} />
        <Tarjeta t="Quién atendió" d="Servicios por profesional"><Filas rows={(D.sv_atendio ?? []).map(r => ({ n: r.nombre, v: r.servicios, m: r.importe, f: F('atendio', r.nombre) }))} color={['#0a8a4a', '#7b5ea7']} sub={r => mon(r.m, 0)} fmt={v => ent(v) + ' serv.'} /></Tarjeta>
      </div>
    </div>
  </>
}

// ───────────── Inventario ─────────────
function Inventario({ D }) {
  const T = uno(D.inv_tot), verCostos = D.ve_costos !== false && T.valor_compra != null
  if (!num(T.piezas)) return <div className="tb-card tb-vacio">No hay existencias en esta sucursal.</div>
  const sub = r => `${ent(r.articulos)} art. · ${mon(r.valor_venta, 0)}${verCostos ? ` venta · ${mon(r.valor_compra, 0)} compra` : ''}`
  const fil = (arr, k) => (arr ?? []).map(r => ({ n: r.nombre, v: r.piezas, a: r.articulos, valor_venta: r.valor_venta, valor_compra: r.valor_compra, f: F(k, r.nombre) }))
  const sedes = D.inv_sede ?? []
  return <>
    <div className="tb-tit"><span className="tb-vivo" style={{ background: 'var(--vd)', boxShadow: '0 0 0 4px rgba(10,138,74,.15)' }} /><h2>Inventario actual</h2><span className="sub">Existencias a hoy · cuántas piezas hay y cuánto valen</span></div>
    <div className="tb-kpis">
      <Kpi res l="Piezas en existencia" v={ent(T.piezas)} s={`${ent(T.articulos)} artículos distintos`} />
      <Kpi c="n" l="Valor a precio de venta" v={mon(T.valor_venta, 0)} s="existencia × precio de lista" />
      {verCostos && <Kpi c="r" l="Valor a precio de compra" v={mon(T.valor_compra, 0)} s={`parcial: ${ent(T.sin_costo)} artículos sin costo capturado`} />}
      <Kpi c="a" l="Piezas por artículo" v={prom(T.piezas, T.articulos).toFixed(1)} s="promedio" />
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Por sucursal" d="Piezas (barras) y valor a precio de venta (línea)">
        <Leyenda items={[['Piezas', '#7b5ea7'], ['Valor a precio de venta', '#f5a623']]} />
        <Combo claves={sedes.map(s => s.nombre)} campo="sede" labels={sedes.map(s => corto(s.nombre))} barras={[{ n: 'Piezas', v: sedes.map(s => s.piezas) }]} linea={sedes.map(s => s.valor_venta)} nomL="Valor a precio de venta" fmtL={v => mon(v, 0)} />
      </Tarjeta>
      <Tarjeta t="Por línea de producto" d="Piezas, artículos y valor"><Filas rows={fil(D.inv_linea, 'linea').slice(0, 12)} color={['#7b5ea7', '#1565c0']} sub={sub} fmt={v => ent(v) + ' pzas'} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Por proveedor" d="Proveedor de la última compra del artículo"><Filas rows={fil(D.inv_proveedor, 'proveedor')} color={['#1565c0', '#0a8a4a']} sub={sub} fmt={v => ent(v) + ' pzas'} /></Tarjeta>
      <Tarjeta t="Por tipo de producto" d="Clasificación del catálogo"><Filas rows={fil(D.inv_tipo, 'tipo')} color={['#f5a623', '#7b5ea7']} sub={sub} fmt={v => ent(v) + ' pzas'} /></Tarjeta>
    </div>
  </>
}

// ───────────── Compras ─────────────
function Compras({ D }) {
  const T = uno(D.cp_tot), dias = serie(D.cp_dia, ['total', 'docs'])
  if (!num(T.docs)) return <div className="tb-card tb-vacio">No hay compras en este período y sucursal.</div>
  const top = (D.cp_prov ?? [])[0]
  return <>
    <div className="tb-tit"><span className="tb-vivo" style={{ background: 'var(--az)', boxShadow: '0 0 0 4px rgba(21,101,192,.15)' }} /><h2>Compras</h2><span className="sub">Facturas de proveedor por fecha de factura</span></div>
    <div className="tb-kpis">
      <Kpi res c="a" l="Total comprado" v={mon(T.total, 0)} s={`${mon(T.subtotal, 0)} + ${mon(T.iva, 0)} de IVA`} />
      <Kpi l="Documentos" v={ent(T.docs)} s={`${ent(T.renglones)} renglones`} />
      <Kpi c="n" l="Productos distintos" v={ent(T.productos)} s={`${ent(T.piezas)} piezas compradas`} />
      <Kpi c="g" l="Proveedores" v={ent(T.proveedores)} s="a los que se compró" />
      <Kpi c="r" l="Proveedor principal" v={top ? top.nombre : '—'} s={top ? `${mon(top.total, 0)} · ${Math.round(num(top.total) / num(T.total) * 100)}% del total` : ''} />
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Compras por fecha" d="Total comprado (barras) y documentos (línea)">
        <Leyenda items={[['Total comprado', '#1565c0'], ['Documentos', '#f5a623']]} />
        <Combo claves={dias.claves} labels={dias.labels} barras={[{ n: 'Total', v: dias.v.total, color: '#1565c0' }]} linea={dias.v.docs} nomL="Documentos" fmtB={v => mon(v, 0)} etiqueta={dias.claves.length <= 16} />
      </Tarjeta>
      <Tarjeta t="A qué proveedores" d="Cuánto se les compró"><Filas rows={(D.cp_prov ?? []).map(r => ({ n: r.nombre, v: r.total, d: r.docs, f: F('proveedor', r.nombre) }))} color={['#1565c0', '#7b5ea7', '#f5a623', '#0a8a4a']} sub={r => r.d + ' doc.'} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g3">
      <Tarjeta t="Por sucursal" d="Dónde se registraron"><Filas rows={(D.cp_sede ?? []).map(r => ({ n: corto(r.nombre), v: r.total, d: r.docs, f: F('sede', r.nombre) }))} color={COL_SEDE} sub={r => r.d + ' doc.'} fmt={v => mon(v, 0)} /></Tarjeta>
      <Tarjeta t="Por línea de producto" d="Importe de renglones"><Filas rows={(D.cp_linea ?? []).map(r => ({ n: r.nombre, v: r.monto, p: r.piezas, f: F('conceptos', '~' + r.nombre) }))} color={['#7b5ea7', '#1565c0']} sub={r => ent(r.p) + ' pzas'} fmt={v => mon(v, 0)} /></Tarjeta>
      <Tarjeta t="Lo que más se compró" d="Por importe"><Filas rows={(D.cp_top ?? []).map(r => ({ n: r.nombre, v: r.monto, p: r.piezas, f: F('conceptos', '~' + r.nombre) }))} color={['#1565c0', '#0a8a4a']} sub={r => ent(r.p) + ' pzas'} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
  </>
}

// ───────────── Captura del inventario inicial ─────────────
function Inicial({ D }) {
  const base = D.cap_dia ?? []
  if (!base.length && !(D.conteos ?? []).length) return <div className="tb-card tb-vacio">Aún no hay capturas del inventario inicial.</div>
  const dias = diasRango(base.map(r => r.d)), por = mapa(base)
  const caps = dias.map(d => num(por[d]?.capturas)), pzs = dias.map(d => num(por[d]?.piezas))
  let ac = 0; const acum = pzs.map(v => (ac += v))
  const tc = sumar(base, r => r.capturas), tp = sumar(base, r => r.piezas), act = base.filter(r => num(r.capturas) > 0).length
  const conteos = D.conteos ?? [], apl = conteos.filter(c => c.estado === 'autorizado').length
  const horas = [...Array(14)].map((_, i) => i + 8), mat = {}
  ;(D.cap_heat ?? []).forEach(r => { mat[dia(r.d) + '|' + r.h] = num(r.n) })
  const diasHeat = [...new Set((D.cap_heat ?? []).map(r => dia(r.d)))].sort()
  const cam = num((D.cap_metodo ?? []).find(m => m.metodo === 'camara')?.n), man = num((D.cap_metodo ?? []).find(m => m.metodo === 'manual')?.n)
  const pers = (D.cap_persona ?? []).map(p => ({ n: p.persona.replace(/^Inventario /, '📱 '), v: p.capturas, p, f: F('persona', p.persona) }))
  const sedes = [...new Set((D.cap_dia_sede ?? []).map(r => r.sede))]
  const stack = sedes.map((s, i) => ({ n: s, f: F('sede', s), color: COL_SEDE[i % COL_SEDE.length], v: dias.map(d => num((D.cap_dia_sede ?? []).find(r => dia(r.d) === d && r.sede === s)?.capturas)) }))
  const mxProd = Math.max(...conteos.map(x => num(x.productos)), 1)
  return <>
    <div className="tb-tit"><span className="tb-vivo" /><h2>Captura del inventario inicial</h2>{dias.length > 0 && <span className="sub">Del {fcorta(dias[0])} al {fcorta(dias[dias.length - 1])} · lo que contaron las sucursales</span>}</div>
    <div className="tb-kpis">
      <Kpi res l="Capturas registradas" v={ent(tc)} s={`${ent(tp)} piezas contadas`} />
      <Kpi c="a" l="Días con captura" v={act} s={`de ${dias.length} días`} />
      <Kpi c="g" l="Sucursales aplicadas" v={`${apl} / ${conteos.length}`} s={`${conteos.length - apl} sin aplicar`} />
      <Kpi l="Con cámara" v={cam + man ? Math.round(cam / (cam + man) * 100) + '%' : '—'} s={`${ent(cam)} cámara · ${ent(man)} manual`} />
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Captura por día" d="Capturas (barras) y piezas acumuladas (línea)">
        <Leyenda items={[['Capturas del día', '#7b5ea7'], ['Piezas acumuladas', '#f5a623']]} />
        <Combo claves={dias} labels={dias.map(fcorta)} barras={[{ n: 'Capturas', v: caps }]} linea={acum} nomL="Piezas acumuladas" />
      </Tarjeta>
      <Tarjeta t="Mapa de calor · día y hora" d="Cuándo se capturó. Oscuro = más capturas"><Calor dias={diasHeat} horas={horas} mat={mat} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Captura por día y sucursal" d="Cada color es una sucursal"><Leyenda items={stack.map(s => [s.n, s.color])} /><Combo claves={dias} labels={dias.map(fcorta)} barras={stack} apilar etiqueta={false} h={280} /></Tarjeta>
      <Tarjeta t="Quién capturó" d="📱 = cuenta de inventario móvil"><Filas rows={pers} color="#7b5ea7" sub={r => `${ent(r.p.piezas)} pzas · ${r.p.dias} día(s)`} fmt={v => ent(v) + ' capt.'} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g12">
      <Tarjeta t="Método de captura" d="Cámara o manual"><Dona rows={[{ n: 'Cámara', v: cam, c: '#7b5ea7', f: 'metodo:camara' }, { n: 'Manual', v: man, c: '#f5a623', f: 'metodo:manual' }]} centro={cam + man ? Math.round(cam / (cam + man) * 100) + '%' : ''} /></Tarjeta>
      <Tarjeta t="Avance por sucursal" d="Conteos iniciales (a hoy)">
        {conteos.map(c => <div className="tb-prog" key={c.folio} data-f={F('folio', c.folio)} data-t={`${c.sede}\nToca para ver las capturas`}>
          <div className="n" title={c.sede}>{corto(c.sede)}</div>
          <div className="bar" style={{ flex: 1 }}><div style={{ width: `${num(c.productos) / mxProd * 100}%`, background: c.estado === 'autorizado' ? '#7b5ea7' : '#cfc7e0' }} /></div>
          <div style={{ width: 130, textAlign: 'right', fontSize: 12 }}><b>{ent(c.productos)}</b> prod · {ent(c.piezas)} pzas</div>
          <span className={`tb-pill ${c.estado === 'autorizado' ? 'ok' : 'pe'}`}>{c.estado === 'autorizado' ? 'Aplicado' : num(c.productos) ? 'Por aplicar' : 'Sin captura'}</span>
        </div>)}
      </Tarjeta>
    </div>
  </>
}

const TABS = [['consolidado', '🏠 Consolidado'], ['ingresos', '💵 Ingresos'], ['ventas', '🧾 Ventas (tickets)'], ['servicios', '🩺 Servicios'], ['inventario', '📦 Inventario'], ['compras', '🛒 Compras'], ['inicial', '📥 Captura inicial']]
const OPCIONES_PERIODO = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['antier', 'Antier'], ['semana', 'Esta semana'], ['semana_pasada', 'Semana pasada'], ['mes', 'Este mes'], ['mes_pasado', 'Mes pasado'], ['30', 'Últimos 30 días'], ['anio', 'Este año'], ['todo', 'Todo el historial']]

export default function TablerosOperativos() {
  const { sedes } = useApp()
  const [tab, setTab] = useState(() => (TABS.some(t => t[0] === window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'consolidado'))
  const [periodo, setPeriodo] = useState('mes')
  const [libre, setLibre] = useState({ a: '', b: '' })
  const [sede, setSede] = useState('')
  const [metrica, setMetrica] = useState('vt_imp')
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [drill, setDrill] = useState(null)   // { tipo, f }
  const [desde, hasta] = useMemo(() => rango(periodo, libre.a, libre.b), [periodo, libre])
  const meses = useMemo(meses12, [])

  const cargar = async () => {
    setCargando(true)
    const { data, error: e } = await rpc('tablero_resumen', { p_desde: desde, p_hasta: hasta, p_sede: sede || null })
    setCargando(false)
    if (e) setError(msgError(e)); else { setError(null); setDatos(data) }
  }
  useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t) }, [desde, hasta, sede])   // eslint-disable-line react-hooks/exhaustive-deps
  const ir = k => { setDrill(null); setTab(k); window.history.replaceState(null, '', '#' + k) }

  const tipoTab = TIPO_DETALLE[tab] ?? null
  const detTab = useDetalle(tipoTab, desde, hasta, sede)
  const tipoDrill = drill && drill.tipo !== tipoTab ? drill.tipo : null
  const detOtro = useDetalle(tipoDrill, desde, hasta, sede)
  const detDrill = drill ? (drill.tipo === tipoTab ? detTab : detOtro) : detTab
  const pick = (f, etiqueta) => {
    const m = String(f).match(/^@(\w+)\|(.*)$/)
    setDrill(m ? { tipo: m[1], f: m[2] || 'd:^', etiqueta } : { tipo: tipoTab, f, etiqueta })
  }
  const Cuerpo = { consolidado: Consolidado, ingresos: Ingresos, ventas: Ventas, servicios: Servicios, inventario: Inventario, compras: Compras, inicial: Inicial }[tab] ?? Consolidado

  return (
    <div className="pagina tb">
      <PageHeader titulo="Tableros" subtitulo="Portal global de la operación: ventas (tickets emitidos), servicios, inventario y compras, por período y por sucursal." />
      <div className="tb-tabs" role="tablist">{TABS.map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => ir(k)}>{n}</button>)}</div>
      <div className="tb-barra">
        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--mu)', letterSpacing: '.05em' }}>PERÍODO</label>
        <select aria-label="Período" value={periodo} onChange={e => setPeriodo(e.target.value)}>
          {OPCIONES_PERIODO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          <optgroup label="Por mes">{meses.map(([k, n]) => <option key={k} value={k}>{n[0].toUpperCase() + n.slice(1)}</option>)}</optgroup>
          <option value="libre">Personalizado…</option>
        </select>
        {periodo === 'libre' && <><input type="date" aria-label="Desde" value={libre.a} onChange={e => setLibre(l => ({ ...l, a: e.target.value }))} /><span>a</span><input type="date" aria-label="Hasta" value={libre.b} onChange={e => setLibre(l => ({ ...l, b: e.target.value }))} /></>}
        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--mu)', letterSpacing: '.05em', marginLeft: 6 }}>SUCURSAL</label>
        <select aria-label="Sucursal" value={sede} onChange={e => setSede(e.target.value)}>
          <option value="">Todas las sucursales</option>
          {(sedes ?? []).filter(s => s.activa !== false).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select>
        <button className="btn sm o" onClick={cargar} disabled={cargando}><RefreshCw size={13} style={{ verticalAlign: -2 }} /> {cargando ? 'Actualizando…' : 'Actualizar'}</button>
        <div className="sp" />
        {desde && <span className="m">{desde === hasta ? fcorta(desde) : `${fcorta(desde)} → ${fcorta(hasta)}`}</span>}
        {datos?.generado && <span className="m">Actualizado {new Date(datos.generado).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>}
      </div>
      {error ? <div className="card" style={{ color: 'var(--red)' }}>{error}</div>
        : !datos ? <div className="card">Cargando…</div>
          : <><ConTooltip onPick={pick}><Cuerpo D={datos} metrica={metrica} setMetrica={setMetrica} /></ConTooltip>{tipoTab && <SeccionDetalle tipo={tipoTab} det={detTab} />}</>}
      <VentanaDetalle tipo={drill?.tipo ?? tipoTab ?? 'ventas'} det={detDrill} filtro={drill?.f ?? null} onClose={() => setDrill(null)} />
      <div className="tb-nota">El inventario es siempre «a hoy»; el período y la sucursal filtran tickets, servicios, compras y capturas. Ventas = tickets emitidos (notas de venta), sin cancelados.</div>
    </div>
  )
}
