// Trabajo SIN CONEXIÓN de la app móvil de captura: catálogo guardado en el celular + cola de capturas por enviar (con sus fotos).
// Todo vive en IndexedDB de este navegador. Al volver la señal la cola se envía sola, en orden; una captura repetida no duplica nada
// (el conteo se reemplaza por producto y el producto nuevo se detecta por su código).
import { rpc } from '../../src/lib/api.js'
import { subirFotoMovil } from '../../src/lib/plataforma/fotoInventarioMovil.js'
import { indexarCatalogo, buscarEnCatalogo, buscarPorNombreLocal, resultadoDeSincronizacion } from '../../src/lib/plataforma/catalogoLocal.js'

const BD = 'pfi-inv-local', V = 1
const abrirBD = () => new Promise((ok, mal) => {
  const r = indexedDB.open(BD, V)
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); if (!d.objectStoreNames.contains('cola')) d.createObjectStore('cola', { keyPath: 'id' }) }
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error)
})
const tx = async (tabla, modo, fn) => { const d = await abrirBD(); return new Promise((ok, mal) => { const t = d.transaction(tabla, modo); const q = fn(t.objectStore(tabla)); t.oncomplete = () => ok(q?.result); t.onerror = () => mal(t.error); t.onabort = () => mal(t.error) }) }
export const guardarKV = (k, v) => tx('kv', 'readwrite', s => s.put(v, k)).catch(() => {})
export const leerKV = k => tx('kv', 'readonly', s => s.get(k)).catch(() => null)
export const borrarTodo = () => Promise.all([tx('kv', 'readwrite', s => s.clear()), tx('cola', 'readwrite', s => s.clear())]).catch(() => {})

let cache = null   // { generado, productos, indice }
async function cargarCache() {
  if (cache) return cache
  const c = await leerKV('catalogo')
  if (c?.productos) cache = { generado: c.generado, productos: c.productos, indice: indexarCatalogo(c.productos) }
  return cache
}
export const infoCatalogo = async () => { const c = await cargarCache(); return c ? { generado: c.generado, total: c.productos.length } : null }
export const buscarLocal = async codigo => { const c = await cargarCache(); return c ? buscarEnCatalogo(c.indice, codigo) : null }
export const nombreLocal = async texto => { const c = await cargarCache(); return c ? buscarPorNombreLocal(c.productos, texto) : [] }

/** Baja el catálogo (sin costos) y lo guarda en el celular. Devuelve { total } o { error }. */
export async function descargarCatalogo() {
  const r = await rpc('invm_catalogo')
  if (r.error || !r.data?.productos) return { error: r.error?.message ?? 'No se pudo bajar el catálogo.' }
  await guardarKV('catalogo', r.data)
  cache = { generado: r.data.generado, productos: r.data.productos, indice: indexarCatalogo(r.data.productos) }
  return { total: r.data.productos.length }
}

/** ¿Pasaron más de `horas` desde la última descarga (o nunca se bajó)? */
export const catalogoVencido = async (horas = 6) => { const i = await infoCatalogo(); return !i || (Date.now() - new Date(i.generado).getTime()) > horas * 3600e3 }

const uuid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)
/** Guarda una captura en el celular. item: { tipo:'guardar'|'nuevo', nombre, cantidad, precio, params, foto?:File, fotoAtras?:File, producto? } */
export async function encolar(item) {
  const q = { ...item, id: uuid(), creado: new Date().toISOString(), intentos: 0, error: null }
  await tx('cola', 'readwrite', s => s.put(q)); avisar(); return q
}
export const listaCola = () => tx('cola', 'readonly', s => s.getAll()).then(r => (r ?? []).sort((a, b) => a.creado.localeCompare(b.creado))).catch(() => [])
const quitar = id => tx('cola', 'readwrite', s => s.delete(id)).then(avisar)
const actualizar = q => tx('cola', 'readwrite', s => s.put(q)).then(avisar)
export const descartar = quitar

// avisos a la pantalla (cambió la cola)
const oyentes = new Set()
export const alCambiarCola = fn => { oyentes.add(fn); return () => oyentes.delete(fn) }
const avisar = () => oyentes.forEach(f => { try { f() } catch { /* nada */ } })

let enCurso = false
/** Envía la cola en orden. ctx = { org, sede } (para las fotos). Devuelve { enviadas, conError, quedan }. Se detiene si se pierde la señal. */
export async function sincronizar(ctx) {
  if (enCurso || !ctx) return { enviadas: 0, conError: 0, quedan: (await listaCola()).length, ocupado: true }
  enCurso = true
  let enviadas = 0
  try {
    for (const q of await listaCola()) {
      if (q.error) continue   // las rechazadas esperan a que alguien las revise
      let resp
      try {
        if (q.foto && !q.fotoPath) { q.fotoPath = await subirFotoMovil(q.foto, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' }); await actualizar(q) }
        if (q.fotoAtras && !q.fotoAtrasPath) { q.fotoAtrasPath = await subirFotoMovil(q.fotoAtras, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' }); await actualizar(q) }
        q.intentos = (q.intentos ?? 0) + 1; await actualizar(q)
        const p = { ...q.params, p_foto_path: q.fotoPath ?? q.params.p_foto_path ?? null }
        p.p_foto_atras_path = q.fotoAtrasPath ?? q.params.p_foto_atras_path ?? null   // nuevo y existente llevan foto de atrás
        resp = await rpc(q.tipo === 'nuevo' ? 'invm_producto_nuevo' : 'invm_guardar', p)
      } catch (e) { resp = { error: { message: e.message || String(e) } } }
      const paso = resultadoDeSincronizacion(q, resp.error)
      if (paso.quitar) { await quitar(q.id); enviadas++ }
      else if (paso.reintentar) break   // sin señal: se intenta de nuevo luego, en el mismo orden
      else { q.error = paso.error; await actualizar(q) }
    }
  } finally { enCurso = false }
  const resto = await listaCola()
  return { enviadas, conError: resto.filter(x => x.error).length, quedan: resto.length }
}
