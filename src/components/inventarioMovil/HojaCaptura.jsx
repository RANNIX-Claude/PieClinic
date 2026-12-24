// Hoja de captura del inventario inicial móvil (migración 395). UNA sola hoja para la app instalable (/inv/) y para /app/inventario-movil.
// Producto NUEVO: Paso 1 foto de frente (de ahí, y SOLO de ahí, se leen nombre, marca, modelo, talla y precio) → Paso 2 foto de atrás (solo el código) → Paso 3 valida los datos → Paso 4 piezas y precio.
// Producto EXISTENTE: sus fotos registradas (frente y vuelta), todos sus atributos para compararlos con lo que tienes en la mano, piezas,
// precio del anaquel, DOS fotos (frente y atrás) y «algo no coincide».
// Antes de guardar se avisan las inconsistencias; si se guarda así, el registro queda marcado para que supervisión lo revise.
// El padre guarda: onGuardar(inconsistencias) recibe la lista ya calculada. Estilos propios (prefijo hcm-) para verse igual en las dos apps.
import { useEffect, useMemo, useRef, useState } from 'react'
import { urlFirmada, BUCKETS } from '../../lib/urlFirmada.js'
import { leerFotoProducto, combinarLecturas } from '../../lib/ocrProducto.js'
import { limpiarNombre, estadoCodigo } from '../../lib/textoProducto.js'
import { faltantes, errorFormato, inconsistencias, marcasRevision, sinClasificar, tieneFoto, ATRIBUTOS, MARCABLES, TALLAS_RAPIDAS, SIN_TALLA } from '../../lib/plataforma/capturaMovil.js'

const moneda = n => (n == null ? '—' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }))

export const CSS_HCM = `
.hcm { --hc-card:var(--card, var(--white, #fff)); --hc-tx:var(--tx, var(--text, #1d1b26)); --hc-mu:var(--mu, var(--muted, #6b7280)); --hc-bd:var(--bd, var(--border, #d1d5db)); color:var(--hc-tx);
   position:fixed; inset:0; z-index:60; background:var(--bg, #f4f4f7); overflow:auto; -webkit-overflow-scrolling:touch;
  padding:calc(12px + env(safe-area-inset-top)) calc(14px + env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) calc(14px + env(safe-area-inset-left)); }
.hcm-in { max-width:560px; margin:0 auto; }
.hcm-ac { color:var(--ac, var(--primary, #1B3F7A)); }
.hcm-top { display:flex; gap:10px; align-items:flex-start; }
.hcm-top h2 { font-size:20px; line-height:1.25; margin:0; flex:1; }
.hcm-x { width:46px; height:46px; flex:none; border-radius:12px; border:2px solid var(--ac, var(--primary, #1B3F7A)); background:var(--hc-card); color:var(--ac, var(--primary, #1B3F7A)); font-size:20px; font-weight:800; }
.hcm-chip { display:inline-block; font-size:12px; font-weight:800; padding:3px 8px; border-radius:999px; background:#fff3e0; color:#9a4b00; }
.hcm-sub { font-size:13px; color:var(--hc-mu); margin-top:4px; }
.hcm-paso { margin-top:16px; background:var(--hc-card); border:1px solid var(--hc-bd); border-radius:14px; padding:12px; }
.hcm-paso.hecho { border-color:#16a34a55; }
.hcm-pt { display:flex; flex-wrap:wrap; align-items:center; gap:8px; font-weight:800; font-size:15px; margin-bottom:8px; }
.hcm-num { width:26px; height:26px; border-radius:50%; background:var(--ac, var(--primary, #1B3F7A)); color:#fff; display:inline-flex; align-items:center; justify-content:center; font-size:13px; flex:none; }
.hcm-paso.hecho .hcm-num { background:#16a34a; }
.hcm label.hcm-l { display:block; font-weight:700; font-size:13.5px; margin:10px 0 4px; }
.hcm-op { font-weight:400; color:var(--hc-mu); }
.hcm-req { color:#dc2626; }
.hcm input.hcm-i, .hcm textarea.hcm-i { width:100%; box-sizing:border-box; min-height:48px; font-size:16px; padding:8px 12px; border:1.5px solid var(--hc-bd); border-radius:10px; background:var(--hc-card); color:var(--hc-tx); }
.hcm textarea.hcm-i { min-height:0; resize:vertical; line-height:1.3; }
.hcm-i.falta { border-color:#dc2626 !important; box-shadow:0 0 0 2px #dc262633; }
.hcm-fila { display:flex; gap:8px; }
.hcm-fila > * { flex:1; min-width:0; }
.hcm-b { min-height:48px; border-radius:12px; border:2px solid var(--ac, var(--primary, #1B3F7A)); background:var(--ac, var(--primary, #1B3F7A)); color:#fff; font-weight:800; font-size:16px; padding:0 14px; cursor:pointer; }
.hcm-b.o { background:var(--hc-card); color:var(--ac, var(--primary, #1B3F7A)); }
.hcm-b.sm { min-height:38px; font-size:14px; padding:0 10px; border-width:1.5px; }
.hcm-b.bloque { width:100%; display:flex; align-items:center; justify-content:center; gap:8px; }
.hcm-b:disabled { opacity:.45; cursor:not-allowed; }
.hcm-b.rojo { background:#dc2626; border-color:#dc2626; }
.hcm-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; }
.hcm-foto { width:100%; max-height:240px; object-fit:contain; border-radius:10px; background:#e5e5ea; display:block; margin-bottom:8px; }
.hcm-camara { min-height:110px; font-size:18px; flex-direction:column; border-style:dashed; }
.hcm-gig { text-align:center; font-size:30px; font-weight:800; }
.hcm-at { display:grid; grid-template-columns:1fr 1fr; gap:6px 12px; font-size:14px; }
.hcm-at div span { display:block; font-size:11.5px; color:var(--hc-mu); }
.hcm-at div b { word-break:break-word; }
.hcm-av { border-radius:10px; padding:10px 12px; margin-top:10px; font-size:14px; }
.hcm-av.ok { background:#ecfdf3; color:#14532d; }
.hcm-av.rojo { background:#fef2f2; color:#991b1b; }
.hcm-av.am { background:#fffbeb; color:#78350f; border:1px solid #fcd34d; }
.hcm-av.info { background:#eff6ff; color:#1e3a8a; }
.hcm-av ul { margin:6px 0 0; padding-left:18px; }
`

