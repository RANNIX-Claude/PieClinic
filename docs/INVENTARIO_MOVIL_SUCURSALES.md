# Actualización de inventarios vía móvil, por sucursal

Diagrama: [`inventario_movil_diagrama.html`](inventario_movil_diagrama.html). Estado (2026-12-03): **construido y aplicado a QA** con las propuestas de este documento (migraciones 336–337, pantallas `src/pages/plataforma/inventario/{InventarioMovil,ReporteVentaMovil,InventarioMovilAdmin,RegistroInventario}.jsx`, función `netlify/functions/invm-registro.js`). Pruebas en verde: `scripts/test-invm-local.mjs` (comportamiento SQL) y `inventarioMovil.test.mjs`. **Pendiente:** cola sin señal para fotos, prueba con cámara y teléfonos reales, desplegar a desarrollo/Netlify, cruce del folio de la venta con `ventas`, y que la lectura de la nota (productos y cantidades) sea captura o sugerencia por OCR (hoy solo foto + totales).

## Idea en una línea
A las 7 sucursales se les manda una liga; cada empleado se registra, el administrador lo aprueba, y durante ~2 días todos capturan **en paralelo** existencia, precio y foto de cada producto desde el celular. Con eso se arranca un inventario real y una actualización masiva de precios. Después, cada venta se reporta con foto de la nota a mano más el ticket del sistema.

## Fases

| Fase | Quién | Qué pasa | Resultado |
|---|---|---|---|
| 0. Preparación | Administrador | Fija `sedes.codigo_corto` de las 7 sucursales, congela el catálogo (2,880 productos) y genera **una liga de invitación por sucursal** (token con vigencia, ligado a `sede_id`). | 7 ligas listas |
| 1. Alta | Empleado de sucursal | Abre la liga en su celular → nombre, teléfono, PIN → queda **pendiente**. El administrador lo aprueba (o el encargado de esa sucursal). Rol nuevo `inventarista`, restringido a su sede por RLS. | Usuarios dados de alta y limitados a su sucursal |
| 2. Fotos | Inventarista | Recorre anaqueles y toma foto por producto con la cámara (bucket privado, miniatura con `reducirImagen`). Offline: se encola y sube al volver la señal. | Evidencia visual por producto/sucursal |
| 3. Captura | Inventarista | Escanear / buscar → ve existencia y precio registrados → captura **existencia contada**, **precio que ve en anaquel** y foto → Guardar. Producto no existente → **«Producto nuevo»** (foto de caja, OCR, EAN interno) con marca `nuevo_pendiente`. | Conteo por sucursal, con foto, usuario y hora |
| 4. Revisión | Administrador | Tablero de avance por sucursal (% de productos contados), diferencias contra el sistema, precios propuestos, productos nuevos. Aprueba, rechaza o pide recontar. **Al aprobar** la existencia entra al inventario y el precio al catálogo. | Inventario real + precios actualizados |
| 5. Operación | Inventarista / recepción | Por cada venta: foto de la **nota a mano** + foto/captura del **ticket** del sistema (se mandan los dos). Se liga al folio y descuenta existencia. | Ventas y rotación reportadas a diario |

## Reglas propuestas (alineadas con el CLAUDE.md)
1. **Un solo inventario para el grupo**, pero cada conteo lleva `sede_id`, `usuario_id`, hora y foto (regla de la fábrica: todo movimiento guarda usuario y sucursal).
2. **El conteo no toca inventario hasta que se aprueba** (igual que `ConteoInicial`). Mismo principio para precios.
3. **Costos nunca visibles** al inventarista (`inventario.ver_costos` solo administrador y supervisor).
4. **Conteo a ciegas opcional**: no mostrar la existencia registrada, para que cuenten de verdad. Recomendado en segunda pasada.
5. **Producto nuevo** entra como borrador; el administrador lo fusiona con uno existente o lo da de alta (evita duplicados por mal nombre).
6. **Foto obligatoria** para cerrar un producto; sin foto queda «incompleto».
7. **Nota + ticket**: la foto de la nota es respaldo, el dato (productos, cantidades, importe) lo captura la persona o se sugiere por OCR en navegador (sin IA, como el conteo). Si no cuadra con el ticket, queda marcada para revisión.
8. **Ligas con vigencia y de un solo uso por persona**; el administrador puede revocarlas. Nadie entra sin aprobación.
9. Alertas por diferencia grande (existencia o precio fuera de umbral) se marcan, no se bloquean.

## Decisiones abiertas (necesito tu respuesta)
1. **Precios.** Hoy «solo administración fija precios». Aquí el empleado captura el precio que ve. Propuesta: lo captura como **precio observado**, y administración aprueba el cambio. ¿Así o quieres que su captura valga directo?
2. **Liga por sucursal o por persona.** Propuesta: una por sucursal + aprobación del usuario. Más práctico para mandarla por WhatsApp.
3. **¿Quién aprueba usuarios?** Administrador o el responsable de cada sucursal (`sedes.responsable_id`).
4. **Alcance de las fotos:** ¿una por producto, o también del anaquel completo?
5. **Ventas diarias:** ¿el ticket «duplicado» es una foto del ticket impreso, o ya se captura la venta en caja y la nota a mano es solo el respaldo?
6. **Ambiente:** se desarrolla en QA; para las 7 sucursales reales haría falta aplicarlo a desarrollo (`pieclinic`). El envío de ligas por WhatsApp sería simulado hasta tener llave.
7. **Cobertura sin señal:** hay cola offline en la demo, pero cámara y teléfonos reales no se han probado.

## Qué se reutiliza y qué es nuevo
- **Existe:** captura móvil con escaneo, OCR de caja, EAN interno, Code 128, aprobación de conteo, costos enmascarados, cola offline, PWA `/aud/` como modelo de puerta móvil.
- **Nuevo:** invitaciones y alta con aprobación, rol `inventarista`, foto por producto, precio observado y aprobación masiva, tablero de avance por sucursal, borrador de producto nuevo, captura de nota+ticket por venta.

## App instalable
El empleado usa la web app **Actualización de sucursales** en `/inv/` (misma base, entrada Vite propia `inventario-pwa/`): al abrirla en el celular ofrece «Instalar» (Android) o explica «Compartir → Agregar a pantalla de inicio» (iPhone) y queda un ícono en el escritorio del teléfono. Pestañas por usuario: **Contar** (escanear, piezas, precio visto, foto), **Venta** (nota + ticket) y, solo administrador/supervisor, **Avance**. Aprobar personas, precios y conteos sigue en el sistema de escritorio (`/app/inventario-movil/admin`).

## Sucursal asignada y levantamiento (migraciones 342–343)
- **Una cuenta por sucursal (7).** Administración asigna la sucursal al aprobar a la persona (o después, en la pestaña Personas); la cuenta cuenta solo ahí (`perfiles.inv_sede_id`). Sin sucursal asignada no puede contar.
- **Producto que no existe:** al leer un código desconocido la PWA pregunta «¿Deseas agregarlo como producto nuevo?». Si sí: foto, lectura de la foto en el navegador (nombre y precio sugeridos, sin IA), precio, piezas e importe (piezas × precio); se guarda con la hora.
- **Levantamiento (Administración/supervisión):** pestaña «Levantamiento» en `/app/inventario-movil/admin` (RPC `invm_levantamiento`): hora, sucursal, persona, producto (marca NUEVO), piezas, precio visto, importe, existencia del sistema y foto; filtro por sucursal, búsqueda y exportación a CSV.
