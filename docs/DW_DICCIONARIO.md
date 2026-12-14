# Data warehouse de Pie Firme — diccionario de dimensiones y métricas

Modelo dimensional en estrella, hecho con **vistas** (`security_invoker`) sobre las tablas operativas, en el esquema `piefirme` (migraciones
`062_superadmin_errores_datawarehouse.sql` y `398_dw_estrellas_por_tema.sql`). No duplica datos: siempre refleja lo que hay en la base.

- **Quién lo ve:** solo Administrador y Superadministrador (cada vista lleva `where piefirme_app.es_admin()`); además heredan el RLS por clínica.
  Podólogo y Recepción reciben 0 filas (verificado con `scripts/verificar-roles.mjs`).
- **Privacidad (LFPDPPP / NOM-004):** `dw_dim_paciente` está **anonimizada** (sin nombre, CURP, teléfono, correo ni domicilio; edad en rangos).
  Ningún hecho trae texto clínico (diagnósticos solo como conteo).
- **Zona horaria de negocio:** `America/Mexico_City`. Moneda: MXN. Los importes de venta (`base_neta`) van **sin IVA**.
- **Llave de tiempo:** `fecha_key` = AAAAMMDD (entero) → `dw_dim_tiempo.fecha_key`.
- **Catálogo vivo:** las vistas `dw_catalogo` (objetos) y `dw_metricas` (fórmulas) responden lo mismo que este documento.

## Cómo exportar
| Necesidad | Cómo |
|---|---|
| Un archivo | App → Utilerías → **Data warehouse** → botón **CSV** por objeto |
| Todo para BI | Mismo módulo → **Paquete BI (ZIP de CSV)**: un CSV por objeto + `esquema.json` (columnas y métricas) |
| Tableros a Excel | Mismo módulo → **Tableros a Excel** (una hoja por tablero) |
| Por línea de comandos | `node scripts/exportar-dw.mjs qa [carpeta]` (usa la service_role del servidor; escribe CSV + `esquema.json`) |
| BI conectado a la base | Crear un rol de solo lectura sobre `piefirme.dw_*` (Power BI / Looker Studio / Metabase vía Postgres). Con JWT de usuario solo funciona para Administrador |

## Un modelo en estrella por tema
Cada tema del sistema tiene sus hechos, sus dimensiones y su tablero. Todos comparten `dw_dim_tiempo` (por `fecha_key`) y `dw_dim_sede`.
El catálogo vivo (`dw_catalogo`) y las métricas (`dw_metricas`) llevan una columna **tema** para filtrar.

| Tema | Hechos | Dimensiones | Tableros |
|---|---|---|---|
| **Ventas** | `dw_fact_ventas` (con línea, marca, costo y margen estimados), `dw_fact_pagos` | tiempo, sede, servicio, producto, línea, marca, paciente, podólogo, método de pago | `dw_kpi_ventas_linea_mes`, `dw_kpi_servicio_mes`, `dw_kpi_producto_mes`, `dw_kpi_metodo_pago_mes` |
| **Compras** | `dw_fact_compras_oc` (orden), `dw_fact_recepciones` (mercancía recibida), `dw_fact_compras_documentos` (facturas y notas), `dw_fact_cuentas_pagar` | tiempo, sede, proveedor, producto, línea, marca | `dw_kpi_compras_mes`, `dw_kpi_proveedor_mes` |
| **Inventario** | `dw_fact_inventario_mov`, `dw_fact_existencias`, `dw_fact_conteos`, `dw_fact_mermas` | tiempo, sede, producto, línea, tipo de producto, marca, modelo | `dw_kpi_inventario`, `dw_kpi_inventario_rotacion` |
| **Traspasos** | `dw_fact_traspasos` (una fila por partida) | tiempo, sede origen y destino, producto, línea, marca | `dw_kpi_traspasos_mes` |
| **Recursos humanos** | `dw_fact_asistencia`, `dw_fact_comisiones`, `dw_fact_vacaciones`, `dw_fact_nomina`, `dw_fact_movimiento_personal`, `dw_fact_asignaciones` | tiempo, sede, empleado | `dw_kpi_rh_mes` |
| **Agenda y clínico** | `dw_fact_citas`, `dw_fact_consultas` | tiempo, sede, servicio, podólogo, paciente | `dw_kpi_podologo_mes`, `dw_kpi_pacientes` |
| **Finanzas** | `dw_fact_ingresos`, `dw_fact_gastos` | tiempo, sede, grupo de gasto, proveedor | `dw_kpi_gasto_grupo_mes` |
| **Calidad** | `dw_fact_quejas`, `dw_fact_encuestas` | tiempo, sede, paciente, podólogo | (en `dw_kpi_mensual_sede`) |
| **Dirección** | — | — | `dw_kpi_mensual_sede`, `dw_kpi_mensual_org`, `dw_kpi_resumen`, `dw_kpi_resumen_temas` |

