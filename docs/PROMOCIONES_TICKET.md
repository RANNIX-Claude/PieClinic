# Promociones en el ticket, QR y página pública (migraciones 334, 335 y 341)

Idea tomada del módulo de promociones de IwolPark (campañas con vigencia, día, horario y cupo; se imprimen al pie y cuentan su impacto).

## Dónde se maneja
- **Sección PROMOCIONES del menú** (propia, entre ADMIN y UTILERÍAS; `/promociones`, por ahora solo Superadministrador, decisión del dueño 2026-12-23; `src/pages/comercial/Promociones.jsx`): lista para consultar (filtros Vigente / Programada / Agotada / Vencida / Apagada) y, al abrir una, todos sus parámetros: nombre, título, subtítulo, texto, código, **logotipo** de la marca, sucursal o todas, vigencia, días, horario, tope de impresiones y el interruptor **Habilitada**. Muestra una vista previa de cómo sale en el ticket.
- **Parámetros de los dueños › Ticket: QR y espacio de corte** (`TicketQrPromociones.jsx`): por sucursal, la URL a la que lleva el QR (admite `{folio}` y `{token}`), la leyenda y las líneas en blanco al final (0–30, 6 por omisión) para liberar el corte.

## Reglas
- **Habilitada** = `activa` y `imprimir_en_ticket` a la vez. Habilitada y vigente: sale impresa (hasta 2 por ticket, primero las de la sucursal, luego las de todas, las menos impresas antes) y aparece en la página pública.
- Se imprime solo si hoy cae en la vigencia, en un día y horario permitidos, y no se alcanzó el tope. Cada impresión llama a `registrar_impacto_promocion` (atómica; respeta el tope). Una **reimpresión** muestra la promoción pero no suma impacto.
- Si la consulta de promociones falla, el ticket sale igual (es publicidad, no operación crítica).
- El QR lleva a la URL de la sucursal; sin URL, al token de facturación (comportamiento anterior).
- Lógica pura y probada: `src/lib/comercial/promocionesTicket.js` (`node --test src/lib/comercial/promocionesTicket.test.mjs`).

## Página pública (destino sugerido del QR)
`/app/promociones/<clave-de-la-clínica>[?sede=<id>]` (`src/pages/portal/PortalPromociones.jsx`), sin sesión, solo RPC anónima `portal_promociones` (no expone cupos ni conteos). La clave es `organizaciones_portal.slug`. Ejemplo de URL para el QR: `https://pieclinic.netlify.app/app/promociones/<clave>`.

## Pendientes
- La clínica de desarrollo (`pieclinic`) aún no tiene portal activado (`organizaciones_portal` vacío): sin clave no hay URL pública.
- Probar el logotipo y el QR en la impresora térmica real.
