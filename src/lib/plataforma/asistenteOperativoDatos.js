// Asistente operativo — acceso a datos. Une el intérprete (asistenteOperativo.js / Claude) con la base:
//   interpretar(frase) → intención(es) · resolverProducto/Sucursal → ids (o lista para elegir) · previsualizar → «antes → después»
//   ejecutar → RPC asistente_* de la migración 440 (validan rol, sucursal y dejan bitácora) · consultar → respuesta con tabla.
// Todo se lee con la sesión del usuario: el RLS decide qué ve cada rol (costos solo dueños y supervisor).
import { supabase } from '../supabase'
import { leer, rpc, llamarFuncion } from '../api'
import { interpretarLocal, normalizar, describirPropuesta, formato, detectarSucursal, AYUDA, ACCIONES, CONSULTAS } from './asistenteOperativo'
import { ENTIDADES, entidadDe, normalizarValor, rolDe } from './superadminRegistros'

const { dinero, pzas } = formato
const errTxt = e => (typeof e === 'string' ? e : e?.message ?? 'Error desconocido').replace(/^.*?ERROR:\s*/, '')

// ───────────────────────────── catálogos de apoyo ─────────────────────────────
export async function cargarSedes() {
  const r = await leer('sedes', { sedeCol: false, columnas: 'id,nombre,clave,codigo_corto,responsable_id,activa', filtros: { activa: true }, orden: { columna: 'nombre' }, limite: 300 })
  return r.data
}

// ───────────────────────────── interpretación: Claude primero, reglas locales de respaldo ─────────────────────────────
/**
 * Devuelve { modo: 'ia'|'local', intentos: [{ intencion, params }], texto? }.
 * Con llave, Claude entiende frases libres y varias órdenes juntas; si no hay llave o falla, el intérprete local.
 */
export async function interpretar(frase, { sedes = [], historial = [] } = {}) {
  try {
    const r = await llamarFuncion('ia-operativo', { frase, sedes: sedes.map(s => s.nombre), historial: historial.slice(-8) })
    if (r.ok) {
      const j = await r.json()
      if (j.modo === 'activo') {
        const intentos = (j.llamadas ?? []).filter(l => ACCIONES.includes(l.intencion) || CONSULTAS.includes(l.intencion)).map(l => conSedeResuelta(l, sedes))
        return { modo: 'ia', intentos, texto: j.texto || null, modelo: j.modelo }
      }
    }
  } catch { /* sin función de servidor (desarrollo local) o sin red: intérprete local */ }
  const local = interpretarLocal(frase, sedes)
  return { modo: 'local', intentos: local.intencion === 'desconocida' ? [] : [local] }
}

/** La IA devuelve la sucursal por NOMBRE; aquí se convierte a id (exacta o por el detector local). */
function conSedeResuelta({ intencion, params = {} }, sedes) {
  const p = { ...params }
  // registros y usuarios: la IA manda valores «como los dijo la persona»; aquí quedan en la forma que espera la base
  if (p.entidad) p.entidad = entidadDe(p.entidad) ?? p.entidad
  if (intencion === 'editar_registro' && p.cambios) p.cambios = Object.fromEntries(Object.entries(p.cambios).map(([k, v]) => [k, normalizarValor(k, v)]))
  if (intencion === 'crear_registro' && p.valores) p.valores = Object.fromEntries(Object.entries(p.valores).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, normalizarValor(k, v)]))
  if (intencion === 'crear_usuario') { if (p.email) p.email = String(p.email).trim().toLowerCase(); if (p.rol) p.rol = rolDe(p.rol) ?? p.rol }
  if (intencion === 'cambiar_usuario' && p.cambios?.rol) p.cambios = { ...p.cambios, rol: rolDe(p.cambios.rol) ?? p.cambios.rol }
  if (p.sucursal && !p.sede_id) {
    const exacta = sedes.filter(s => normalizar(s.nombre) === normalizar(p.sucursal))
    const cand = exacta.length ? exacta : interpretarLocal(`en ${p.sucursal}`, sedes).sucursal?.sedes ?? []
    if (cand.length === 1) { p.sede_id = cand[0].id; p.sucursal = cand[0].nombre }
    else return { intencion, params: p, sucursal: { sedes: cand, texto: p.sucursal } }
  }
  return { intencion, params: p, sucursal: { sedes: p.sede_id ? sedes.filter(s => s.id === p.sede_id) : [], todas: !!p.todas } }
}

// ───────────────────────────── productos ─────────────────────────────
const COLS = 'id,sku,codigo_barras,clave_alterna,nombre,nombre_normalizado,marca,categoria,modelo,color,talla,presentacion,estado,precio_por_sede'
const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'y', 'en', 'a', 'al', 'un', 'una'])
const singular = w => (w.length > 4 && /es$/.test(w) && !/(ces|ses)$/.test(w) ? w.slice(0, -2) : w.length > 3 && /s$/.test(w) ? w.slice(0, -1) : w)

