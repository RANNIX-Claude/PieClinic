// Etiquetas de productos: qué código lleva cada etiqueta y en qué formato de papel se imprime. Sin dependencias del navegador (node --test).
// El código es el código de barras del fabricante si lo hay; si no, el SKU (ID interno), que Code 128 representa tal cual y que Caja, Conteo inicial
// y Consulta de producto reconocen igual que un código de barras (producto_por_codigo / inventario_red buscan por código, SKU y clave alterna).

export const ean13Valido = c => /^\d{13}$/.test(c) && ((10 - ([...c.slice(0, 12)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10) === Number(c[12])
export const ean8Valido = c => /^\d{8}$/.test(c) && ((10 - ([...c.slice(0, 7)].reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0) % 10)) % 10) === Number(c[7])

/** { valor, formato, origen } del código que se imprime. formato: EAN13 | EAN8 | CODE128. origen: 'codigo_barras' | 'sku' | null. */
export function codigoEtiqueta(p) {
  const cb = String(p?.codigo_barras ?? '').trim(), sku = String(p?.sku ?? '').trim()
  if (cb) return { valor: cb, formato: ean13Valido(cb) ? 'EAN13' : ean8Valido(cb) ? 'EAN8' : 'CODE128', origen: 'codigo_barras' }
  if (sku) return { valor: sku, formato: 'CODE128', origen: 'sku' }
  return { valor: '', formato: null, origen: null }
}

/** Lo que manda un lector o la cámara, sin espacios ni prefijos de control y en mayúsculas (los SKU son alfanuméricos). */
export const normalizarCodigo = t => String(t ?? '').replace(/[\s\u0000-\u001f]/g, '').toUpperCase()

/** ¿El código leído corresponde a este producto? Por código de barras, SKU o clave alterna (EAN-13 también si el lector omitió o agregó el 0 de UPC). */
export function productoCoincideCodigo(p, codigo) {
  const c = normalizarCodigo(codigo)
  if (!c) return false
  const sinCeros = s => s.replace(/^0+/, '')
  return [p?.codigo_barras, p?.sku, p?.clave_alterna].some(v => { const x = normalizarCodigo(v); return x && (x === c || (/^\d+$/.test(x) && /^\d+$/.test(c) && sinCeros(x) === sinCeros(c))) })
}

/** Segunda línea de la etiqueta: modelo · color · talla (lo que distingue a la variante). */
export const varianteTexto = p => [p?.modelo && `Mod. ${p.modelo}`, p?.color, p?.talla && `T. ${p.talla}`].filter(Boolean).join(' · ')

// Formatos de papel. Medidas en milímetros. `hoja` = varias etiquetas por hoja carta (Avery 5160 y equivalentes); `rollo` = una etiqueta por página (etiquetadora térmica).
export const FORMATOS = {
  carta30: { nombre: 'Hoja carta · 30 etiquetas (66.7 × 25.4 mm, tipo Avery 5160)', tipo: 'hoja', pagina: [215.9, 279.4], margen: [12.7, 4.8], etiqueta: [66.7, 25.4], columnas: 3, filas: 10, separacion: [3.2, 0] },
  carta65: { nombre: 'Hoja carta · 65 etiquetas chicas (38.1 × 21.2 mm)', tipo: 'hoja', pagina: [215.9, 279.4], margen: [10.7, 8.5], etiqueta: [38.1, 21.2], columnas: 5, filas: 13, separacion: [2.5, 0] },
  rollo50x25: { nombre: 'Etiquetadora térmica · 50 × 25 mm', tipo: 'rollo', pagina: [50, 25], margen: [0, 0], etiqueta: [50, 25], columnas: 1, filas: 1, separacion: [0, 0] },
  rollo40x30: { nombre: 'Etiquetadora térmica · 40 × 30 mm', tipo: 'rollo', pagina: [40, 30], margen: [0, 0], etiqueta: [40, 30], columnas: 1, filas: 1, separacion: [0, 0] },
}

/**
 * Lista de etiquetas a imprimir (una entrada por etiqueta física) a partir de la selección { id: cantidad }, en el orden del catálogo.
 * `saltar` deja huecos al inicio de la primera hoja (para aprovechar una hoja ya usada). Los productos sin código se omiten y se cuentan.
 */
export function armarEtiquetas(productos, seleccion, { saltar = 0 } = {}) {
  const out = Array.from({ length: Math.max(0, saltar | 0) }, () => null)
  let omitidos = 0
  for (const p of productos) {
    const n = Math.max(0, Math.floor(Number(seleccion?.[p.id] ?? 0)))
    if (!n) continue
    const c = codigoEtiqueta(p)
    if (!c.valor) { omitidos++; continue }
    for (let i = 0; i < n; i++) out.push({ producto: p, codigo: c })
  }
  return { etiquetas: out, omitidos }
}

/** Parte la lista en páginas según el formato. */
export function paginar(etiquetas, formato) {
  const f = FORMATOS[formato] ?? FORMATOS.carta30
  const porPagina = f.columnas * f.filas
  const paginas = []
  for (let i = 0; i < etiquetas.length; i += porPagina) paginas.push(etiquetas.slice(i, i + porPagina))
  return paginas
}
