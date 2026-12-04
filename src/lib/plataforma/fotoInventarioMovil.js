// Foto del inventario móvil: reduce en el navegador (lado largo 1600 px, JPEG) y sube al bucket privado <org>/<sede>/<carpeta>/<archivo>.jpg.
// Devuelve la ruta que se guarda con la captura; la URL firmada se pide al mostrarla. Sin red lanza el error (la pantalla avisa y no pierde lo escrito).
import { supabase } from '../supabase'
import { BUCKETS } from '../urlFirmada'
import { comprimirADispositivo } from '../auditoria/foto'

export async function subirFotoMovil(archivo, { org, sede, carpeta }) {
  const bmp = await createImageBitmap(archivo)
  const { blob } = await comprimirADispositivo(bmp, bmp.width, bmp.height)
  if (!blob) throw new Error('No se pudo preparar la foto.')
  const id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const ruta = `${org}/${sede}/${carpeta}/${id}.jpg`
  const { error } = await supabase.storage.from(BUCKETS.invMovil).upload(ruta, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw new Error(error.message || 'No se pudo subir la foto.')
  return ruta
}