/** Busca por código (barras, SKU, clave alterna) o por palabras del nombre. Devuelve { producto } si es inequívoco, o { opciones }. */
export async function resolverProducto(texto) {
  const t = String(texto ?? '').trim()
  if (!t) return { opciones: [] }
  if (/^[A-Za-z0-9][A-Za-z0-9-]{1,}$/.test(t) && /\d/.test(t)) {
    const { data } = await supabase.from('productos').select(COLS).or(`codigo_barras.eq.${t},sku.ilike.${t},clave_alterna.eq.${t}`).limit(5)
    if (data?.length === 1) return { producto: data[0] }
    if (data?.length > 1) {   // el SKU o código de barras exacto gana a una clave alterna compartida (FA1 vs FA1-INF)
      const exactos = data.filter(p => (p.sku ?? '').toLowerCase() === t.toLowerCase() || p.codigo_barras === t)
      return exactos.length === 1 ? { producto: exactos[0] } : { opciones: data }
    }
  }
  const tokens = normalizar(t).replace(/[$%.,-]+/g, ' ').split(' ').filter(w => w && !VACIAS.has(w)).map(singular)
  if (!tokens.length) return { opciones: [] }
  let q = supabase.from('productos').select(COLS)
  for (const w of tokens) q = q.ilike('nombre_normalizado', `%${w}%`)
  let { data } = await q.limit(60)
  if (!data?.length && tokens.length > 1) {   // sin coincidencia con todas las palabras: con la más larga y se ordena por cuántas coinciden
    const larga = [...tokens].sort((a, b) => b.length - a.length)[0]
    data = (await supabase.from('productos').select(COLS).ilike('nombre_normalizado', `%${larga}%`).limit(60)).data ?? []
  }
  const objetivo = normalizar(t)
  const puntaje = p => {
    const nn = p.nombre_normalizado ?? normalizar(p.nombre)
    let s = tokens.filter(w => nn.includes(w)).length * 10
    if (nn === objetivo || nn === tokens.join(' ')) s += 100
    else if (nn.startsWith(tokens.join(' '))) s += 40
    s -= Math.min(20, Math.abs(nn.split(' ').length - tokens.length) * 3)
    if (p.estado === 'activo') s += 5
    if ((p.sku ?? '').toLowerCase() === t.toLowerCase()) s += 200
    return s
  }
  const orden = (data ?? []).map(p => ({ ...p, _s: puntaje(p) })).sort((a, b) => b._s - a._s)
  if (!orden.length) return { opciones: [] }
  if (orden.length === 1 || (orden[0]._s >= 100 && (orden[1]?._s ?? 0) < orden[0]._s)) return { producto: orden[0] }
  return { opciones: orden.slice(0, 12) }
}
export const etiquetaProducto = p => [p.nombre, [p.sku, p.talla && `talla ${p.talla}`, p.color, p.marca].filter(Boolean).join(' · ')].filter(Boolean).join(' — ')

const precioVigente = async (productoId, sedeId = null) => Number((await rpc('precio_vigente', { p_tipo: 'producto', p_item: productoId, p_sede: sedeId, p_fecha: null })).data ?? NaN)
async function filaInventario(productoId, sedeId) {
  const r = await leer('prp_inventario', { sedeCol: false, filtros: { producto_id: productoId, sede_id: sedeId }, limite: 1 })
  return r.data[0] ?? null
}

// ───────────────────────────── registros y usuarios (Superadministrador; migración 480 y función usuarios-admin) ─────────────────────────────
/** Busca un registro (cliente, proveedor, ticket) por palabras. Devuelve { registro } si es inequívoco o { opciones }. */
export async function resolverRegistro(entidad, texto) {
  const t = String(texto ?? '').trim()
  if (!t) return { opciones: [] }
  const r = await rpc('sa_registro_buscar', { p_entidad: entidad, p_texto: t, p_limite: 12 })
  if (r.error) throw new Error(errTxt(r.error))
  const filas = r.data ?? []
  if (filas.length === 1) return { registro: filas[0] }
  const exactos = filas.filter(f => normalizar(f.etiqueta).split(' · ')[0].replace(/\s*\(.*\)$/, '') === normalizar(t))   // nombre completo o folio exacto
  return exactos.length === 1 ? { registro: exactos[0] } : { opciones: filas }
}
export const etiquetaRegistro = r => r.etiqueta

/** Busca un usuario de la clínica por nombre o correo (con la sesión del Superadministrador). */
export async function resolverUsuario(texto) {
  const t = normalizar(texto)
  if (!t) return { opciones: [] }
  const { data, error } = await supabase.from('perfiles').select('id,nombre,apellidos,email,rol,activo,sedes,telefono').limit(500)
  if (error) throw new Error(errTxt(error))
  const completo = u => normalizar(`${u.nombre ?? ''} ${u.apellidos ?? ''} ${u.email ?? ''}`)
  const exacto = (data ?? []).filter(u => normalizar(u.email ?? '') === t || normalizar(`${u.nombre ?? ''} ${u.apellidos ?? ''}`) === t)
  if (exacto.length === 1) return { usuario: exacto[0] }
  const palabras = t.split(' ').filter(Boolean)
  const filas = (data ?? []).filter(u => palabras.every(w => completo(u).includes(w)))
  return filas.length === 1 ? { usuario: filas[0] } : { opciones: filas.slice(0, 12) }
}
export const etiquetaUsuario = u => `${[u.nombre, u.apellidos].filter(Boolean).join(' ')} — ${u.email ?? 'sin correo'} · ${u.rol}${u.activo === false ? ' · inactivo' : ''}`

