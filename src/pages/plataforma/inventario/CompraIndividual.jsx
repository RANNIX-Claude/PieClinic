// Cargar compras › «Compra individual»: registra UN producto comprado (sin factura o con ticket) en un formulario corto, en la misma pantalla.
// Usa la misma RPC que la factura (compra_registrar): movimiento «compra» en el kardex, costo promedio, ficha del proveedor y cuenta por pagar si no fue de contado.
// Al guardar se queda en la pantalla, listo para la siguiente compra. Para varios productos de una misma nota: «Capturar varios productos» (la tabla de siempre).
import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { FileText, ListPlus, PackagePlus, Paperclip, Save, Search, X } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { BUCKETS } from '../../../lib/urlFirmada'
import { fecha as fmtFecha, fechaHora, hoyISO, moneda } from '../../../lib/formato'
import { buscarDuplicados, filtroCandidatos } from '../../../lib/plataforma/compraDuplicada'
import { moverResaltado, puedeBuscar, textoConteo } from '../../../lib/plataforma/buscarArticulos'
import { aNumero, buscarProductos, calcularCompra, duplicadosRelevantes, enCatalogo, faltaEnCompra, productoPorCodigo } from '../../../lib/plataforma/compraIndividual'
import FormField from '../../../components/ui/FormField'
import AltaProductoCompra from './AltaProductoCompra'
import { CampoLotes } from './LotesCompra'
import { faltaEnLotes, limpiarLotes } from '../../../lib/plataforma/lotesCompra'
import { useAccion, msgError, qty } from './comun'

const VACIA = { producto_id: '', cantidad: '1', precio: '', es: 'pieza', conIva: false, nota: '', lotes: [] }
const detalle = p => [p.marca, p.modelo && `Modelo ${p.modelo}`, p.color, p.talla && `Talla ${p.talla}`, p.codigo_barras].filter(Boolean).join(' · ')

function BuscarProducto({ productos, cargando, error, onElegir, onAlta, entrada }) {
  const [texto, setTexto] = useState('')
  const [activo, setActivo] = useState(0)
  const { total, filas } = useMemo(() => buscarProductos(texto, productos), [texto, productos])
  const elegir = p => {
    if (!p) return
    if (!enCatalogo(p)) return toast.error(`«${p.nombre}» es provisional: complétalo en Productos provisionales para que quede en el catálogo.`)
    setTexto(''); onElegir(p)
  }
  const alTeclear = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActivo(a => moverResaltado(a, filas.length, e.key === 'ArrowDown' ? 1 : -1)) }
    else if (e.key === 'Enter') { e.preventDefault(); elegir(productoPorCodigo(texto, productos) ?? filas[activo]) }   // el lector de códigos termina con Enter
    else if (e.key === 'Escape') setTexto('')
  }
  return (
    <div style={{ position: 'relative' }}>
      <Search size={14} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--muted)', pointerEvents: 'none' }} />
      <input ref={entrada} autoFocus type="search" autoComplete="off" value={texto} style={{ paddingLeft: 30 }} aria-label="Producto" data-testid="ci-buscar"
        placeholder="Escanea el código o escribe nombre, modelo, talla…" onChange={e => { setTexto(e.target.value); setActivo(0) }} onKeyDown={alTeclear} />
      {puedeBuscar(texto) && (
        <div role="listbox" style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, top: '100%', marginTop: 2, maxHeight: 320, overflowY: 'auto', background: 'var(--card, #fff)', border: '1px solid var(--border)', borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,.15)' }}>
          <div style={{ padding: '6px 10px', fontSize: 12, color: 'var(--muted)' }}>{total ? textoConteo(total, filas.length) : cargando ? 'Cargando el catálogo…' : error ? `No se pudo leer el catálogo: ${msgError(error)}` : 'Ningún producto del catálogo coincide. Para registrar la compra debe existir en el catálogo.'}</div>
          {filas.map((p, i) => (
            <div key={p.id} role="option" aria-selected={i === activo} onMouseEnter={() => setActivo(i)} onMouseDown={e => { e.preventDefault(); elegir(p) }}
              style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 13, borderTop: '1px solid var(--border)', background: i === activo ? 'var(--hover, #f1ecf9)' : undefined }}>
              <b>{p.sku}</b> · {p.nombre}{!enCatalogo(p) && <span className="bd a" style={{ marginLeft: 6 }}>provisional</span>}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{detalle(p)}</div>
            </div>))}
          {!cargando && !error && onAlta && <div style={{ padding: 10, borderTop: '1px solid var(--border)' }}>
            <button type="button" className="btn o sm" onMouseDown={e => e.preventDefault()} onClick={() => { onAlta(texto); setTexto('') }} data-testid="ci-alta"><PackagePlus size={13} /> ¿No está? Darlo de alta en el catálogo</button></div>}
        </div>)}
    </div>
  )
}

