// Tableros operativos (pedido del dueño, 2026-12-21): cuatro pestañas con el estilo del tablero de IwolPark, alimentadas en vivo por la RPC tablero_resumen (migración 502).
//   · Captura inicial: capturas por día, mapa de calor día × hora, por sucursal, por persona, cámara/manual y avance de conteos.
//   · Inventario: valor por sucursal (venta y compra), movimientos por día y tipo, existencia por línea.
//   · Ventas y tickets: ingresos por día, desglose de tickets, sucursal, método de pago, servicios/productos, hora y lo más vendido.
//   · Compras: total por fecha de factura, por proveedor, lo más comprado.
// Período: todo / hoy / 7 / 30 días / este mes / fechas libres. Se actualiza sola cada minuto. Solo Administración y supervisión (por RLS, cada quien ve sus sucursales).
import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { rpc } from '../../lib/api'
import PageHeader from '../../components/ui/PageHeader'
import { msgError } from '../plataforma/inventario/comun'
import { Combo, ConTooltip, Dona, Filas, Calor, Kpi, Leyenda, Tarjeta, dia, diasRango, ent, fcorta, mon, num, sumar } from '../../components/ui/GraficasTablero'
import { SeccionDetalle, TIPO_DETALLE, VentanaDetalle, useDetalle } from './DetalleTablero'
import './tableros.css'

const COL_SEDE = ['#7b5ea7', '#1565c0', '#f5a623', '#0a8a4a', '#d32f2f', '#8e24aa']
const corto = s => String(s ?? '').replace(/^Pie Clinic\s*/i, '').replace(' (matriz)', '')
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const sumaDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
function rango(clave, a, b) {
  const hoy = new Date()
  switch (clave) {
    case 'hoy': return [iso(hoy), iso(hoy)]
    case '7': return [iso(sumaDias(hoy, -6)), iso(hoy)]
    case '30': return [iso(sumaDias(hoy, -29)), iso(hoy)]
    case 'mes': return [iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), iso(hoy)]
    case 'libre': return [a || null, b || null]
    default: return [null, null]
  }
}
const F = (k, v) => `${k}:${String(v ?? '').replace(/;/g, ' ')}`
const mapa = (a, k) => Object.fromEntries((a ?? []).map(r => [dia(r.d), r]))