/** Nombres de sucursal (de la IA o de la frase) → ids. Lanza si alguno no se reconoce. */
function sedesPorNombres(nombres, sedes) {
  const ids = []
  for (const n of nombres) {
    const c = detectarSucursal(` ${n} `, sedes).sedes
    if (c.length !== 1) throw new Error(`No ubiqué la sucursal «${n}»${c.length > 1 ? ' (coincide con varias)' : ''}.`)
    ids.push(c[0].id)
  }
  return [...new Set(ids)]
}
const textoSedes = (ids, sedes) => (ids?.length ? ids.map(i => sedes.find(s => s.id === i)?.nombre ?? '—').join(', ') : 'todas')

async function usuariosAdmin(cuerpo) {
  const r = await llamarFuncion('usuarios-admin', cuerpo)
  const t = await r.text()
  let j = null
  try { j = JSON.parse(t) } catch { /* no JSON */ }
  if (!r.ok || j?.error) throw new Error(j?.error || (r.status === 404 ? 'La función de servidor «usuarios-admin» no está disponible en este entorno.' : `Error ${r.status} de la función de usuarios.`))
  return j?.data ?? j
}
const claveNueva = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from(crypto.getRandomValues(new Uint32Array(12)), n => a[n % a.length]).join('') }

// ───────────────────────────── previsualización (antes → después) ─────────────────────────────
/** Lee lo actual y arma la tarjeta de confirmación. Lanza Error con texto claro si algo impide la operación. */
export async function previsualizar(intento, { producto, sede, registro, usuario, sedes = [] }) {
  const p = intento.params
  const ctx = { producto, sede, registro, usuario }
  switch (intento.intencion) {
    case 'cambiar_precio': {
      ctx.precioAntes = await precioVigente(producto.id, sede?.id ?? null)
      if (p.porcentaje != null) {
        if (!Number.isFinite(ctx.precioAntes)) throw new Error('Ese producto no tiene precio vigente; dime el precio nuevo en pesos.')
        ctx.precioNuevo = Math.round(ctx.precioAntes * (1 + p.porcentaje / 100) * 100) / 100
      } else ctx.precioNuevo = p.precio
      if (!(ctx.precioNuevo >= 0)) throw new Error('El precio debe ser cero o mayor.')
      if (!Number.isFinite(ctx.precioAntes)) ctx.precioAntes = null
      break
    }
    case 'fijar_existencia': case 'fijar_minmax': {
      const f = await filaInventario(producto.id, sede.id)
      ctx.existenciaAntes = Number(f?.existencia ?? 0); ctx.minimoAntes = f?.minimo ?? 0; ctx.maximoAntes = f?.maximo ?? null
      if (intento.intencion === 'fijar_existencia' && p.modo === 'restar' && ctx.existenciaAntes - p.cantidad < 0) ctx.aviso = 'La existencia quedaría negativa.'
      break
    }
    case 'alta_producto': {
      if (producto) { const f = await filaInventario(producto.id, sede.id); ctx.yaEnSucursal = !!f; ctx.existenciaAntes = Number(f?.existencia ?? 0) }
      else {
        if (!p.categoria) throw Object.assign(new Error('falta categoría'), { falta: 'categoria' })
        if (!(p.precio > 0)) throw Object.assign(new Error('falta precio'), { falta: 'precio' })
      }
      break
    }
    case 'editar_registro': {
      const campos = ENTIDADES[p.entidad]?.campos ?? {}
      if (p.campo_desconocido) throw new Error(`No puedo cambiar «${p.campo_desconocido}» de un ${ENTIDADES[p.entidad]?.etiqueta ?? 'registro'}. Puedo cambiar: ${Object.values(campos).map(c => c.etiqueta.toLowerCase()).join(', ')}.`)
      const malos = Object.keys(p.cambios ?? {}).filter(k => !campos[k])
      if (malos.length) throw new Error(`No puedo cambiar «${malos.join(', ')}» de un ${ENTIDADES[p.entidad]?.etiqueta ?? 'registro'}. Puedo cambiar: ${Object.values(campos).map(c => c.etiqueta.toLowerCase()).join(', ')}.`)
      break
    }
    case 'crear_registro': break
    case 'crear_usuario': {
      ctx.sedeIds = p.sede_ids ?? (p.sucursales?.length ? sedesPorNombres(p.sucursales, sedes) : [])
      if (p.rol === 'inventarista' && ctx.sedeIds.length !== 1) throw new Error('El inventarista necesita exactamente una sucursal.')
      ctx.sedesTexto = textoSedes(ctx.sedeIds, sedes)
      break
    }
    case 'cambiar_usuario': {
      const c = p.cambios ?? {}
      if (c.sucursales != null || c.todas) {
        ctx.sedeIds = c.todas || c.sucursales === 'todas' ? [] : sedesPorNombres([].concat(c.sucursales), sedes)
        ctx.sedesTexto = textoSedes(ctx.sedeIds, sedes); ctx.sedesAntes = textoSedes(usuario?.sedes, sedes)
      }
      if (usuario?.rol === 'administrador' && (c.rol && c.rol !== 'administrador' || c.activo === false)) ctx.aviso = 'Es administrador: la clínica debe conservar al menos uno activo.'
      break
    }
    default: break
  }
  return { ...describirPropuesta(intento, ctx), ctx }
}

