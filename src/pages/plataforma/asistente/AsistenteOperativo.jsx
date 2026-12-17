// Asistente operativo (SOLO Superadministrador, por ahora): opera con lenguaje natural el inventario («cambia el precio de la faja a 450»,
// «pon 12 piezas de FA1 en Chalco», «da de alta el producto … en Sendero»), los registros («cambia el teléfono del cliente Ana a …»,
// «agrega el cliente …», «ponle esta nota al ticket …», «cambia el nombre del proveedor …») y los usuarios («da de alta al usuario … como operario»).
// Flujo: frase → intención (Claude con llave; intérprete local sin ella) → resolver producto y sucursal (pregunta si hay duda)
// → pedir lo que falte → tarjeta «antes → después» → Confirmar → RPC asistente_* (migración 440, valida rol y sucursal, deja bitácora).
// Las consultas responden al momento con la sesión del usuario (RLS).
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Send, Sparkles, Check, X, Cpu, History, HelpCircle, Eraser } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso, esSuperadmin } from '../../../lib/permisos'
import { esAccion, faltante, completarConRespuesta, interpretarLocal, PREGUNTA_FALTANTE, AYUDA } from '../../../lib/plataforma/asistenteOperativo'
import { ENTIDADES } from '../../../lib/plataforma/superadminRegistros'
import { cargarSedes, interpretar, resolverProducto, etiquetaProducto, resolverRegistro, etiquetaRegistro, resolverUsuario, etiquetaUsuario, previsualizar, ejecutar, consultar } from '../../../lib/plataforma/asistenteOperativoDatos'
import PageHeader from '../../../components/ui/PageHeader'

const NECESITA_SEDE = ['fijar_existencia', 'fijar_minmax', 'alta_producto']
const USA_PRODUCTO = ['cambiar_precio', 'fijar_existencia', 'fijar_minmax', 'editar_producto', 'consultar_existencia', 'consultar_precio', 'ficha_producto', 'quien_modifico']
const SUGERENCIAS = [
  '¿Cuántos productos hay en cada sucursal?',
  '¿Qué productos están bajo el mínimo?',
  'Existencia de la faja dorsolumbar en todas las sucursales',
  'Cambia el precio de la faja dorsolumbar a 450',
  'Agrega 5 piezas de faja dorsolumbar en Centenario',
  'Busca al cliente Ana López',
  'Cambia el teléfono del cliente Ana López a 5512345678',
  'Da de alta al usuario Laura Ríos, correo laura@clinica.com, como operario en Sendero',
  '¿Qué cambios hiciste?',
]
const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()))

