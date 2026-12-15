// Editores del reporte del día: nota de venta (renglones con búsqueda de lo escrito en la nota) y nota de cargo (pago a proveedor o gasto).
import { useEffect, useRef, useState } from 'react'
import { Plus, Search, Trash2, PackageCheck, Stethoscope, Type, Image as ImageIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../../../components/ui/Modal'
import FotoUploader from '../../../components/ui/FotoUploader'
import { rpc, leer } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { BUCKETS, urlFirmada } from '../../../lib/urlFirmada'
import {
  renglonVacio, importeRenglon, totalNota, sumaPagos, cuadraPago, erroresNota, notaParaGuardar, renglonDesdeBusqueda, cargoVacio,
} from '../../../lib/comercial/notasVenta'

const n = v => Number(v ?? 0)
const qty = v => Number(v ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 3 })

export function FotoGuardada({ ruta, alto = 72 }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; setUrl(null); if (ruta) urlFirmada(BUCKETS.comprobantes, ruta, 900).then(u => vivo && setUrl(u)); return () => { vivo = false } }, [ruta])
  if (!ruta) return null
  return url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Foto de la nota" style={{ height: alto, borderRadius: 6, border: '1px solid var(--border)' }} /></a>
    : <span style={{ fontSize: 12, color: 'var(--muted)' }}><ImageIcon size={13} style={{ verticalAlign: -2 }} /> foto</span>
}

