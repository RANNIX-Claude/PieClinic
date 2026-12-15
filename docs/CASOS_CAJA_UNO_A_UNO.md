# Casos de Caja, uno por uno (paralelo de diciembre)

Once notas en papel, cada una con UNA situación distinta, para que quien prueba las capture en Caja una por una y vea qué hace el sistema: cliente general o con nombre, uno o varios productos, pago en efectivo, con tarjeta o repartido, concepto abierto, devolución al monedero y uso del monedero.

- **Fotos:** `work/PieClinic/Pruebas/Casos_Caja_uno_a_uno/Caso_01_….png` a `Caso_08_….png` (fuera del repo). Se dibujan con `python scripts/dibujar-notas-foto.py <carpeta>`, copiando antes `scripts/casos-caja/notas.json` a esa carpeta.
- **Sucursal:** Pie Clinic Pabellón del Valle (QA). Fecha de las notas: 15-dic-2026. El talonario de prueba trae la casilla **Monedero**.
- **Recorrido automático (solo QA):** `node scripts/casos-caja-qa.mjs <carpeta_fotos> <carpeta_capturas> [--solo 1,2]`. Entra como m@g.com, abre turno si hace falta, cobra cada nota adjuntando su folio y su foto, hace las devoluciones y revisa en la base lo que quedó.

En cada nota de venta: **Caja › Cobro**, Paso 1 cliente → «Folio de la nota en papel» y «Foto de la nota» → Paso 2 productos (escanear o buscar) → Paso 3 cómo paga → **Cobrar**. En cada devolución: **Caja › Tickets del día › Devolver** en el ticket de la nota original.

| # | Nota | Situación | Qué se captura | Qué debe quedar |
|---|---|---|---|---|
| 1 | 012601 | Cliente general · un producto · efectivo | «Cliente general» · antifaz de gel $95 · Efectivo $95 | Ticket a «Mostrador», efectivo $95, la pieza sale del inventario |
| 2 | 012602 | Cliente general · varios productos y un servicio · tarjeta | Cabestrillo $125, **2** tobilleras en ocho $172, Quiropodia $400 · Tarjeta $869 (autorización y últimos 4) | Total $869, 4 renglones, 3 piezas fuera |
| 3 | 012603 | **Cliente nuevo** · pago **repartido** efectivo + tarjeta | «+ Nuevo cliente»: Laura Méndez Ruiz, 55 1234 5601 · faja inguinal $344 + rodillera $200 · Efectivo $300 + Tarjeta $244 | Laura queda registrada; ticket a su nombre; dos pagos |
| 4 | 012604 | Cliente general · **concepto abierto** · efectivo + transferencia | Soporte cervical $170 + «Concepto abierto»: Plantilla bordada a la medida $850 · Efectivo $520 + Transferencia $500 (clave de rastreo) | El concepto abierto no mueve inventario; total $1,020 |
| 5 | D-0001 | **Devolución al monedero** (cliente registrado) | Ticket de la 012603 › Devolver › faja inguinal, «regresa al inventario», destino **Monedero**, motivo | Laura tiene **$344** en su monedero; la faja vuelve al inventario |
| 6 | 012605 | **Usa su monedero** + efectivo | Laura (buscarla por su nombre completo) · asiento ortopédico $400 · **Monedero $344** + Efectivo $56 | Saldo de Laura en $0; el monedero no entra al efectivo del corte |
| 7 | D-0002 | Cliente general devuelve y **se registra** para su monedero | Ticket de la 012601 › Devolver › el destino Monedero está apagado («El ticket no tiene cliente») › **Registrar o buscar cliente** › alta de Jorge Ramírez Soto, 55 1234 5602 › Monedero | El ticket queda ligado a Jorge (con bitácora); Jorge tiene **$95** en su monedero |
| 8 | 012606 | Monedero + tarjeta | Jorge · cabestrillo $125 · **Monedero $95** + Tarjeta $30 | Saldo de Jorge en $0 |
| 9 | 012607 | Compra de $1,000 | Cliente nuevo Rosa Hernández Gil, 55 1234 5603 · **5** rodilleras elásticas $200 (al escanear 5 veces queda UN renglón de 5 piezas) · Tarjeta $1,000 | Ticket de $1,000 |
| 10 | D-0003 | **Devolución de $1,000: no se regresa el dinero, va al monedero** | Ticket de la 012607 › Devolver las 5 piezas › Monedero | Rosa tiene **$1,000** en su monedero con folio **MON-000003**, que sale en la pantalla y en el comprobante de abono |
| 11 | 012608 | Compra de $1,500 pagando con el **folio del monedero** | En el buscador de cliente se teclea **MON-000003** (o «mon 3») → aparece Rosa con su saldo · rodillera mecánica $1,100 + asiento $400 · **Monedero $1,000 + Efectivo $500** | Saldo de Rosa en $0 |