**Línea y marca.** La *línea de producto* es el departamento del producto o, si no tiene, su categoría (`productos.categoria`); se lleva como texto `linea`.
El sistema no distingue *fabricante* de *marca*: `productos.marca` hace de fabricante (`dw_dim_marca`). Para crear fabricantes como entidad propia habría que añadirla al catálogo.

## Ampliación (migración 441): devoluciones, promociones, caja, facturación, saldos y RH completo
Nuevos temas y hechos (todos con `fecha_key`, sede y solo para administradores):

| Tema | Hechos | Dimensiones nuevas | Tableros |
|---|---|---|---|
| **Devoluciones** | `dw_fact_devoluciones` (renglón: producto, línea, marca, destino, reingreso, costo), `dw_fact_devoluciones_ticket` (monedero/reembolso y días), `dw_fact_devoluciones_proveedor` | — | `dw_kpi_devoluciones_mes` |
| **Promociones** | `dw_fact_promociones_impresas` (cupón en ticket), `dw_fact_descuentos_oferta` | `dw_dim_promocion`, `dw_dim_oferta` | `dw_kpi_promociones_mes` |
| **Planes y saldos** | `dw_fact_monedero`, `dw_fact_gift_cards`, `dw_fact_gift_card_mov`, `dw_fact_anticipos`, `dw_fact_planes`, `dw_fact_membresias`, `dw_fact_cuentas_cobrar` | `dw_dim_oferta` | `dw_kpi_ofertas_mes`, `dw_kpi_monedero_mes`, `dw_kpi_cuentas_cobrar` |
| **Caja** | `dw_fact_caja_turnos` (turno + corte), `dw_fact_movimientos_caja`, `dw_fact_inv_reportes_venta` | — | `dw_kpi_caja_mes` |
| **Facturación** | `dw_fact_facturas`, `dw_fact_notas_credito` | — | `dw_kpi_facturacion_mes` |
| **Pedidos especiales** | `dw_fact_pedidos_especiales` | proveedor | `dw_kpi_pedidos_mes` |
| **Compras** (ampliado) | `dw_fact_pagos_proveedor` (puntualidad contra vencimiento) | proveedor | `dw_kpi_pagos_proveedor_mes` |
| **Recursos humanos** (ampliado) | `dw_fact_checadas`, `dw_fact_incidencias`, `dw_fact_bonos`, `dw_fact_capacitaciones`, `dw_fact_evaluaciones`, `dw_fact_sueldo_historial`, `dw_fact_movimientos_empleado` | `dw_dim_tipo_incidencia` | `dw_kpi_rh_desarrollo_mes` |

- `dw_kpi_resumen_temas` pasa a 36 métricas en 11 temas (mes actual, anterior, variación y acumulado del año).
- `dw_refrescar(p_lote)` recalcula los 24 tableros en tres lotes (`base`, `temas`, `ampliacion`) porque juntos exceden el tiempo máximo de una llamada de la API; `src/lib/warehouse.js` los llama en secuencia. Sin lote recalcula todos.
- `dw_catalogo` (93 objetos) y `dw_metricas` (75) = lista de la 398 (`dw_catalogo_base`, `dw_metricas_base`) más las filas de la 441.
- El sueldo (`dw_fact_sueldo_historial`) es dato sensible: solo administración, como el resto del warehouse.