// ───────────── Captura del inventario inicial ─────────────
function Inicial({ D }) {
  const base = D.cap_dia ?? []
  if (!base.length && !(D.conteos ?? []).length) return <div className="tb-card tb-vacio">Aún no hay capturas del inventario inicial.</div>
  const dias = diasRango(base.map(r => r.d)), por = mapa(base)
  const caps = dias.map(d => num(por[d]?.capturas)), pzs = dias.map(d => num(por[d]?.piezas))
  let ac = 0; const acum = pzs.map(v => (ac += v))
  const tc = sumar(base, r => r.capturas), tp = sumar(base, r => r.piezas), act = base.filter(r => num(r.capturas) > 0).length
  const mejor = base.length ? base.reduce((a, b) => (num(b.capturas) > num(a.capturas) ? b : a)) : null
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
    <div className="tb-tit"><span className="tb-vivo" /><h2>Captura del inventario inicial</h2>{dias.length > 0 && <span className="sub">Del {fcorta(dias[0])} al {fcorta(dias[dias.length - 1])} · lo que contaron las sucursales, día por día</span>}</div>
    <div className="tb-kpis">
      <Kpi res l="Capturas registradas" v={ent(tc)} s={`${ent(tp)} piezas contadas`} />
      <Kpi c="a" l="Días con captura" v={act} s={`de ${dias.length} días del periodo`} />
      <Kpi c="n" l="Mejor día" v={mejor ? fcorta(mejor.d) : '—'} s={mejor ? `${ent(mejor.capturas)} capturas · ${ent(mejor.piezas)} pzas` : ''} />
      <Kpi l="Promedio por día activo" v={act ? ent(Math.round(tc / act)) : '—'} s="capturas" />
      <Kpi c="g" l="Sucursales aplicadas" v={`${apl} / ${conteos.length}`} s={`${conteos.length - apl} sin aplicar todavía`} />
      <Kpi l="Con cámara" v={cam + man ? Math.round(cam / (cam + man) * 100) + '%' : '—'} s={`${ent(cam)} cámara · ${ent(man)} manual`} />
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Captura por día" d="Capturas por día (barras) y piezas acumuladas (línea) · pasa el cursor para ver el detalle">
        <Leyenda items={[['Capturas del día', '#7b5ea7'], ['Piezas acumuladas', '#f5a623']]} />
        <Combo claves={dias} labels={dias.map(fcorta)} barras={[{ n: 'Capturas', v: caps }]} linea={acum} nomL="Piezas acumuladas" />
      </Tarjeta>
      <Tarjeta t="Mapa de calor · día y hora" d="Cuándo se capturó (hora de la Ciudad de México). Oscuro = más capturas"><Calor dias={diasHeat} horas={horas} mat={mat} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Captura por día y sucursal" d="Cada color es una sucursal">
        <Leyenda items={stack.map(s => [s.n, s.color])} />
        <Combo claves={dias} labels={dias.map(fcorta)} barras={stack} apilar etiqueta={false} h={280} />
      </Tarjeta>
      <Tarjeta t="Quién capturó" d="📱 = cuenta de inventario móvil de la sucursal">
        <Filas rows={pers} color="#7b5ea7" sub={r => `${ent(r.p.piezas)} pzas · ${r.p.dias} día(s)`} fmt={v => ent(v) + ' capt.'} />
      </Tarjeta>
    </div>
    <div className="tb-grid tb-g12">
      <Tarjeta t="Método de captura" d="Cámara (escáner) o manual"><Dona rows={[{ n: 'Cámara', v: cam, c: '#7b5ea7', f: 'metodo:camara' }, { n: 'Manual', v: man, c: '#f5a623', f: 'metodo:manual' }]} centro={cam + man ? Math.round(cam / (cam + man) * 100) + '%' : ''} /></Tarjeta>
      <Tarjeta t="Avance por sucursal" d="Conteos iniciales: estado y lo contado (a hoy)">
        {conteos.map(c => <div className="tb-prog" key={c.folio} data-f={F('folio', c.folio)} data-t={`${c.sede}\nClic para ver las capturas`}>
          <div className="n" title={c.sede}>{corto(c.sede)}</div>
          <div className="bar" style={{ flex: 1 }}><div style={{ width: `${num(c.productos) / mxProd * 100}%`, background: c.estado === 'autorizado' ? '#7b5ea7' : '#cfc7e0' }} /></div>
          <div style={{ width: 130, textAlign: 'right', fontSize: 12 }}><b>{ent(c.productos)}</b> prod · {ent(c.piezas)} pzas</div>
          <span className={`tb-pill ${c.estado === 'autorizado' ? 'ok' : 'pe'}`}>{c.estado === 'autorizado' ? 'Aplicado' : num(c.productos) ? 'Por aplicar' : 'Sin captura'}</span>
        </div>)}
      </Tarjeta>
    </div>
  </>
}