## Reglas que estos casos prueban
- **Folio del monedero** (migración **453**, decisión del dueño 2026-12-15): en una devolución no se regresa el dinero, se deposita en el monedero del cliente. Cada monedero tiene un folio propio (`MON-000001`, consecutivo por clínica) que nace con su primer abono y no cambia. Se imprime en el comprobante de abono, se ve en la ficha del cliente (pestaña Monedero) y en Caja se teclea en el buscador de cliente (`monedero_por_folio`) para cobrar con él: se toma lo que alcance del saldo y la diferencia se paga con otro método.
- **Sin cliente no hay monedero.** Un ticket de cliente general solo puede devolver en efectivo o tarjeta, salvo que primero se registre al cliente y se ligue al ticket (migración **452**, `venta_cliente_asignar`): solo si el ticket no tiene cliente, está cobrado y no cancelado; nunca se cambia un cliente por otro; queda en `ventas_cliente_ligas` y en bitácora.
- El monedero vale en todas las sucursales, no caduca, no se cambia por efectivo y se combina con otros métodos sin pasar del saldo. Si se cancela un ticket pagado con monedero, el saldo regresa (`reversa_pago`).
- Un cliente se busca por su **nombre completo**, en cualquier orden y sin importar mayúsculas (corregido el 2026-12-15: antes «Laura Méndez Ruiz» no encontraba a nadie, y la cajera daba de alta un duplicado que partía el monedero).

## Corrida del 2026-12-15 en QA
Los 8 casos pasaron. Tickets 23-261215-001 a -007 (el -005 se canceló: el recorrido automático invirtió los montos del monedero y el efectivo; la cancelación regresó los $56 al monedero y el caso se repitió en el -007). Movimientos del monedero: Laura abono 344 → cargo 344 (saldo 0); Jorge abono 95 → cargo 95 (saldo 0).

Fallas de la aplicación que encontraron estos casos, ya corregidas:
1. **Caja solo cargaba los primeros 1,000 productos** del catálogo: el servidor corta cada consulta en 1,000 filas aunque se pidan 5,000, así que todo lo posterior en orden alfabético (SOPORTE…, TOBILLERA…) no se podía escanear ni buscar. `leer()` (`src/lib/api.js`) ahora trae en tandas de 1,000 cualquier `limite` mayor; esto corrige también las otras pantallas que pedían más de 1,000 filas.
2. **El buscador de clientes no encontraba el nombre completo** (`src/lib/comercial/buscarCliente.js`, con pruebas).

## Corrida de los casos 9 a 11 (2026-12-15, QA)
Pasaron. La devolución de Rosa quedó en dos partes (DEV-23-000003 por $200 y DEV-23-000004 por $800): cuando se corrió, Caja abría un renglón por cada escaneo y el recorrido devolvió solo uno. Ya se corrigió: el mismo producto escaneado otra vez suma una pieza al renglón (si no tiene descuento ni promoción). Pago final: ticket 23-261215-009, monedero $1,000 + efectivo $500.

## Pendiente de decidir
- (Corregido el 2026-12-15) «Total gastado» de la ficha del cliente es neto: descuenta lo devuelto de sus tickets (Rosa: $2,500 cobrados menos $1,000 devueltos = $1,500; `lib/comercial/resumenCliente.js`).