## Dimensiones
| Vista | Grano | Atributos principales | Llave |
|---|---|---|---|
| `dw_dim_tiempo` | día (2024-2028) | año, trimestre, mes, `anio_mes`, nombre del mes, semana ISO, día del mes y de la semana, fin de semana | `fecha_key` |
| `dw_dim_sede` | sede | clave, nombre, activa, dirección | `sede_id` |
| `dw_dim_servicio` | servicio | código, nombre, categoría, tipo de precio, duración, domicilio/videoconsulta | `servicio_id` |
| `dw_dim_producto` | producto | SKU, nombre, categoría, **línea**, marca, tipo, **tipo de producto**, **modelo, color, talla**, unidades de compra y venta, margen objetivo, costo promedio, si es provisional | `producto_id` |
| `dw_dim_linea` | línea | productos, productos activos, marcas | `linea` |
| `dw_dim_tipo_producto` | tipo de producto | nombre, orden, activo (faja, plantilla, andadera…) | `tipo_producto_id` |
| `dw_dim_marca` | marca / fabricante | productos, productos activos, líneas | `marca` |
| `dw_dim_modelo` | modelo | código, nombre, marca, línea, tipo, estado, precio base, variantes | `modelo_id` |
| `dw_dim_podologo` | podólogo | nombre, cédula, activo, sede base | `podologo_id` |
| `dw_dim_paciente` | paciente (anonimizado) | sexo, grupo de edad, diabetes, canal de origen, municipio, sede de registro, fecha de alta | `paciente_id` |
| `dw_dim_proveedor` | proveedor | clave, nombre, categoría, laboratorio, días de crédito, **razón social, RFC, días de entrega, anticipo %** | `proveedor_id` |
| `dw_dim_empleado` | empleado | número, nombre, puesto, esquema de contratación, estado, jornada, ingreso, baja y motivo, antigüedad en meses. Sin CURP, RFC, NSS, banco ni domicilio | `empleado_id` |
| `dw_dim_grupo_gasto` | grupo de gasto | clave, nombre, permite fondo | `grupo_id` |
| `dw_dim_metodo_pago` | método | efectivo, tarjeta, Clip, transferencia, anticipo, gift card; si es dinero de caja | `metodo` |

## Hechos
| Vista | Grano | Medidas | Dimensiones (FK) |
|---|---|---|---|
| `dw_fact_citas` | cita | `citas`, `atendidas`, `no_asistio`, `canceladas`, `precio_servicio`, `duracion_min`, `espera_min` | tiempo, sede, servicio, podólogo, paciente · estado, origen, tipo de atención, primera vez |
| `dw_fact_ventas` | renglón de ticket cobrado | `cantidad`, `importe_bruto`, `descuento`, `importe`, `base_neta`, `iva_monto`, **`costo_estimado`, `margen_estimado`** | tiempo, sede, servicio, producto, **línea, marca**, paciente, podólogo, cajero · tipo (servicio/producto/plan/gift_card) |
| `dw_fact_pagos` | pago | `monto` | tiempo, sede, método |
| `dw_fact_compras_oc` | renglón de orden de compra (no canceladas) | `cantidad`, `cantidad_recibida`, `cantidad_pendiente`, `costo_unitario`, `ultimo_costo`, `variacion_costo_pct`, `base_neta`, `importe`, `importe_pendiente` | tiempo, sede, proveedor, producto, línea, marca · estado, estado de pago |
| `dw_fact_recepciones` | renglón recibido | `cantidad_recibida`, `costo_real`, `costo_oc`, `importe_recibido`, `variacion_costo_pct`, `dias_desde_oc`, `dias_vs_esperada`, `a_tiempo` | tiempo, sede, proveedor, producto, línea, marca |
| `dw_fact_compras_documentos` | renglón de factura o nota de proveedor capturada | `cantidad`, `costo_unitario`, `descuento`, `importe` | tiempo, sede, proveedor, producto, línea, marca · fuente, UUID fiscal |
| `dw_fact_cuentas_pagar` | factura de proveedor | `importe`, `pagado`, `saldo`, `vencida` | tiempo (emisión), sede, proveedor |
| `dw_fact_inventario_mov` | movimiento de inventario | `cantidad`, `costo_unitario`, `costo_total` | tiempo, sede, producto, línea, marca · tipo (compra, venta, ajuste, merma, traspaso, conteo), referencia |
| `dw_fact_existencias` | existencia actual (foto) | `existencia`, `minimo`, `maximo`, `valuacion`, `bajo_minimo`, `sobre_maximo` | sede, producto, línea, marca |
| `dw_fact_conteos` | renglón de conteo físico | `esperado`, `contado`, `ajuste`, `valor_ajuste`, `valor_ajuste_abs` | tiempo, sede, producto, línea, marca |
| `dw_fact_mermas` | merma, caducidad, daño o reclamación | `cantidad`, `costo_total` | tiempo, sede, producto, línea, marca · tipo, motivo, estado |
| `dw_fact_traspasos` | partida de traspaso | `cantidad_enviada`, `cantidad_recibida`, `cantidad_diferencia`, `valor_enviado`, `valor_diferencia`, `dias_transito` | tiempo, sede origen, sede destino, producto, línea, marca · estado |
| `dw_fact_ingresos` | ingreso (módulo finanzas) | `importe`, `iva` | tiempo, sede, paciente, podólogo · clasificación, forma de pago, reembolso |
| `dw_fact_gastos` | gasto no anulado | `subtotal`, `iva`, `total` | tiempo, sede, grupo de gasto, proveedor · método de pago, módulo de origen |
| `dw_fact_consultas` | consulta clínica | `consultas`, `diagnosticos`, `procedimientos`, `firmada` | tiempo, sede, paciente, podólogo, servicio |
| `dw_fact_asistencia` | día trabajado | `minutos_trabajados`, `minutos_retardo`, `faltas`, `retardos`, `dias_trabajados` | tiempo, sede, empleado |
| `dw_fact_comisiones` | comisión calculada | `base`, `pct`, `comision` | tiempo, sede, empleado |
| `dw_fact_vacaciones` | periodo de vacaciones | `dias`, `monto`, `prima` | tiempo (inicio), sede, empleado · estado |
| `dw_fact_nomina` | prenómina por empleado y periodo | `salario_periodo`, `comision`, `bono`, `percepcion_total`, `deduccion_total`, `imss`, `isr`, `neto` | tiempo (fecha de pago), sede, empleado · periodo, estado |
| `dw_fact_movimiento_personal` | alta o baja | `altas`, `bajas` | tiempo, sede, empleado · evento, puesto, motivo |
| `dw_fact_asignaciones` | asignación diaria a otra sede | — | tiempo, sede, empleado · origen |
| `dw_fact_quejas` | queja | `compensacion_monto`, `dias_resolucion` | tiempo, sede, paciente, podólogo · clase, tipo, gravedad, estado |
| `dw_fact_encuestas` | encuesta respondida | `calificacion` (1-5), `requiere_atencion` | tiempo, sede, paciente |

