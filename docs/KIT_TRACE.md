# Kit Trace: control de kits y tickets por servicio (propuesta)

Fuente: propuesta en PDF «Kit Trace — Control de kits Pie Clinic» (RANNIX, dic-2026, 13 páginas), traída por el dueño el 2026-12-17 como **otro módulo**, cotizable aparte. **Construido en QA (dic-2026, migraciones 490–493, rama `feat/kit-trace`)**: ver «Estado de la construcción» al final. Recetas, precios y umbrales son valores de ejemplo (decidido por defecto, revisable).

## El problema que ataca
Fuga estimada de material de apoyo de **$60,000 al mes**. Este es el robo «por servicios» que la dueña de Pie Clinic tiene atorado. Tres formas:
1. Se abre el kit de una extracción y en caja se cobra una curación, que es más barata.
2. El material se usa y el servicio nunca llega a caja; es decir, se cobra por fuera, sin nota.
3. El kit desaparece: se mandaron 50, hubo 10 servicios y en el anaquel no hay 40.

## La propuesta
Cada kit se vuelve un **folio único** (`EXT-27-L014-0037` = extracción, lote 14, pieza 37):
- El QR lleva un código aleatorio que no se puede deducir.
- El folio impreso solo sirve para buscar.
- El kit se consume **una sola vez**: un segundo intento de leerlo se rechaza y queda registrado.

**Ciclo de cinco estados:**
1. **Armado:** Centenario arma el lote con su receta, el almacén descuenta los insumos solo y se imprime la etiqueta térmica.
2. **Enviado:** el kit se escanea al meterlo a la caja y la remisión se arma sola.
3. **Recibido:** la sucursal lo escanea al darle entrada.
4. **Usado:** el podólogo lo escanea en el cubículo y queda ligado al paciente.
5. **Cobrado:** el servicio y su precio entran solos a la cuenta. Ese renglón no se puede editar ni cambiar por un servicio más barato.

**Roles:**
- **Centenario:** genera lotes, despacha y ve los insumos.
- **Consultorio:** un solo escaneo.
- **Supervisora:** arqueo sorpresa del anaquel. Ve **qué folios** faltan y cierra con firma.
- **Dirección:** tablero semanal con kits enviados, cobrados, usados sin cobro, sin localizar y pesos en riesgo, por sucursal.

**Alertas:**
- Usado sin cobro a la hora.
- Folio repetido.
- Cobro sin kit, revisado cada día.
- Diferencia de arqueo, revisada cada semana.

## Lo que Pie Firme ya tiene
Está en Control y Auditoría, etapas 0 a 8; ver `AUDITORIA_ESPECIFICACION.md`.
- **F3.4 Cuadre de kits de servicio:** compara los kits usados en el turno, contados como insumo, contra los tickets de servicio. Es **por cantidad**, no por folio.
- **F5.5 Control de servicios:** atención ligada a cobro (no se cierra sin ticket), `ctl_consumo_esperado` (la receta por servicio) y reporte de atenciones sin cobro.
- **Casos `diferencia_kits` y `servicio_sin_cobro`:** abiertos en el cierre con doble firma.
- **Control de tickets:** talonario con continuidad de folios y tickets manuales con foto, más el folio de ticket por sucursal (migraciones 300–302).
- **Traspasos con recepción firmada** (470–471): sirven de base para el envío y el acuse de los kits.
- **Esterilización de instrumental** (038).

## Lo que falta (lo nuevo de Kit Trace)
- **Kit individual con folio y QR aleatorio:** tabla de kits con lote, tipo, folio, token, estado y sucursal; historial de lecturas; generación de lotes con receta, descuento de insumos y etiqueta térmica.
- **Lectura en cada paso:** armado, envío (remisión automática), recepción, uso en el cubículo (ligado al paciente y a la cita) y cobro.
- **Caja:** el renglón entra por QR con el servicio y el precio amarrados, y no se puede editar ni sustituir. Si se cobra una extracción sin kit, sale alerta.
- **Arqueo por folio de la supervisora:** con firma; los faltantes se valúan a precio de servicio.
- **Tablero del dueño y las cuatro alertas:** reutilizando las alertas y casos de Auditoría.
- **Costo real del servicio:** el costo de la receta por lote.

## Decisiones pendientes del dueño
- Las recetas de cada tipo de kit (extracción, curación…) y sus precios.
- Si Kit Trace se vende como módulo aparte: el PDF dice implementación propia y mensualidad por sucursal.
- La impresora térmica de etiquetas en Centenario.
- La sucursal piloto.


## Estado de la construcción (2026-12-17)
**Hecho y probado en QA** (`cruvkwgziksavetxtrvk`; nada en desarrollo ni producción):
- Migraciones **490** (esquema, folios, tokens, lecturas inmutables, RLS), **491** (lotes, remisiones, recepción con firma, uso, arqueo, historial), **492** (renglón amarrado en Caja, descuento global lo respeta) y **493** (tablero, cuatro alertas, costo real, vistas `prp_kit_*`).
- `node --test scripts/test-kit-trace-qa.mjs`: transaccional (siempre se deshace), 16 pruebas: lote de 10 kits, cinco estados, doble lectura rechazada con alerta, renglón de Caja inmodificable, arqueo con un faltante a precio de servicio, remisión incompleta, ticket cancelado, alertas, tablero y costo.
- Pantallas en `/kit/*` (menú KIT TRACE): lotes y etiquetas QR, tipos y recetas, envío por escaneo, recepción con firma, uso en cubículo, arqueo, tablero del dueño, buscar por folio. Caja: un QR `KT-…` en el buscador agrega el renglón.
- Probado en el navegador contra QA: lote de 10 → remisión sola → recepción firmada → uso (segundo intento rechazado con usuario y hora) → cobro en Caja → arqueo con un faltante (caso `diferencia_kits`).
- `scripts/semilla-kit-trace-qa.mjs` deja insumos, recetas y tipos de ejemplo (solo QA). La función de Netlify `auditoria-alertas-programadas` también llama a `kit_alertas_programadas`; sigue SIN planificador activo.

**Pendiente / decisiones del dueño:** recetas y precios reales (hoy ejemplo); umbral de «usado sin cobro» (60 min); impresora térmica real (hoy hoja A4 de etiquetas, 3 × 8); envío real de push/WhatsApp/correo (simulado); kits en Caja sin internet (no se admiten); aplicar a desarrollo y producción solo con confirmación.
