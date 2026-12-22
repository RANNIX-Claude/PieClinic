// Lógica pura de Mensajería (chat, mensajes internos y pantallas con falla). Pruebas: node --test src/lib/comunicacion
export const MAX_ADJUNTOS = 5
export const MAX_MB = 10
export const TIPOS_ARCHIVO = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
}
export const ACEPTA = Object.keys(TIPOS_ARCHIVO).join(',')
export const ESTADOS_FALLA = { abierta: { texto: 'Abierta', clase: 'r' }, en_revision: { texto: 'En revisión', clase: 'a' }, resuelta: { texto: 'Resuelta', clase: 'v' } }
export const PUESTOS = { administrador: 'Administración', podologo: 'Podólogos', operario: 'Operarios', encargado: 'Encargados de sucursal', supervisor: 'Supervisores', inventarista: 'Inventaristas' }

export const normalizar = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** Motivo por el que un archivo no se puede adjuntar, o null. Las imágenes se reducen antes de subir: no se limita su peso original. */
export function errorArchivo(f) {
  if (f.type?.startsWith('image/')) return null
  if (!TIPOS_ARCHIVO[f.type]) return `${f.name}: solo se admiten imágenes, PDF, Excel, Word y texto`
  if (f.size > MAX_MB * 1024 * 1024) return `${f.name}: pasa de ${MAX_MB} MB`
  return null
}

export const tamano = b => (!b ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`)

/** Mensajes del servidor (páginas anteriores + las más recientes) y los que siguen en camino, sin repetir. Manda la copia más reciente. */
export function mezclarMensajes(anteriores, recientes, enCamino = []) {
  const m = new Map()
  for (const x of anteriores) m.set(x.id, x)
  for (const x of recientes) m.set(x.id, x)
  const lista = [...m.values()].sort((a, b) => (a.en < b.en ? -1 : a.en > b.en ? 1 : a.id < b.id ? -1 : 1))
  return [...lista, ...enCamino.filter(x => !m.has(x.id))]
}

const dia = (v, zona) => new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v))
/** «Hoy», «Ayer» o la fecha, en la zona de la clínica. */
export function etiquetaDia(v, zona = 'America/Mexico_City', ahora = Date.now()) {
  const d = dia(v, zona)
  if (d === dia(ahora, zona)) return 'Hoy'
  if (d === dia(ahora - 864e5, zona)) return 'Ayer'
  return new Intl.DateTimeFormat('es-MX', { timeZone: zona, day: 'numeric', month: 'long', ...(d.slice(0, 4) === dia(ahora, zona).slice(0, 4) ? {} : { year: 'numeric' }) }).format(new Date(v))
}

/** Marca dónde va el separador de día y dónde se repite el autor (mensajes seguidos en menos de 5 minutos). */
export function conSeparadores(lista, zona, ahora) {
  return lista.map((m, i) => {
    const previo = lista[i - 1]
    const nuevoDia = !previo || dia(previo.en, zona) !== dia(m.en, zona)
    return { ...m, dia: nuevoDia ? etiquetaDia(m.en, zona, ahora) : null, seguido: !nuevoDia && previo.autor_id === m.autor_id && new Date(m.en) - new Date(previo.en) < 3e5 }
  })
}

/** Quiénes (además del autor) ya leyeron un mensaje. */
export const leidoPor = (mensaje, miembros) => miembros.filter(p => p.id !== mensaje.autor_id && new Date(p.leido_hasta) >= new Date(mensaje.en))

/** Parte el texto en trozos { t, url? } para mostrar enlaces sin usar HTML. */
export function partirEnlaces(texto) {
  const salida = []; let i = 0
  for (const m of String(texto ?? '').matchAll(/https?:\/\/[^\s<>"]+/g)) {
    const url = m[0].replace(/[.,;:!?)]+$/, '')
    if (m.index > i) salida.push({ t: texto.slice(i, m.index) })
    salida.push({ t: url, url }); i = m.index + url.length
  }
  if (i < String(texto ?? '').length) salida.push({ t: texto.slice(i) })
  return salida
}

/** Renglón de vista previa de la lista de conversaciones. */
export function vistaPrevia(ultimo, miId, tipo) {
  if (!ultimo) return 'Sin mensajes todavía'
  if (ultimo.eliminado) return 'Mensaje eliminado'
  const quien = ultimo.autor_id === miId ? 'Tú: ' : tipo === 'directo' ? '' : `${ultimo.autor}: `
  return quien + (ultimo.texto || (ultimo.adjuntos > 1 ? `${ultimo.adjuntos} archivos` : 'Archivo'))
}

/** Grupos a los que puede escribir cada rol (el servidor lo vuelve a validar). */
export function gruposDestino(rol, sedes) {
  const s = sedes.map(x => ({ id: `sede:${x.id}`, nombre: `Sucursal ${x.nombre}`, grupo: true }))
  if (rol === 'administrador') return [{ id: 'todos', nombre: 'Toda la clínica', grupo: true }, ...s, ...Object.entries(PUESTOS).map(([r, n]) => ({ id: `rol:${r}`, nombre: n, grupo: true }))]
  return rol === 'supervisor' || rol === 'encargado' ? s : []
}

/** Respuesta o reenvío a partir de un mensaje abierto. */
export function prepararRespuesta(m, modo, miId, fechaTexto) {
  const limpio = m.asunto.replace(/^((re|rv):\s*)+/i, '')
  if (modo === 'reenviar') {
    return { para: [], cc: [], asunto: `RV: ${limpio}`, cuerpo: `\n\n----- Mensaje de ${m.de}, ${fechaTexto} -----\n${m.cuerpo}`, respuestaA: null }
  }
  const activos = m.destinatarios.filter(d => d.activo !== false)
  const para = m.mio ? activos.filter(d => d.tipo === 'para').map(d => d.id) : [m.de_id]
  const cc = modo === 'todos' ? activos.map(d => d.id).filter(id => id !== miId && !para.includes(id)) : []
  return { para, cc, asunto: `Re: ${limpio}`, cuerpo: '', respuestaA: m.id }
}

/** Pantalla del menú que corresponde a una dirección: la opción más específica. */
export function pantallaDeRuta(ruta, opciones) {
  const p = String(ruta ?? '').replace(/\/$/, '') || '/'
  return opciones.filter(o => p === o.path || (o.path !== '/' && p.startsWith(`${o.path}/`))).sort((a, b) => b.path.length - a.path.length)[0] ?? null
}

/** Qué avisar al comparar dos lecturas de com_pendientes. La primera lectura nunca avisa. */
export function avisosNuevos(antes, ahora) {
  if (!antes || !ahora) return []
  const r = []
  for (const [k, n] of [['ultimo_chat', 'chat'], ['ultimo_mensaje', 'mensajes'], ['ultima_falla', 'fallas']]) {
    if (ahora[k] && ahora[k].id !== antes[k]?.id && ahora[n] > (antes[n] ?? 0)) r.push({ tipo: n, ...ahora[k] })
  }
  return r
}

export const mensajeError = e => { const m = e?.message || 'No se pudo completar. Intenta de nuevo.'; return /fetch|network/i.test(m) ? 'Sin conexión. Revisa tu internet e intenta de nuevo.' : m[0].toUpperCase() + m.slice(1) }