## Tableros ejecutivos (KPIs ya calculados)
Son tablas (`dw_kpi_*`) que refresca `dw_refrescar()` (botón «Actualizar datos»). Los 14 tableros se recalculan juntos.

| Vista | Grano | Para qué |
|---|---|---|
| `dw_kpi_resumen` | métrica | Tarjetas: mes en curso vs mes anterior, variación % y acumulado del año (ventas, ingresos, gastos, utilidad, citas, no-show, primera vez, consultas) |
| `dw_kpi_resumen_temas` | tema × métrica | Tarjetas por tema: ventas de producto, margen, compras, mercancía recibida, entregas a tiempo, traspasos, plantilla, altas, bajas, nómina, faltas |
| `dw_kpi_mensual_org` | mes | Consolidado de la clínica con margen % |
| `dw_kpi_mensual_sede` | sede × mes | Citas, no-show %, ventas, tickets, ticket promedio, ingresos, gastos, utilidad, calificación, comisiones, horas trabajadas |
| `dw_kpi_servicio_mes` | servicio × sede × mes | Tickets, unidades, ventas, descuentos |
| `dw_kpi_producto_mes` | producto × sede × mes | Unidades, ventas, margen |
| `dw_kpi_ventas_linea_mes` | línea × marca × sede × mes | Tickets, unidades, ventas, descuentos, costo, margen y margen % de producto |
| `dw_kpi_compras_mes` | proveedor × línea × marca × sede × mes | Órdenes, unidades pedidas y recibidas, importe ordenado y pendiente, % surtido, variación de costo |
| `dw_kpi_proveedor_mes` | proveedor × sede × mes | Recepciones, importe recibido, días de entrega, % a tiempo, costo real contra pedido |
| `dw_kpi_inventario` | sede × categoría | Productos, bajo mínimo, valuación |
| `dw_kpi_inventario_rotacion` | sede × línea | Valuación, existencia, bajo mínimo, sobre máximo, ventas a 90 días, productos sin venta, rotación anual, días de cobertura, merma a 90 días |
| `dw_kpi_traspasos_mes` | origen × destino × mes | Traspasos, partidas, unidades enviadas y recibidas, diferencias, valor, días en tránsito, % con diferencias |
| `dw_kpi_rh_mes` | sede × mes | Plantilla, altas, bajas, rotación %, horas, faltas, retardos, ausentismo %, vacaciones, nómina, comisiones, nómina como % de ingresos |
| `dw_kpi_podologo_mes` | podólogo × mes | Productividad: atendidas, no-show %, ingreso atendido, espera promedio |
| `dw_kpi_metodo_pago_mes` | método × sede × mes | Mezcla de medios de pago |
| `dw_kpi_gasto_grupo_mes` | grupo × sede × mes | Gasto por rubro |
| `dw_kpi_pacientes` | perfil | Pacientes por edad, sexo, diabetes y canal |

