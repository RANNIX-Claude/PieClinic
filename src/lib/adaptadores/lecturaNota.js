// Lectura de la FOTO de una nota de venta (importación en paquete). Nunca inventa: cada resultado dice de dónde salió.
//   activo   → la leyó la IA (función netlify/functions/ia-nota-venta.js, la llave solo vive en el servidor)
//   prueba   → sin llave, pero la imagen trae incrustado lo que dice (solo las notas generadas por scripts/dibujar-notas-foto.py)
//   manual   → sin llave y sin datos: la nota se captura a mano viendo la foto
import { llamarFuncion } from '../api'
import { lecturaIncrustada } from '../comercial/importarNotas'

export const MODO_LECTURA = {
  activo: 'Leída con IA',
  prueba: 'Lectura de prueba (datos incrustados en la imagen generada; sin llave de IA)',
  manual: 'Sin llave de IA: captura los datos viendo la foto',
}

let iaDisponible = null // null = no se ha preguntado · false = sin llave o sin servidor

async function aBase64(file, maxPx = 1600) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, maxPx / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85).split(',')[1]
}

/** @returns {Promise<{modo:'activo'|'prueba'|'manual', lectura:object|null, mensaje?:string}>} */
export async function leerNotaFoto(file) {
  if (iaDisponible !== false) {
    try {
      const r = await llamarFuncion('ia-nota-venta', { imagen: await aBase64(file), media_type: 'image/jpeg' })
      if (r.ok) {
        const j = await r.json()
        if (j.modo === 'activo' && j.lectura) { iaDisponible = true; return { modo: 'activo', lectura: j.lectura } }
        if (j.modo === 'no_configurado') iaDisponible = false
      } else if (r.status === 404 || r.status >= 500) iaDisponible = false
    } catch { iaDisponible = false }
  }
  const incrustada = file.type === 'image/png' || /\.png$/i.test(file.name) ? lecturaIncrustada(await file.arrayBuffer()) : null
  if (incrustada) return { modo: 'prueba', lectura: incrustada }
  return { modo: 'manual', lectura: null, mensaje: MODO_LECTURA.manual }
}
