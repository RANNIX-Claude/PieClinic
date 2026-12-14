// Convierte la lista «CODIGOS DE BARRA SC.xlsx» (sin encabezados: modelo, descripción, código de barras) en variantes de producto.
// El ID del producto ES el código de barras. Talla y color se leen de la descripción; el modelo es la columna A.
// «X», «XXX» o vacío = sin código: se le genera un código interno único (EAN-13 que empieza con 2). Un código repetido en la lista
// se queda con el primer renglón y los demás reciben código interno (quedan en observaciones para revisar).
import { digitoEan13, generarCodigoInterno as _gen } from '../ocrProducto.js'

const sinAcentos = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
const limpia = s => String(s ?? '').replace(/\s+/g, ' ').replace(/^[\s*]+/, '').trim()

const TALLAS = { UNITALLA: 'Única', UNITALL: 'Única', UNITAL: 'Única', MED: 'MD', GDE: 'GD' }
const TALLAS_OK = new Set(['XCH', 'CH', 'MD', 'GD', 'XG', 'XXG', 'CH/MD', 'GD/XG', 'MD/GD', 'XCH/CH'])
const COLORES = [['AZUL CLARO', 'Azul claro'], ['AZUL', 'Azul'], ['NEGRO', 'Negro'], ['NEGRA', 'Negro'], ['BLANCO', 'Blanco'], ['BLANCA', 'Blanco'], ['ROJO', 'Rojo'], ['ROJA', 'Rojo'],
  ['VERDE', 'Verde'], ['GRIS', 'Gris'], ['GIRS', 'Gris'], ['PLATA', 'Plata'], ['BRONZE', 'Bronce'], ['BRONCE', 'Bronce'], ['ROSA', 'Rosa'], ['MORADO', 'Morado'],
  ['AMARILLO', 'Amarillo'], ['VINO', 'Vino'], ['PIEL', 'Piel']]

/** Talla normalizada según el último renglón de la descripción; null si no trae. */
export function tallaDeDescripcion(desc) {
  const w = sinAcentos(limpia(desc)).toUpperCase().replace(/[^A-Z/0-9]+$/, '').split(' ').pop()
  if (TALLAS[w]) return TALLAS[w]
  return TALLAS_OK.has(w) ? w : null
}
/** Color: el primero que aparezca como palabra completa en la descripción (AZUL CLARO antes que AZUL). */
export function colorDeDescripcion(desc) {
  const d = ` ${sinAcentos(desc).toUpperCase().replace(/[^A-Z0-9/ ]+/g, ' ')} `
  for (const [k, v] of COLORES) if (d.includes(` ${k} `)) return v
  return null
}

const codigoValido = c => /^\d{8,14}$/.test(c)

/** filas: [{ modelo, desc, cb }] → { variantes: [{ id, codigo_barras, modelo, talla, color, nombre, generado, fila }], observaciones: [{ fila, modelo, motivo }] } */
export function convertirListaSuperConfort(filas, semilla = Date.now()) {
  const variantes = [], obs = [], codigos = new Map(), usados = new Set()
  let n = 0
  const nuevoCodigo = () => { let c; do { c = _gen(semilla + n++ * 7919) } while (usados.has(c)); return c }
  for (const f of filas) {
    const modelo = limpia(f.modelo), desc = limpia(f.desc), fila = f.n
    if (!modelo && !desc) continue
    if (!desc) { obs.push({ fila, modelo, motivo: 'sin descripción: no se importa' }); continue }
    let cb = String(f.cb ?? '').replace(/\s+/g, ''), generado = false
    if (!codigoValido(cb)) {
      obs.push({ fila, modelo, motivo: cb === '' || /^x+$/i.test(cb) ? 'sin código de barras: se generó un código interno' : `código «${cb}» no válido: se generó un código interno` })
      cb = ''
    } else if (codigos.has(cb)) {
      obs.push({ fila, modelo, motivo: `código ${cb} repetido (ya lo usa el renglón ${codigos.get(cb)}): se generó un código interno` }); cb = ''
    } else if (cb.length !== 13) obs.push({ fila, modelo, motivo: `el código ${cb} no tiene 13 dígitos: revisar que esté bien capturado` })
    if (!cb) { cb = nuevoCodigo(); generado = true } else codigos.set(cb, fila)
    usados.add(cb)
    variantes.push({ id: cb, codigo_barras: cb, modelo: modelo || null, talla: tallaDeDescripcion(desc), color: colorDeDescripcion(desc), nombre: desc, generado, fila })
  }
  distinguirRepetidas(variantes, obs)
  return { variantes, observaciones: obs }
}

const llave = v => [v.modelo, (v.color || '').toLowerCase(), (v.talla || '').toLowerCase()].join('|')
/** La base no admite dos productos con el mismo modelo + color + talla: los repetidos se distinguen con lo que los hace diferentes en la descripción. */
function distinguirRepetidas(variantes, obs) {
  const grupos = new Map()
  for (const v of variantes) if (v.modelo) grupos.set(llave(v), [...(grupos.get(llave(v)) ?? []), v])
  for (const g of grupos.values()) {
    if (g.length < 2) continue
    const pal = g.map(v => v.nombre.split(' '))
    const igual = (a, b) => a.toLowerCase() === b.toLowerCase()
    let ini = 0; while (pal.every(p => ini < p.length && igual(p[ini], pal[0][ini]))) ini++
    let fin = 0; while (pal.every(p => fin < p.length - ini && igual(p[p.length - 1 - fin], pal[0][pal[0].length - 1 - fin]))) fin++
    const usadas = new Set()
    g.forEach((v, i) => {
      let et = pal[i].slice(ini, pal[i].length - fin).join(' ').replace(/^[(\-,.\s]+|[)\-,.\s]+$/g, '').slice(0, 40)
      if (et.length > 14) et = pal[i].slice(-2).join(' ').replace(/^[(\-,.\s]+|[)\-,.\s]+$/g, '')   // etiqueta corta: las dos últimas palabras (p. ej. «STACK 5.5»)
      if (!et || usadas.has(et.toLowerCase())) et = `${et ? et + ' ' : ''}(${i + 1})`
      usadas.add(et.toLowerCase())
      v.talla = v.talla ? `${v.talla} · ${et}` : et
      obs.push({ fila: v.fila, modelo: v.modelo, motivo: `modelo, color y talla repetidos con otro renglón: se distingue como «${v.talla}»` })
    })
  }
}