## Métricas clave
| Métrica | Fórmula | Fuente | Unidad |
|---|---|---|---|
| `ventas` | Σ `base_neta` de renglones de ventas cobradas (sin IVA) | `dw_fact_ventas` | MXN |
| `tickets` | conteo distinto de ventas cobradas | `dw_fact_ventas` | tickets |
| `ticket_promedio` | `ventas` ÷ `tickets` | `dw_kpi_mensual_sede` | MXN |
| `ingresos` | Σ `importe` de ingresos − reembolsos | `dw_fact_ingresos` | MXN |
| `gastos` | Σ `total` de gastos no anulados | `dw_fact_gastos` | MXN |
| `utilidad` | `ingresos` − `gastos` | `dw_kpi_mensual_sede` | MXN |
| `margen_pct` | 100 × `utilidad` ÷ `ingresos` | `dw_kpi_mensual_org` | % |
| `citas_agendadas` / `citas_atendidas` / `no_shows` | conteo por estado de la cita | `dw_fact_citas` | citas |
| `tasa_no_show_pct` | 100 × `no_shows` ÷ (agendadas − canceladas) | `dw_kpi_mensual_sede` | % |
| `pacientes_primera_vez` | citas atendidas con `primera_vez` | `dw_fact_citas` | pacientes |
| `consultas` | conteo de consultas clínicas | `dw_fact_consultas` | consultas |
| `calificacion_promedio` | promedio de encuestas respondidas | `dw_fact_encuestas` | 1-5 |
| `espera_promedio_min` | promedio de (inicio de atención − llegada) | `dw_fact_citas` | min |
| `valuacion` | Σ existencia × costo promedio | `dw_fact_existencias` | MXN |
| `bajo_minimo` | existencia < mínimo | `dw_fact_existencias` | productos |
| `comisiones` | Σ comisión calculada | `dw_fact_comisiones` | MXN |
| `horas_trabajadas` | Σ minutos trabajados ÷ 60 | `dw_fact_asistencia` | h |
| `cxp_vencidas` | saldo > 0 y vencimiento < hoy | `dw_fact_cuentas_pagar` | cuentas |
| `ventas_producto` | Σ `base_neta` de renglones de tipo producto | `dw_kpi_ventas_linea_mes` | MXN |
| `margen_producto` | ventas de producto − cantidad × costo promedio vigente | `dw_kpi_ventas_linea_mes` | MXN |
| `compras_ordenadas` | Σ `base_neta` de renglones de órdenes no canceladas | `dw_fact_compras_oc` | MXN |
| `pct_surtido` | 100 × Σ recibido ÷ Σ pedido | `dw_kpi_compras_mes` | % |
| `mercancia_recibida` | Σ cantidad recibida × costo real | `dw_fact_recepciones` | MXN |
| `entregas_a_tiempo_pct` | recepciones con fecha ≤ fecha esperada ÷ recepciones con fecha esperada | `dw_kpi_proveedor_mes` | % |
| `rotacion_anual` | costo vendido a 90 días × 365/90 ÷ valuación | `dw_kpi_inventario_rotacion` | veces |
| `dias_cobertura` | existencia ÷ (unidades vendidas a 90 días ÷ 90) | `dw_kpi_inventario_rotacion` | días |
| `valor_traspasado` | Σ cantidad enviada × costo, traspasos enviados o recibidos | `dw_fact_traspasos` | MXN |
| `pct_con_diferencias` | traspasos recibidos con diferencias ÷ traspasos recibidos | `dw_kpi_traspasos_mes` | % |
| `plantilla` | empleados con ingreso ≤ fin de mes y sin baja o con baja posterior | `dw_kpi_rh_mes` | personas |
| `rotacion_pct` | 100 × bajas del mes ÷ plantilla al cierre | `dw_kpi_rh_mes` | % |
| `ausentismo_pct` | 100 × faltas ÷ (faltas + días trabajados) | `dw_kpi_rh_mes` | % |
| `costo_nomina` | Σ percepción total de la prenómina por fecha de pago | `dw_fact_nomina` | MXN |

## Notas de uso
- El mes en curso puede estar incompleto; `dw_kpi_resumen` lo compara contra el mes anterior completo.
- `ventas` (de tickets) e `ingresos` (de finanzas) pueden diferir: los ingresos incluyen anticipos y se registran por fecha de pago.
- Costos y márgenes usan el **costo promedio vigente** del producto (no el costo histórico de cada venta); si el producto no tiene costo, el margen sale igual a la venta.
- La rotación y la cobertura miran los últimos 90 días contra la existencia de hoy.
- Para análisis por sede de un usuario con acceso a varias, filtrar por `sede_id`; las vistas ya respetan las sedes que el usuario puede ver.