export default function CompraIndividual({ sede, sedes, onSede, puedeAlta, prov, proveedores, vence, contado, productos, mapa, cargando, error, organizacionId, onVarios, onVer, onCerrar }) {
  const { correr, ocupado } = useAccion()
  const sedeNombre = sedes.find(s => s.id === sede)?.nombre ?? null
  const [guardando, setGuardando] = useState(false)
  const enCurso = useRef(false)   // doble clic o Enter repetido: una sola compra
  const [f, setF] = useState(VACIA)
  const [hechas, setHechas] = useState([])
  const [fecha, setFecha] = useState(hoyISO())
  const [folio, setFolio] = useState('')
  const [dondeCompro, setDondeCompro] = useState('')
  const [archivo, setArchivo] = useState(null)
  const buscar = useRef(null), cantidad = useRef(null), inputArchivo = useRef(null)
  const vigentes = useMemo(() => productos.filter(x => x.estado !== 'pausado'), [productos])   // pausados = dados de baja o fusionados: ni se muestran
  const [alta, setAlta] = useState(null)        // texto con el que se abre «Dar de alta en el catálogo»
  const [recien, setRecien] = useState(null)    // producto recién dado de alta: se usa mientras se vuelve a leer el catálogo
  const p = mapa[f.producto_id] ?? (recien?.id === f.producto_id ? recien : undefined)
  // Existencia de ese producto en la sucursal elegida (informativa)
  const [existencia, setExistencia] = useState(null)
  useEffect(() => {
    setExistencia(null)
    if (!sede || !f.producto_id) return undefined
    let vivo = true
    supabase.from('inventario_sede').select('existencia').eq('sede_id', sede).eq('producto_id', f.producto_id).maybeSingle()
      .then(({ data, error: e }) => { if (vivo && !e) setExistencia(Number(data?.existencia ?? 0)) })
    return () => { vivo = false }
  }, [sede, f.producto_id, hechas.length])
  const pv = proveedores.find(x => x.id === prov)
  const imp = calcularCompra(f)
  const poner = c => setF(x => ({ ...x, ...c }))

  const usarProducto = x => { poner({ producto_id: x.id }); setTimeout(() => cantidad.current?.select(), 0) }

  const elegirArchivo = e => {
    const a = e.target.files?.[0]; e.target.value = ''
    if (!a) return
    if (!/^image\//.test(a.type) && a.type !== 'application/pdf') return toast.error('El comprobante debe ser una foto o un PDF')
    if (a.size > 15 * 1024 * 1024) return toast.error('El archivo pesa más de 15 MB')
    setArchivo(a)
  }

  const guardar = async () => {
    const falta = faltaEnCompra({ ...f, sede, fecha }, hoyISO())
    if (falta) return toast.error(falta)
    if (!enCatalogo(p)) return toast.error('El producto no está en el catálogo: elígelo de la lista o dalo de alta')
    const faltaLote = faltaEnLotes(f.lotes, aNumero(f.cantidad), p)
    if (faltaLote) return toast.error(faltaLote)
    // ¿Ya se registró? Mismo folio, o misma fecha y monto.
    const d = { folio: folio.trim() || null, serie: null, fecha, subtotal: imp.subtotal, total: imp.total }
    const filtro = filtroCandidatos(d)
    if (filtro) {
      const { data, error } = await supabase.from('prp_compras_documentos').select('id,sede_nombre,proveedor_id,proveedor_nombre,rfc_emisor,fecha,serie,folio,uuid_fiscal,subtotal,total,created_at').or(filtro).order('created_at', { ascending: false }).limit(50)
      if (error) return toast.error(`No se pudo revisar si la compra ya existe: ${error.message}`)
      const x = duplicadosRelevantes(buscarDuplicados(d, data ?? [], prov || null))[0]
      if (x && !window.confirm(`OJO: hay una compra parecida.\n\nRegistrada el ${fechaHora(x.registro.created_at)} en ${x.registro.sede_nombre ?? 'otra sucursal'} · ${x.registro.proveedor_nombre ?? 'sin proveedor'} · ${moneda(x.registro.total)}.\nCoincide en: ${x.motivos.join('; ')}.\n\nSi es la misma, la mercancía se sumaría dos veces.\n¿Registrar de todos modos?`)) return
    }
    let archivo_path = null
    if (archivo) {
      archivo_path = `${organizacionId}/compras/${Date.now()}.${(archivo.name.split('.').pop() || 'bin').toLowerCase()}`
      const up = await supabase.storage.from(BUCKETS.comprobantes).upload(archivo_path, archivo, { contentType: archivo.type || undefined, upsert: false })
      if (up.error) return toast.error(`No se pudo guardar el comprobante: ${up.error.message}`)
    }
    const p_doc = { sede_id: sede, proveedor_id: prov || null, proveedor_texto: pv ? null : (dondeCompro.trim() || null), fecha, folio: folio.trim() || null, moneda: 'MXN',
      subtotal: imp.subtotal, iva: imp.iva, total: imp.total, fuente: 'manual', archivo_path, omitidos: 0,
      nota: ['Compra individual', f.nota.trim()].filter(Boolean).join(' · '), abrir_cuenta_pagar: !contado, fecha_vencimiento: contado ? null : (vence || null) }
    const p_lineas = [{ producto_id: f.producto_id, descripcion: p?.nombre, cantidad: aNumero(f.cantidad), costo_unitario: imp.costo, importe: imp.subtotal, lotes: limpiarLotes(f.lotes, aNumero(f.cantidad)) }]
    const r = await correr(() => rpc('compra_registrar', { p_doc, p_lineas }), null)
    if (!r) return
    toast.success(`Compra ${r.folio} registrada: ${qty(aNumero(f.cantidad))} pza(s) entraron a ${sedeNombre}` + (r.cuenta_pagar_id ? ` · cuenta por pagar, vence ${fmtFecha(r.vence)}` : ''))
    setHechas(h => [{ id: r.documento_id, folio: r.folio, producto: p?.nombre, cantidad: aNumero(f.cantidad), total: imp.total, sede: sedeNombre }, ...h])
    setF(VACIA); setFolio(''); setArchivo(null)
    setTimeout(() => buscar.current?.focus(), 0)
  }
  const registrar = async e => {
    e.preventDefault()
    if (enCurso.current) return
    enCurso.current = true; setGuardando(true)
    try { await guardar() } finally { enCurso.current = false; setGuardando(false) }
  }

  return (
    <>
      <form className="card" style={{ marginTop: 10 }} onSubmit={registrar} data-testid="compra-individual">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <b style={{ fontSize: 15 }}>Registro de compra individual</b>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn o sm" onClick={onVarios}><ListPlus size={13} /> Capturar varios productos</button>
            <button type="button" className="btn o sm" onClick={onCerrar} aria-label="Cerrar"><X size={13} /></button>
          </div>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          <FormField label="Sucursal donde entra la mercancía" required>
            <select aria-label="Sucursal" value={sede} onChange={e => onSede(e.target.value)}><option value="">— elige la sucursal —</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
          </FormField>
          <FormField label="Producto del catálogo" required>
            {p ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, border: '1.5px solid var(--accent)', borderRadius: 8, padding: '8px 12px' }}>
                <div style={{ fontSize: 13 }}><b>{p.sku}</b> · {p.nombre}
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{[detalle(p), p.costo_promedio > 0 && `Costo promedio ${moneda(p.costo_promedio)}`, p.precio_lista > 0 && `Precio de venta ${moneda(p.precio_lista)}`].filter(Boolean).join(' · ')}</div></div>
                <button type="button" className="btn o sm" onClick={() => poner({ producto_id: '' })}>Cambiar</button>
              </div>
            ) : <BuscarProducto productos={vigentes} cargando={cargando} error={error} entrada={buscar} onAlta={puedeAlta ? setAlta : null} onElegir={usarProducto} />}
          </FormField>
          <div className="row">
            <FormField label="Cantidad" required><input ref={cantidad} aria-label="Cantidad" inputMode="decimal" value={f.cantidad} onChange={e => poner({ cantidad: e.target.value })} /></FormField>
            <FormField label="Precio de compra" required><input aria-label="Precio de compra" inputMode="decimal" placeholder="$0.00" value={f.precio} onChange={e => poner({ precio: e.target.value })} /></FormField>
            <FormField label="Ese precio es"><select aria-label="Ese precio es" value={f.es} onChange={e => poner({ es: e.target.value })}><option value="pieza">Por pieza</option><option value="total">Total pagado</option></select></FormField>
            <FormField label="IVA"><select aria-label="IVA" value={f.conIva ? 'si' : 'no'} onChange={e => poner({ conIva: e.target.value === 'si' })}><option value="no">Sin IVA</option><option value="si">Ya incluye IVA (16 %)</option></select></FormField>
          </div>
          <FormField label="Lote y fecha de vencimiento" required={!!(p?.maneja_lote || p?.maneja_caducidad)} hint="Medicamentos y todo lo que caduca. Si llegó en varios lotes, usa el botón +.">
            <CampoLotes value={f.lotes} onChange={v => poner({ lotes: v })} cantidad={aNumero(f.cantidad)} producto={p} />
          </FormField>
          <div className="row">
            <FormField label="Fecha de la compra" required><input aria-label="Fecha de la compra" type="date" max={hoyISO()} value={fecha} onChange={e => setFecha(e.target.value)} /></FormField>
            <FormField label="Folio del ticket o nota"><input aria-label="Folio" value={folio} placeholder="Opcional" onChange={e => setFolio(e.target.value)} /></FormField>
            {!pv && <FormField label="Dónde se compró"><input aria-label="Dónde se compró" value={dondeCompro} placeholder="Si el proveedor no está en la lista" onChange={e => setDondeCompro(e.target.value)} /></FormField>}
            <FormField label="Nota"><input aria-label="Nota" value={f.nota} placeholder="Opcional" onChange={e => poner({ nota: e.target.value })} /></FormField>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input ref={inputArchivo} type="file" hidden accept="image/*,application/pdf" onChange={elegirArchivo} />
            <button type="button" className="btn o sm" onClick={() => inputArchivo.current?.click()}><Paperclip size={13} /> {archivo ? 'Cambiar comprobante' : 'Adjuntar comprobante'}</button>
            {archivo && <span>{archivo.name} <button type="button" className="btn o sm" aria-label="Quitar comprobante" onClick={() => setArchivo(null)}><X size={12} /></button></span>}
          </div>
          <div style={{ fontSize: 14 }} data-testid="ci-total">
            {imp ? <>Costo por pieza sin IVA <b>{moneda(imp.costo)}</b>{imp.iva > 0 && <> · IVA <b>{moneda(imp.iva)}</b></>} · Total <b>{moneda(imp.total)}</b></> : <span style={{ color: 'var(--muted)' }}>Captura cantidad y precio</span>}
          </div>
          <button type="submit" className="btn" disabled={ocupado || guardando}><Save size={14} /> {guardando ? 'Registrando…' : 'Registrar compra'}</button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>
          {sedeNombre ? `Entra al inventario de ${sedeNombre}` : 'Elige la sucursal'}{sedeNombre && existencia != null && p ? `: hoy hay ${qty(existencia)}${aNumero(f.cantidad) > 0 ? `, quedarán ${qty(existencia + aNumero(f.cantidad))}` : ''}` : ''}. {contado ? 'Pagada de contado: no abre cuenta por pagar.' : pv ? `Abre cuenta por pagar a ${pv.nombre}.` : 'Sin proveedor de la lista no se abre cuenta por pagar.'}
        </div>
      </form>
      {alta != null && <AltaProductoCompra productos={productos} inicial={alta} onClose={() => setAlta(null)} onListo={x => { setRecien(x); setAlta(null); usarProducto(x) }} />}
      {hechas.length > 0 && (
        <div className="card" style={{ marginTop: 10, overflowX: 'auto' }}>
          <b style={{ fontSize: 13 }}>Registradas ahora</b>
          <table className="tabla" style={{ width: '100%', marginTop: 6 }}>
            <thead><tr><th>Folio</th><th>Producto</th><th>Sucursal</th><th style={{ textAlign: 'right' }}>Piezas</th><th style={{ textAlign: 'right' }}>Total</th><th /></tr></thead>
            <tbody>{hechas.map(h => <tr key={h.id}><td>{h.folio}</td><td>{h.producto}</td><td>{h.sede}</td><td style={{ textAlign: 'right' }}>{qty(h.cantidad)}</td><td style={{ textAlign: 'right' }}>{moneda(h.total)}</td>
              <td><button type="button" className="btn o sm" onClick={() => onVer(h.id)}><FileText size={12} /> Ver</button></td></tr>)}</tbody>
          </table>
        </div>)}
    </>
  )
}