function FotoPaso({ n, titulo, ayuda, archivo, path, onArchivo, hecho, opcional = false }) {
  const [vista, setVista] = useState(null)
  useEffect(() => {
    let url = null
    if (archivo) { url = URL.createObjectURL(archivo); setVista(url) }
    else if (path) urlFirmada(BUCKETS.invMovil, path, 600).then(setVista)
    else setVista(null)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [archivo, path])
  return (
    <div className={`hcm-paso ${hecho ? 'hecho' : ''}`}>
      <div className="hcm-pt"><span className="hcm-num">{hecho ? '✓' : n}</span>{titulo} {opcional ? <span className="hcm-op">(opcional)</span> : <span className="hcm-req">*</span>}</div>
      {ayuda && <div className="hcm-sub" style={{ marginTop: -4, marginBottom: 8 }}>{ayuda}</div>}
      {vista && <img className="hcm-foto" src={vista} alt={titulo} />}
      <label className={`hcm-b o bloque ${vista ? '' : 'hcm-camara'}`} style={{ cursor: 'pointer' }}>
        {vista ? '📷 Cambiar foto' : <><span style={{ fontSize: 30 }}>📷</span>Tomar foto</>}
        <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onArchivo(f) }} />
      </label>
    </div>
  )
}

// Foto ya registrada del producto (solo ver; tocarla la abre en grande).
function FotoRegistrada({ path, titulo, bucket = BUCKETS.invMovil }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; if (path) urlFirmada(bucket, path, 600).then(u => vivo && setUrl(u)); return () => { vivo = false } }, [path, bucket])
  return (
    <figure style={{ margin: 0, flex: 1, minWidth: 0 }}>
      {url ? <a href={url} target="_blank" rel="noopener noreferrer"><img className="hcm-foto" style={{ maxHeight: 200, marginBottom: 4 }} src={url} alt={titulo} /></a>
        : <div className="hcm-foto" style={{ height: 120, display: 'grid', placeItems: 'center', color: '#8e8e93', fontSize: 13 }}>{path ? 'Cargando…' : 'Sin foto'}</div>}
      <figcaption className="hcm-sub" style={{ textAlign: 'center' }}>{titulo}</figcaption>
    </figure>
  )
}

