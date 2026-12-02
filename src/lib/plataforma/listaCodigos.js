// Convierte la lista «CODIGOS DE BARRA 2026.xlsx» (hojas ORTOPEDIA, DEPORTIVA, LIFE, MEDIVARIC; una fila por modelo y talla) en variantes de producto:
//   { sku, modelo, color, talla, nombre, categoria, marca, codigo_barras, precio, hoja }  +  observaciones (lo que quedó sin código, sin precio o repetido).
// El SKU (ID interno) es modelo-talla; en MEDIVARIC es el «Modelo Tynor» completo (ya trae color y talla). El color se saca del código (MEDIVARIC) o de la descripción.
// Supuestos marcados para revisar: marca (Tynor por el prefijo 7502249; Medivaric por 7707670), el PRECIO se toma como precio de lista con IVA incluido.

const COL_CODIGO = { BEI: 'Beige', NEG: 'Negro', SAH: 'Sahara', BLA: 'Blanco', FUC: 'Fucsia', AZU: 'Azul', OLIVO: 'Olivo', VINO: 'Vino', ANCLA: 'Ancla', BARCO: 'Barco', CARRO: 'Carro' }
const COLORES = [['NARANJA NEON', 'Naranja neón'], ['VERDE NEON', 'Verde neón'], ['AMARILLO NEON', 'Amarillo neón'], ['ROSA NEON', 'Rosa neón'], ['AZUL NEON', 'Azul neón'],
  ['TRANSPARENTE', 'Transparente'], ['BEIGE', 'Beige'], ['NEGRO', 'Negro'], ['BLANCO', 'Blanco'], ['AZUL', 'Azul'], ['ROJO', 'Rojo'], ['VERDE', 'Verde'], ['GRIS', 'Gris'], ['PLATA', 'Plata'], ['ROSA', 'Rosa'], ['MORADO', 'Morado']]
const LINEAS_SUELTAS = { 'AUXILIARES DE BAÑO': 'Auxiliares de baño', OXIMETROS: 'Oxímetros' }
const quitarAcentos = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')

export function colorDeDescripcion(desc) {
  const d = quitarAcentos(desc).toUpperCase()
  for (const [k, v] of COLORES) if (new RegExp(`\\b${k}\\b`).test(d)) return v
  return null
}
const t = v => (v == null ? '' : String(v).trim())
const limpia = s => t(s).replace(/\s+/g, ' ')
const sinEspacios = s => t(s).replace(/\s+/g, '')

export function convertirListaCodigos(filas) {
  const variantes = [], obs = []
  const codigosVistos = new Map(), skusVistos = new Map()
  for (const f of filas) {
    const hoja = f._hoja
    const esMedi = hoja === 'MEDIVARIC'
    const codigo = t(f['código'] ?? f.codigo)
    const precio = Number(f.precio)
    const desc = limpia(f['descripción'] ?? f.descripcion)
    let modelo, color = null, talla = limpia(f.talla), sku, categoria, marca
    if (esMedi) {
      const mt = t(f['modelo tynor'])
      const m = mt.match(/^(.+?)-([A-Za-z]+)-([A-Za-z0-9]+)$/)
      modelo = m ? m[1] : mt; color = m ? (COL_CODIGO[m[2].toUpperCase()] ?? m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase()) : colorDeDescripcion(desc)
      sku = mt; categoria = 'Medias de compresión'; marca = 'Medivaric'
    } else {
      modelo = limpia(f.modelo); color = colorDeDescripcion(desc)
      sku = `${sinEspacios(modelo)}-${sinEspacios(talla)}`
      categoria = hoja === 'ORTOPEDIA' ? (LINEAS_SUELTAS[t(f.linea).toUpperCase()] ?? 'Ortopedia') : hoja === 'DEPORTIVA' ? 'Deportiva' : hoja === 'LIFE' ? 'Life' : limpia(hoja)
      marca = 'Tynor'
    }
    const nombre = (esMedi ? desc.replace(/^\S*\d\S*\s+/, '') : desc) || sku
    if (!modelo || !talla) { obs.push({ sku, motivo: 'sin modelo o talla', hoja }); continue }
    // SKU repetido: se numera
    const n = (skusVistos.get(sku) ?? 0) + 1; skusVistos.set(sku, n)
    if (n > 1) { obs.push({ sku, motivo: `SKU repetido en la lista (se guardó como ${sku}-${n})`, hoja }); sku = `${sku}-${n}` }
    let cb = codigo || null
    if (!cb) obs.push({ sku, motivo: 'sin código de barras', hoja })
    else if (codigosVistos.has(cb)) { obs.push({ sku, motivo: `código de barras ${cb} repetido (ya lo tiene ${codigosVistos.get(cb)}); se guardó sin código`, hoja }); cb = null }
    else codigosVistos.set(cb, sku)
    if (!(precio > 0)) obs.push({ sku, motivo: 'sin precio', hoja })
    variantes.push({ sku, modelo, color, talla, nombre, categoria, marca, codigo_barras: cb, precio: precio > 0 ? precio : null, hoja })
  }
  return { variantes, observaciones: obs }
}