// ───────────────────────────── ejecución (solo tras confirmar) ─────────────────────────────
export async function ejecutar(intento, { producto, sede, frase, ctx = {} }) {
  const p = intento.params
  let r
  switch (intento.intencion) {
    case 'editar_registro': {
      r = await rpc('sa_registro_editar', { p_entidad: p.entidad, p_id: ctx.registro.id, p_cambios: p.cambios, p_frase: frase })
      if (r.error) throw new Error(errTxt(r.error))
      const campos = ENTIDADES[p.entidad]?.campos ?? {}
      return `Listo: actualicé ${r.data.etiqueta} (${Object.keys(p.cambios).map(k => `${campos[k]?.etiqueta ?? k}: ${r.data.antes?.[k] ?? '—'} → ${r.data.despues?.[k] ?? '—'}`).join('; ')}).`
    }
    case 'crear_registro': {
      const valores = { ...p.valores, ...(p.entidad === 'paciente' && sede ? { sede_registro_id: sede.id } : {}) }
      r = await rpc('sa_registro_crear', { p_entidad: p.entidad, p_valores: valores, p_frase: frase })
      if (r.error) throw new Error(errTxt(r.error))
      return `Listo: creé ${ENTIDADES[p.entidad]?.etiqueta ?? 'el registro'} ${r.data.etiqueta}.`
    }
    case 'crear_usuario': {
      const d = await usuariosAdmin({ accion: 'crear', email: p.email, nombre: p.nombre, apellidos: p.apellidos ?? null, telefono: p.telefono ?? null, rol: p.rol, sedes: ctx.sedeIds ?? [], funciones: [], frase: 'Asistente: ' + String(frase ?? '').replace(/\S+@\S+/g, '(correo)').slice(0, 200) })
      return `Listo: creé al usuario ${d.nombre} (${d.email}, ${d.rol}).\nContraseña temporal: ${d.clave}\nPásasela por un medio seguro: no se vuelve a mostrar y debería cambiarla al entrar.`
    }
    case 'cambiar_usuario': {
      const c = p.cambios ?? {}; const u = ctx.usuario; const hechos = []; let clave = null
      const datos = Object.fromEntries(['nombre', 'apellidos', 'telefono', 'email'].filter(k => c[k] != null).map(k => [k, c[k]]))
      if (Object.keys(datos).length) { await usuariosAdmin({ accion: 'editar_datos', usuario_id: u.id, ...datos, frase }); hechos.push('datos personales') }
      if (c.rol) { await usuariosAdmin({ accion: 'cambiar_rol', usuario_id: u.id, rol: c.rol }); hechos.push(`rol → ${c.rol}`) }
      if (ctx.sedeIds) { await usuariosAdmin({ accion: 'cambiar_sedes', usuario_id: u.id, sedes: ctx.sedeIds }); hechos.push(`sucursales → ${ctx.sedesTexto}`) }
      if (c.activo != null) { await usuariosAdmin({ accion: c.activo ? 'activar' : 'desactivar', usuario_id: u.id }); hechos.push(c.activo ? 'activado' : 'desactivado') }
      if (c.restablecer_clave) { clave = claveNueva(); await usuariosAdmin({ accion: 'restablecer_clave', usuario_id: u.id, clave }); hechos.push('contraseña nueva') }
      return `Listo: ${u.nombre} — ${hechos.join(', ')}.${clave ? `\nContraseña nueva: ${clave}\nPásasela por un medio seguro: no se vuelve a mostrar.` : ''}`
    }
    case 'cambiar_precio':
      r = await rpc('asistente_precio', { p_producto: producto.id, p_precio: ctx.precioNuevo ?? p.precio, p_sede: sede?.id ?? null, p_desde: null, p_frase: frase })
      if (r.error) throw new Error(errTxt(r.error))
      return `Listo: ${r.data.producto} ahora cuesta ${dinero(r.data.despues)}${sede ? ` en ${sede.nombre}` : ' (precio de lista)'}${r.data.antes != null ? ` (antes ${dinero(r.data.antes)})` : ''}${r.data.correccion ? '. Corregí el cambio de hoy.' : '.'}`
    case 'fijar_existencia':
      r = await rpc('asistente_existencia', { p_producto: producto.id, p_sede: sede.id, p_cantidad: p.cantidad, p_modo: p.modo ?? 'fijar', p_frase: frase })
      if (r.error) throw new Error(errTxt(r.error))
      return Number(r.data.diferencia) === 0 ? `Sin cambio: ${r.data.producto} ya tenía ${pzas(r.data.antes)} en ${sede.nombre}.` : `Listo: ${r.data.producto} en ${sede.nombre} pasó de ${pzas(r.data.antes)} a ${pzas(r.data.despues)} (ajuste en el kardex).`
    case 'fijar_minmax':
      r = await rpc('asistente_minmax', { p_producto: producto.id, p_sede: sede.id, p_minimo: p.minimo ?? null, p_maximo: p.maximo ?? null, p_frase: frase })
      if (r.error) throw new Error(errTxt(r.error))
      return `Listo: ${r.data.producto} en ${sede.nombre} queda con mínimo ${r.data.minimo ?? 0} y máximo ${r.data.maximo ?? '—'}.`
    case 'alta_producto':
      r = await rpc('asistente_producto_alta', {
        p_sede: sede.id, p_producto: producto?.id ?? null, p_nombre: producto ? null : p.nombre, p_categoria: producto ? null : p.categoria, p_precio: producto ? null : p.precio,
        p_marca: p.marca ?? null, p_codigo: p.codigo ?? null, p_costo: p.costo ?? 0, p_existencia: p.existencia ?? 0, p_minimo: p.minimo ?? null, p_maximo: p.maximo ?? null,
        p_modelo: p.modelo ?? null, p_color: p.color ?? null, p_talla: p.talla ?? null, p_frase: frase,
      })
      if (r.error) throw new Error(errTxt(r.error))
      return r.data.nuevo
        ? `Listo: di de alta «${r.data.producto}» (SKU ${r.data.sku}, código ${r.data.codigo_barras}) en ${sede.nombre} con ${pzas(r.data.existencia)}.`
        : `Listo: «${r.data.producto}» ${r.data.ya_estaba ? 'ya estaba' : 'quedó dado de alta'} en ${sede.nombre}${Number(r.data.existencia) ? `; sumé ${pzas(r.data.existencia)}` : ''}.`
    case 'editar_producto':
      r = await rpc('asistente_producto_editar', { p_producto: producto.id, p_cambios: p.cambios, p_frase: frase })
      if (r.error) throw new Error(errTxt(r.error))
      return `Listo: actualicé la ficha de ${r.data.producto} (${Object.entries(r.data.despues).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v ?? '—'}`).join(', ')}).`
    default: throw new Error('Operación no reconocida')
  }
}

// ───────────────────────────── consultas ─────────────────────────────
const tabla = (columnas, filas) => ({ columnas, filas })

/** Responde una consulta. Devuelve { texto, tabla? }. `producto`/`sede` ya resueltos cuando aplica. */
export async function consultar(intento, { producto, sede, sedes = [], verCostos = false }) {
  const p = intento.params ?? {}
  switch (intento.intencion) {
    case 'ayuda': return { texto: AYUDA }
    case 'consultar_existencia': {
      const r = await leer('prp_inventario', { sedeCol: false, filtros: { producto_id: producto.id, ...(sede && { sede_id: sede.id }) }, orden: { columna: 'sede_nombre' }, limite: 300 })
      if (r.error) throw new Error(errTxt(r.error))
      const total = r.data.reduce((s, f) => s + Number(f.existencia), 0)
      if (sede) {
        const f = r.data[0]
        return { texto: f ? `${etiquetaProducto(producto)}: hay ${pzas(f.existencia)} en ${sede.nombre}${f.minimo ? ` (mínimo ${f.minimo})` : ''}.` : `${etiquetaProducto(producto)} no está dado de alta en ${sede.nombre} (0 piezas).` }
      }
      return { texto: r.data.length ? `${etiquetaProducto(producto)}: ${pzas(total)} en ${r.data.length} sucursal(es).` : `${etiquetaProducto(producto)} no tiene existencia registrada en ninguna sucursal.`,
        tabla: r.data.length ? tabla(['Sucursal', 'Existencia', 'Mínimo', 'Máximo', 'Estado'], r.data.map(f => [f.sede_nombre, Number(f.existencia), f.minimo ?? 0, f.maximo ?? '—', String(f.estado ?? '').replace(/_/g, ' ')])) : null }
    }
    case 'consultar_precio': {
      const lista = await precioVigente(producto.id, null)
      if (sede) { const ps = await precioVigente(producto.id, sede.id); return { texto: `${etiquetaProducto(producto)} cuesta ${dinero(Number.isFinite(ps) ? ps : null)} en ${sede.nombre}${Number.isFinite(lista) && ps !== lista ? ` (lista: ${dinero(lista)})` : ''}.` } }
      const r = await leer('precios', { sedeCol: false, columnas: 'sede_id,precio,vigente_desde,vigente_hasta', filtros: { producto_id: producto.id, vigente_hasta: { is: null } }, limite: 100 })
      const porSede = (r.data ?? []).filter(x => x.sede_id)
      return { texto: `${etiquetaProducto(producto)} cuesta ${dinero(Number.isFinite(lista) ? lista : null)} (precio de lista).${porSede.length ? ` Tiene precio distinto en ${porSede.length} sucursal(es).` : ''}`,
        tabla: porSede.length ? tabla(['Sucursal', 'Precio', 'Desde'], porSede.map(x => [sedes.find(s => s.id === x.sede_id)?.nombre ?? '—', dinero(x.precio), x.vigente_desde])) : null }
    }
    case 'ficha_producto': {
      const lista = await precioVigente(producto.id, null)
      const inv = await leer('prp_inventario', { sedeCol: false, filtros: { producto_id: producto.id }, limite: 300 })
      const total = (inv.data ?? []).reduce((s, f) => s + Number(f.existencia), 0)
      return { texto: `${producto.nombre}`, tabla: tabla(['Dato', 'Valor'], [['SKU', producto.sku], ['Código de barras', producto.codigo_barras ?? '—'], ['Línea', producto.categoria], ['Marca', producto.marca ?? '—'],
        ['Modelo · color · talla', [producto.modelo, producto.color, producto.talla].filter(Boolean).join(' · ') || '—'], ['Estado', producto.estado], ['Precio de lista', dinero(Number.isFinite(lista) ? lista : null)], ['Existencia total', `${pzas(total)} en ${(inv.data ?? []).length} sucursal(es)`]]) }
    }
    case 'contar': {
      const que = p.que ?? 'productos'
      if (que === 'sucursales') return { texto: `Hay ${sedes.length} sucursales activas.`, tabla: tabla(['Sucursal', 'Código'], sedes.map(s => [s.nombre, s.codigo_corto ?? '—'])) }
      if (p.todas && !sede && ['productos', 'sin_existencia', 'bajo_minimo'].includes(que)) {   // «en cada sucursal»: tabla por sucursal
        const { data, error } = await supabase.from('prp_inventario').select('sede_nombre,existencia,estado').limit(50000)
        if (error) throw new Error(errTxt(error))
        const m = new Map()
        for (const f of data ?? []) { const x = m.get(f.sede_nombre) ?? { r: 0, c: 0, s: 0, b: 0, pz: 0 }; x.r++; if (Number(f.existencia) > 0) { x.c++; x.pz += Number(f.existencia) } else x.s++; if (f.estado === 'bajo_minimo') x.b++; m.set(f.sede_nombre, x) }
        return { texto: `Productos dados de alta por sucursal (${m.size} sucursales con inventario):`, tabla: tabla(['Sucursal', 'Productos', 'Con piezas', 'Sin existencia', 'Bajo mínimo', 'Piezas'], [...m].sort((a, b) => b[1].r - a[1].r).map(([s, x]) => [s, x.r, x.c, x.s, x.b, x.pz])) }
      }
      if (que === 'productos' && !sede) {
        let q = supabase.from('productos').select('id', { count: 'exact', head: true }).neq('estado', 'pausado')
        if (p.texto) for (const w of normalizar(p.texto).split(' ').filter(w => w && !VACIAS.has(w)).map(singular)) q = q.ilike('nombre_normalizado', `%${w}%`)
        const { count, error } = await q
        if (error) throw new Error(errTxt(error))
        return { texto: `Hay ${Number(count ?? 0).toLocaleString('es-MX')} productos ${p.texto ? `que coinciden con «${p.texto}» ` : ''}en el catálogo (activos y sin existencia; no cuento los pausados).` }
      }
      if (que === 'movimientos') {
        const { count } = await supabase.from('prp_kardex').select('id', { count: 'exact', head: true }).match(sede ? { sede_id: sede.id } : {})
        return { texto: `Hay ${Number(count ?? 0).toLocaleString('es-MX')} movimientos de inventario${sede ? ` en ${sede.nombre}` : ''}.` }
      }
      if (que === 'categorias' || que === 'marcas') {
        const col = que === 'marcas' ? 'marca' : 'categoria'
        const { data } = await supabase.from('productos').select(col).neq('estado', 'pausado').limit(10000)
        const c = new Map(); for (const x of data ?? []) if (x[col]) c.set(x[col], (c.get(x[col]) ?? 0) + 1)
        return { texto: `Hay ${c.size} ${que === 'marcas' ? 'marcas' : 'líneas'} con productos.`, tabla: tabla([que === 'marcas' ? 'Marca' : 'Línea', 'Productos'], [...c].sort((a, b) => b[1] - a[1])) }
      }
      // productos en una sucursal / sin existencia / bajo mínimo
      const base = () => supabase.from('prp_inventario').select('id', { count: 'exact', head: true }).match(sede ? { sede_id: sede.id } : {})
      const [{ count: registros }, { count: conPiezas }, { count: sinEx }, { count: bajo }] = await Promise.all([base(), base().gt('existencia', 0), base().lte('existencia', 0), base().eq('estado', 'bajo_minimo')])
      const donde = sede ? `en ${sede.nombre}` : 'en todas las sucursales'
      if (que === 'sin_existencia') return { texto: `${sinEx ?? 0} productos sin existencia ${donde}.` }
      if (que === 'bajo_minimo') return { texto: `${bajo ?? 0} productos bajo el mínimo ${donde}.` }
      return { texto: `${donde[0].toUpperCase()}${donde.slice(1)} hay ${registros ?? 0} productos dados de alta (registros de inventario): ${conPiezas ?? 0} con piezas, ${sinEx ?? 0} sin existencia y ${bajo ?? 0} bajo el mínimo.` }
    }
    case 'listar_inventario': {
      const filtro = p.filtro ?? 'todos'
      let q = supabase.from('prp_inventario').select('sede_nombre,producto_id,existencia,minimo,maximo,estado,valor').match(sede ? { sede_id: sede.id } : {})
      if (filtro === 'sin_existencia') q = q.lte('existencia', 0)
      if (filtro === 'bajo_minimo') q = q.eq('estado', 'bajo_minimo')
      if (filtro === 'negativos') q = q.lt('existencia', 0)
      const { data, error } = await q.order('existencia', { ascending: filtro !== 'todos' }).limit(200)
      if (error) throw new Error(errTxt(error))
      const ids = [...new Set((data ?? []).map(f => f.producto_id))]
      const nombres = new Map()
      for (let i = 0; i < ids.length; i += 100) { const r = await supabase.from('productos').select('id,nombre,sku').in('id', ids.slice(i, i + 100)); for (const x of r.data ?? []) nombres.set(x.id, x) }
      const titulo = { todos: 'Inventario', sin_existencia: 'Productos sin existencia', bajo_minimo: 'Productos bajo el mínimo', negativos: 'Productos con existencia negativa' }[filtro]
      return { texto: `${titulo}${sede ? ` en ${sede.nombre}` : ''}: ${data.length}${data.length === 200 ? ' (muestro los primeros 200)' : ''}.`,
        tabla: data.length ? tabla(['Producto', 'SKU', ...(sede ? [] : ['Sucursal']), 'Existencia', 'Mínimo'], data.map(f => [nombres.get(f.producto_id)?.nombre ?? '—', nombres.get(f.producto_id)?.sku ?? '—', ...(sede ? [] : [f.sede_nombre]), Number(f.existencia), f.minimo ?? 0])) : null }
    }
    case 'ver_movimientos': {
      let q = supabase.from('prp_kardex').select('fecha,sede_nombre,producto_id,tipo,cantidad,referencia_tipo,referencia_folio,nota,usuario_id').order('fecha', { ascending: false }).limit(30)
      if (producto) q = q.eq('producto_id', producto.id)
      if (sede) q = q.eq('sede_id', sede.id)
      const { data, error } = await q
      if (error) throw new Error(errTxt(error))
      const personas = await nombresPersonas(data.map(m => m.usuario_id))
      return { texto: `Últimos ${data.length} movimientos${producto ? ` de ${producto.nombre}` : ''}${sede ? ` en ${sede.nombre}` : ''}.`,
        tabla: data.length ? tabla(['Fecha', 'Sucursal', 'Tipo', 'Cantidad', 'Quién', 'Nota'], data.map(m => [new Date(m.fecha).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }), m.sede_nombre, m.tipo.replace(/_/g, ' '), Number(m.cantidad), personas.get(m.usuario_id) ?? '—', m.nota ?? m.referencia_folio ?? ''])) : null }
    }
    case 'quien_modifico': {
      const [pr, mv, op] = await Promise.all([
        leer('precios', { sedeCol: false, columnas: 'precio,vigente_desde,sede_id,motivo,creado_por,created_at', filtros: { producto_id: producto.id }, orden: { columna: 'created_at', asc: false }, limite: 3 }),
        supabase.from('prp_kardex').select('fecha,sede_nombre,tipo,cantidad,usuario_id,nota').eq('producto_id', producto.id).order('fecha', { ascending: false }).limit(3),
        supabase.from('prp_asistente_operaciones').select('created_at,intencion,frase,usuario_nombre,sede_nombre').eq('producto_id', producto.id).order('created_at', { ascending: false }).limit(3),
      ])
      const personas = await nombresPersonas([...(pr.data ?? []).map(x => x.creado_por), ...(mv.data ?? []).map(x => x.usuario_id)])
      const filas = [
        ...(pr.data ?? []).map(x => [new Date(x.created_at), 'Precio', `${dinero(x.precio)} desde ${x.vigente_desde}${x.sede_id ? ` (${sedes.find(s => s.id === x.sede_id)?.nombre ?? 'sucursal'})` : ''} · ${x.motivo}`, personas.get(x.creado_por) ?? '—']),
        ...(mv.data ?? []).map(x => [new Date(x.fecha), 'Existencia', `${x.tipo.replace(/_/g, ' ')} ${Number(x.cantidad) > 0 ? '+' : ''}${Number(x.cantidad)} en ${x.sede_nombre}`, personas.get(x.usuario_id) ?? '—']),
        ...(op.data ?? []).map(x => [new Date(x.created_at), 'Asistente', `«${x.frase ?? x.intencion}»`, x.usuario_nombre || '—']),
      ].sort((a, b) => b[0] - a[0]).slice(0, 8)
      const ult = filas[0]
      return { texto: ult ? `El último cambio a ${producto.nombre} lo hizo ${ult[3]} (${ult[1].toLowerCase()}, ${ult[0].toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}).` : `No encuentro cambios registrados de ${producto.nombre}.`,
        tabla: filas.length ? tabla(['Cuándo', 'Qué', 'Detalle', 'Quién'], filas.map(f => [f[0].toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }), f[1], f[2], f[3]])) : null }
    }
    case 'responsable_sucursal': {
      const lista = sede ? [sede] : sedes
      const personas = await nombresPersonas(lista.map(s => s.responsable_id))
      if (sede) return { texto: sede.responsable_id ? `El responsable de ${sede.nombre} es ${personas.get(sede.responsable_id) ?? 'una persona sin nombre registrado'}.` : `${sede.nombre} no tiene responsable asignado.` }
      return { texto: 'Responsables por sucursal:', tabla: tabla(['Sucursal', 'Responsable'], lista.map(s => [s.nombre, s.responsable_id ? personas.get(s.responsable_id) ?? '—' : 'Sin asignar'])) }
    }
    case 'valor_inventario': {
      if (!verCostos) return { texto: 'El valor del inventario (a costo) solo lo ven los propietarios y la supervisión.' }
      const { data, error } = await supabase.from('prp_inventario').select('sede_nombre,valor,existencia').match(sede ? { sede_id: sede.id } : {}).limit(20000)
      if (error) throw new Error(errTxt(error))
      const porSede = new Map(); for (const f of data ?? []) { const x = porSede.get(f.sede_nombre) ?? { v: 0, p: 0 }; x.v += Number(f.valor ?? 0); x.p += Math.max(0, Number(f.existencia)); porSede.set(f.sede_nombre, x) }
      const total = [...porSede.values()].reduce((s, x) => s + x.v, 0)
      return { texto: `Valor del inventario a costo promedio${sede ? ` en ${sede.nombre}` : ''}: ${dinero(total)}.`, tabla: tabla(['Sucursal', 'Piezas', 'Valor'], [...porSede].sort((a, b) => b[1].v - a[1].v).map(([s, x]) => [s, x.p, dinero(x.v)])) }
    }
    case 'historial_asistente': {
      const [inv, sa] = await Promise.all([
        supabase.from('prp_asistente_operaciones').select('created_at,usuario_nombre,intencion,frase,producto_nombre,sede_nombre,antes,despues').order('created_at', { ascending: false }).limit(30),
        supabase.from('prp_sa_operaciones').select('created_at,usuario_nombre,entidad,accion,etiqueta,frase,antes,despues').order('created_at', { ascending: false }).limit(30),
      ])
      if (inv.error) throw new Error(errTxt(inv.error))
      const filas = [
        ...inv.data.map(o => ({ t: o.created_at, fila: [o.usuario_nombre || '—', o.frase ?? o.intencion, o.producto_nombre ?? '—', o.sede_nombre ?? 'Todas', `${resumenJson(o.antes)} → ${resumenJson(o.despues)}`] })),
        ...(sa.data ?? []).map(o => ({ t: o.created_at, fila: [o.usuario_nombre || '—', o.frase ?? `${o.accion.replace(/_/g, ' ')} ${o.entidad}`, o.etiqueta ?? '—', '—', `${resumenJson(o.antes)} → ${resumenJson(o.despues)}`] })),
      ].sort((a, b) => new Date(b.t) - new Date(a.t)).slice(0, 30)
      return { texto: filas.length ? `Últimas ${filas.length} operaciones hechas con el asistente:` : 'Todavía no hay operaciones hechas con el asistente.',
        tabla: filas.length ? tabla(['Cuándo', 'Quién', 'Qué', 'Registro', 'Sucursal', 'Antes → después'], filas.map(({ t, fila }) => [new Date(t).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }), ...fila])) : null }
    }
    case 'buscar_registro': {
      const r = await rpc('sa_registro_buscar', { p_entidad: p.entidad, p_texto: p.texto, p_limite: 25 })
      if (r.error) throw new Error(errTxt(r.error))
      const campos = ENTIDADES[p.entidad]?.campos ?? {}
      const filas = r.data ?? []
      return { texto: filas.length ? `Encontré ${filas.length}${filas.length === 25 ? ' o más' : ''} ${ENTIDADES[p.entidad]?.etiqueta ?? 'registro'}(s) con «${p.texto}»:` : `No encontré ${ENTIDADES[p.entidad]?.etiqueta ?? 'registros'} con «${p.texto}».`,
        tabla: filas.length ? tabla(['Registro', 'Datos'], filas.map(f => [f.etiqueta, Object.entries(f.datos ?? {}).filter(([k, v]) => v != null && v !== '' && k !== 'nombre' && !/^apellido/.test(k)).slice(0, 4).map(([k, v]) => `${campos[k]?.etiqueta ?? k}: ${v}`).join(' · ') || '—'])) : null }
    }
    default: return { texto: 'No sé responder esa consulta todavía.' }
  }
}

const resumenJson = j => (j ? Object.entries(j).map(([k, v]) => `${k.replace(/_/g, ' ')} ${typeof v === 'number' ? v.toLocaleString('es-MX') : v ?? '—'}`).join(', ') : '—')

async function nombresPersonas(ids) {
  const unicos = [...new Set(ids.filter(Boolean))]
  const m = new Map()
  if (!unicos.length) return m
  const { data } = await supabase.from('perfiles').select('id,nombre,apellidos').in('id', unicos)
  for (const x of data ?? []) m.set(x.id, `${x.nombre ?? ''} ${x.apellidos ?? ''}`.trim() || 'Sin nombre')
  return m
}
