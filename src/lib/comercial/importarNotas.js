// Importación en paquete de FOTOS de notas de venta (VENTAS › Importar fotos de notas). Lógica pura, sin React ni red.
// Flujo: foto → lectura (IA con llave · datos de prueba incrustados en el PNG · o captura a mano) → nota propuesta → revisión de la persona
// → se guarda en el reporte de su sucursal y día (nv_nota_guardar) → «¿Es correcto?» por día → nv_aplicar. La IA propone, una persona confirma.

const n = v => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v))
const r2 = v => Math.round(n(v) * 100) / 100

// ───────────── PNG: bloques de texto (tEXt / iTXt sin comprimir) ─────────────
/** Lee los bloques de texto de un PNG. Devuelve { palabraClave: texto }. Si no es PNG devuelve {}. */
export function textosPng(buffer) {
  const b = new Uint8Array(buffer instanceof ArrayBuffer ? buffer : buffer.buffer ?? buffer)
  const firma = [137, 80, 78, 71, 13, 10, 26, 10]
  if (b.length < 8 || firma.some((v, i) => b[i] !== v)) return {}
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const latin = new TextDecoder('latin1'), utf8 = new TextDecoder('utf-8')
  const out = {}
  let p = 8
  while (p + 8 <= b.length) {
    const largo = dv.getUint32(p); const tipo = latin.decode(b.subarray(p + 4, p + 8)); const d = b.subarray(p + 8, p + 8 + largo)
    if (tipo === 'tEXt') {
      const z = d.indexOf(0)
      if (z > 0) out[latin.decode(d.subarray(0, z))] = latin.decode(d.subarray(z + 1))
    } else if (tipo === 'iTXt') {
      const z = d.indexOf(0)
      if (z > 0 && d[z + 1] === 0) {                 // sin comprimir
        let q = z + 3
        const zl = d.indexOf(0, q); q = zl + 1        // idioma
        const zt = d.indexOf(0, q); q = zt + 1        // palabra traducida
        if (zl >= 0 && zt >= 0) out[latin.decode(d.subarray(0, z))] = utf8.decode(d.subarray(q))
      }
    } else if (tipo === 'IEND') break
    p += 12 + largo
  }
  return out
}

/** Lectura de prueba incrustada por scripts/dibujar-notas-foto.py (bloque «pf-nota»). null si la imagen no la trae. */
export function lecturaIncrustada(buffer) {
  const t = textosPng(buffer)['pf-nota']
  if (!t) return null
  try { const j = JSON.parse(t); return j && Array.isArray(j.renglones) ? j : null } catch { return null }
}

// ───────────── textos y sucursales ─────────────
export const normalizar = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
const RUIDO_SEDE = new Set(['pie', 'clinic', 'sucursal', 'suc', 'clinica'])
const palabrasSede = t => normalizar(t).split(' ').filter(w => w && !RUIDO_SEDE.has(w))

/** Sucursal escrita en la nota → sede. Igual exacto primero; si no, la única sede que contiene todas las palabras. */
export function sedeDeTexto(texto, sedes = []) {
  const pal = palabrasSede(texto)
  if (!pal.length) return { sede_id: null, candidatas: [] }
  const literal = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
  const igual = sedes.filter(s => literal(s.nombre) === literal(texto))
  if (igual.length === 1) return { sede_id: igual[0].id, candidatas: igual }
  const completa = sedes.filter(s => normalizar(s.nombre) === normalizar(texto))
  if (completa.length === 1) return { sede_id: completa[0].id, candidatas: completa }
  const clave = pal.join(' ')
  const exacta = sedes.filter(s => palabrasSede(s.nombre).join(' ') === clave)
  if (exacta.length === 1) return { sede_id: exacta[0].id, candidatas: exacta }
  const contiene = sedes.filter(s => { const ps = palabrasSede(s.nombre); return pal.every(w => ps.includes(w)) })
  return contiene.length === 1 ? { sede_id: contiene[0].id, candidatas: contiene } : { sede_id: null, candidatas: contiene }
}

/** Igual que piefirme_app.invm_folio_norm: sin espacios ni signos, en mayúsculas. */
export const folioNorm = f => String(f ?? '').replace(/[^\p{L}\p{N}]+/gu, '').toUpperCase() || null

// ───────────── renglones: lo escrito → catálogo ─────────────
/**
 * Elige el producto o servicio para un renglón con los resultados de nv_buscar.
 * alta: una sola coincidencia completa (o una sola con el mismo precio) · baja: varias posibles (la persona elige) · ninguna.
 */
export function elegirCoincidencia(renglon, resultados = []) {
  const todo = resultados.filter(x => x.coincide_todo)
  if (!todo.length) return { item: null, confianza: 'ninguna', opciones: resultados.slice(0, 8) }
  if (todo.length === 1) return { item: todo[0], confianza: 'alta', opciones: todo }
  const desc = normalizar(renglon.descripcion ?? renglon.texto)
  const mismoNombre = todo.filter(x => normalizar(x.nombre) === desc)
  if (mismoNombre.length === 1) return { item: mismoNombre[0], confianza: 'alta', opciones: todo }
  const mismoPrecio = todo.filter(x => x.precio != null && Math.abs(n(x.precio) - n(renglon.precio)) < 0.005)
  if (mismoPrecio.length === 1) return { item: mismoPrecio[0], confianza: 'alta', opciones: todo }
  return { item: null, confianza: 'baja', opciones: todo.slice(0, 8) }
}