function Tabla({ tabla }) {
  if (!tabla?.filas?.length) return null
  return (
    <div className="tabla-wrap" style={{ maxHeight: 320, overflow: 'auto', marginTop: 6 }}>
      <table>
        <thead><tr>{tabla.columnas.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{tabla.filas.map((f, i) => <tr key={i}>{f.map((v, j) => <td key={j} className={typeof v === 'number' ? 'num' : undefined}>{typeof v === 'number' ? v.toLocaleString('es-MX') : String(v ?? '—')}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

export default function AsistenteOperativo() {
  const { rol } = useApp()
  const verCostos = usePermiso('inventario.ver_costos')
  const [sedes, setSedes] = useState([])
  const [msgs, setMsgs] = useState([])
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [modo, setModo] = useState(null)               // 'ia' | 'local'
  const pendiente = useRef(null)                       // { intento, frase, producto, sede, cola, espera: 'producto'|'sucursal'|dato, opciones }
  const fin = useRef(null)
  useEffect(() => { cargarSedes().then(setSedes) }, [])
  useEffect(() => { fin.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs, ocupado])

  const decir = (m) => setMsgs(x => [...x, { id: nuevoId(), rol: 'asistente', ...m }])
  const marcar = (id, cambios) => setMsgs(x => x.map(m => (m.id === id ? { ...m, ...cambios } : m)))
  const historialCorto = () => msgs.filter(m => m.texto).slice(-8).map(m => ({ rol: m.rol, texto: m.texto }))

  // ── el motor: resuelve sucursal, producto y datos faltantes; luego propone (acción) o responde (consulta)
  async function procesar(estado) {
    const { intento, frase } = estado
    const p = intento.params ?? {}
    // 1) sucursal
    if (!estado.sede && p.sede_id) estado.sede = sedes.find(s => s.id === p.sede_id) ?? null
    if (!estado.sede && sedes.length === 1 && NECESITA_SEDE.includes(intento.intencion)) estado.sede = sedes[0]
    const candidatas = intento.sucursal?.sedes ?? []
    if (!estado.sede && candidatas.length > 1) return preguntar(estado, 'sucursal', `¿En cuál sucursal? «${intento.sucursal.texto ?? p.sucursal}» coincide con varias.`, candidatas.map(s => ({ valor: s, texto: s.nombre })))
    if (!estado.sede && p.sucursal && !candidatas.length && !p.todas) return preguntar(estado, 'sucursal', `No encontré la sucursal «${p.sucursal}». ¿Cuál es?`, sedes.map(s => ({ valor: s, texto: s.nombre })))
    if (!estado.sede && NECESITA_SEDE.includes(intento.intencion)) return preguntar(estado, 'sucursal', PREGUNTA_FALTANTE.sucursal, sedes.map(s => ({ valor: s, texto: s.nombre })))
    // 2) producto
    if (intento.intencion === 'alta_producto' && !estado.producto && !estado.altaNueva && p.nombre) {
      const r = await resolverProducto(p.nombre)
      const exacto = r.producto && (r.producto._s ?? 0) >= 100
      if (exacto && !(p.precio && p.categoria)) estado.producto = r.producto
      else if (r.producto?.sku?.toLowerCase() === String(p.nombre).toLowerCase() || r.producto?.codigo_barras === p.nombre) estado.producto = r.producto
      else estado.altaNueva = true
    }
    if (USA_PRODUCTO.includes(intento.intencion) && !estado.producto && (p.producto || intento.intencion !== 'ver_movimientos')) {
      if (!p.producto) return preguntar(estado, 'producto', PREGUNTA_FALTANTE.producto)
      const r = await resolverProducto(p.producto)
      if (r.producto) estado.producto = r.producto
      else if (r.opciones?.length) return preguntar(estado, 'producto', `Encontré ${r.opciones.length}${r.opciones.length === 12 ? ' o más' : ''} productos para «${p.producto}». ¿Cuál?`, r.opciones.map(o => ({ valor: o, texto: etiquetaProducto(o) })))
      else return preguntar(estado, 'producto', `No encontré «${p.producto}» en el catálogo. Escribe otro nombre, el SKU o el código de barras.`)
    }
    if (intento.intencion === 'ver_movimientos' && p.producto && !estado.producto) {
      const r = await resolverProducto(p.producto)
      if (r.producto) estado.producto = r.producto
      else if (r.opciones?.length) return preguntar(estado, 'producto', `¿De cuál producto quieres los movimientos?`, r.opciones.map(o => ({ valor: o, texto: etiquetaProducto(o) })))
    }
    // 2b) registro (cliente, proveedor, ticket) o usuario sobre el que se opera
    if (p.campo_desconocido) {
      const campos = Object.values(ENTIDADES[p.entidad]?.campos ?? {}).map(c => c.etiqueta.toLowerCase()).join(', ')
      decir({ texto: `No puedo cambiar «${p.campo_desconocido}» de un ${ENTIDADES[p.entidad]?.etiqueta ?? 'registro'}${p.entidad === 'ticket' ? ' (el total, el estado y los pagos de un ticket no se tocan)' : ''}. Puedo cambiar: ${campos}.`, error: true })
      return siguiente(estado)
    }
    if (intento.intencion === 'editar_registro' && !estado.registro) {
      if (!p.entidad) return preguntar(estado, 'entidad', PREGUNTA_FALTANTE.entidad)
      if (!p.registro) return preguntar(estado, 'registro', PREGUNTA_FALTANTE.registro)
      const r = await resolverRegistro(p.entidad, p.registro)
      if (r.registro) estado.registro = r.registro
      else if (r.opciones?.length) return preguntar(estado, 'registro', `Encontré ${r.opciones.length}${r.opciones.length === 12 ? ' o más' : ''} ${ENTIDADES[p.entidad].etiqueta}(s) para «${p.registro}». ¿Cuál?`, r.opciones.map(o => ({ valor: o, texto: etiquetaRegistro(o) })))
      else return preguntar(estado, 'registro', `No encontré ${ENTIDADES[p.entidad].etiqueta} «${p.registro}». Escribe otro nombre, teléfono o folio.`)
    }
    if (intento.intencion === 'cambiar_usuario' && !estado.usuario) {
      if (!p.usuario) return preguntar(estado, 'usuario', PREGUNTA_FALTANTE.usuario)
      const r = await resolverUsuario(p.usuario)
      if (r.usuario) estado.usuario = r.usuario
      else if (r.opciones?.length) return preguntar(estado, 'usuario', `Encontré ${r.opciones.length} usuarios para «${p.usuario}». ¿Cuál?`, r.opciones.map(o => ({ valor: o, texto: etiquetaUsuario(o) })))
      else return preguntar(estado, 'usuario', `No encontré a un usuario «${p.usuario}». Escribe su nombre o correo.`)
    }
    // 3) datos que faltan
    const falta = faltante({ intencion: intento.intencion, params: { ...p, producto_id: estado.producto?.id, sede_id: estado.sede?.id, registro_id: estado.registro?.id, usuario_id: estado.usuario?.id } })
    if (falta && falta !== 'producto' && falta !== 'sucursal') return preguntar(estado, falta, PREGUNTA_FALTANTE[falta])
    // 4) acción → propuesta · consulta → respuesta
    if (esAccion(intento.intencion)) {
      try {
        const prev = await previsualizar(intento, { producto: estado.producto, sede: estado.sede, registro: estado.registro, usuario: estado.usuario, sedes })
        decir({ propuesta: { ...prev, estado: 'pendiente' }, accion: { ...estado } })
      } catch (e) {
        if (e.falta) return preguntar(estado, e.falta, PREGUNTA_FALTANTE[e.falta])
        decir({ texto: e.message, error: true })
      }
    } else {
      try { decir(await consultar(intento, { producto: estado.producto, sede: estado.sede, sedes, verCostos })) }
      catch (e) { decir({ texto: `No pude consultar: ${e.message}`, error: true }) }
    }
    return siguiente(estado)
  }

  function preguntar(estado, espera, pregunta, opciones = null) {
    pendiente.current = { ...estado, espera, opciones }
    decir({ texto: pregunta, opciones: opciones ? opciones.slice(0, 24).map((o, i) => ({ i, texto: o.texto })) : null, esperaId: nuevoId() })
  }
  async function siguiente(estado) {
    const [prox, ...resto] = estado.cola ?? []
    if (prox) await procesar({ intento: prox, frase: estado.frase, cola: resto })
  }

  async function elegir(i) {
    const pen = pendiente.current
    if (!pen?.opciones?.[i] || ocupado) return
    const op = pen.opciones[i]
    pendiente.current = null
    setMsgs(x => [...x, { id: nuevoId(), rol: 'usuario', texto: op.texto }])
    setOcupado(true)
    const eleccion = pen.espera === 'sucursal' ? { sede: op.valor } : pen.espera === 'registro' ? { registro: op.valor } : pen.espera === 'usuario' ? { usuario: op.valor } : { producto: op.valor }
    try { await procesar({ ...pen, ...eleccion, espera: undefined, opciones: undefined }) }
    finally { setOcupado(false) }
  }

  async function enviar(frase = texto) {
    const f = String(frase).trim()
    if (!f || ocupado) return
    setTexto('')
    setMsgs(x => [...x, { id: nuevoId(), rol: 'usuario', texto: f }])
    setOcupado(true)
    try {
      const pen = pendiente.current
      if (pen) {
        pendiente.current = null
        // respuesta a la pregunta pendiente (si parece una orden nueva y completa, se toma como nueva)
        const nueva = interpretarLocal(f, sedes)
        const pareceNueva = nueva.intencion !== 'desconocida' && f.split(/\s+/).length >= 4
        if (!pareceNueva) {
          if (pen.espera === 'registro') return await procesar({ ...pen, registro: null, intento: { ...pen.intento, params: { ...pen.intento.params, registro: f } } })
          if (pen.espera === 'usuario') return await procesar({ ...pen, usuario: null, intento: { ...pen.intento, params: { ...pen.intento.params, usuario: f } } })
          if (pen.espera === 'producto') return await procesar({ ...pen, producto: null, intento: { ...pen.intento, params: { ...pen.intento.params, producto: f, nombre: pen.intento.intencion === 'alta_producto' ? f : pen.intento.params.nombre } } })
          const c = completarConRespuesta(pen.intento, pen.espera, f, sedes)
          if (c?.sedesCandidatas?.length > 1) return preguntar(pen, 'sucursal', '¿Cuál de estas?', c.sedesCandidatas.map(s => ({ valor: s, texto: s.nombre })))
          if (c && !c.sedesCandidatas) return await procesar({ ...pen, intento: c.intento, sede: c.intento.params.sede_id ? sedes.find(s => s.id === c.intento.params.sede_id) : pen.sede })
        }
      }
      const r = await interpretar(f, { sedes, historial: historialCorto() })
      setModo(r.modo)
      if (r.texto && !r.intentos.length) return decir({ texto: r.texto })
      if (!r.intentos.length) return decir({ texto: `No entendí qué hacer con «${f}». Escribe «ayuda» para ver ejemplos.`, ayuda: true })
      if (r.intentos.length > 1) decir({ texto: `Entendí ${r.intentos.length} operaciones; las reviso una por una.` })
      const [primero, ...cola] = r.intentos
      await procesar({ intento: primero, frase: f, cola })
    } catch (e) {
      decir({ texto: `Algo falló: ${e.message}`, error: true })
    } finally { setOcupado(false) }
  }

  async function confirmar(m) {
    if (ocupado) return
    setOcupado(true)
    marcar(m.id, { propuesta: { ...m.propuesta, estado: 'aplicando' } })
    try {
      const res = await ejecutar(m.accion.intento, { producto: m.accion.producto, sede: m.accion.sede, frase: m.accion.frase, ctx: { ...m.propuesta.ctx, registro: m.accion.registro, usuario: m.accion.usuario } })
      marcar(m.id, { propuesta: { ...m.propuesta, estado: 'hecho' } })
      decir({ texto: res, ok: true })
    } catch (e) {
      marcar(m.id, { propuesta: { ...m.propuesta, estado: 'pendiente' } })
      decir({ texto: `No se guardó: ${e.message}`, error: true })
    } finally { setOcupado(false) }
  }
  const cancelar = m => { marcar(m.id, { propuesta: { ...m.propuesta, estado: 'cancelado' } }); decir({ texto: 'Cancelado; no cambié nada.' }) }
  const limpiar = () => { pendiente.current = null; setMsgs([]) }

  if (!esSuperadmin()) return (
    <div className="pagina"><PageHeader titulo="Asistente operativo" subtitulo="Por ahora solo lo usa el Superadministrador." /></div>
  )
  return (
    <div className="pagina">
      <PageHeader titulo="Asistente operativo" subtitulo="Escribe como hablas: precios y existencias, clientes, proveedores, notas de ticket y usuarios (altas, roles, sucursales, contraseñas). Siempre te muestro el cambio antes de guardarlo."
        acciones={<>
          <button className="btn o" onClick={() => enviar('¿Qué cambios hiciste?')} disabled={ocupado}><History size={14} style={{ verticalAlign: -2 }} /> Cambios hechos</button>
          <button className="btn ghost" onClick={limpiar} disabled={ocupado}><Eraser size={14} style={{ verticalAlign: -2 }} /> Limpiar</button>
        </>} />
      <div className="aviso" style={{ borderRadius: 8, marginBottom: 10, display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
        <Cpu size={14} />
        {modo === 'ia' ? 'Interpretando con Claude (IA de Anthropic).' : modo === 'local' ? 'Interpretando con reglas locales: no hay llave de IA configurada (o no respondió). Funciona con frases como las de «ayuda».' : 'Usa Claude si hay llave de Anthropic en el servidor; si no, reglas locales.'}
        <span style={{ marginLeft: 'auto', color: 'var(--muted)' }}>Rol: {rol} · {sedes.length} sucursal(es) a tu alcance</span>
      </div>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 480, maxHeight: 'calc(100vh - 250px)' }}>
        <div style={{ flex: 1, overflow: 'auto', display: 'grid', gap: 10, alignContent: 'start', padding: 6 }}>
          {msgs.length === 0 && (
            <div style={{ textAlign: 'center', padding: '28px 10px', color: 'var(--muted)' }}>
              <Sparkles size={28} style={{ color: 'var(--accent)' }} />
              <div style={{ fontWeight: 700, color: 'var(--text)', margin: '8px 0 4px' }}>¿Qué hacemos?</div>
              <div style={{ fontSize: 13, marginBottom: 12 }}>Ejemplos (toca uno para probar):</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                {SUGERENCIAS.map(s => <button key={s} className="btn o sm" onClick={() => enviar(s)} disabled={ocupado}>{s}</button>)}
                <button className="btn ghost sm" onClick={() => decir({ texto: AYUDA })}><HelpCircle size={12} style={{ verticalAlign: -2 }} /> Ver todo lo que puedo hacer</button>
              </div>
            </div>
          )}
          {msgs.map(m => (
            <div key={m.id} style={{ justifySelf: m.rol === 'usuario' ? 'end' : 'start', maxWidth: m.tabla || m.propuesta ? '100%' : '88%', width: m.tabla ? '100%' : undefined }}>
              {m.texto && (
                <div style={{ padding: '8px 12px', borderRadius: 10, whiteSpace: 'pre-wrap', fontSize: 13.5,
                  background: m.rol === 'usuario' ? 'var(--accent)' : 'var(--row-line)', color: m.rol === 'usuario' ? 'white' : 'var(--text)',
                  borderLeft: m.error ? '4px solid var(--red)' : m.ok ? '4px solid var(--green)' : undefined }}>{m.texto}</div>
              )}
              {m.opciones && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
                  {m.opciones.map(o => <button key={o.i} className="btn o sm" style={{ textAlign: 'left', whiteSpace: 'normal' }} disabled={ocupado || pendiente.current?.opciones?.[o.i]?.texto !== o.texto} onClick={() => elegir(o.i)}>{o.texto}</button>)}
                </div>
              )}
              <Tabla tabla={m.tabla} />
              {m.propuesta && (
                <div className="card" style={{ border: '1px solid var(--accent)', padding: 12, marginTop: 4, minWidth: 320 }}>
                  <div style={{ fontWeight: 800, marginBottom: 6 }}>{m.propuesta.titulo}</div>
                  {m.propuesta.lineas.map((l, i) => <div key={i} style={{ fontSize: 13.5, margin: '2px 0' }}>{l}</div>)}
                  {m.propuesta.ctx?.aviso && <div style={{ color: 'var(--red)', fontSize: 12.5, marginTop: 4 }}>⚠ {m.propuesta.ctx.aviso}</div>}
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    {m.propuesta.estado === 'pendiente' && <>
                      <button className="btn" onClick={() => confirmar(m)} disabled={ocupado}><Check size={14} style={{ verticalAlign: -2 }} /> Confirmar</button>
                      <button className="btn ghost" onClick={() => cancelar(m)} disabled={ocupado}><X size={14} style={{ verticalAlign: -2 }} /> Cancelar</button>
                    </>}
                    {m.propuesta.estado === 'aplicando' && <span style={{ color: 'var(--muted)', fontSize: 13 }}>Guardando…</span>}
                    {m.propuesta.estado === 'hecho' && <span className="bd v">Aplicado</span>}
                    {m.propuesta.estado === 'cancelado' && <span className="bd n">Cancelado</span>}
                  </div>
                </div>
              )}
            </div>
          ))}
          {ocupado && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Pensando…</div>}
          <div ref={fin} />
        </div>
        <form onSubmit={e => { e.preventDefault(); enviar() }} style={{ display: 'flex', gap: 8, paddingTop: 8, borderTop: '1px solid var(--row-line)' }}>
          <input style={{ flex: 1 }} autoFocus placeholder="Ej.: cambia el teléfono del cliente Ana López a 5512345678" value={texto} onChange={e => setTexto(e.target.value)} disabled={ocupado} aria-label="Instrucción para el asistente" />
          <button className="btn" type="submit" disabled={ocupado || !texto.trim()}><Send size={14} style={{ verticalAlign: -2 }} /> Enviar</button>
        </form>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
          Cada cambio queda en la bitácora y en «Cambios hechos», con tu nombre y la frase que escribiste (inventario además en el kardex o el histórico de precios). Del ticket solo se cambia la nota: total, estado y pagos no se tocan. Los usuarios se eliminan desde Usuarios, no desde aquí. <Link to="/inventario/movimientos">Ver movimientos</Link> · <Link to="/usuarios">Usuarios</Link>
        </div>
      </div>
    </div>
  )
}