// ───────────── Inventario ─────────────
function Inventario({ D }) {
  const inv = D.inv_sede ?? []
  const art = sumar(inv, r => r.articulos), uni = sumar(inv, r => r.unidades), vv = sumar(inv, r => r.valor_venta), vc = sumar(inv, r => r.valor_compra)
  const verCostos = D.ve_costos !== false && inv.some(r => r.valor_compra != null)
  const nm = sumar(D.mov_tipo, r => r.n), tr = (D.traspasos ?? []).find(t => t.estado === 'enviado')
  const dias = diasRango((D.mov_dia ?? []).map(r => r.d))
  const tipos = [['compra', 'Compra', '#1565c0'], ['conteo', 'Conteo inicial / ajuste', '#7b5ea7'], ['venta', 'Venta', '#f5a623'], ['traspaso_entrada', 'Traspaso entrada', '#0a8a4a'], ['traspaso_salida', 'Traspaso salida', '#d32f2f']]
  const stack = tipos.map(([k, n, c]) => ({ n, f: `tipo:${k}`, color: c, v: dias.map(d => num((D.mov_dia ?? []).find(r => dia(r.d) === d && r.tipo === k)?.pzas)) }))
  const mt = Object.fromEntries(tipos.map(([k, n, c]) => [k, { n, c }]))
  const mxv = Math.max(...inv.map(s => num(s.valor_venta)), 1)
  const barras = [{ n: 'A precio de venta', v: inv.map(s => s.valor_venta), color: '#1565c0' }, ...(verCostos ? [{ n: 'A precio de compra', v: inv.map(s => s.valor_compra), color: '#f5a623' }] : [])]
  return <>
    <div className="tb-tit"><span className="tb-vivo" style={{ background: 'var(--vd)', boxShadow: '0 0 0 4px rgba(10,138,74,.15)' }} /><h2>Inventario actual</h2><span className="sub">Existencia por sucursal, valorada a precio de venta{verCostos ? ' y a costo de compra' : ''} · los movimientos siguen el período elegido</span></div>
    <div className="tb-kpis">
      <Kpi res l="Artículos con existencia" v={ent(art)} s="suma de las sucursales" />
      <Kpi c="a" l="Unidades" v={ent(uni)} s="piezas en existencia" />
      <Kpi c="n" l="Valor a precio de venta" v={mon(vv, 0)} s="existencia × precio de lista" />
      {verCostos && <Kpi c="r" l="Valor a precio de compra" v={mon(vc, 0)} s="parcial: faltan costos por capturar" />}
      <Kpi l="Movimientos de inventario" v={ent(nm)} s="kardex del período" />
      <Kpi c="g" l="Traspasos en tránsito" v={tr ? tr.n : 0} s={tr ? `${ent(tr.unidades)} unidades enviadas` : 'ninguno'} />
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Valor del inventario por sucursal" d={verCostos ? 'Precio de venta (azul) vs. precio de compra (naranja)' : 'A precio de venta'}>
        <Leyenda items={barras.map(b => [b.n, b.color])} />
        <Combo claves={inv.map(s => s.sede)} campo="sede" labels={inv.map(s => corto(s.sede))} barras={barras} fmtB={v => mon(v, 0)} etiqueta={false} />
      </Tarjeta>
      <Tarjeta t="Artículos y unidades por sucursal" d="Qué tiene cada sucursal hoy">
        {inv.map(s => <div className="tb-fila" key={s.sede} data-f={F('sede', s.sede)} data-t={`${s.sede}\nClic para ver el detalle`}><div className="t"><b>{s.sede}</b><span>{ent(s.articulos)} artículos · {ent(s.unidades)} pzas · {mon(s.valor_venta, 0)}</span></div><div className="bar"><div style={{ width: `${num(s.valor_venta) / mxv * 100}%`, background: '#7b5ea7' }} /></div></div>)}
      </Tarjeta>
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Movimientos por día" d="Piezas movidas por tipo de movimiento">
        <Leyenda items={tipos.map(([, n, c]) => [n, c])} />
        <Combo claves={dias} labels={dias.map(fcorta)} barras={stack} apilar etiqueta={false} h={290} />
      </Tarjeta>
      <Tarjeta t="Tipos de movimiento" d="Cuántos registros del kardex">
        <Filas rows={(D.mov_tipo ?? []).map(r => ({ n: mt[r.tipo]?.n || r.tipo, v: r.n, c: mt[r.tipo]?.c, pz: r.pzas, f: `tipo:${r.tipo}` }))} sub={r => ent(r.pz) + ' pzas'} />
      </Tarjeta>
    </div>
    <Tarjeta t="Existencia por línea de producto" d="Las 10 líneas con más piezas">
      <Filas rows={(D.inv_categoria ?? []).map(r => ({ n: r.categoria, v: r.unidades, a: r.articulos, f: F('categoria', r.categoria) }))} color={['#7b5ea7', '#1565c0']} sub={r => ent(r.a) + ' artículos'} fmt={v => ent(v) + ' pzas'} />
    </Tarjeta>
  </>
}