/** Lectura (IA, incrustada o vacía) → nota propuesta para revisar. */
export function notaDesdeLectura(lec, { sedes = [], sedePorOmision = null } = {}) {
  const l = lec ?? {}
  const s = sedeDeTexto(l.sucursal, sedes)
  const pagos = l.pagos ?? {}
  return {
    sucursal_texto: l.sucursal ?? '', sede_id: s.sede_id ?? sedePorOmision ?? null, sede_dudosa: !s.sede_id && s.candidatas.length > 1,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(l.fecha ?? '') ? l.fecha : '', folio: l.folio ?? '', cliente: l.cliente ?? '', vendedora: l.vendedora ?? '',
    total_escrito: l.total == null ? null : n(l.total),
    pago_efectivo: n(pagos.efectivo), pago_tarjeta: n(pagos.tarjeta), pago_transferencia: n(pagos.transferencia),
    renglones: (l.renglones ?? []).map(g => ({
      texto: g.descripcion ?? '', legible: g.legible !== false && !!String(g.descripcion ?? '').trim(),
      cantidad: n(g.cantidad) || 1, precio_unitario: n(g.precio), tipo: 'producto', producto_id: null, servicio_id: null, nombre: '',
      precio_lista: null, confianza: null, opciones: [],
    })),
  }
}

/** Aplica la coincidencia elegida a un renglón. */
export function ligarRenglon(g, { item, confianza, opciones }) {
  if (!item) return { ...g, producto_id: null, servicio_id: null, nombre: '', precio_lista: null, confianza, opciones }
  return { ...g, tipo: item.tipo, producto_id: item.tipo === 'producto' ? item.id : null, servicio_id: item.tipo === 'servicio' ? item.id : null,
    nombre: item.nombre, precio_lista: item.precio ?? null, confianza, opciones }
}
export const comoOtro = g => ({ ...g, tipo: 'otro', producto_id: null, servicio_id: null, nombre: '', precio_lista: null, confianza: 'manual' })

export const totalRenglones = nota => r2((nota.renglones ?? []).reduce((s, g) => s + n(g.cantidad) * n(g.precio_unitario), 0))
export const sumaPagosNota = nota => r2(n(nota.pago_efectivo) + n(nota.pago_tarjeta) + n(nota.pago_transferencia))

// ───────────── revisión ─────────────
/**
 * Problemas de una nota propuesta. nivel «bloquea» = no se guarda hasta corregir; «aviso» = se guarda, pero se ve.
 * ctx: { hoy, repetidaDe (folio de la otra foto del paquete), yaReportada (bool), sedeNombre }
 */
export function revisarNota(nota, ctx = {}) {
  const p = []
  const add = (nivel, texto) => p.push({ nivel, texto })
  if (ctx.repetidaDe) add('bloquea', `Foto repetida: la nota ${ctx.repetidaDe} ya viene en el paquete`)
  if (ctx.yaReportada) add('bloquea', `El folio ${nota.folio} ya está reportado en ${ctx.sedeNombre ?? 'esa sucursal'}`)
  if (!nota.sede_id) add('bloquea', nota.sede_dudosa ? `«${nota.sucursal_texto}» puede ser más de una sucursal: elígela` : 'Elige la sucursal de la nota')
  if (!nota.fecha) add('bloquea', 'Falta la fecha de la nota')
  else if (ctx.hoy && nota.fecha > ctx.hoy) add('bloquea', 'La fecha de la nota todavía no llega')
  if (!String(nota.folio ?? '').trim()) add('bloquea', 'Falta el folio de la nota')
  if (!(nota.renglones ?? []).length) add('bloquea', 'La nota no tiene renglones')
  ;(nota.renglones ?? []).forEach((g, i) => {
    if (!g.legible && g.tipo !== 'otro' && !g.producto_id && !g.servicio_id) add('bloquea', `Renglón ${i + 1}: no se alcanza a leer; escríbelo o elige el producto`)
    else if (g.tipo !== 'otro' && !g.producto_id && !g.servicio_id)
      add('bloquea', g.confianza === 'baja' ? `Renglón ${i + 1}: «${g.texto}» puede ser varios productos; elige uno` : `Renglón ${i + 1}: «${g.texto}» no está en el catálogo; elígelo o márcalo como otro concepto`)
    if (!(n(g.cantidad) > 0)) add('bloquea', `Renglón ${i + 1}: la cantidad debe ser mayor a cero`)
    if (g.precio_lista != null && Math.abs(n(g.precio_lista) - n(g.precio_unitario)) >= 0.005)
      add('aviso', `Renglón ${i + 1}: precio de nota ${r2(g.precio_unitario)} y de lista ${r2(g.precio_lista)}`)
    if (g.tipo === 'otro') add('aviso', `Renglón ${i + 1}: «${g.texto}» va como otro concepto (no mueve inventario)`)
  })
  const total = totalRenglones(nota)
  if (nota.total_escrito != null && Math.abs(n(nota.total_escrito) - total) >= 0.005)
    add('aviso', `El total escrito (${r2(nota.total_escrito)}) no cuadra con la suma de renglones (${total}); se toma la suma`)
  const pagos = sumaPagosNota(nota)
  if (pagos > 0 && Math.abs(pagos - total) >= 0.005) add('bloquea', `Las formas de pago suman ${pagos} y la nota es por ${total}`)
  return p
}

