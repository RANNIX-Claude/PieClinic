// Borra las líneas de rejilla (bordes de tabla) de una imagen antes del OCR: tesseract confunde las tablas con dibujo y no lee los renglones.
// Trabaja sobre ImageData (RGBA): una fila con más de `umbralFila` de píxeles oscuros, o una columna con más de `umbralCol`, se pinta de blanco.
// También escala a ≥ 2000 px de ancho en la pantalla (lo hace quien llama). Sin dependencias: se prueba con node --test.
export function limpiarRejilla(img, { umbralFila = 0.45, umbralCol = 0.25, oscuro = 140 } = {}) {
  const { width: w, height: h, data: d } = img
  const osc = (x, y) => { const i = (y * w + x) * 4; return (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) < oscuro }
  const blanco = (x, y) => { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255 }
  let filas = 0, cols = 0
  for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x++) if (osc(x, y)) n++; if (n > w * umbralFila) { for (let x = 0; x < w; x++) blanco(x, y); filas++ } }
  for (let x = 0; x < w; x++) {
    // columna: la racha vertical más larga de píxeles oscuros (las letras son cortas; los bordes, largos)
    let mejor = 0, racha = 0
    for (let y = 0; y < h; y++) { if (osc(x, y)) { racha++; if (racha > mejor) mejor = racha } else racha = 0 }
    if (mejor > h * umbralCol || mejor > 120) { for (let y = 0; y < h; y++) blanco(x, y); cols++ }
  }
  return { filas, cols }
}