// ───────────── Ventas y tickets ─────────────
function Ventas({ D }) {
  const vd = D.ventas_dia ?? []
  if (!vd.length) return <div className="tb-card tb-vacio">No hay ventas en este período.</div>
  const dias = diasRango(vd.map(r => r.d)), por = mapa(vd)
  const ing = sumar(vd, r => r.ingresos), tk = sumar(vd, r => r.tickets), cob = sumar(vd, r => r.cobrados)
  const est = Object.fromEntries((D.ventas_estado ?? []).map(r => [r.estado, r])), ab = num(est.cuenta_abierta?.n) + num(est.por_cobrar?.n)
  const mejor = vd.reduce((a, b) => (num(b.ingresos) > num(a.ingresos) ? b : a))
  const horas = D.ventas_hora ?? [], hs = [...Array(16)].map((_, i) => i + 7)
  const efe = num((D.pagos_metodo ?? []).find(p => p.metodo === 'efectivo')?.monto), tar = num((D.pagos_metodo ?? []).find(p => p.metodo === 'tarjeta')?.monto)
  const NEST = { cobrada: 'Cobrada', por_cobrar: 'Por cobrar', cuenta_abierta: 'Cuenta abierta' }, CEST = { cobrada: '#0a8a4a', por_cobrar: '#7b5ea7', cuenta_abierta: '#1565c0' }
  return <>
    <div className="tb-tit"><span className="tb-vivo" /><h2>Ventas y tickets emitidos</h2><span className="sub">Del {fcorta(dias[0])} al {fcorta(dias[dias.length - 1])}</span></div>
    <div className="tb-kpis">
      <Kpi res c="n" l="Ingresos cobrados" v={mon(ing)} s={`${cob} tickets cobrados`} />
      <Kpi l="Tickets emitidos" v={ent(tk)} s="abiertos + cobrados" />
      <Kpi c="g" l="Ticket promedio" v={cob ? mon(ing / cob) : '—'} s="por ticket cobrado" />
      <Kpi c="r" l="Cuentas por cobrar" v={ab} s={`${est.cuenta_abierta?.n || 0} abiertas · ${est.por_cobrar?.n || 0} por cobrar`} />
      <Kpi c="a" l="Mejor día" v={fcorta(mejor.d)} s={`${mon(mejor.ingresos, 0)} · ${mejor.tickets} tickets`} />
      <Kpi l="Pago en efectivo" v={efe + tar ? Math.round(efe / (efe + tar) * 100) + '%' : '—'} s={`${mon(efe, 0)} efectivo · ${mon(tar, 0)} tarjeta`} />
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Ingresos por día" d="Ingresos cobrados (barras) y tickets emitidos (línea)">
        <Leyenda items={[['Ingresos cobrados', '#7b5ea7'], ['Tickets emitidos', '#f5a623']]} />
        <Combo claves={dias} labels={dias.map(fcorta)} barras={[{ n: 'Ingresos', v: dias.map(d => num(por[d]?.ingresos)) }]} linea={dias.map(d => num(por[d]?.tickets))} nomL="Tickets" fmtB={v => mon(v, 0)} />
      </Tarjeta>
      <Tarjeta t="Desglose de tickets" d="Estado de cada ticket">
        <div className="tb-cajas">
          <div className="tb-caja"><b style={{ color: 'var(--vd)' }}>{cob}</b><span>Cobrados</span></div>
          <div className="tb-caja"><b style={{ color: 'var(--mo)' }}>{est.por_cobrar?.n || 0}</b><span>Por cobrar</span></div>
          <div className="tb-caja"><b style={{ color: 'var(--az)' }}>{est.cuenta_abierta?.n || 0}</b><span>Abiertos</span></div>
        </div>
        <Filas rows={(D.ventas_estado ?? []).map(r => ({ n: NEST[r.estado] || r.estado, v: r.n, m: r.monto, c: CEST[r.estado], f: `estado:${r.estado}` }))} sub={r => mon(r.m, 0)} />
      </Tarjeta>
    </div>
    <div className="tb-grid tb-g3">
      <Tarjeta t="Rendimiento por sucursal" d="Ingresos cobrados"><Filas rows={(D.ventas_sede ?? []).map(r => ({ n: r.sede, v: r.ingresos, t: r.tickets, f: F('sede', r.sede) }))} color="#7b5ea7" sub={r => r.t + ' tickets'} fmt={v => mon(v, 0)} /></Tarjeta>
      <Tarjeta t="Método de pago" d="Monto recibido"><Dona rows={(D.pagos_metodo ?? []).map(r => ({ n: r.metodo === 'efectivo' ? 'Efectivo' : r.metodo === 'tarjeta' ? 'Tarjeta' : r.metodo, v: r.monto, c: r.metodo === 'efectivo' ? '#0a8a4a' : '#1565c0', f: F('metodos', '~' + r.metodo) }))} fmt={v => mon(v, 0)} /></Tarjeta>
      <Tarjeta t="Servicios vs. productos" d="Importe vendido en tickets cobrados"><Dona rows={(D.ventas_tipo ?? []).map(r => ({ n: r.tipo === 'servicio' ? 'Servicios' : r.tipo === 'producto' ? 'Productos' : r.tipo, v: r.monto, c: r.tipo === 'servicio' ? '#7b5ea7' : '#f5a623', f: F('tipos', '~' + r.tipo) }))} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Ingresos por hora" d="Hora de cobro (Ciudad de México)">
        <Combo claves={hs} campo="h" labels={hs.map(h => h + ':00')} barras={[{ n: 'Ingresos', v: hs.map(h => num(horas.find(r => r.h === h)?.monto)) }]} linea={hs.map(h => num(horas.find(r => r.h === h)?.n))} nomL="Tickets" fmtB={v => mon(v, 0)} h={270} etiqueta={false} />
      </Tarjeta>
      <Tarjeta t="Lo más vendido" d="Por importe"><Filas rows={(D.ventas_top ?? []).map(r => ({ n: r.item, v: r.monto, k: r.cant, f: F('conceptos', '~' + r.item) }))} color={['#1565c0', '#7b5ea7']} sub={r => r.k + ' vendidos'} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
  </>
}