export const estadoRevision = problemas => problemas.some(x => x.nivel === 'bloquea')
  ? (problemas.some(x => /^Foto repetida/.test(x.texto)) ? 'repetida' : problemas.some(x => /ya está reportado/.test(x.texto)) ? 'ya_reportada' : 'revisar')
  : 'lista'
export const ESTADO_IMPORT = {
  leyendo: { label: 'Leyendo…', v: 'n' }, lista: { label: 'Lista', v: 'v' }, revisar: { label: 'Por revisar', v: 'a' },
  repetida: { label: 'Repetida', v: 'n' }, ya_reportada: { label: 'Ya reportada', v: 'n' }, guardada: { label: 'Guardada', v: 'b' }, error: { label: 'Error', v: 'r' },
}

/** Marca las fotos repetidas del paquete (misma sucursal y folio): la primera se queda, las demás se señalan. */
export function repetidas(items) {
  const visto = new Map(); const out = {}
  for (const it of items) {
    const k = it.nota?.sede_id && folioNorm(it.nota.folio) ? `${it.nota.sede_id}|${folioNorm(it.nota.folio)}` : null
    if (!k) continue
    if (visto.has(k)) out[it.id] = it.nota.folio; else visto.set(k, it.id)
  }
  return out
}

/** Nota revisada → argumento de nv_nota_guardar. Usa la suma de renglones; sin forma de pago la base toma todo en efectivo. */
export function notaParaNv(nota, fotoPath = null) {
  return {
    folio: String(nota.folio ?? '').trim(), cliente: nota.cliente || null, foto_path: fotoPath,
    pago_efectivo: n(nota.pago_efectivo), pago_tarjeta: n(nota.pago_tarjeta), pago_transferencia: n(nota.pago_transferencia),
    nota: ['Importada de foto', nota.vendedora ? `atendió ${nota.vendedora}` : null, nota.total_escrito != null && Math.abs(n(nota.total_escrito) - totalRenglones(nota)) >= 0.005 ? `total escrito ${r2(nota.total_escrito)}` : null].filter(Boolean).join(' · '),
    renglones: nota.renglones.map(g => ({ tipo: g.tipo, texto: g.texto || g.nombre || null, producto_id: g.tipo === 'producto' ? g.producto_id : null,
      servicio_id: g.tipo === 'servicio' ? g.servicio_id : null, cantidad: n(g.cantidad), precio_unitario: n(g.precio_unitario) })),
  }
}

/** Resumen del paquete: por sucursal y por sucursal + día (solo las notas que se van a guardar). */
export function resumenPaquete(items, sedes = []) {
  const nombre = id => sedes.find(s => s.id === id)?.nombre ?? '—'
  const porSede = new Map(), porDia = new Map()
  for (const it of items) {
    if (!it.nota?.sede_id) continue
    const t = totalRenglones(it.nota)
    const s = porSede.get(it.nota.sede_id) ?? { sede_id: it.nota.sede_id, sede: nombre(it.nota.sede_id), notas: 0, total: 0, efectivo: 0, tarjeta: 0, transferencia: 0, dias: new Set() }
    const pagos = sumaPagosNota(it.nota)
    s.notas++; s.total = r2(s.total + t); s.dias.add(it.nota.fecha)
    s.efectivo = r2(s.efectivo + (pagos ? n(it.nota.pago_efectivo) : t)); s.tarjeta = r2(s.tarjeta + n(it.nota.pago_tarjeta)); s.transferencia = r2(s.transferencia + n(it.nota.pago_transferencia))
    porSede.set(it.nota.sede_id, s)
    const k = `${it.nota.sede_id}|${it.nota.fecha}`
    const d = porDia.get(k) ?? { sede_id: it.nota.sede_id, sede: nombre(it.nota.sede_id), fecha: it.nota.fecha, notas: 0, total: 0 }
    d.notas++; d.total = r2(d.total + t); porDia.set(k, d)
  }
  const sedesR = [...porSede.values()].map(s => ({ ...s, dias: s.dias.size })).sort((a, b) => a.sede.localeCompare(b.sede))
  const dias = [...porDia.values()].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sede.localeCompare(b.sede))
  return { sedes: sedesR, dias, total: r2(sedesR.reduce((a, s) => a + s.total, 0)), notas: sedesR.reduce((a, s) => a + s.notas, 0) }
}