/** Un renglón: lo que dice la nota → búsqueda en el catálogo → producto o servicio elegido. */
function Renglon({ g, i, sede, onCambio, onQuitar }) {
  const [buscando, setBuscando] = useState(false)
  const [res, setRes] = useState(null)
  const [abierto, setAbierto] = useState(false)
  const t = useRef(null)
  const ligado = g.producto_id || g.servicio_id

  async function buscar(texto) {
    if (!texto || texto.trim().length < 2) { setRes(null); return }
    setBuscando(true)
    const { data, error } = await rpc('nv_buscar', { p_texto: texto, p_sede: sede, p_limite: 10 })
    setBuscando(false)
    if (error) return toast.error(error.message)
    setRes(data ?? []); setAbierto(true)
  }
  function escribir(v) {
    onCambio({ ...g, texto: v, ...(g.tipo !== 'otro' && ligado ? { producto_id: null, servicio_id: null, nombre: '', precio_lista: null, existencia: null } : {}) })
    clearTimeout(t.current)
    if (g.tipo !== 'otro') t.current = setTimeout(() => buscar(v), 350)
  }
  const elegir = item => { onCambio(renglonDesdeBusqueda(g, item)); setAbierto(false) }
  const sinLigar = g.tipo !== 'otro' && !ligado && String(g.texto ?? '').trim()
  const distinto = g.precio_lista != null && g.precio_unitario !== '' && Math.abs(n(g.precio_lista) - n(g.precio_unitario)) >= 0.005

  return (
    <div style={{ borderBottom: '1px solid var(--border, #eee)', padding: '8px 0' }} data-testid="renglon-nota">
      <div style={{ display: 'grid', gridTemplateColumns: '28px minmax(180px, 1fr) 80px 110px 100px 32px', gap: 6, alignItems: 'center' }}>
        <span style={{ color: 'var(--muted)', fontSize: 12 }}>{i + 1}</span>
        <div style={{ position: 'relative' }}>
          <input value={g.texto ?? ''} onChange={e => escribir(e.target.value)} onFocus={() => res?.length && setAbierto(true)}
            placeholder={g.tipo === 'otro' ? 'Concepto (no mueve inventario)' : 'Lo que dice la nota: «funda gel talón»'} aria-label={`Renglón ${i + 1}`} />
          {abierto && res && (
            <div style={{ position: 'absolute', zIndex: 30, top: '100%', left: 0, right: 0, background: 'var(--white)', boxShadow: '0 8px 24px rgba(0,0,0,.18)', borderRadius: 8, maxHeight: 280, overflowY: 'auto' }}>
              {!res.length && <div style={{ padding: 10, fontSize: 12.5, color: 'var(--muted)' }}>Sin coincidencias. Prueba otras palabras o márcalo como «otro».</div>}
              {res.map(item => (
                <button key={item.tipo + item.id} type="button" onMouseDown={e => { e.preventDefault(); elegir(item) }}
                  style={{ display: 'flex', width: '100%', textAlign: 'left', gap: 8, padding: '7px 10px', border: 'none', background: 'none', cursor: 'pointer', borderBottom: '1px solid var(--border, #f0f0f0)' }}>
                  {item.tipo === 'servicio' ? <Stethoscope size={14} color="var(--accent)" /> : <PackageCheck size={14} color="var(--accent)" />}
                  <span style={{ flex: 1, fontSize: 12.5 }}><b>{item.nombre}</b>{item.sku ? <span style={{ color: 'var(--muted)' }}> · {item.sku}</span> : null}
                    {!item.coincide_todo && <span style={{ color: 'var(--muted)' }}> · parecido</span>}</span>
                  <span style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{item.precio != null ? moneda(item.precio) : 'sin precio'}
                    {item.tipo === 'producto' && <span style={{ color: n(item.existencia) > 0 ? 'var(--muted)' : 'var(--red)' }}> · exist. {qty(item.existencia)}</span>}</span>
                </button>))}
            </div>)}
        </div>
        <input type="number" min="0" step="any" value={g.cantidad} onChange={e => onCambio({ ...g, cantidad: e.target.value })} aria-label="Cantidad" style={{ textAlign: 'right' }} />
        <input type="number" min="0" step="0.01" value={g.precio_unitario} onChange={e => onCambio({ ...g, precio_unitario: e.target.value })} aria-label="Precio" placeholder="Precio" style={{ textAlign: 'right' }} />
        <span style={{ textAlign: 'right', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{moneda(importeRenglon(g))}</span>
        <button type="button" className="btn ghost sm" onClick={onQuitar} aria-label="Quitar renglón"><Trash2 size={14} /></button>
      </div>
      <div style={{ marginLeft: 34, marginTop: 4, fontSize: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {ligado ? <span style={{ color: 'var(--green, #047857)' }}>✓ {g.tipo === 'servicio' ? 'Servicio' : 'Producto'}: <b>{g.nombre}</b>
            {g.existencia != null && <> · existencia {qty(g.existencia)}</>}{g.precio_lista != null && <> · lista {moneda(g.precio_lista)}</>}</span>
          : sinLigar ? <span style={{ color: 'var(--red)' }}>Sin ligar al catálogo: elige una coincidencia {buscando ? '(buscando…)' : ''}</span>
          : g.tipo === 'otro' ? <span style={{ color: 'var(--muted)' }}>Concepto libre: no mueve inventario</span> : null}
        {distinto && <span style={{ color: '#b45309' }}>Precio distinto al de lista</span>}
        {!ligado && g.tipo !== 'otro' && String(g.texto ?? '').trim().length >= 2 && <button type="button" className="btn ghost sm" onClick={() => buscar(g.texto)}><Search size={12} /> Buscar</button>}
        <button type="button" className="btn ghost sm" onClick={() => onCambio({ ...g, tipo: g.tipo === 'otro' ? 'producto' : 'otro', producto_id: null, servicio_id: null, nombre: '', precio_lista: null, existencia: null })}>
          <Type size={12} /> {g.tipo === 'otro' ? 'Buscar en catálogo' : 'Es otro concepto'}
        </button>
      </div>
    </div>
  )
}

export function EditorNota({ abierto, inicial, reporte, onCerrar, onGuardada }) {
  const [nota, setNota] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  const [personas, setPersonas] = useState([])
  useEffect(() => { setNota(inicial) }, [inicial])
  useEffect(() => {
    if (!abierto) return
    leer('perfiles', { sedeCol: false, filtros: { activo: true }, columnas: 'id,nombre,apellidos,rol', orden: { columna: 'nombre' }, limite: 300 })
      .then(({ data }) => setPersonas((data ?? []).filter(p => ['podologo', 'operario', 'encargado', 'administrador'].includes(p.rol))))
  }, [abierto])
  if (!nota) return null
  const set = cambios => setNota(x => ({ ...x, ...cambios }))
  const setR = (i, g) => setNota(x => ({ ...x, renglones: x.renglones.map((r, k) => (k === i ? g : r)) }))
  const total = totalNota(nota), pagos = sumaPagos(nota)

  async function guardar(otra) {
    const errs = erroresNota(nota)
    if (errs.length) return toast.error(errs[0])
    setGuardando(true)
    const { error } = await rpc('nv_nota_guardar', { p_reporte: reporte.id, p_nota: notaParaGuardar(nota) })
    setGuardando(false)
    if (error) return toast.error(error.message)
    toast.success(`Nota ${nota.folio} guardada`)
    onGuardada?.(otra)
  }

  return (
    <Modal open={abierto} onClose={onCerrar} size="wide" cerrarAlClicFuera={false} title={nota.id ? `Nota ${nota.folio}` : 'Nueva nota de venta'}
      footer={<>
        <button className="btn o" onClick={onCerrar} disabled={guardando}>Cancelar</button>
        {!nota.id && <button className="btn o" onClick={() => guardar(true)} disabled={guardando}>Guardar y otra</button>}
        <button className="btn" onClick={() => guardar(false)} disabled={guardando} data-testid="guardar-nota">{guardando ? 'Guardando…' : 'Guardar nota'}</button>
      </>}>
      <div className="form-suelto">
      <div className="grid3" style={{ marginBottom: 10 }}>
        <label>Folio de la nota *<input value={nota.folio} onChange={e => set({ folio: e.target.value })} placeholder="Ej. 004512" autoFocus data-testid="folio-nota" /></label>
        <label>Cliente<input value={nota.cliente} onChange={e => set({ cliente: e.target.value })} placeholder="Nombre (opcional)" /></label>
        <label>Vendió (comisión)
          <select value={nota.vendedor_id} onChange={e => set({ vendedor_id: e.target.value })}>
            <option value="">— Sin indicar —</option>
            {personas.map(p => <option key={p.id} value={p.id}>{[p.nombre, p.apellidos].filter(Boolean).join(' ')}</option>)}
          </select></label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '28px minmax(180px, 1fr) 80px 110px 100px 32px', gap: 6, fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>
        <span>#</span><span>Producto o servicio</span><span style={{ textAlign: 'right' }}>Cant.</span><span style={{ textAlign: 'right' }}>Precio</span><span style={{ textAlign: 'right' }}>Importe</span><span />
      </div>
      {nota.renglones.map((g, i) => (
        <Renglon key={i} g={g} i={i} sede={reporte.sede_id} onCambio={x => setR(i, x)}
          onQuitar={() => setNota(x => ({ ...x, renglones: x.renglones.length > 1 ? x.renglones.filter((_, k) => k !== i) : [renglonVacio()] }))} />))}
      <button className="btn o sm" style={{ marginTop: 8 }} onClick={() => setNota(x => ({ ...x, renglones: [...x.renglones, renglonVacio()] }))}><Plus size={13} /> Renglón</button>

      <div style={{ display: 'flex', gap: 16, marginTop: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 360px' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Forma de pago</div>
          <div className="grid3">
            <label>Efectivo<input type="number" min="0" step="0.01" value={nota.pago_efectivo} onChange={e => set({ pago_efectivo: e.target.value })} placeholder={pagos === 0 ? String(total) : '0'} /></label>
            <label>Tarjeta<input type="number" min="0" step="0.01" value={nota.pago_tarjeta} onChange={e => set({ pago_tarjeta: e.target.value })} placeholder="0" /></label>
            <label>Transferencia<input type="number" min="0" step="0.01" value={nota.pago_transferencia} onChange={e => set({ pago_transferencia: e.target.value })} placeholder="0" /></label>
          </div>
          <label style={{ display: 'block', marginTop: 6 }}>Referencia (voucher o transferencia)<input value={nota.referencia_pago} onChange={e => set({ referencia_pago: e.target.value })} /></label>
          <div style={{ marginTop: 8, fontSize: 13 }}>
            Total de la nota <b style={{ fontSize: 16 }}>{moneda(total)}</b>
            {' · '}{pagos === 0 ? <span style={{ color: 'var(--muted)' }}>sin forma de pago: se toma todo en efectivo</span>
              : cuadraPago(nota) ? <span style={{ color: 'var(--green, #047857)' }}>pagos cuadran</span>
              : <span style={{ color: 'var(--red)' }}>los pagos suman {moneda(pagos)}</span>}
          </div>
        </div>
        <div style={{ flex: '0 1 260px' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Foto de la nota</div>
          {nota.foto_path && <div style={{ marginBottom: 6 }}><FotoGuardada ruta={nota.foto_path} alto={110} /></div>}
          <FotoUploader bucket={BUCKETS.comprobantes} carpeta={`notas-venta/${reporte.sede_id}/${reporte.fecha}`} capture="environment"
            etiqueta={nota.foto_path ? 'Cambiar foto' : 'Tomar o subir foto'} onSubida={({ ruta }) => set({ foto_path: ruta })} />
          <label style={{ display: 'block', marginTop: 8 }}>Nota interna<input value={nota.nota} onChange={e => set({ nota: e.target.value })} /></label>
        </div>
      </div>
      </div>
    </Modal>
  )
}

export const RUBROS = [
  ['otros', 'Otros'], ['limpieza_aseo', 'Limpieza y aseo'], ['papeleria', 'Papelería'], ['insumos_curacion', 'Insumos y material de curación'],
  ['servicios', 'Servicios'], ['mantenimiento', 'Mantenimiento'], ['ferreteria', 'Ferretería'], ['combustible', 'Combustible'],
  ['compras_operativas', 'Compras operativas'], ['gastos_medicos', 'Gastos médicos'],
]

export function EditorCargo({ abierto, inicial, reporte, onCerrar, onGuardado }) {
  const [k, setK] = useState(inicial)
  const [provs, setProvs] = useState([])
  const [cuentas, setCuentas] = useState([])
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { setK(inicial) }, [inicial])
  useEffect(() => { if (abierto) rpc('nv_proveedores').then(({ data }) => setProvs(data ?? [])) }, [abierto])
  useEffect(() => {
    setCuentas([])
    if (abierto && k?.proveedor_id) rpc('nv_cuentas_proveedor', { p_proveedor: k.proveedor_id }).then(({ data }) => setCuentas(data ?? []))
  }, [abierto, k?.proveedor_id])
  if (!k) return null
  const set = c => setK(x => ({ ...x, ...c }))

  async function guardar() {
    if (!String(k.concepto).trim()) return toast.error('Escribe el concepto')
    if (!(n(k.monto) > 0)) return toast.error('El monto debe ser mayor a cero')
    if (k.tipo === 'pago_proveedor' && !k.proveedor_id) return toast.error('Elige el proveedor')
    setGuardando(true)
    const { error } = await rpc('nv_cargo_guardar', { p_reporte: reporte.id, p_cargo: { ...k, monto: n(k.monto), proveedor_id: k.proveedor_id || null, cuenta_pagar_id: k.cuenta_pagar_id || null } })
    setGuardando(false)
    if (error) return toast.error(error.message)
    toast.success('Nota de cargo guardada'); onGuardado?.()
  }

  return (
    <Modal open={abierto} onClose={onCerrar} title={k.id ? 'Nota de cargo' : 'Nueva nota de cargo'} cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onCerrar} disabled={guardando}>Cancelar</button>
        <button className="btn" onClick={guardar} disabled={guardando} data-testid="guardar-cargo">{guardando ? 'Guardando…' : 'Guardar'}</button></>}>
      <div className="form-suelto">
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {[['gasto', 'Gasto de la sucursal'], ['pago_proveedor', 'Pago a proveedor']].map(([v, l]) => (
          <button key={v} type="button" className={k.tipo === v ? 'btn' : 'btn o'} onClick={() => set({ tipo: v, cuenta_pagar_id: '' })}>{l}</button>))}
      </div>
      <div className="grid2">
        <label>Proveedor{k.tipo === 'pago_proveedor' ? ' *' : ' (opcional)'}
          <select value={k.proveedor_id} onChange={e => set({ proveedor_id: e.target.value, cuenta_pagar_id: '' })}>
            <option value="">— Elegir —</option>{provs.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select></label>
        {k.tipo === 'pago_proveedor'
          ? <label>Cuenta por pagar que se abona
              <select value={k.cuenta_pagar_id} onChange={e => set({ cuenta_pagar_id: e.target.value })} disabled={!k.proveedor_id}>
                <option value="">{cuentas.length ? '— Sin ligar (va como gasto) —' : 'Sin cuentas abiertas: va como gasto'}</option>
                {cuentas.map(c => <option key={c.id} value={c.id}>{c.folio || c.concepto} · saldo {moneda(c.saldo)}</option>)}
              </select></label>
          : <label>Rubro del gasto
              <select value={k.grupo_clave} onChange={e => set({ grupo_clave: e.target.value })}>{RUBROS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
        <label>Concepto *<input value={k.concepto} onChange={e => set({ concepto: e.target.value })} placeholder={k.tipo === 'gasto' ? 'Ej. garrafón de agua' : 'Ej. abono plantillas de noviembre'} /></label>
        <label>Monto pagado en efectivo *<input type="number" min="0" step="0.01" value={k.monto} onChange={e => set({ monto: e.target.value })} /></label>
        <label>Folio del comprobante<input value={k.folio_comprobante} onChange={e => set({ folio_comprobante: e.target.value })} /></label>
        <div>
          <div style={{ fontSize: 12.5, marginBottom: 4 }}>Foto del comprobante</div>
          {k.foto_path && <div style={{ marginBottom: 6 }}><FotoGuardada ruta={k.foto_path} /></div>}
          <FotoUploader bucket={BUCKETS.comprobantes} carpeta={`notas-venta/${reporte.sede_id}/${reporte.fecha}`} capture="environment"
            etiqueta={k.foto_path ? 'Cambiar foto' : 'Tomar o subir foto'} onSubida={({ ruta }) => set({ foto_path: ruta })} />
        </div>
      </div>
      </div>
    </Modal>
  )
}

export const cargoInicial = cargoVacio
