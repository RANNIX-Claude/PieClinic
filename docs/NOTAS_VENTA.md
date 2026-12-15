# Notas de venta del día (migración 450)

Cada sucursal reporta todos los días sus ventas en **notas de papel** y, en su caso, **notas de cargo** (lo que pagó con el efectivo de la caja: un abono a un proveedor o un gasto). El sistema:

1. captura cada nota (folio, cliente, quién vendió, renglones, forma de pago y **foto de la nota**);
2. **busca en el catálogo** lo que dice cada renglón («funda gel talón» → producto o servicio, con precio de lista y existencia);
3. al pulsar **«Revisar y aplicar»** muestra **lo que se va a mover** (salidas de inventario con existencia antes → después, ingresos por forma de pago con IVA, abonos a cuentas por pagar y gastos) y las alertas, y pregunta **«¿Es correcto?»**;
4. al confirmar lo aplica **una sola vez**; el reporte queda con sus fotos, imprimible, y entra al **reporte de ventas por día**.

## Pantallas (VENTAS)
| Ruta | Qué es |
|---|---|
| `/notas-venta?mes=AAAA-MM` | Calendario del mes: una fila por sucursal, una columna por día, color por estado (sin reporte, vacío, por aplicar, aplicado, revisado) y cifras del mes. Clic en un día abre (o crea) el reporte. |
| `/notas-venta/:id` | Reporte de una sucursal y una fecha: notas, notas de cargo, efectivo entregado, «Revisar y aplicar», imprimir, marcar revisado, anular. |
| `/notas-venta/mes?mes=&sede=` | Reporte del mes por sucursal y día, productos más vendidos; exporta a Excel, CSV y PDF. |

## Regla contra el doble descuento (decisión del dueño, 2026-12-14)
- Si el **folio ya está cobrado en Caja** (`invm_cruce_folio` = encontrado / monto distinto), la nota **solo se concilia**: no vuelve a mover inventario ni ingresos.
- Si el folio **no está en Caja**, la nota **aplica**: kardex `venta` (fecha del reporte a las 20:00, `referencia_tipo = 'nota_venta'`), un ingreso por forma de pago (automático, IVA prorrateado de lo que lleva IVA 16 %).
- Productos por encargo (`tipo <> 'venta'`) y notas anteriores a la fecha de arranque de la sucursal no mueven inventario. La existencia puede quedar negativa (P-085): se avisa, no se bloquea.

## Qué bloquea y qué avisa
Bloquea (no se aplica nada hasta corregir): nota sin renglones, pagos que no cuadran con el total, renglón sin ligar al catálogo, sucursal en corte de conteo, abono mayor al saldo de la cuenta o cuenta cancelada.
Avisa: sin foto, precio distinto al de lista, existencia negativa, folio en Caja con otro total / sin cobrar / cancelado / de otra sucursal, concepto libre, antes del arranque, producto por encargo.

## Notas de cargo
- **Pago a proveedor** ligado a una cuenta por pagar → `pagos_proveedor` con forma `efectivo_caja` (abona la cuenta y genera su gasto base caja, 046).
- **Gasto** (o pago a proveedor sin cuenta) → `gastos` con método `efectivo_caja` en el rubro elegido.
- Efectivo a entregar = efectivo de las notas − notas de cargo. La sucursal captura lo que entregó; se ve la diferencia.

## Permisos
| Acción | Quién |
|---|---|
| Capturar, editar, borrar (antes de aplicar) | administrador, encargado y operario de la sucursal |
| Aplicar | administrador, supervisor, encargado de la sucursal |
| Anular (devuelve inventario y registra el reembolso; con motivo) | solo administrador |
| Marcar revisado | administrador, supervisor |
| Ver | administrador y supervisor todo; encargado y operario su sucursal; el podólogo no entra |

Las tablas `nv_*` solo se leen por RLS; todo se escribe con RPC `nv_*` (security definer).

## Pruebas y simulación (QA)
- `node scripts/test-notas-venta-qa.mjs` — 10 pruebas en una transacción que se deshace (búsqueda, bloqueos, vista previa, aplicar, conciliar sin doble descuento, anular, arranque, revisar, resumen).
- `node --test src/lib/comercial/notasVenta.test.mjs` — lógica de captura, estados y calendario.
- `node scripts/simular-notas-venta-qa.mjs [--desde 2026-11-15] [--hasta 2026-12-14]` — un mes de notas en las 5 sucursales «Pie Clinic …» de la organización sintética (idempotente por día): existencia inicial, 4 a 12 notas por día, cargos, abonos a proveedor, folios ya cobrados en Caja (Centenario 25-nov), notas anuladas y recapturadas, faltantes de efectivo; revisa la supervisora; los dos últimos días quedan **por aplicar** (uno con un renglón sin ligar que bloquea) para probar en pantalla.
- `node scripts/test-traspasos-ciclo-qa.mjs` — ciclo completo de traspasos (364/380) con permisos: 28 pruebas, transacción que se deshace.

