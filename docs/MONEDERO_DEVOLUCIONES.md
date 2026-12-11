# Devoluciones en ticket y monedero del cliente (migraciones 360–361)

## Reglas
- Se devuelve desde un ticket COBRADO (o por facturar; los facturados se corrigen con nota de crédito): líneas y piezas, motivo obligatorio; el producto puede reingresar al inventario de ESA sucursal (movimiento de kardex `devolucion_cliente`).
- Autoriza Administración; el supervisor hasta el tope `supervisor_devolucion_max`; los demás con clave de un autorizador (`ctl_verificar_clave`, como P-065).
- Destinos: **monedero** del cliente, **efectivo** (sale de caja como movimiento `devolucion`, requiere turno abierto) o **tarjeta** (queda «pendiente de reembolso» hasta que Administración lo marque).
- Un ticket pagado (en parte) con monedero que se devuelve regresa esa parte al monedero.
- Monedero: vale en todas las sucursales, no caduca, no se canjea por efectivo. Saldo solo por la función `piefirme_app.monedero_mover` (SECURITY DEFINER); libro `monedero_movimientos` inmutable.
- Pagar con monedero en Caja: forma de pago «Monedero», combinable, tope = saldo; en el corte va como forma aparte (no es efectivo) y fuera de «cobrado en dinero». Cancelar el ticket reversa el cargo. Sin conexión no se ofrece.
- **Folio de devolución** `DEV-{codigo_corto}-{NNNNNN}`, consecutivo por sucursal sin reinicio. Se ve en el ticket de origen (sección Devoluciones), en la pantalla de devolución y en el libro del monedero.
- Impresión 80 mm (`devolucionHtml` en `ticket.js`): ticket de devolución (con destino y, si aplica, bloque de monedero: abono, saldo anterior y nuevo) y comprobante del abono (`soloMonedero`).

## Piezas
Migraciones `360_monedero_cliente.sql`, `361_devolucion_en_ticket.sql`; RPC `devolver_ticket`, `devolucion_lineas`, `devolucion_marcar_reembolsada`, `monedero_saldo`; vistas `prp_devoluciones_ticket`, `prp_monedero_movimientos`, `prp_monedero_saldos`. Frontend: `CajaDevolucion.jsx`, `CajaTicketDetalle.jsx`, `CajaCobro.jsx`, `CajaCorte.jsx`, pestaña Monedero de `Clientes.jsx`, `src/lib/comercial/monedero*.js`.
Pruebas: `node scripts/test-monedero-local.mjs` y `node --test src/lib`.

## Limitaciones
- Con el control `cancelacion_con_bloqueo` activo se rechaza devolver con reingreso (se hace por Tickets del día).
- El botón Devolver reutiliza la capacidad `ventas.cancelar`.
