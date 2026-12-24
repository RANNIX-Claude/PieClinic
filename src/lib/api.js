// Helpers de datos de Pie Firme. Convención: se LEE de vistas prp_* y se ESCRIBE en tablas base.
// Todos devuelven { data, error, count }; nunca lanzan por errores de red/BD (el módulo decide qué mostrar).
// Excepción: insertar/actualizar/borrar lanzan si la clínica está en solo lectura (defensa; el RLS también lo impide).
import { supabase } from './supabase'

// AppContext fija esto al cargar el perfil.
const ctx = { organizacionId: null, soloLectura: false, sedesUsuario: [] }
export const fijarContextoApi = c => Object.assign(ctx, c)
export const contextoApi = () => ({ ...ctx })

/** ¿El error significa que la vista o tabla aún no existe (migración sin aplicar)? */
export const esVistaInexistente = e =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || /could not find the table|does not exist/i.test(e.message || ''))

/**
 * Lee de una vista prp_* con filtro de sede, filtros simples, búsqueda, orden y paginación.
 * @param {string} vista  p. ej. 'prp_agenda'
 * @param {object} o
 *   sedeId   uuid de la sede activa (null = todas las sedes a las que el usuario tiene acceso)
 *   sedeCol  columna de sede (por defecto 'sede_id'); false = la vista no tiene sede
 *   filtros  { columna: valor | [valores] | {gte, lte, gt, lt, neq, ilike, ...} }
 *   buscar   { columnas: ['paciente_nombre'], texto }  (ilike con OR)
 *   orden    { columna, asc = true } | [{...}]
 *   pagina   0-based; tamano (por defecto 25); contar = true pide el total
 *   columnas 'col1,col2' (por defecto '*'); limite = N sin paginar
 */
// El servidor (PostgREST de Supabase) devuelve como máximo 1,000 filas por consulta, aunque se pida más. Un `limite` mayor se trae en tandas de 1,000
// (antes Caja pedía 5,000 productos y recibía solo los primeros 1,000 en orden alfabético: el resto no se podía escanear ni buscar).
export const MAX_FILAS_SERVIDOR = 1000
const TANDAS_JUNTAS = 3

/** Repite UNA vez la lectura que el servidor cortó por tiempo (57014) o no pudo atender (503). Solo para leer: nunca para guardar. */
export async function conReintento(pedir, espera = 400) {
  const r = await pedir()
  if (!r?.error || !(r.error.code === '57014' || r.status === 503)) return r
  await new Promise(ok => setTimeout(ok, espera))
  return pedir()
}

export async function leer(vista, o = {}) {
  const { sedeId, sedeCol = 'sede_id', filtros = {}, buscar, orden, pagina, tamano = 25, contar = false, columnas = '*', limite } = o
  const armar = (conteo) => {
    let q = supabase.from(vista).select(columnas, conteo ? { count: 'exact' } : undefined)
    if (sedeCol) {
      if (sedeId) q = q.eq(sedeCol, sedeId)
      else if (ctx.sedesUsuario?.length) q = q.in(sedeCol, ctx.sedesUsuario) // «todas» = todas las asignadas
    }
    for (const [col, v] of Object.entries(filtros)) {
      if (v === undefined || v === null || v === '') continue
      if (Array.isArray(v)) q = q.in(col, v)
      else if (typeof v === 'object') {
        for (const [op, val] of Object.entries(v)) q = q[op](col, val)
      } else q = q.eq(col, v)
    }
    if (buscar?.texto?.trim() && buscar.columnas?.length) {
      const t = buscar.texto.trim().replace(/[,()%]/g, ' ')
      q = q.or(buscar.columnas.map(c => `${c}.ilike.%${t}%`).join(','))
    }
    for (const ord of [].concat(orden ?? [])) q = q.order(ord.columna, { ascending: ord.asc !== false })
    return q
  }
  if (pagina == null && limite > MAX_FILAS_SERVIDOR) {
    // La primera tanda dice si hay más; las siguientes se piden de tres en tres (una tras otra, el catálogo completo tardaba más de 15 s).
    const filas = []; let total = null
    const tanda = desde => armar(contar && desde === 0).range(desde, Math.min(desde + MAX_FILAS_SERVIDOR, limite) - 1)
    for (let desde = 0, juntas = 1; desde < limite; desde += juntas * MAX_FILAS_SERVIDOR, juntas = TANDAS_JUNTAS) {
      const inicios = Array.from({ length: juntas }, (_, i) => desde + i * MAX_FILAS_SERVIDOR).filter(x => x < limite)
      const partes = await Promise.all(inicios.map(d => conReintento(() => tanda(d))))
      for (const [i, { data, error, count }] of partes.entries()) {
        if (error) return { data: [], error, count: null }   // nunca a medias: con parte de las filas la pantalla sumaba cifras incompletas
        if (inicios[i] === 0) total = count ?? null
        filas.push(...(data ?? []))
        if ((data ?? []).length < Math.min(MAX_FILAS_SERVIDOR, limite - inicios[i])) return { data: filas, error: null, count: total }
      }
    }
    return { data: filas, error: null, count: total }
  }
  const una = () => {
    const q = armar(contar)
    return pagina != null ? q.range(pagina * tamano, pagina * tamano + tamano - 1) : limite ? q.limit(limite) : q
  }
  const { data, error, count } = await conReintento(una)
  return { data: data ?? [], error: error ?? null, count: count ?? null }
}