// Combo: elige de la lista que ya existe en el catálogo o «➕ Agregar nuevo…» para escribir uno que no está (se da de alta al guardar).
function Combo({ valor, opciones, onChange, placeholder, etiqueta, falta }) {
  const [nuevo, setNuevo] = useState(false)
  const v = String(valor ?? '')
  const lista = [...new Set((opciones ?? []).filter(Boolean))]
  const igual = lista.find(o => o.toLowerCase() === v.trim().toLowerCase())
  const escribiendo = nuevo || (v.trim() !== '' && !igual)
  return (
    <>
      <select className={`hcm-i ${falta ? 'falta' : ''}`} aria-label={etiqueta} value={escribiendo ? '__nuevo' : (igual ?? '')}
        onChange={e => { const x = e.target.value; if (x === '__nuevo') { setNuevo(true); onChange('') } else { setNuevo(false); onChange(x) } }}>
        <option value="">— Elegir —</option>
        {lista.map(o => <option key={o} value={o}>{o}</option>)}
        <option value="__nuevo">➕ Agregar nuevo…</option>
      </select>
      {escribiendo && <input className={`hcm-i ${falta ? 'falta' : ''}`} style={{ marginTop: 6 }} value={v} onChange={e => onChange(e.target.value)} placeholder={placeholder ?? 'Escribe el nuevo…'} aria-label={`${etiqueta} nuevo`} autoFocus={nuevo && v === ''} />}
    </>
  )
}

