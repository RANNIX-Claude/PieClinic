// Ancho del papel de los tickets (por sucursal: sedes.ticket_ancho_mm, se elige en Parámetros → Ticket). 80 mm por omisión; 58 mm = térmica POS-58 (área de impresión de la POS-58 probada: ~48 mm desde el borde izquierdo, sin centrar).
// Parte del CSS de 80 mm y lo angosta; lo usan el ticket de Caja (y sus comprobantes) y el ticket de traspaso. Sin dependencias del navegador (node --test).
export const anchoDeSede = sede => (Number(sede?.ticket_ancho_mm) === 58 ? 58 : 80)

export function cssAncho(css80, ancho) {
  if (Number(ancho) !== 58) return css80
  return css80
    .replace('@page{size:80mm auto;margin:2mm}', '@page{size:58mm auto;margin:0}').replace('width:72mm;margin:0 auto', 'width:46mm;margin:0')
    .replace('font:11.5px/1.4', 'font:10px/1.35').replace('.nom{font-size:14px', '.nom{font-size:12px').replace('.sm{font-size:10.5px}', '.sm{font-size:9.5px}').replace('.det{font-size:10.5px', '.det{font-size:9.5px')
    .replace('.tot{font-size:16px', '.tot{font-size:14px').replace('.folio{text-align:center;font-size:15px', '.folio{text-align:center;font-size:13px').replace('width:30mm;height:30mm', 'width:28mm;height:28mm')
    .replace('.logo{display:block;margin:2px auto 4px;max-width:34mm', '.logo{display:block;margin:2px auto 4px;max-width:30mm') + '@media screen{body{margin:0 auto}}'
}

/** Nombre del producto para el papel: quita las notas «(Clave P/S 42241806)» / «(Clave SAT …)» que el catálogo trae en el nombre (son para facturar, no para el cliente). El catálogo no cambia. */
export const nombreParaTicket = txt => String(txt ?? '').replace(/\s*\((?:clave|Clave)[^)]*\)/gi, '').replace(/\s{2,}/g, ' ').trim()