// ───────────── Compras ─────────────
function Compras({ D }) {
  const T = (D.compras_tot ?? [])[0], cd = D.compras_dia ?? []
  if (!T || !num(T.docs)) return <div className="tb-card tb-vacio">No hay compras en este período (o tu rol no ve compras).</div>
  const dias = cd.map(r => dia(r.d)).sort(), por = mapa(cd)
  const provs = (D.compras_prov ?? []).filter(p => num(p.total) > 0), sinImp = (D.compras_prov ?? []).filter(p => num(p.total) === 0).reduce((s, p) => s + num(p.docs), 0)
  const mejor = cd.reduce((a, b) => (num(b.total) > num(a.total) ? b : a)), top = provs[0]
  return <>
    <div className="tb-tit"><span className="tb-vivo" style={{ background: 'var(--az)', boxShadow: '0 0 0 4px rgba(21,101,192,.15)' }} /><h2>Compras</h2><span className="sub">Facturas de proveedor · {dias.length} fechas de factura, del {fcorta(dias[0])} al {fcorta(dias[dias.length - 1])}</span></div>
    <div className="tb-kpis">
      <Kpi res c="a" l="Total comprado" v={mon(T.total, 0)} s="IVA incluido" />
      <Kpi l="Documentos" v={ent(T.docs)} s={`${ent(T.renglones)} renglones`} />
      <Kpi c="n" l="Subtotal" v={mon(T.subtotal, 0)} s="antes de IVA" />
      <Kpi c="g" l="IVA" v={mon(T.iva, 0)} s="acreditable" />
      <Kpi l="Proveedor principal" v={top?.proveedor || '—'} s={top ? `${mon(top.total, 0)} · ${Math.round(num(top.total) / num(T.total) * 100)}% del total` : ''} />
      <Kpi c="r" l="Mayor día de compra" v={fcorta(mejor.d)} s={`${mon(mejor.total, 0)} · ${mejor.docs} documentos`} />
    </div>
    <div className="tb-grid tb-g21">
      <Tarjeta t="Compras por fecha de factura" d="Solo las fechas con compras · total (barras) y documentos (línea)">
        <Leyenda items={[['Total comprado', '#1565c0'], ['Documentos', '#f5a623']]} />
        <Combo claves={dias} labels={dias.map(fcorta)} barras={[{ n: 'Total', v: dias.map(d => num(por[d]?.total)), color: '#1565c0' }]} linea={dias.map(d => num(por[d]?.docs))} nomL="Documentos" fmtB={v => mon(v, 0)} />
      </Tarjeta>
      <Tarjeta t="Por proveedor" d="Total comprado">
        <Filas rows={provs.map(r => ({ n: r.proveedor, v: r.total, d: r.docs, f: F('proveedor', r.proveedor) }))} color={['#1565c0', '#7b5ea7', '#f5a623', '#0a8a4a']} sub={r => r.d + ' doc.'} fmt={v => mon(v, 0)} />
        {sinImp > 0 && <div className="tb-vacio" style={{ padding: '8px 0 0', textAlign: 'left' }}>+ {sinImp} documentos sin importe capturado</div>}
      </Tarjeta>
    </div>
    <div className="tb-grid tb-g2">
      <Tarjeta t="Lo que más se compró" d="Por importe de renglón"><Filas rows={(D.compras_top ?? []).map(r => ({ n: r.item, v: r.monto, k: r.cant, f: F('conceptos', '~' + r.item) }))} color={['#7b5ea7', '#1565c0']} sub={r => ent(r.k) + ' pzas'} fmt={v => mon(v, 0)} /></Tarjeta>
      <Tarjeta t="Compras por sucursal" d="Dónde se registraron"><Filas rows={(D.compras_sede ?? []).map(r => ({ n: r.sede, v: r.total, d: r.docs, f: F('sede', r.sede) }))} color="#1565c0" sub={r => r.d + ' doc.'} fmt={v => mon(v, 0)} /></Tarjeta>
    </div>
  </>
}