/** Lee solo las filas con esos ids, en grupos simultáneos (una lista larga no cabe en la dirección de una consulta). */
export async function leerPorIds(vista, ids, o = {}, grupo = 120) {
  const partes = []
  for (let i = 0; i < ids.length; i += grupo) partes.push(ids.slice(i, i + grupo))
  const r = await Promise.all(partes.map(p => leer(vista, { ...o, sedeCol: false, filtros: { ...o.filtros, id: p }, limite: MAX_FILAS_SERVIDOR })))
  return { data: r.flatMap(x => x.data), error: r.find(x => x.error)?.error ?? null }
}

/** Una sola fila (por id u otro filtro). */
export async function leerUno(vista, filtros) {
  let q = supabase.from(vista).select('*')
  for (const [c, v] of Object.entries(filtros)) q = q.eq(c, v)
  const { data, error } = await q.limit(1).maybeSingle()
  return { data: data ?? null, error: error ?? null }
}

/** Solo cuenta filas. */
export async function contarFilas(vista, { sedeId, sedeCol = 'sede_id', filtros = {} } = {}) {
  const r = await leer(vista, { sedeId, sedeCol, filtros, contar: true, limite: 1, columnas: '*' })
  return { count: r.count, error: r.error }
}

/** Llama una RPC pública. Devuelve { data, error }. */
export async function rpc(nombre, args = {}) {
  const { data, error } = await supabase.rpc(nombre, args)
  return { data: data ?? null, error: error ?? null }
}

function exigirEscritura() {
  if (ctx.soloLectura) throw new Error('La clínica está en modo solo lectura (suspendida o dada de baja). No se puede guardar.')
}
/** Inserta en una tabla base; agrega organizacion_id automáticamente. */
export async function insertar(tabla, filas) {
  exigirEscritura()
  const lista = [].concat(filas).map(f => ({ organizacion_id: ctx.organizacionId, ...f }))
  const { data, error } = await supabase.from(tabla).insert(lista).select()
  return { data: data ?? null, error: error ?? null }
}
export async function actualizar(tabla, id, cambios) {
  exigirEscritura()
  const { data, error } = await supabase.from(tabla).update(cambios).eq('id', id).select().maybeSingle()
  return { data: data ?? null, error: error ?? null }
}
/** Mismo cambio a muchas filas (por id), en lotes de 200 para no exceder el largo de la URL. Devuelve { n, error }. */
export async function actualizarVarios(tabla, ids, cambios) {
  exigirEscritura()
  let n = 0
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from(tabla).update(cambios).in('id', ids.slice(i, i + 200))
    if (error) return { n, error }
    n += Math.min(200, ids.length - i)
  }
  return { n, error: null }
}
export async function borrar(tabla, id) {
  exigirEscritura()
  const { error } = await supabase.from(tabla).delete().eq('id', id)
  return { error: error ?? null }
}

/** Netlify Function con el token de la sesión (proxys de IA, Clip, timbrado, etc.). */
export async function llamarFuncion(nombre, body) {
  const { data: { session } } = await supabase.auth.getSession()
  return fetch(`/.netlify/functions/${nombre}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify(body),
  })
}
