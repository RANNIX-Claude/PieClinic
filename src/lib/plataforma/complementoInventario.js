// Reglas del «Complemento de inventario» del celular (migración 564). Sin red ni React: se prueban con node --test.
import { hojaExistente } from './inventarioMovil.js'
import { marcasRevision } from './capturaMovil.js'

const nuevaClave = () => globalThis.crypto.randomUUID()   // una por hoja: si se envía dos veces, el servidor la aplica una sola

/** Hoja de un producto que YA está en el catálogo (respuesta de inv_complemento_leer › invm_buscar). */
export function hojaComplemento(d, { codigo = null, ligar = null, previo = null, clave = nuevaClave() } = {}) {
  const hay = Number(d.existencia_sistema) || 0
  const h = hojaExistente(d, codigo, previo)
  return { ...h, directo: true, clave, estado: d.estado, lineaActual: d.categoria ?? '', categoria: '', ligar, existenciaSistema: hay,
    cantidad: previo ? h.cantidad : hay > 0 ? String(hay) : '1' }
}

/** Hoja de un producto que NO está en el catálogo. */
export const hojaNuevaComplemento = (codigo, nombre = '', clave = nuevaClave()) => ({ nuevo: true, directo: true, clave, codigo, nombre, talla: '', color: '', modelo: '', proveedor: '', fabricante: '', categoria: '', descripcion: '',
  cantidad: '1', precio: '', archivo: null, archivoAtras: null })

const t = v => String(v ?? '').trim() || null
const n = v => (Number(v) > 0 ? Number(v) : null)

/** Argumentos de inv_complemento_aplicar a partir de la hoja. */
export function argumentosAplicar(h, { sede, frente = null, atras = null, inc = [], confirmado = false }) {
  const obs = [...inc, ...(h.nuevo ? marcasRevision(h) : [])].filter((x, i, l) => l.findIndex(y => y.campo === x.campo && y.mensaje === x.mensaje) === i)
  return {
    p_clave: h.clave, p_sede: sede, p_producto: h.nuevo ? null : h.id, p_antes: h.nuevo ? 0 : Number(h.existenciaSistema) || 0,
    p_piezas: Number(h.cantidad), p_precio: Number(h.precio), p_foto_path: frente, p_foto_atras_path: atras,
    p_datos: h.nuevo
      ? { codigo: h.codigo, nombre: t(h.nombre), categoria: t(h.categoria), talla: t(h.talla), color: t(h.color), modelo: t(h.modelo), descripcion: t(h.descripcion), ancho: n(h.ancho), alto: n(h.alto),
          proveedor: t(h.proveedor), fabricante: t(h.fabricante), nombre_original: t(h.nombreOriginal) }
      : { ligar_codigo: t(h.ligar), categoria: t(h.categoria) },
    p_confirmo_nuevo: confirmado, p_observaciones: obs,
  }
}

/** Lo que se le dice a la persona cuando ya quedó aplicado. */
export function resumenAplicado(r, sucursal) {
  const piezas = `${r.piezas} ${r.piezas === 1 ? 'pieza' : 'piezas'}`
  const base = r.nuevo ? `«${r.nombre}» se agregó al catálogo${r.codigo ? ` (código ${r.codigo})` : ''} y quedó con ${piezas} en ${sucursal}.`
    : `«${r.nombre}» quedó con ${piezas} en ${sucursal}${r.antes ? ` (antes ${r.antes})` : ''}.`
  return `Aplicado. ${base}${r.nota ? ` ${r.nota}.` : ''}`
}
