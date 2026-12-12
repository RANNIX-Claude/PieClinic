// Catálogo local de la app móvil de captura (/inv/): búsqueda por código SIN conexión y reglas de la cola de capturas pendientes.
// Funciones puras (se prueban con `node --test src/lib`). La búsqueda sigue la misma regla que invm_buscar en la base: código de barras, SKU o clave alterna;
// si no hay coincidencia exacta, el código de barras sin ceros a la izquierda.

const sinCeros = t => String(t ?? '').replace(/^0+/, '')

/** Índice para buscar rápido: Map de código/SKU/clave → producto. Gana el producto activo sobre el provisional. */
export function indexarCatalogo(productos) {
  const exacto = new Map(), sinCero = new Map(), largos = []
  const poner = (m, k, p) => { if (k && (!m.has(k) || (m.get(k).e && !p.e))) m.set(k, p) }
  for (const p of productos ?? []) {
    poner(exacto, p.c, p); poner(exacto, p.s, p); poner(exacto, p.a, p)
    if (p.c && sinCeros(p.c)) poner(sinCero, sinCeros(p.c), p)
    if (/^[0-9]{10,}$/.test(p.c ?? '')) largos.push(p)
  }
  return { exacto, sinCero, largos }
}

/** Producto del catálogo local para un código escaneado, o null. */
export function buscarEnCatalogo(indice, codigo) {
  const v = String(codigo ?? '').trim()
  if (!v || !indice) return null
  const directo = indice.exacto.get(v) ?? (sinCeros(v) ? indice.sinCero.get(sinCeros(v)) : null) ?? indice.exacto.get('PROV-' + v) ?? null
  if (directo || !/^[0-9]{10,}$/.test(v)) return directo
  // misma tolerancia que invm_buscar (368): un código contiene al otro con 10 dígitos o más (lectura parcial de la cámara)
  const cand = (indice.largos ?? []).filter(p => v.includes(p.c) || p.c.includes(v) || v.startsWith(p.c) || p.c.startsWith(v))
  return cand.find(p => !p.e) ?? cand[0] ?? null
}

/** Búsqueda por nombre en el catálogo local (3 letras o más, todas las palabras): máximo `limite` resultados. */
export function buscarPorNombreLocal(productos, texto, limite = 15) {
  const t = String(texto ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim()
  if (t.length < 3) return []
  const palabras = t.split(/\s+/).filter(Boolean)
  const salida = []
  for (const p of productos ?? []) {
    const h = `${p.n ?? ''} ${p.s ?? ''} ${p.c ?? ''}`.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    if (palabras.every(w => h.includes(w))) { salida.push(p); if (salida.length >= limite) break }
  }
  return salida
}

/** ¿El error es de conexión (se puede reintentar) o es una respuesta real del servidor (no se reintenta)? */
export const esErrorDeRed = m => /HTTP 5\d\d|Failed to fetch|NetworkError|Load failed|network|timeout|tiempo|fetch/i.test(String(m ?? ''))

/** Siguiente paso de sincronización de una captura en cola, según la respuesta del servidor. */
export function resultadoDeSincronizacion(item, error) {
  if (!error) return { quitar: true }
  const m = String(error.message ?? error)
  if (esErrorDeRed(m)) return { reintentar: true }
  // un producto nuevo que ya existe: si ya se había intentado enviar, el primer intento sí entró
  if (item.tipo === 'nuevo' && /ya existe/i.test(m)) return item.intentos > 0 ? { quitar: true } : { error: 'Ese código ya existe en el catálogo: búscalo por nombre para ligarlo.' }
  return { error: m }
}

/** Mezcla lo capturado sin enviar con lo que ya está en el servidor: lo pendiente va primero y sustituye al mismo producto. */
export function recientesConPendientes(servidor, pendientes) {
  const locales = (pendientes ?? []).map(q => ({ id: `local-${q.id}`, producto: q.nombre, cantidad: q.cantidad, precio_observado: q.precio ?? null, hora: q.creado, provisional: q.tipo === 'nuevo', pendiente: true, talla: q.params?.p_talla ?? null, color: q.params?.p_color ?? null, modelo: q.params?.p_modelo ?? null, descripcion: q.params?.p_descripcion ?? null, proveedor: q.params?.p_proveedor ?? null, fabricante: q.params?.p_fabricante ?? null, codigo: q.params?.p_codigo ?? null, medida_ancho: q.params?.p_ancho ?? null, medida_alto: q.params?.p_alto ?? null, _prod: q.tipo === 'guardar' ? q.producto : null }))
  const quitar = new Set(locales.map(l => l._prod).filter(Boolean))
  return [...locales.sort((a, b) => String(b.hora).localeCompare(String(a.hora))), ...(servidor ?? []).filter(s => !quitar.has(s.producto_id))]
}