## Paralelo de diciembre en Caja (migración 451)
Durante diciembre las sucursales siguen con sus notas en papel y, en paralelo, generan el ticket en Caja:
- **Folio de la nota en papel y su foto** van con el ticket (Caja › Paso 1, debajo de «Fecha de la nota»; o después, en el detalle del ticket con `venta_nota_adjuntar`). Columnas `ventas.folio_nota` y `ventas.nota_foto_path`; la foto va al bucket de comprobantes en `notas-venta/<sede>/<fecha>/`.
- **Concepto abierto** (botón en Caja junto a Servicio y Producto): ventana con **Producto especial** (IVA 16 %) o **Servicio especial** (exento), descripción obligatoria, monto y cantidad. Usa los servicios especiales de la clínica (`servicios.concepto_abierto`, códigos `ABIERTO-PROD` / `ABIERTO-SERV`, precio «a valorar»): el cobro, el IVA, el EDR, las comisiones y el control de precio cotizado son los de siempre, y no mueve inventario. `caja_conceptos_abiertos()` los crea si faltan (clínica nueva). No aparecen en las listas del catálogo.
- **Cruce:** `invm_cruce_folio` reconoce también `ventas.folio_nota`; la nota del día con ese folio **solo se concilia** (sin doble descuento).
- Prueba: `node --test scripts/test-caja-concepto-qa.mjs` (4 pruebas, transacción que se deshace).

## Importar fotos de notas en paquete (2026-12-14, sin migración)
- VENTAS › «Importar fotos de notas» (`/notas-venta/importar`, `ImportarNotas.jsx`; también botón en el calendario). Se arrastran muchas fotos o una carpeta completa. Cada foto es una nota: sucursal, fecha, folio, cliente, renglones, total y forma de pago.
- **Lectura** (`src/lib/adaptadores/lecturaNota.js`): con llave de IA, la función `netlify/functions/ia-nota-venta.js` lee la foto (modelo `IA_MODELO_VISION`); sin llave y con una foto generada de prueba, toma los datos incrustados en el PNG (fragmento `pf-nota`) y lo rotula «Lectura de prueba»; una foto real sin llave queda para captura manual. Nunca se inventan datos.
- **Revisión** (`src/lib/comercial/importarNotas.js`, con pruebas): cada renglón se liga al catálogo con `nv_buscar`. Queda **por revisar**: un renglón con varios productos posibles, uno que no está en el catálogo (se elige o se marca «Es otro concepto»), uno ilegible, una sucursal no reconocida o una fecha futura. Son **avisos** que no detienen: el precio escrito distinto al de lista, el total escrito que no cuadra (se toma la suma) y los pagos que no suman. Una foto repetida o un folio ya reportado no se guarda. La ventana de revisión muestra la foto junto a los datos editables.
- **Guardar** pregunta «¿Es correcto?» con lo que se guardará por sucursal y por día. Cada nota entra a su reporte del día con su foto (bucket de comprobantes) y sin aplicar. **Revisar y aplicar** junta la previa de todos los días del paquete (piezas, entradas, avisos, días bloqueados) y, tras el segundo «¿Es correcto?», aplica cada día sin bloqueos (`nv_aplicar`). Pueden aplicar el administrador, el supervisor y el encargado.
- **Reporte del mes** (`/notas-venta/mes`) en tres pestañas: **Resumen** (por sucursal), **Por día** (`?vista=dias`: día × sucursal con total del día y del mes) y **Detalle de notas** (`?vista=notas`, `DetalleNotasMes.jsx`: cada nota con sus renglones, pago, estado y botón para ver la foto; búsqueda, filtro y exportar).
- **Datos de prueba (solo QA):** `node scripts/generar-notas-foto-qa.mjs` arma notas de diciembre (1 al 14) para Centenario (folios desde 8101) y Pabellón del Valle (desde 12401; la crea en QA con el mismo id que en desarrollo), con existencia inicial, y deja `notas.json`. `python scripts/dibujar-notas-foto.py <carpeta> [--jpg]` dibuja cada nota como foto de celular (PNG 1000×1340, letra manuscrita, papel sobre mesa) con los datos incrustados. Casos sembrados: total que no cuadra, «Faja» ambigua, otro concepto, renglón ilegible y foto repetida. Fotos en `work/PieClinic/Pruebas/Notas_diciembre_fotos` (fuera del repo).
- **Corrida del 2026-12-14 en QA:** 213 fotos leídas en 35 s; 206 listas, 6 por revisar y 1 repetida. Se corrigieron las 6 en pantalla; se guardaron 212 notas y se aplicaron 28 días (235 salidas de inventario). Centenario quedó en $83,482 y Pabellón del Valle en $74,287, igual que lo generado.

## Ambientes
450 y 451 aplicadas a QA (`piefirme`) y a desarrollo (`pieclinic`, vía `clonar-esquema.mjs`) el 2026-12-14. En desarrollo no hay simulación (tiene el inventario real que se está capturando).

## Pendiente
- Probar la foto con la cámara del teléfono y la captura en móvil con una sucursal real.
- Que el dueño confirme: ¿el efectivo de los tickets ya cobrados en Caja cuenta en el «efectivo a entregar» del reporte? (hoy sí, porque la nota en papel también lo reporta).
- Comisiones del vendedor de la nota (`vendedor_id` se guarda; no alimenta todavía comisiones).
