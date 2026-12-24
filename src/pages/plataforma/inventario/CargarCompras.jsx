// Cargar compras: la factura del proveedor (XML del SAT, PDF, foto o Excel) o la captura a mano cuando no hay factura → entrada al inventario de la sucursal elegida.
// «Compra individual»: un solo producto en un formulario corto (CompraIndividual.jsx); de ahí se pasa a la tabla para capturar varios sin factura.
// Pasos: 1) sucursal y proveedor  2) archivo (o «sin factura»)  3) revisar renglones: cada uno se cruza con el catálogo por código de barras, SKU o nombre
// 4) Registrar: compra_registrar crea el documento, un movimiento «compra» por renglón en el kardex (suma existencia y promedia el costo) y la ficha del proveedor.
// El PRECIO UNITARIO de la factura (sin IVA) es el PRECIO DE COMPRA. Solo administración. El archivo original se guarda en comprobantes/<org>/compras/.
// Lectura: XML → leerCfdi; PDF → texto con pdf.js; foto → IA si hay llave (función ia-compra) y si no OCR en el navegador (tesseract.js); Excel/CSV → leerTablaCompra.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Upload, FileText, Trash2, Plus, Save, Sparkles, PencilLine } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { rpc, leer, llamarFuncion } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { BUCKETS } from '../../../lib/urlFirmada'
import { moneda, hoyISO } from '../../../lib/formato'
import { leerCfdi } from '../../../lib/plataforma/compraCfdi'
import { cruzarConcepto } from '../../../lib/plataforma/compraCruce'
import { leerTextoFactura, leerTablaCompra, lineasDePdf } from '../../../lib/plataforma/compraTexto'
import { limpiarRejilla } from '../../../lib/plataforma/limpiarRejilla'
import { buscarDuplicados, filtroCandidatos } from '../../../lib/plataforma/compraDuplicada'
import { fecha as fmtFecha, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import { useProductos, useProveedores, SelectorProducto, useAccion, qty } from './comun'
import { CampoLotes } from './LotesCompra'
import { faltaEnLotes, limpiarLotes, lotesDeTexto } from '../../../lib/plataforma/lotesCompra'
import CompraIndividual from './CompraIndividual'

const VIA = { clave: ['Código', 'var(--ok, #15803d)'], nombre: ['Nombre', 'var(--ok, #15803d)'], sugerido: ['Sugerido', '#b45309'], manual: ['Elegido', 'var(--accent)'] }
const r2 = n => Math.round(n * 100) / 100
const tipoDe = f => /\.xml$/i.test(f.name) || /xml/.test(f.type) ? 'xml' : /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? 'pdf'
  : /^image\//.test(f.type) ? 'imagen' : /\.(xlsx|xls|csv)$/i.test(f.name) ? 'excel' : null
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

async function textoDePdf(archivo) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) }).promise
  let t = ''
  for (let i = 1; i <= doc.numPages; i++) t += lineasDePdf((await (await doc.getPage(i)).getTextContent()).items) + '\n'
  return t
}
// Foto → canvas ≥ 2000 px de ancho, sin las líneas de la tabla (tesseract no lee renglones dentro de una rejilla) → OCR como un solo bloque de texto.
async function textoDeImagen(archivo, alAvanzar) {
  const bmp = await createImageBitmap(archivo)
  const esc = Math.max(1, 2000 / bmp.width), c = document.createElement('canvas')
  c.width = Math.round(bmp.width * esc); c.height = Math.round(bmp.height * esc)
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height)
  const d = g.getImageData(0, 0, c.width, c.height); limpiarRejilla(d); g.putImageData(d, 0, 0)
  const { createWorker } = await import('tesseract.js')
  const w = await createWorker('spa', 1, { logger: m => { if (m?.status === 'recognizing text') alAvanzar?.(Math.round((m.progress ?? 0) * 100)) } })
  try {
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' })
    return (await w.recognize(c)).data.text ?? ''
  } finally { await w.terminate().catch(() => {}) }
}

