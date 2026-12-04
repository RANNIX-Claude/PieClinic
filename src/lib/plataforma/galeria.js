// Galería de imágenes del producto (tabla producto_imagenes, migración 340): una principal y adicionales en orden, como en una tienda en línea.
// Lógica pura (node --test): orden de presentación, mover una imagen, ruta del archivo y validación del archivo elegido.

export const MAX_IMAGENES = 12
export const MAX_MB = 8
export const LADO_LARGO = 1600

/** Principal primero y luego por orden y fecha. */
export const ordenarGaleria = imgs => [...(imgs ?? [])].sort((a, b) =>
  (b.principal === true) - (a.principal === true) || (a.orden ?? 0) - (b.orden ?? 0) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))

/**
 * Mueve una imagen una posición (dir -1 izquierda, +1 derecha) dentro de las ADICIONALES (la principal no se mueve; se cambia con «Hacer principal»).
 * Devuelve los cambios a guardar: [{ id, orden }] con el orden renumerado 1..n (la principal conserva 0). Sin cambios: [].
 */
export function moverImagen(imgs, id, dir) {
  const lista = ordenarGaleria(imgs)
  const adicionales = lista.filter(x => !x.principal)
  const i = adicionales.findIndex(x => x.id === id), j = i + dir
  if (i < 0 || j < 0 || j >= adicionales.length) return []
  ;[adicionales[i], adicionales[j]] = [adicionales[j], adicionales[i]]
  return adicionales.map((x, k) => ({ id: x.id, orden: k + 1 })).filter(c => (lista.find(x => x.id === c.id)?.orden ?? null) !== c.orden)
}

/** Siguiente orden para una imagen nueva. */
export const siguienteOrden = imgs => (imgs ?? []).reduce((m, x) => Math.max(m, Number(x.orden ?? 0)), 0) + 1

/** Ruta del archivo en el bucket del catálogo: <organizacion>/productos/<producto>/<marca de tiempo>-<n>.jpg */
export const rutaImagenProducto = (org, productoId, n = 0, ahora = Date.now()) => `${org}/productos/${productoId}/${ahora}-${n}.jpg`

/** Revisa los archivos elegidos: solo imágenes, tamaño máximo y cupo de la galería. Devuelve { aceptados, rechazos[] }. */
export function validarArchivos(archivos, yaHay = 0) {
  const aceptados = [], rechazos = []
  for (const f of [...(archivos ?? [])]) {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type ?? '') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name ?? '')) { rechazos.push(`${f.name}: no es una imagen`); continue }
    if ((f.size ?? 0) > MAX_MB * 1024 * 1024) { rechazos.push(`${f.name}: pesa más de ${MAX_MB} MB`); continue }
    if (yaHay + aceptados.length >= MAX_IMAGENES) { rechazos.push(`${f.name}: la galería admite hasta ${MAX_IMAGENES} imágenes`); continue }
    aceptados.push(f)
  }
  return { aceptados, rechazos }
}