export default function HojaCaptura({ hoja, setHoja, aviso, guardando, onGuardar, onCerrar, proveedores = [], listas = null, sucursal = null }) {
  const opFab = listas?.fabricantes ?? [], opProv = listas?.proveedores ?? proveedores, opColor = listas?.colores ?? []
  const opTalla = (listas?.tallas ?? []).filter(t => !TALLAS_RAPIDAS.some(r => r.toLowerCase() === t.toLowerCase()))
  const [leyendo, setLeyendo] = useState(null)
  const [sug, setSug] = useState(null)               // lectura combinada de las fotos (nombres, líneas, talla, precios…)
  const [confirmar, setConfirmar] = useState(null)   // inconsistencias a confirmar antes de guardar
  const [noCoincide, setNoCoincide] = useState((hoja.marcas ?? []).length > 0)
  const [intento, setIntento] = useState(false)      // ya intentó guardar: se marcan en rojo los campos que faltan
  const lecturas = useRef({ frente: null, atras: null })
  const fin = useRef(null)

  const AUTO = { precio: 'precioAuto', nombre: 'nombreAuto', talla: 'tallaAuto', color: 'colorAuto', modelo: 'modeloAuto', descripcion: 'descripcionAuto' }
  const cambio = k => e => { const v = e.target.value; setConfirmar(null); setHoja(h => ({ ...h, [k]: v, ...(AUTO[k] ? { [AUTO[k]]: false } : {}) })) }
  const poner = (k, v) => { setConfirmar(null); setHoja(h => ({ ...h, [k]: v, ...(AUTO[k] ? { [AUTO[k]]: false } : {}) })) }
  const paso = d => { setConfirmar(null); setHoja(h => ({ ...h, cantidad: String(Math.max(0, (Number(h.cantidad) || 0) + d)) })) }

  // Lo leído de las fotos PRECARGA los datos; lo escrito a mano nunca se pisa.
  const aplicar = r => {
    setSug(r)
    setHoja(h => {
      const n = { ...h }
      const pon = (k, v, auto) => { if (v && (!String(h[k] ?? '').trim() || h[auto])) { n[k] = v; n[auto] = true } }
      pon('nombre', r.nombre || r.nombres?.[0], 'nombreAuto'); pon('talla', r.talla, 'tallaAuto'); pon('color', r.color, 'colorAuto')
      pon('modelo', r.modelo, 'modeloAuto'); pon('descripcion', r.descripcion, 'descripcionAuto')
      // el precio solo se precarga con una lectura confiable de la PRIMERA foto; dudoso o ilegible = vacío («pendiente de precio»)
      if (h.precio === '' || h.precioAuto) { n.precio = r.precio?.monto != null ? String(r.precio.monto) : ''; n.precioAuto = true }
      if (h.nombreAuto || !String(h.nombre ?? '').trim()) n.nombreOriginal = r.nombreOriginal ?? null
      n.revision = r.revision ?? []
      return n
    })
  }
  const deFoto = lado => async f => {
    setConfirmar(null)
    setHoja(h => (lado === 'atras' ? { ...h, archivoAtras: f } : { ...h, archivo: f }))
    if (!hoja.nuevo) return
    try {
      setLeyendo(0)
      const bmp = await createImageBitmap(f)
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
      lecturas.current[lado] = await leerFotoProducto(c, { alAvanzar: setLeyendo })
      aplicar(combinarLecturas(lecturas.current.frente, [lecturas.current.atras], { codigoEscaneado: hoja.codigo }))
    } catch { setSug(s => s ?? { nombres: [], precios: [] }) }
    finally { setLeyendo(null) }
  }

  const falta = useMemo(() => faltantes(hoja), [hoja])
  const formato = errorFormato(hoja)
  const listo = !falta.length && !formato
  const marcas = hoja.marcas ?? []
  const marcar = (campo, on) => { setConfirmar(null); setHoja(h => ({ ...h, marcas: on ? [...(h.marcas ?? []).filter(m => m.campo !== campo), { campo, nota: '' }] : (h.marcas ?? []).filter(m => m.campo !== campo) })) }
  const notaMarca = (campo, nota) => setHoja(h => ({ ...h, marcas: (h.marcas ?? []).map(m => (m.campo === campo ? { ...m, nota } : m)) }))

  const intentarGuardar = () => {
    setIntento(true)
    if (!listo) { fin.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return }
    const inc = inconsistencias(hoja, hoja.nuevo ? sug : null)
    if (inc.length && !confirmar) { setConfirmar(inc); setTimeout(() => fin.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); return }
    onGuardar([...inc, ...marcasRevision(hoja)])
  }
  const mal = cond => (intento && cond ? 'falta' : '')
  const importe = Number(hoja.cantidad) > 0 && Number(hoja.precio) > 0 ? Number(hoja.cantidad) * Number(hoja.precio) : null
  const at = hoja.atributos ?? {}
  const directo = !!hoja.directo   // complemento de inventario (564): lo aplica Administración al instante, nada queda como propuesta
  const fotosCatalogo = hoja.fotos?.catalogo?.length ? hoja.fotos.catalogo : hoja.fotos?.catalogo_principal ? [hoja.fotos.catalogo_principal] : []
  const tallaLeida = sug?.talla
  const precioLeido = sug?.precio?.monto ?? null
  const lecturaPrecio = sug?.precio ?? null
  const sinPrecio = hoja.nuevo && !(Number(hoja.precio) > 0)
  const ec = hoja.nuevo ? estadoCodigo(hoja.codigo) : null
  // Nombre: al salir del campo se deja en español, sin errores evidentes y en tipo título (el original en inglés se guarda aparte)
  const pulirNombre = () => setHoja(h => {
    if (!String(h.nombre ?? '').trim()) return h
    const l = limpiarNombre(h.nombre)
    return l.nombre === h.nombre && !l.original ? h : { ...h, nombre: l.nombre, nombreOriginal: l.original ?? h.nombreOriginal ?? null, correccionesNombre: l.correcciones }
  })

  return (
    <div className="hcm" role="dialog" aria-modal="true" aria-label="Captura de producto">
      <style>{CSS_HCM}</style>
      <div className="hcm-in">
        <div className="hcm-top">
          <div style={{ flex: 1 }}>
            {hoja.nuevo ? <><span className="hcm-chip">PRODUCTO NUEVO · {hoja.codigo}</span><h2 style={{ marginTop: 6 }}>{hoja.nombre?.trim() || 'Captura del producto nuevo'}</h2></>
              : <><h2>{hoja.nombre}</h2>
                <div className="hcm-sub">{hoja.sinSenal ? 'Sin señal: se guarda en tu celular y se envía solo.' : hoja.ciego ? 'Cuenta a ciegas: no se muestra lo registrado.' : `${sucursal ? `Hoy en ${sucursal}` : 'En el sistema'}: ${Number(hoja.existenciaSistema ?? 0)} pzas`} · Precio actual: <b>{hoja.precioLista != null ? moneda(hoja.precioLista) : 'sin precio'}</b></div></>}
          </div>
          <button type="button" className="hcm-x" onClick={onCerrar} aria-label="Cerrar sin guardar">✕</button>
        </div>
        {aviso && <div className={`hcm-av ${aviso.tipo === 'ok' ? 'ok' : aviso.tipo === 'info' ? 'info' : 'rojo'}`} role="alert">{aviso.texto}</div>}

        {hoja.nuevo ? (<>
          <FotoPaso n={1} titulo="Foto del FRENTE (con la etiqueta de precio)" ayuda="El frente de la caja con su etiqueta. De esta foto se leen nombre, marca, modelo, talla y precio." archivo={hoja.archivo} path={hoja.fotoPath} onArchivo={deFoto('frente')} hecho={!!(hoja.archivo || hoja.fotoPath)} />
          <FotoPaso n={2} titulo="Foto de ATRÁS o del instructivo" ayuda="De esta foto SOLO se toma el código de barras; se guarda como foto del producto." archivo={hoja.archivoAtras} path={hoja.fotoAtrasPath} onArchivo={deFoto('atras')} hecho={!!(hoja.archivoAtras || hoja.fotoAtrasPath)} />
          {leyendo != null && <div className="hcm-av info">Leyendo los datos de la foto… {leyendo}%</div>}

          <div className={`hcm-paso ${String(hoja.nombre ?? '').trim() && String(hoja.talla ?? '').trim() ? 'hecho' : ''}`}>
            <div className="hcm-pt"><span className="hcm-num">3</span>Valida los datos</div>
            <div className="hcm-sub" style={{ marginTop: -4 }}>{sug ? 'Se llenaron con lo que se leyó de las fotos: revísalos y corrígelos.' : 'Toma las fotos y se llenan solos; también puedes escribirlos.'}</div>

            <label className="hcm-l">Nombre del producto <span className="hcm-req">*</span></label>
            <textarea className={`hcm-i ${mal(!String(hoja.nombre ?? '').trim())}`} rows={3} value={hoja.nombre ?? ''} onChange={cambio('nombre')} onBlur={pulirNombre} placeholder="Nombre en español" aria-label="Nombre del producto" />
            {hoja.correccionesNombre?.length > 0 && <div className="hcm-sub">Se corrigió: {hoja.correccionesNombre.map(c => `«${c.palabra}» → «${c.sugerencia}»`).join(', ')}</div>}
            {hoja.nombreOriginal && <div className="hcm-sub">Nombre original (inglés, queda como referencia): <b>{hoja.nombreOriginal}</b></div>}
            {ec?.estado === 'por_confirmar' && <div className="hcm-av am">Código por confirmar: <b>{hoja.codigo}</b> no cumple EAN-13 ni UPC-A. Se guarda marcado para revisión.</div>}
            {sug?.codigo && sug.codigo.valor !== hoja.codigo && (ec?.estado === 'interno' || ec?.estado === 'sin_codigo') && <div className="hcm-sub">En la {sug.codigo.fuente} se leyó el código <b>{sug.codigo.valor}</b> · <button type="button" className="hcm-b o sm" onClick={() => poner('codigo', sug.codigo.valor)}>Usar este código</button></div>}
            {sug?.nombres?.length > 1 && <div className="hcm-chips">{sug.nombres.map(n => <button key={n} type="button" className="hcm-b o sm" onClick={() => poner('nombre', n)}>{n}</button>)}</div>}
            {sug?.lineas?.length > 0 && <div className="hcm-sub">Toca para agregar al nombre: <span className="hcm-chips">{sug.lineas.map(l => <button key={l} type="button" className="hcm-b o sm" onClick={() => poner('nombre', `${(hoja.nombre || '').trim()} ${l}`.trim())}>+ {l}</button>)}</span></div>}

            <label className="hcm-l">Categoría <span className="hcm-req">*</span> <span className="hcm-op">— a qué grupo pertenece (quien lo da de alta lo clasifica)</span></label>
            <select className={`hcm-i ${mal(!String(hoja.categoria ?? '').trim())}`} aria-label="Categoría" data-testid="invm-categoria" value={hoja.categoria ?? ''} onChange={cambio('categoria')}>
              <option value="">— Elegir categoría —</option>
              {[...new Set([...(listas?.categorias ?? []), ...(hoja.categoria ? [hoja.categoria] : [])])].map(k => <option key={k} value={k}>{k}</option>)}
            </select>

            <label className="hcm-l">Fabricante <span className="hcm-op">(la marca que lo fabrica)</span></label>
            <Combo etiqueta="Fabricante" valor={hoja.fabricante} opciones={opFab} onChange={v => poner('fabricante', v)} placeholder="Marca o fabricante nuevo…" />

            <label className="hcm-l">Proveedor <span className="hcm-op">(a quién se le compra; no es el fabricante)</span></label>
            <Combo etiqueta="Proveedor" valor={hoja.proveedor} opciones={opProv} onChange={v => poner('proveedor', v)} placeholder="Proveedor nuevo (se da de alta)…" />

            <label className="hcm-l">Talla <span className="hcm-req">*</span> <span className="hcm-op">— si no tiene, elige «{SIN_TALLA}»</span></label>
            <div className="hcm-chips">{TALLAS_RAPIDAS.map(t => <button key={t} type="button" className={`hcm-b sm ${hoja.talla === t ? '' : 'o'}`} onClick={() => poner('talla', hoja.talla === t ? '' : t)}>{t}</button>)}</div>
            {opTalla.length > 0 || hoja.talla ? <div style={{ marginTop: 6 }}><Combo etiqueta="Otra talla" valor={TALLAS_RAPIDAS.includes(hoja.talla) ? '' : hoja.talla} opciones={opTalla} onChange={v => poner('talla', v)} placeholder="Otra talla: 27, 4, XCH…" falta={!String(hoja.talla ?? '').trim() && intento} /></div>
              : <input className={`hcm-i ${mal(!String(hoja.talla ?? '').trim())}`} style={{ marginTop: 6 }} value={hoja.talla ?? ''} onChange={cambio('talla')} placeholder="Otra talla: 27, 4, XCH…" aria-label="Talla" />}
            {tallaLeida && <div className="hcm-sub">Talla leída en la etiqueta: <b>{tallaLeida}</b></div>}

            <div className="hcm-fila">
              <div><label className="hcm-l">Color <span className="hcm-op">(opcional)</span></label><Combo etiqueta="Color" valor={hoja.color} opciones={opColor} onChange={v => poner('color', v)} placeholder="Color nuevo…" /></div>
              <div><label className="hcm-l">Modelo <span className="hcm-op">(opcional)</span></label><input className="hcm-i" value={hoja.modelo ?? ''} onChange={cambio('modelo')} placeholder="RK-200…" aria-label="Modelo" /></div>
            </div>
            <label className="hcm-l">Dato complementario · medida en cm <span className="hcm-op">(opcional; p. ej. faja de 12 cm de ancho)</span></label>
            <div className="hcm-fila">
              <input className="hcm-i" type="number" inputMode="decimal" min="0" step="any" value={hoja.ancho ?? ''} onChange={cambio('ancho')} placeholder="Ancho" aria-label="Ancho en cm" />
              <input className="hcm-i" type="number" inputMode="decimal" min="0" step="any" value={hoja.alto ?? ''} onChange={cambio('alto')} placeholder="Alto / largo" aria-label="Alto en cm" />
            </div>
            <label className="hcm-l">Descripción <span className="hcm-op">(se llena de las fotos; corrígela)</span></label>
            <textarea className="hcm-i" rows={3} value={hoja.descripcion ?? ''} onChange={cambio('descripcion')} aria-label="Descripción" />
          </div>
        </>) : (
          <div className="hcm-paso">
            <div className="hcm-pt">Datos del producto <span className="hcm-op" style={{ fontWeight: 400, fontSize: 13 }}>— compáralos con lo que tienes en la mano</span></div>
            {fotosCatalogo.length > 0 && <div className="hcm-fila" style={{ marginBottom: 8, alignItems: 'flex-start', overflowX: 'auto', flexWrap: 'nowrap' }}>
              {fotosCatalogo.map((p, i) => <div key={p} style={{ flex: '0 0 ' + (fotosCatalogo.length === 1 ? '100%' : '46%') }}><FotoRegistrada path={p} bucket={BUCKETS.catalogo} titulo={i === 0 ? 'Foto del catálogo' : `Catálogo ${i + 1}`} /></div>)}
            </div>}
            {(hoja.fotos?.frente || hoja.fotos?.atras) && <div className="hcm-fila" style={{ marginBottom: 8, alignItems: 'flex-start' }}>
              <FotoRegistrada path={hoja.fotos?.frente} titulo="Frente" />
              <FotoRegistrada path={hoja.fotos?.atras} titulo="Vuelta (etiqueta)" />
            </div>}
            <div className="hcm-at">
              {ATRIBUTOS.filter(([k]) => at[k]).map(([k, t]) => <div key={k}><span>{t}</span><b>{at[k]}</b></div>)}
              <div><span>Precio actual</span><b>{hoja.precioLista != null ? moneda(hoja.precioLista) : 'sin precio'}</b></div>
              {!hoja.ciego && hoja.existenciaSistema != null && <div><span>En el sistema</span><b>{Number(hoja.existenciaSistema)} pzas</b></div>}
            </div>
            {!ATRIBUTOS.some(([k]) => at[k]) && <div className="hcm-sub">{hoja.sinSenal ? 'Sin señal solo se muestran nombre y precio.' : 'El catálogo no tiene más datos de este producto.'}</div>}
            {directo && sinClasificar(hoja) && <>
              <label className="hcm-l">Categoría <span className="hcm-req">*</span> <span className="hcm-op">— nadie lo ha clasificado todavía</span></label>
              <select className={`hcm-i ${mal(!String(hoja.categoria ?? '').trim())}`} aria-label="Categoría" value={hoja.categoria ?? ''} onChange={cambio('categoria')}>
                <option value="">— Elegir categoría —</option>
                {(listas?.categorias ?? []).map(k => <option key={k} value={k}>{k}</option>)}
              </select>
            </>}
            {!directo && <button type="button" className={`hcm-b sm ${noCoincide ? '' : 'o'}`} style={{ marginTop: 10 }} onClick={() => { setNoCoincide(v => !v); if (noCoincide) setHoja(h => ({ ...h, marcas: [] })) }}>⚠ Algo no coincide</button>}
            {noCoincide && <div style={{ marginTop: 8 }}>
              <div className="hcm-sub">Marca lo que no coincide con el producto en la mano (queda anotado para que supervisión lo revise):</div>
              {MARCABLES.map(([k, t]) => { const m = marcas.find(x => x.campo === k); return (
                <div key={k} style={{ marginTop: 6 }}>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 15 }}><input type="checkbox" checked={!!m} onChange={e => marcar(k, e.target.checked)} style={{ width: 22, height: 22 }} /> {t}{at[k === 'codigo' ? 'codigo_barras' : k] ? <span className="hcm-op"> (dice: {at[k === 'codigo' ? 'codigo_barras' : k]})</span> : null}</label>
                  {m && <input className="hcm-i" style={{ marginTop: 4 }} value={m.nota} onChange={e => notaMarca(k, e.target.value)} placeholder="¿Qué dice en el producto?" aria-label={`Qué dice ${t}`} />}
                </div>) })}
            </div>}
          </div>
        )}

        <div className="hcm-paso">
          <div className="hcm-pt">{hoja.nuevo && <span className="hcm-num">4</span>}Piezas y precio</div>
          <label className="hcm-l">Piezas que hay <span className="hcm-req">*</span></label>
          <div className="hcm-fila" style={{ alignItems: 'stretch' }}>
            <button type="button" className="hcm-b o" style={{ flex: '0 0 64px' }} onClick={() => paso(-1)} aria-label="Menos">−</button>
            <input className={`hcm-i hcm-gig ${mal(hoja.cantidad === '')}`} value={hoja.cantidad} onChange={cambio('cantidad')} inputMode="decimal" aria-label="Piezas" />
            <button type="button" className="hcm-b" style={{ flex: '0 0 64px' }} onClick={() => paso(1)} aria-label="Más">+</button>
          </div>
          <label className="hcm-l">{hoja.nuevo ? <>Precio de venta (el de la etiqueta) {directo ? <span className="hcm-req">*</span> : <span className="hcm-op">— si no se lee, déjalo vacío</span>}</> : directo ? <>Precio de venta <span className="hcm-req">*</span> <span className="hcm-op">— es el mismo en todas las sucursales</span></> : <>Precio que ves en el anaquel <span className="hcm-op">(opcional)</span></>}</label>
          <input className={`hcm-i ${mal((hoja.nuevo || directo) && !(Number(hoja.precio) > 0))}`} value={hoja.precio} onChange={cambio('precio')} inputMode="decimal" placeholder="$" aria-label="Precio" />
          {directo && !hoja.nuevo && !(Number(hoja.precioLista) > 0) && <div className="hcm-sub">Este producto todavía no tiene precio de venta: el que escribas queda como su precio.</div>}
          {!directo && !hoja.nuevo && !(Number(hoja.precioLista) > 0) && <div className="hcm-sub">Este producto todavía no tiene precio de venta: el que escribas queda como <b>propuesta</b> y Administración lo aprueba en «Inventario móvil · Precios».</div>}
          {!directo && !hoja.nuevo && Number(hoja.precioLista) > 0 && hoja.precio !== '' && Math.abs(Number(hoja.precio) - Number(hoja.precioLista)) / Number(hoja.precioLista) > 0.005 && <div className="hcm-sub">Es distinto al precio actual: queda como propuesta y Administración la aprueba.</div>}
          {hoja.nuevo && precioLeido != null && <div className="hcm-sub">Precio leído en la etiqueta: <b>{moneda(precioLeido)}</b> · confianza {lecturaPrecio.confianza}{lecturaPrecio.confianza === 'media' ? ' (confírmalo)' : ''}{String(precioLeido) !== String(hoja.precio) && <> · <button type="button" className="hcm-b o sm" onClick={() => poner('precio', String(precioLeido))}>Usar este</button></>}</div>}
          {hoja.nuevo && lecturaPrecio?.pendiente && lecturaPrecio.candidatos?.length > 0 && <div className="hcm-sub">{lecturaPrecio.motivo} {lecturaPrecio.candidatos.slice(0, 4).map(c => <button key={c.monto} type="button" className="hcm-b o sm" onClick={() => poner('precio', String(c.monto))}>{moneda(c.monto)}</button>)}</div>}
          {sinPrecio && !directo && <div className="hcm-av rojo">Sin precio: se guardará como <b>PENDIENTE DE PRECIO</b>. Caja no lo podrá vender hasta que Administración fije el precio.</div>}
          {importe != null && <div className="hcm-av ok">Importe: <b>{moneda(importe)}</b> ({hoja.cantidad} × {moneda(hoja.precio)})</div>}
        </div>

        {!hoja.nuevo && <>
          <FotoPaso n="📷" titulo="Foto del FRENTE" opcional={directo && tieneFoto(hoja)} ayuda={directo && tieneFoto(hoja) ? 'Ya tiene foto en el catálogo; toma otra solo si quieres dejar constancia.' : 'El producto completo, de frente.'} archivo={hoja.archivo} path={hoja.fotoPath} onArchivo={deFoto('frente')} hecho={!!(hoja.archivo || hoja.fotoPath)} />
          <FotoPaso n="📷" titulo="Foto de ATRÁS (etiqueta)" opcional={directo} ayuda="La etiqueta: talla, color, modelo y precio." archivo={hoja.archivoAtras} path={hoja.fotoAtrasPath} onArchivo={deFoto('atras')} hecho={!!(hoja.archivoAtras || hoja.fotoAtrasPath)} />
        </>}

        <div ref={fin} />
        {intento && (falta.length > 0 || formato) && <div className="hcm-av rojo" role="alert"><b>Falta para guardar:</b><ul>{falta.map(f => <li key={f}>{f}</li>)}{formato && <li>{formato}</li>}</ul></div>}
        {confirmar && <div className="hcm-av am" role="alert">
          <b>⚠ Revisa antes de guardar:</b>
          <ul>{confirmar.map((c, i) => <li key={i}>{c.mensaje}</li>)}</ul>
          <div style={{ marginTop: 6 }}>{directo ? 'Corrígelo, o aplícalo así si es correcto.' : <>Corrígelo, o guárdalo así: el registro queda <b>marcado con inconsistencia</b> para que supervisión lo revise.</>}</div>
          <div className="hcm-fila" style={{ marginTop: 8 }}>
            <button type="button" className="hcm-b o sm" onClick={() => setConfirmar(null)}>Corregir</button>
            <button type="button" className="hcm-b sm rojo" disabled={guardando} onClick={() => onGuardar([...confirmar, ...marcasRevision(hoja)])}>{directo ? 'Aplicar así' : 'Guardar así'}</button>
          </div>
        </div>}
        {!confirmar && <button type="button" className="hcm-b bloque" data-testid="invm-guardar" disabled={guardando} onClick={intentarGuardar} style={{ marginTop: 18, minHeight: 56, fontSize: 18 }}>{guardando ? (directo ? 'Aplicando…' : 'Guardando…') : listo ? (directo ? 'Aplicar al inventario' : 'Guardar') : `${directo ? 'Aplicar' : 'Guardar'} (faltan ${falta.length + (formato ? 1 : 0)})`}</button>}
        <button type="button" className="hcm-b o bloque" disabled={guardando} onClick={onCerrar} style={{ marginTop: 10 }}>Cancelar · salir sin guardar</button>
      </div>
    </div>
  )
}