export default function CargarCompras() {
  const nav = useNavigate()
  const { sedes, organizacion, sedeActivaId } = useApp()
  const puede = usePermiso('compras.editar') && usePermiso('inventario.ver_costos')
  const puedeAlta = usePermiso('catalogo.editar')
  const { productos, mapa, cargando: cargandoProductos, error: errorProductos } = useProductos()
  const { proveedores } = useProveedores()
  const { correr, ocupado } = useAccion()
  const input = useRef(null)

  const sedePorOmision = useMemo(() => sedeActivaId ?? sedes.find(s => /centenario/i.test(s.nombre))?.id ?? sedes[0]?.id ?? '', [sedes, sedeActivaId])
  const [sede, setSede] = useState('')
  const [individual, setIndividual] = useState(false)   // registro de compra individual abierto
  // En la compra individual la sucursal se elige a mano si arriba dice «Todas»: no se supone ninguna.
  useEffect(() => { if (!sede && !individual && sedePorOmision) setSede(sedePorOmision) }, [sedePorOmision, sede, individual])
  const [prov, setProv] = useState('')
  const [vence, setVence] = useState('')                // vencimiento del pago; vacío = fecha de la factura + días de crédito del proveedor
  const [contado, setContado] = useState(false)         // ya se pagó de contado: no se abre cuenta por pagar
  const [archivo, setArchivo] = useState(null)        // File original
  const [fuente, setFuente] = useState(null)          // xml | pdf | imagen | excel | manual
  const [doc, setDoc] = useState(null)                // { uuid, fecha, serie, folio, subtotal, iva, total, emisor, errores, advertencias }
  // ¿Ya se cargó esta factura? Se revisa al leerla y cada vez que cambian UUID, serie, folio, fecha, montos o proveedor.
  const [duplicados, setDuplicados] = useState([])
  const avisoDup = useRef('')
  useEffect(() => {
    let vivo = true
    const filtro = filtroCandidatos(doc)
    if (!doc || !filtro) { setDuplicados([]); return }
    supabase.from('prp_compras_documentos').select('id,sede_nombre,proveedor_id,proveedor_nombre,rfc_emisor,fecha,serie,folio,uuid_fiscal,subtotal,total,created_at,renglones,piezas')
      .or(filtro).limit(50).then(({ data, error }) => {
        if (!vivo || error) return
        const d = buscarDuplicados(doc, data ?? [], prov || null)
        setDuplicados(d)
        const clave = d.map(x => x.registro.id).join(',')
        if (d.length && avisoDup.current !== clave) { avisoDup.current = clave; toast.error(d[0].bloquea ? 'Esta factura YA se cargó (mismo UUID): no se puede volver a cargar.' : 'Ojo: esta factura parece que ya se cargó. Revisa antes de registrarla.', { duration: 6000 }) }
      })
    return () => { vivo = false }
  }, [doc?.uuid, doc?.serie, doc?.folio, doc?.fecha, doc?.total, doc?.subtotal, doc?.emisor?.rfc, prov])  // eslint-disable-line react-hooks/exhaustive-deps
  const bloqueaDup = duplicados.some(x => x.bloquea)
  const [lineas, setLineas] = useState([])            // [{ k, clave, descripcion, cantidad, costo, producto_id, via }]
  const [leyendo, setLeyendo] = useState('')
  const [modoLectura, setModoLectura] = useState('')
  const [vinculos, setVinculos] = useState([])

  useEffect(() => {
    if (!prov) { setVinculos([]); return }
    leer('proveedor_productos', { sedeCol: false, filtros: { proveedor_id: prov }, limite: 5000, columnas: 'producto_id,sku_proveedor' }).then(r => setVinculos(r.data ?? []))
  }, [prov])

  const cruzar = (conceptos, vinc = vinculos) => conceptos.map((c, i) => {
    const m = cruzarConcepto(c, productos, vinc)
    return { k: `${Date.now()}-${i}`, clave: c.clave ?? '', descripcion: c.descripcion ?? '', cantidad: c.cantidad ?? '', costo: c.costoUnitario ?? c.valorUnitario ?? '',
             producto_id: m.producto_id ?? '', via: m.via, lotes: lotesDeTexto(c.descripcion) }
  })

  const elegirProveedor = (d) => {
    const rfc = (d?.emisor?.rfc ?? '').toUpperCase(), nom = norm(d?.emisor?.nombre)
    const p = (rfc && proveedores.find(x => (x.rfc ?? '').toUpperCase() === rfc))
      ?? (nom && proveedores.find(x => { const n = norm(x.nombre); return n && (nom.includes(n) || n.includes(nom)) }))
    if (p) { setProv(p.id); return p.id }
    return null
  }

  const abrir = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    const tipo = tipoDe(f)
    if (!tipo) return toast.error('Sube un XML, PDF, foto (JPG/PNG) o Excel/CSV de la factura')
    if (f.size > 15 * 1024 * 1024) return toast.error('El archivo pesa más de 15 MB')
    setIndividual(false); setArchivo(f); setFuente(tipo); setDoc(null); setLineas([]); setModoLectura('')
    try {
      let d
      if (tipo === 'xml') { setLeyendo('Leyendo el XML…'); d = leerCfdi(await f.text()); setModoLectura('Factura electrónica (XML del SAT)') }
      else if (tipo === 'pdf') { setLeyendo('Leyendo el PDF…'); d = leerTextoFactura(await textoDePdf(f)); setModoLectura('Texto del PDF') }
      else if (tipo === 'excel') {
        setLeyendo('Leyendo el Excel…')
        const X = await import('xlsx'); const wb = X.read(await f.arrayBuffer())
        d = leerTablaCompra(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })); setModoLectura('Tabla de Excel/CSV')
      } else {
        // Foto: primero la IA (si hay llave en el servidor); si no, OCR en el navegador.
        setLeyendo('Leyendo la foto con IA…')
        d = null
        try {
          const b64 = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = mal; r.readAsDataURL(f) })
          const r = await llamarFuncion('ia-compra', { imagen: b64, tipo: f.type })
          if (r.ok) { const j = await r.json(); if (j.modo === 'activo' && j.texto) { d = leerTextoFactura(j.texto); setModoLectura(`Foto leída con IA (${j.proveedor ?? 'modelo'})`) } }
        } catch { /* sin función de IA: OCR local */ }
        if (!d) {
          d = leerTextoFactura(await textoDeImagen(f, p => setLeyendo(`Leyendo la foto con OCR… ${p} %`)))
          setModoLectura('Foto leída con OCR en el navegador (sin llave de IA): revisa cada renglón')
        }
      }
      setDoc(d)
      const pid = elegirProveedor(d)
      let vinc = vinculos
      if (pid && pid !== prov) vinc = (await leer('proveedor_productos', { sedeCol: false, filtros: { proveedor_id: pid }, limite: 5000, columnas: 'producto_id,sku_proveedor' })).data ?? []
      setLineas(cruzar(d.conceptos ?? [], vinc))
      if (d.errores?.length) toast.error(d.errores[0])
    } catch (err) {
      toast.error(`No se pudo leer el archivo: ${err.message ?? err}`)
    } finally { setLeyendo('') }
  }

  const abrirIndividual = () => {
    if (individual) return
    if (lineas.some(l => l.producto_id || l.descripcion || l.cantidad) && !window.confirm('Se quitará la compra que tienes en pantalla sin registrar. ¿Continuar?')) return
    setArchivo(null); setFuente(null); setDoc(null); setLineas([]); setModoLectura(''); setSede(sedeActivaId ?? ''); setIndividual(true)
  }

  const sinFactura = () => {
    setIndividual(false)
    setArchivo(null); setFuente('manual'); setModoLectura('Captura manual (compra sin factura)')
    setDoc({ uuid: null, fecha: hoyISO(), serie: '', folio: '', subtotal: null, iva: null, total: null, emisor: { rfc: '', nombre: '' }, errores: [], advertencias: [] })
    setLineas([{ k: `${Date.now()}`, clave: '', descripcion: '', cantidad: '', costo: '', producto_id: '', via: null }])
  }

  const cambiar = (k, campo, v) => setLineas(ls => ls.map(l => l.k !== k ? l : { ...l, [campo]: v, ...(campo === 'producto_id' ? { via: v ? 'manual' : null, descripcion: l.descripcion || mapa[v]?.nombre || '' } : {}) }))
  const quitar = k => setLineas(ls => ls.filter(l => l.k !== k))
  const agregar = () => setLineas(ls => [...ls, { k: `${Date.now()}`, clave: '', descripcion: '', cantidad: '', costo: '', producto_id: '', via: null }])

  const num = v => (v === '' || v == null ? null : Number(String(v).replace(/[$,\s]/g, '')))
  const tot = useMemo(() => {
    const validas = lineas.filter(l => l.producto_id && num(l.cantidad) > 0 && num(l.costo) >= 0)
    return { validas, piezas: validas.reduce((a, l) => a + num(l.cantidad), 0), subtotal: r2(validas.reduce((a, l) => a + num(l.cantidad) * num(l.costo), 0)),
             sinLigar: lineas.filter(l => !l.producto_id).length, sugeridos: lineas.filter(l => l.via === 'sugerido').length }
  }, [lineas])

  const registrar = async () => {
    if (!sede) return toast.error('Elige la sucursal donde entra la mercancía')
    if (!doc?.fecha) return toast.error('Falta la fecha de la compra')
    if (bloqueaDup) return toast.error('Esta factura ya se cargó (mismo UUID fiscal). Si la compra anterior está mal, corrígela desde el reporte de compras.')
    if (duplicados.length) {
      const x = duplicados[0], r0 = x.registro
      if (!window.confirm(`OJO: esta factura parece que YA SE CARGÓ.\n\nCompra registrada el ${fechaHora(r0.created_at)} en ${r0.sede_nombre ?? 'otra sucursal'}: ${[r0.serie, r0.folio].filter(Boolean).join('-') || 'sin folio'} · ${moneda(r0.total)}.\nCoincide en: ${x.motivos.join('; ')}.${duplicados.length > 1 ? `\n(y ${duplicados.length - 1} compra(s) más parecida(s))` : ''}\n\nSi la registras otra vez, la mercancía se sumará DOS veces al inventario.\n¿Deseas cargarla de nuevo?`)) return
    }
    if (!tot.validas.length) return toast.error('No hay renglones ligados a un producto con cantidad y precio')
    if (fuente === 'manual' && lineas.some(l => !l.producto_id && (l.clave || l.descripcion || l.cantidad || l.costo))) return toast.error('Cada renglón debe estar ligado a un producto del catálogo. Lígalo, dalo de alta o quita el renglón.')
    const conFalla = tot.validas.find(l => faltaEnLotes(l.lotes, num(l.cantidad), mapa[l.producto_id]))
    if (conFalla) return toast.error(`${mapa[conFalla.producto_id]?.nombre ?? conFalla.descripcion}: ${faltaEnLotes(conFalla.lotes, num(conFalla.cantidad), mapa[conFalla.producto_id])}`)
    if (tot.sugeridos && !window.confirm(`${tot.sugeridos} renglón(es) se ligaron por parecido del nombre. ¿Ya los revisaste?`)) return
    if (tot.sinLigar && !window.confirm(`${tot.sinLigar} renglón(es) sin producto NO entrarán al inventario. ¿Continuar?`)) return
    let archivo_path = null
    if (archivo) {
      const ext = (archivo.name.split('.').pop() || 'bin').toLowerCase()
      archivo_path = `${organizacion.id}/compras/${Date.now()}.${ext}`
      const up = await supabase.storage.from(BUCKETS.comprobantes).upload(archivo_path, archivo, { contentType: archivo.type || undefined, upsert: false })
      if (up.error) { toast.error(`No se pudo guardar el archivo: ${up.error.message}`); archivo_path = null }
    }
    const pv = proveedores.find(p => p.id === prov)
    const p_doc = { sede_id: sede, proveedor_id: prov || null, proveedor_texto: pv ? null : (doc.emisor?.nombre || null), rfc_emisor: doc.emisor?.rfc || null, fecha: doc.fecha,
      serie: doc.serie || null, folio: doc.folio || null, uuid_fiscal: doc.uuid || null, moneda: 'MXN', subtotal: doc.subtotal ?? tot.subtotal, iva: doc.iva ?? null, total: doc.total ?? null,
      fuente, archivo_path, omitidos: tot.sinLigar, nota: modoLectura || null, abrir_cuenta_pagar: !contado, fecha_vencimiento: vence || null }
    const p_lineas = tot.validas.map(l => ({ producto_id: l.producto_id, descripcion: l.descripcion || mapa[l.producto_id]?.nombre, clave_proveedor: l.clave || null,
      cantidad: num(l.cantidad), costo_unitario: num(l.costo), importe: r2(num(l.cantidad) * num(l.costo)), lotes: limpiarLotes(l.lotes, num(l.cantidad)) }))
    const r = await correr(() => rpc('compra_registrar', { p_doc, p_lineas }), null)
    if (r) {
      toast.success(`Compra ${r.folio} registrada: ${r.renglones} renglones, ${tot.piezas} piezas entraron al inventario`
        + (r.cuenta_pagar_id ? ` · cuenta por pagar abierta, vence ${fmtFecha(r.vence)}` : contado ? ' · pagada de contado' : prov ? '' : ' · sin proveedor registrado: no se abrió cuenta por pagar'))
      nav(`/compras/reporte?doc=${r.documento_id}`)
    }
  }

  if (!puede) return <div className="card">Solo administración carga compras (traen costos).</div>
  const err = doc?.errores ?? [], adv = doc?.advertencias ?? []

  return (
    <div>
      <PageHeader titulo="Cargar compras" subtitulo="Sube la factura del proveedor (XML, PDF, foto o Excel) o registra una compra individual. El precio unitario de la factura es el precio de compra y la mercancía entra al inventario de la sucursal."
        acciones={<button className="btn o" onClick={() => nav('/compras/reporte')}><FileText size={14} /> Reporte de compras</button>} />

      <div className="card form-suelto" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, alignItems: 'end' }}>
        {!individual && <label>Sucursal donde entra la mercancía
          <select value={sede} onChange={e => setSede(e.target.value)}>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        </label>}
        <label>Proveedor
          <select value={prov} onChange={e => setProv(e.target.value)}>
            <option value="">— {doc?.emisor?.nombre ? `sin registrar: ${doc.emisor.nombre}` : 'elige'} —</option>
            {proveedores.filter(p => p.activo !== false).map(p => <option key={p.id} value={p.id}>{p.nombre}{p.rfc ? ` · ${p.rfc}` : ''}</option>)}
          </select>
        </label>
        <label>Vence el pago
          <input type="date" value={vence} disabled={contado} onChange={e => setVence(e.target.value)}
            title="Vacío: la fecha de la factura más los días de crédito del proveedor" />
        </label>
        <label style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={contado} onChange={e => setContado(e.target.checked)} /> Ya se pagó de contado (no abrir cuenta por pagar)
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input ref={input} type="file" hidden accept=".xml,text/xml,application/xml,.pdf,application/pdf,image/*,.xlsx,.xls,.csv" onChange={abrir} />
          <button className="btn" disabled={!!leyendo} onClick={() => input.current?.click()}><Upload size={14} /> Subir factura</button>
          <button className="btn o" disabled={!!leyendo} onClick={abrirIndividual}><PencilLine size={14} /> Compra individual</button>
        </div>
      </div>

      {leyendo && <div className="card" style={{ marginTop: 10 }}><Sparkles size={14} /> {leyendo}</div>}

      {individual && <CompraIndividual sede={sede} sedes={sedes} onSede={setSede} puedeAlta={puedeAlta} prov={prov} proveedores={proveedores} vence={vence} contado={contado}
        productos={productos} mapa={mapa} cargando={cargandoProductos} error={errorProductos} organizacionId={organizacion?.id} onVarios={sinFactura} onVer={id => nav(`/compras/reporte?doc=${id}`)} onCerrar={() => setIndividual(false)} />}

      {doc && (
        <div className="card" style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
            <span><b>Origen:</b> {modoLectura}{archivo ? ` · ${archivo.name}` : ''}</span>
            {doc.emisor?.rfc && <span><b>RFC emisor:</b> {doc.emisor.rfc}</span>}
            {doc.uuid && <span><b>UUID:</b> {doc.uuid}</span>}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 10 }}>
            <label>Fecha<input type="date" value={doc.fecha ?? ''} onChange={e => setDoc({ ...doc, fecha: e.target.value })} /></label>
            <label>Serie<input value={doc.serie ?? ''} onChange={e => setDoc({ ...doc, serie: e.target.value })} /></label>
            <label>Folio<input value={doc.folio ?? ''} onChange={e => setDoc({ ...doc, folio: e.target.value })} /></label>
            <label>Subtotal de la factura<input value={doc.subtotal ?? ''} onChange={e => setDoc({ ...doc, subtotal: num(e.target.value) })} /></label>
            <label>IVA<input value={doc.iva ?? ''} onChange={e => setDoc({ ...doc, iva: num(e.target.value) })} /></label>
            <label>Total<input value={doc.total ?? ''} onChange={e => setDoc({ ...doc, total: num(e.target.value) })} /></label>
          </div>
          {duplicados.length > 0 && (
            <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 8, border: `2px solid ${bloqueaDup ? 'var(--danger, #b91c1c)' : '#d97706'}`, background: bloqueaDup ? 'rgba(185,28,28,.06)' : 'rgba(217,119,6,.08)' }}>
              <div style={{ fontWeight: 700, color: bloqueaDup ? 'var(--danger, #b91c1c)' : '#b45309' }}>
                {bloqueaDup ? '✖ Esta factura YA SE CARGÓ: no se puede volver a cargar (la mercancía se sumaría dos veces al inventario).' : '⚠ Esta factura parece que YA SE CARGÓ. Revisa antes de registrarla: si la cargas de nuevo, se te pedirá confirmar.'}
              </div>
              {duplicados.slice(0, 5).map(({ registro: r0, motivos }) => (
                <div key={r0.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, marginTop: 6 }}>
                  <span>Cargada el <b>{fechaHora(r0.created_at)}</b> en <b>{r0.sede_nombre}</b> · factura {[r0.serie, r0.folio].filter(Boolean).join('-') || 's/folio'} del {fmtFecha(r0.fecha)} · {r0.proveedor_nombre ?? ''} · <b>{moneda(r0.total)}</b> · {r0.renglones} renglones, {qty(r0.piezas)} pzas</span>
                  <span style={{ color: 'var(--muted)' }}>Coincide en: {motivos.join('; ')}</span>
                  <button className="btn o sm" onClick={() => nav(`/compras/reporte?doc=${r0.id}`)}><FileText size={12} /> Ver compra</button>
                </div>
              ))}
            </div>
          )}
          {err.map((x, i) => <div key={`e${i}`} style={{ color: 'var(--danger, #b91c1c)', fontSize: 13, marginTop: 6 }}>✖ {x}</div>)}
          {adv.map((x, i) => <div key={`a${i}`} style={{ color: '#b45309', fontSize: 13, marginTop: 4 }}>⚠ {x}</div>)}
        </div>
      )}

      {doc && (
        <div className="card" style={{ marginTop: 10, overflowX: 'auto' }}>
          <table className="tabla" style={{ width: '100%', minWidth: 1180 }}>
            <thead><tr><th>#</th><th>Código</th><th>Descripción en la factura</th><th style={{ minWidth: 260 }}>Producto del catálogo</th><th>Cruce</th><th>Cantidad</th><th>Lote y vencimiento</th><th>Precio de compra (sin IVA)</th><th>Importe</th><th /></tr></thead>
            <tbody>
              {lineas.map((l, i) => { const p = mapa[l.producto_id]; const v = VIA[l.via]; return (
                <tr key={l.k}>
                  <td>{i + 1}</td>
                  <td><input value={l.clave} onChange={e => cambiar(l.k, 'clave', e.target.value)} style={{ width: 130 }} /></td>
                  <td><input value={l.descripcion} onChange={e => cambiar(l.k, 'descripcion', e.target.value)} style={{ width: '100%', minWidth: 200 }} /></td>
                  <td><SelectorProducto productos={productos} value={l.producto_id} onChange={id => cambiar(l.k, 'producto_id', id)} />
                    {p && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{[p.modelo && `Modelo ${p.modelo}`, p.color, p.talla && `Talla ${p.talla}`, p.codigo_barras].filter(Boolean).join(' · ')}</div>}</td>
                  <td>{v ? <span style={{ color: v[1], fontSize: 12, fontWeight: 600 }}>{v[0]}</span> : <span style={{ color: 'var(--danger, #b91c1c)', fontSize: 12 }}>Sin ligar</span>}</td>
                  <td><input value={l.cantidad} onChange={e => cambiar(l.k, 'cantidad', e.target.value)} style={{ width: 70, textAlign: 'right' }} /></td>
                  <td><CampoLotes value={l.lotes} onChange={v => cambiar(l.k, 'lotes', v)} cantidad={num(l.cantidad)} producto={p} /></td>
                  <td><input value={l.costo} onChange={e => cambiar(l.k, 'costo', e.target.value)} style={{ width: 100, textAlign: 'right' }} /></td>
                  <td style={{ textAlign: 'right' }}>{num(l.cantidad) > 0 && num(l.costo) != null ? moneda(num(l.cantidad) * num(l.costo)) : '—'}</td>
                  <td><button className="btn o sm" title="Quitar renglón" onClick={() => quitar(l.k)}><Trash2 size={13} /></button></td>
                </tr>) })}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            <button className="btn o sm" onClick={agregar}><Plus size={13} /> Agregar renglón</button>
            <div style={{ fontSize: 14 }}>
              <b>{tot.validas.length}</b> renglones · <b>{tot.piezas}</b> piezas · subtotal <b>{moneda(tot.subtotal)}</b>
              {doc.subtotal != null && Math.abs(doc.subtotal - tot.subtotal) > 0.05 && <span style={{ color: '#b45309' }}> (la factura dice {moneda(doc.subtotal)})</span>}
              {tot.sinLigar > 0 && <span style={{ color: 'var(--danger, #b91c1c)' }}> · {tot.sinLigar} sin ligar</span>}
            </div>
            <button className="btn" disabled={ocupado || bloqueaDup || !tot.validas.length || err.length > 0 && fuente === 'xml'} onClick={registrar}><Save size={14} /> Registrar compra y sumar al inventario</button>
          </div>
        </div>
      )}
    </div>
  )
}