const TABS = [['inicial', '📥 Captura inicial', Inicial], ['inventario', '📦 Inventario', Inventario], ['ventas', '🧾 Ventas y tickets', Ventas], ['compras', '🛒 Compras', Compras]]

export default function TablerosOperativos() {
  const [tab, setTab] = useState(() => (TABS.some(t => t[0] === window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'inicial'))
  const [periodo, setPeriodo] = useState('todo')
  const [libre, setLibre] = useState({ a: '', b: '' })
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [drill, setDrill] = useState(null)
  const [desde, hasta] = useMemo(() => rango(periodo, libre.a, libre.b), [periodo, libre])

  const cargar = async () => {
    setCargando(true)
    const { data, error: e } = await rpc('tablero_resumen', { p_desde: desde, p_hasta: hasta })
    setCargando(false)
    if (e) setError(msgError(e)); else { setError(null); setDatos(data) }
  }
  useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t) }, [desde, hasta])   // eslint-disable-line react-hooks/exhaustive-deps
  const ir = k => { setDrill(null); setTab(k); window.history.replaceState(null, '', '#' + k) }
  const tipoDet = TIPO_DETALLE[tab]
  const det = useDetalle(tipoDet, desde, hasta)
  const Activa = TABS.find(t => t[0] === tab)?.[2] ?? Inicial

  return (
    <div className="pagina tb">
      <PageHeader titulo="Tableros" subtitulo="Captura del inventario inicial, inventario, ventas y tickets, y compras. Se actualiza solo cada minuto." />
      <div className="tb-tabs" role="tablist">{TABS.map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => ir(k)}>{n}</button>)}</div>
      <div className="tb-barra">
        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--mu)', letterSpacing: '.05em' }}>PERÍODO</label>
        <select aria-label="Período" value={periodo} onChange={e => setPeriodo(e.target.value)}>
          <option value="todo">Todo el historial</option><option value="hoy">Hoy</option><option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="mes">Este mes</option><option value="libre">Personalizado</option>
        </select>
        {periodo === 'libre' && <><input type="date" aria-label="Desde" value={libre.a} onChange={e => setLibre(l => ({ ...l, a: e.target.value }))} /><span>a</span><input type="date" aria-label="Hasta" value={libre.b} onChange={e => setLibre(l => ({ ...l, b: e.target.value }))} /></>}
        <button className="btn sm o" onClick={cargar} disabled={cargando}><RefreshCw size={13} style={{ verticalAlign: -2 }} /> {cargando ? 'Actualizando…' : 'Actualizar'}</button>
        <div className="sp" />
        {datos?.generado && <span className="m">Actualizado {new Date(datos.generado).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>}
      </div>
      {error ? <div className="card" style={{ color: 'var(--red)' }}>{error}</div>
        : !datos ? <div className="card">Cargando…</div>
          : <><ConTooltip onPick={f => setDrill(f)}><Activa D={datos} /></ConTooltip><SeccionDetalle tipo={tipoDet} det={det} /></>}
      <VentanaDetalle tipo={tipoDet} det={det} filtro={drill} onClose={() => setDrill(null)} />
      <div className="tb-nota">El inventario actual y el avance de conteos son siempre «a hoy»; el período filtra capturas, movimientos, ventas y compras.</div>
    </div>
  )
}
