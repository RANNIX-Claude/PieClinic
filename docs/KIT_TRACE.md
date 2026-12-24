# Kit Trace: especificación completa (v2.1, 2026-12-24)

Documento maestro para que Claude Code construya, pruebe y entregue el módulo **Kit Trace** de Pie Clinic / Pie Firme, **con control de avance** (sección 15). Sustituye a la propuesta del 2026-12-17.

- **Origen:** PDF «Kit Trace — Control de kits Pie Clinic» (RANNIX, dic-2026) más los dictados del dueño del 2026-12-18 al 2026-12-24 (entrega al podólogo, lealtad, supervisión semanal, cámaras, caja de 50 kits) y el caso real de Vanessa (sección 2).
- **Fase 1 (ya construida en QA, migraciones 600–603, commit `e178177`):** esquema, ciclo de cinco estados, remisiones, recepción, uso, arqueo, renglón amarrado en Caja, tablero, cuatro alertas y costo. **No se rehace**; se extiende. Su detalle está en la sección 14.
- **Fase 2 (esta especificación, por construir):** catálogo de servicios ordenado, etiqueta QR adhesiva, entrega al podólogo, visita abierta, programa de lealtad, supervisión semanal obligatoria, control de la caja de 50 kits, auditoría por cámara y caso real. Secciones 5 a 12.
- **Alcance y acceso (decisión del dueño, 2026-12-24):** Kit Trace **no es un producto aparte**: es un módulo del sistema de Podólogos, en el **mismo repositorio y la misma base**. **Por ahora solo el Superadministrador (`es_rannix()`) accede a todo el proceso**; los demás roles quedan fuera hasta que el dueño los abra. La matriz por rol de la sección 4 está construida y dormida: se activa con `update piefirme.kit_config set solo_superadmin = false` (migración 604) y cambiando `SOLO_SUPER` en `src/routes/kit_trace.jsx` y `src/menu/kit_trace.js`.
- Todo número, receta, precio, umbral y regla de puntos es **valor de ejemplo: «decidido por defecto, revisable»** hasta que el dueño confirme (sección 16).

---

## 0. Reglas de ejecución para Claude Code (obligatorias)

1. **Ambientes.** Ambientes vigentes: **desarrollo** (`esximvxedczymlueyzfb`, esquema `pieclinic`) y **QA2** (`eobtgqtojriidyhmpupj`, esquema `pieclinic`, migraciones las corre Roberto en SQL Editor). La numeración y las pruebas transaccionales se hicieron contra el QA antiguo (`cruvkwgziksavetxtrvk`), que ya no se usa. **Ambientes de liberación (2026-12-24): desarrollo y QA2; QA ya no se usa. No aplicar nada a producción, ni subir a `main`, sin que Roberto lo confirme por escrito.** Desarrollo no recibe datos de prueba.
2. **Secretos.** Nunca credenciales de producción en el código; `service_role` solo en servidor (funciones de Netlify). Nunca imprimir ni versionar `.env.local`. No compartir `docs/formatos_reales/`.
3. **Escritura solo por RPC.** Las tablas `kit_*` y `lealtad_*` son de solo lectura por RLS; toda escritura pasa por funciones `security definer` que activan `app.kit_rpc='on'` (patrón de la fase 1). Los registros de lectura son **inmutables** (trigger).
4. **Numeración de migraciones.** La fase 1 usa 600–603 y el candado de Superadministrador 604 (se renumeraron desde 490–493 porque `origin/main` ya trae 490–492, 494–508, 520–522, 530 y 560–565, y la rama de cámaras usa 540–542). La fase 2 usa **605–619**; antes de crear una, verificar con `ls migraciones` que el número está libre.
5. **Pruebas primero.** Cada migración trae su prueba en `scripts/test-kit-trace-qa.mjs` (o archivo hermano), **transaccional con ROLLBACK siempre**. Una fase no se marca «hecha» si sus pruebas no pasan.
6. **Una fase = un commit** con el mensaje `feat(kit-trace): fase 2.N <nombre>`, terminado con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Sin `git push` ni `prod` sin confirmación.
7. **Marca.** Todo entregable con marca usa el logo RANNIX 2026: `C:\Users\asus\OneDrive\work\rANNIX\logo\Logo_2026\rannix_logo_2026.png`. No usar el hexágono viejo.
8. **Control.** Al cerrar cada tarea, actualizar la tabla de la sección 15 (estado, fecha, commit, evidencia). Si algo no se pudo, marcarlo **«no hecho, requiere decisión»** con el motivo; nunca marcarlo hecho.
9. **Verificar antes de afirmar.** Correr `node --test src/lib`, `npm run build` y la prueba de QA antes de cada commit. Reportar fallos con su salida. Fallos conocidos previos y ajenos: `validar-sql-local.mjs` falla en la migración 281; la suite de seguridad de QA muestra 20 fallos no relacionados.

---

## 1. Qué es Kit Trace y por qué existe

**Un kit representa un servicio.** Cada bolsita sellada contiene el material de una intervención (extracción, curación, reflexología…). Si el material se usa pero el servicio no llega a caja con su ticket, **Pie Clinic no registra ese ingreso**: el servicio se prestó y no se cobró a la empresa.

Por eso:
- **La fuga no es el material, es el ingreso del servicio no reportado.** No se justifica con el costo del material.
- El control se hace sobre la **visita y el servicio**, no sobre el inventario.
- **No se pone ninguna cifra de pérdida en pantallas ni en documentos** hasta que el dueño la valide (se retiró el «$60,000 al mes»).

Tres formas de fuga que se atacan:
1. Se abre el kit de un servicio y en caja se cobra uno más barato.
2. El material se usa y el servicio nunca llega a caja (se cobra por fuera, sin nota).
3. El kit desaparece: se mandaron 50, hubo 10 servicios y en el anaquel no hay 40.

---

## 2. Caso real que debe cubrir el módulo

WhatsApp de Vanessa (chat SYSTEM CAJA): **47 «kits de spp» aparecieron sin guantes**; es decir, los servicios se hicieron y no se reportaron. Es exactamente el caso «servicio sin ticket».

Criterio de aceptación: con Kit Trace, esos 47 kits habrían quedado en estado **«usado sin cobro»** (o «sin localizar» si nunca se escaneó el uso), con alerta a la hora y caso abierto, en lugar de descubrirse por conteo de guantes semanas después.

- La sigla **«spp» no está definida** (¿servicio preventivo, $390?). Pregunta abierta Q1. No usar el monto de 47 × $390 como dato; es una suposición.
- Si se usa la foto del chat en un entregable, sin nombres ni conversación.

---

## 3. Principios de diseño

1. **Controlar la visita, no el material.** La visita se abre al llegar el paciente y todo servicio cuelga de ella.
2. **El QR no dice nada.** Lleva solo un token aleatorio `KT-<32 hex>`; el folio legible (`EXT-26-L001-0001`) sirve para buscar. Token y folio viven en tablas distintas.
3. **Un solo consumo.** Un segundo escaneo se rechaza y se registra (usuario, hora, sucursal).
4. **Comisión solo por servicio registrado.** Lo que no está en el sistema no genera comisión.
5. **Privacidad primero.** Cámara solo cuenta ocupación y flujo; sin reconocimiento facial, sin audio, sin grabar al paciente (sección 11).
6. **Pagan igual.** El programa de lealtad no cambia lo que paga el paciente; lo incentiva a pedir que se registre su visita.
7. **Lo que no se puede decidir, se deja por defecto y se marca** «decidido por defecto, revisable».

---

## 4. Roles y permisos

**Hoy: solo Superadministrador, para todo.** La tabla siguiente es la matriz **destino** (cuando se abra a más roles); ya está implementada en `kit_exigir` y se prueba con el candado abierto.

| Rol | Puede | No puede |
|---|---|---|
| **Centenario (almacén central)** | Definir tipos y recetas, generar lotes, imprimir etiquetas, armar y enviar remisiones, ver insumos | Usar ni cobrar kits |
| **Responsable de sucursal** | Recibir remisión con firma, **entregar kits al podólogo** (sección 8), abrir/cerrar visita en recepción | Editar un renglón amarrado |
| **Podólogo** | Escanear el kit en su cubículo (un escaneo); ver sus kits entregados | Cobrar, cambiar el servicio del kit |
| **Cajera** | Cobrar con QR (renglón amarrado); ver visita abierta | Editar precio ni sustituir servicio del renglón |
| **Supervisora** | Arqueo por folio, **supervisión semanal** (sección 10), firma | Cerrar su propia supervisión sin firma |
| **Dirección / dueños** | Tablero semanal, alertas, casos, catálogo, reglas de lealtad, cámaras | Borrar lecturas (inmutables) |

Los nombres de permiso van en `src/lib/permisos.js` y se documentan en `MATRIZ_ROLES.md`. Cada pantalla y cada RPC valida su permiso con `kit_exigir`.

---

## 5. Catálogo de servicios organizado (primero esto)

Sin catálogo ordenado no hay kit con precio amarrado. Es la **fase 2.1**.

Servicios de partida (lista de precios entregada por el dueño; revisable):

| Servicio | Precio MXN |
|---|---|
| Servicio preventivo | 390 |
| Espiculotomía (1 a 2 laterales) | 690 |
| Retiro de hiperqueratosis | 300 |
| Quitar papiloma plantar | 300 |
| Mecha, curación, encapsulados | 100 |
| Reflexología | 300 |

Requisitos:
- **R5.1** Cada servicio tiene: código corto, nombre, precio por sucursal (con precio base), categoría, si lleva kit (sí/no), tipo de kit, receta, estado (activo/inactivo), puntos de lealtad (sección 9).
- **R5.2** Un tipo de kit apunta a **un** servicio. Un servicio puede no llevar kit (se cobra sin QR, pero entra al cruce de la visita).
- **R5.3** Cambiar un precio no altera kits ya armados: el precio del renglón se fija **al armar el lote** y se guarda en el kit (`precio_congelado`). Regla `kit_precio` de la fase 1; se amplía con vigencia.
- **R5.4** Pantalla `/kit/catalogo`: alta, edición, desactivar (nunca borrar), historial de cambios de precio con usuario y hora.
- **R5.5** Importar la lista inicial con un script de semilla **solo en QA** (`scripts/semilla-kit-trace-qa.mjs` se extiende).

Aceptación: no se puede generar lote de un servicio inactivo o sin receta; el catálogo se ve igual en lotes, uso, caja y tablero.

---

## 6. Etiqueta QR adhesiva (sticker)

Cada kit es una bolsita sellada con **etiqueta adhesiva** que lleva el QR y que se **rompe al abrir**. Es la **fase 2.2**.

Contenido de la etiqueta:
- QR (token `KT-…`, nivel de corrección M o superior).
- Folio legible (`EXT-26-L001-0001`), nombre corto del servicio y fecha de armado.
- **Ni precio ni nombre de paciente ni sucursal destino** (el QR no revela información).
- Logo RANNIX 2026 solo en la hoja de impresión, no en la etiqueta si no cabe.

Requisitos:
- **R6.1** Formato A4 de 3 × 8 (ya existe) **y** formato térmico configurable (ancho × alto en mm; defecto 50 × 30). Selector en `/kit/lotes`.
- **R6.2** **Etiqueta «void»**: se especifica material que se destruye al despegar. Es decisión de compra (Q6); el sistema solo lo registra en el tipo de kit (`etiqueta_destructible`).
- **R6.3** Reimpresión: genera registro `kit_reimpresion` con motivo y usuario; el token **no cambia**. Una etiqueta reimpresa se marca visible en el historial.
- **R6.4** Impresora térmica real en Centenario: pendiente (Q5). Mientras tanto, A4.
- **R6.5** Pruebas de legibilidad: el QR se lee desde un celular a 20 cm impreso a 20 mm de lado.

---

## 7. Flujo completo (los seis pasos)

```
PREPARAR → ENTREGAR → RECIBIR → OPERAR → VALIDAR → MONITOREAR
(Centenario) (remisión) (sucursal) (podólogo) (caja) (dueños)
```

1. **Preparar (Centenario).** Se genera el lote con su receta; el almacén descuenta insumos solo; se imprimen etiquetas; los kits quedan en estado **armado**.
2. **Entregar (a sucursal).** Cada kit se escanea al meterlo a la caja; la remisión `KR-26-NNNN` se arma sola; estado **enviado**.
3. **Recibir (sucursal).** Se escanea cada kit; la remisión se cierra con firma del recibidor; faltantes quedan marcados; estado **recibido**.
4. **Operar (cubículo).** El responsable entrega el kit al podólogo (sección 8) y el podólogo lo escanea ante el paciente; estado **usado**, ligado a paciente, cita y visita.
5. **Validar (caja).** Escanear el QR en Caja agrega el renglón con servicio y precio amarrados; al cobrar, estado **cobrado**. Cobro sin kit o kit sin cobro generan alerta.
6. **Monitorear (dueños).** Tablero semanal, alertas, arqueos, supervisión semanal y cruce de cámara.

**Estados del kit:** armado → enviado → recibido → **entregado al podólogo (nuevo)** → usado → cobrado. Estados terminales laterales: **cancelado**, **extraviado** (cierre de arqueo), **devuelto** (regresa a Centenario). Transiciones válidas solo por RPC; cualquier otra se rechaza y se registra.

---

## 8. Entrega al podólogo y visita abierta

Es la **fase 2.3**. Resuelve «quién tenía el kit» y «quién atendió».

### 8.1 Entrega
- **R8.1** El **responsable de sucursal** entrega kits al podólogo al inicio del turno o por servicio. Acción `kit_entregar(p_sede, p_codigo, p_podologo)` nueva; estado **entregado**.
- **R8.2** Cada entrega registra responsable, podólogo, hora y cubículo. Un kit entregado a un podólogo solo puede ser **usado** por ese podólogo (o reasignado con motivo y firma del responsable).
- **R8.3** Kits entregados y no usados al cierre del turno: el responsable los **devuelve** (escaneo) o quedan en alerta «entregado sin usar al cierre».
- **R8.4** Si un servicio de un ticket tiene **dos servicios con kit, son dos QR** y dos renglones amarrados.

### 8.2 Visita abierta
- **R8.5** Tabla `kit_visita`: paciente (por teléfono), sucursal, hora de llegada, hora de cierre, estado (abierta / en servicio / por cobrar / cerrada / sin servicio).
- **R8.6** La visita se **abre al llegar** el paciente (recepción) y todo kit usado, todo ticket y toda lectura de cámara se ligan a ella.
- **R8.7** Una visita **cerrada** debe tener: al menos un servicio registrado con kit **o** motivo («solo consulta», «cancelada», «pagó producto»). Sin eso, alerta «visita sin servicio registrado».
- **R8.8** Comisión del podólogo = servicios de sus visitas con kit usado y ticket cobrado. Se calcula en vista, no se captura.

### 8.3 Aceptación
Prueba transaccional: lote de 5 kits, entregar 2 al podólogo A, intentar usar uno con podólogo B (rechazado y registrado), usar el otro con A, cerrar turno con 1 sin usar (alerta), reasignar con firma.

---

## 9. Programa de lealtad (sin tarjeta)

Es la **fase 2.4**. Objetivo: **obligar e incentivar a que cada visita quede registrada**, sin costo extra para el paciente («pagan igual»).

### 9.1 Identidad y datos
- **R9.1** **Sin tarjeta.** La identidad es el **teléfono celular** del paciente (10 dígitos, normalizado). Tabla `lealtad_paciente` ligada al paciente existente; el teléfono es único por organización.
- **R9.2** Alta en la primera visita con **aviso de privacidad** aceptado (checkbox con versión y hora). Sin aceptación no se acumula nada.

### 9.2 Acumulación
- **R9.3** Cada visita **validada** suma puntos. Validada = visita cerrada con servicio con kit **escaneado** y ticket cobrado. Una visita no validada no suma.
- **R9.4** **Doble check:** la visita suma solo si coinciden (a) el uso del kit por QR y (b) el cobro en Caja. Es el control: si el servicio no se registra, el paciente no acumula y lo reclama.
- **R9.5** Puntos por servicio configurables (valor de ejemplo: 1 punto por visita validada; ×2 en servicios de 2 kits). Tabla `lealtad_regla` con vigencia.
- **R9.6** Movimientos inmutables en `lealtad_movimiento` (alta, suma, canje, ajuste con motivo).

### 9.3 Beneficios (valores de ejemplo, revisables)
- Curaciones: **la 5.ª visita de curación seguida sin costo** (ejemplo).
- Descuento en productos tras N visitas (ejemplo: 10 % a las 6 visitas).
- **Transferible a familiares** del mismo teléfono titular, con tope.
- **Consejos de cuidado del pie** (tips) y **acceso a su expediente clínico** desde el portal del paciente (QR del ticket o liga por WhatsApp).
- **El paciente audita:** ve su historial de visitas y sus puntos; al exigir su ticket y escanear el QR de su visita, **cierra el doble check**.

### 9.4 Pantallas
- **Recepción:** buscar por teléfono, abrir visita, mostrar puntos.
- **Portal del paciente** (`/mi-pie`): teléfono + código por SMS/WhatsApp (simulado en QA); historial, puntos, tips, expediente.
- **Dirección:** reglas, canjes, fraudes.

### 9.5 Aceptación
Prueba: paciente con 5 visitas validadas gana beneficio; visita con kit usado pero sin cobro **no suma**; ajuste manual exige motivo y queda registrado.

---

## 10. Supervisión semanal obligatoria y arqueo

Es la **fase 2.5**.

- **R10.1** **Supervisión obligatoria al menos una vez por semana por sucursal.** No puede pasar un mes sin supervisión: a los 7 días sin supervisión, alerta amarilla a Dirección; a los 14, roja; a los 30, **caso abierto** `supervision_vencida`.
- **R10.2** Cada supervisión incluye: arqueo por folio de la caja de 50 (sección 12), cruce de tres números (kits usados, tickets cobrados, visitas con servicio), revisión de kits entregados no usados y firma.
- **R10.3** **Supervisora sorpresa:** el sistema sugiere día y sucursal al azar (no avisa a la sucursal). El arqueo ya existe (fase 1); se agrega calendario y vencimientos.
- **R10.4** La supervisora no puede supervisar una sucursal donde sea responsable. Validación en la RPC.
- **R10.5** Cierre con firma (ya existe) y con **diferencias valuadas a precio de servicio**; abre caso `diferencia_kits`.

---

## 11. Cámaras por cubículo y privacidad

Es la **fase 2.6**. La base ya existe: **auditoría por cámara** (migraciones 540–542, rama `feat/auditoria-camaras`, probada con datos simulados). Hay que **rescatar esa rama** y ligarla a la visita; no reescribir.

- **R11.1** Una cámara por cubículo, **enfocada al podólogo y al sillón**, no al rostro ni al historial del paciente.
- **R11.2** La cámara solo produce **conteos**: sillón ocupado (sí/no), inicio y fin de ocupación. **Sin reconocimiento facial, sin audio y sin guardar video** más allá de la ventana técnica que fije el proveedor (Q7).
- **R11.3** Cruce: cada ocupación de sillón debe corresponder a una visita con servicio registrado y un kit usado. Ocupación sin kit usado: alerta «tiempo de sillón sin servicio registrado».
- **R11.4** **Aviso visible** en cada cubículo y en el aviso de privacidad. Los datos de salud son sensibles: **revisión de un abogado antes de activar** (aviso, finalidad, plazos, derechos ARCO).
- **R11.5** Los eventos de cámara se guardan inmutables y sin imagen. Acceso limitado a Dirección y Auditoría.
- **R11.6** En QA el cruce se prueba con **datos simulados**. Faltan equipo y cámaras reales (Q8); no se promete detección real hasta entonces.

---

## 12. Control de la caja de 50 kits

Es la **fase 2.7**. La caja de 50 kits llega a la sucursal con kits individuales (bolsitas selladas con etiqueta). Se controla con **cinco candados**:

1. **Rango y sello.** La caja se envía con un rango de folios (ej. `0001–0050`) y un sello numerado; la recepción valida ambos. Rango incompleto o sello roto → recepción con diferencia.
2. **Etiqueta que se rompe.** Al abrir la bolsita la etiqueta se destruye (R6.2); no se puede reusar el QR.
3. **Talón al expediente.** El responsable pega el **talón** de la etiqueta en el expediente del paciente (o lo fotografía); el sistema acepta foto del talón ligada a la visita.
4. **Arqueo por folio.** La supervisora escanea lo que hay en el anaquel; el sistema dice **qué folios faltan**, no solo cuántos.
5. **Orden de uso.** Los kits se usan en **orden de folio** (primero entra, primero sale). Un kit usado fuera de orden marca alerta «salto de folio» con tolerancia configurable (ejemplo: 5).

Aceptación: caja de 50, 10 usados, arqueo encuentra 39 → falta 1 folio, valuado a precio de servicio, caso `diferencia_kits`; uso fuera de orden genera alerta.

---

## 13. Pantallas (fase 1 hecha, fase 2 por hacer)

Menú KIT TRACE (`src/menu/kit_trace.js`), rutas en `src/routes/kit_trace.jsx`, componentes en `src/pages/plataforma/kit/`.

| Ruta | Estado | Contenido |
|---|---|---|
| `/kit/lotes` | hecha | Lotes, etiquetas A4 y QR (fase 2.2 agrega térmica y reimpresión) |
| `/kit/tipos` | hecha | Tipos y recetas |
| `/kit/envio` | hecha | Remisión por escaneo |
| `/kit/recepcion` | hecha | Recepción con firma |
| `/kit/uso` | hecha | Uso en cubículo (fase 2.3 valida podólogo) |
| `/kit/arqueo` | hecha | Arqueo por folio |
| `/kit/tablero` | hecha | Tablero del dueño (fase 2 agrega supervisión y lealtad) |
| `/kit/buscar` | hecha | Búsqueda por folio |
| `/kit/catalogo` | **nueva 2.1** | Catálogo de servicios |
| `/kit/entrega` | **nueva 2.3** | Entrega al podólogo y devolución |
| `/kit/visitas` | **nueva 2.3** | Visitas abiertas del día |
| `/kit/supervision` | **nueva 2.5** | Calendario, vencimientos, historial |
| `/kit/lealtad` | **nueva 2.4** | Reglas, canjes, pacientes |
| `/kit/camaras` | **nueva 2.6** | Ocupación vs servicios |
| `/mi-pie` | **nueva 2.4** | Portal del paciente |

Cada pantalla: móvil primero (el podólogo y la supervisora escanean con celular), estados vacío/cargando/error, textos en español, sin datos personales en la URL.

---

## 14. Fase 1: lo ya construido (no rehacer)

Construido y probado en QA (migraciones 600–603, commit `e178177`, rama `feat/kit-trace`):
- **600** esquema, folios, tokens, lecturas inmutables, RLS. **601** lotes, remisiones, recepción con firma, uso, arqueo, historial. **602** renglón amarrado en Caja; el descuento global lo respeta. **603** tablero, cuatro alertas, costo real, vistas `prp_kit_*`. **604** candado «solo Superadministrador» (`kit_config`).
- RPC principales: `kit_tipo_guardar`, `kit_lote_revisar`, `kit_lote_generar`, `kit_etiquetas`, `kit_remision_abrir/escanear/quitar/enviar/cancelar`, `kit_recibir`, `kit_remision_cerrar_recepcion`, `kit_usar`, `kit_arqueo_abrir/escanear/cerrar/cancelar`, `kit_historial`, `kit_para_caja`, `kit_alertas_evaluar_ahora`, `kit_alertas_programadas`, `kit_tablero`, `kit_costo_servicio`.
- Pruebas: `scripts/test-kit-trace-qa.mjs` (16, transaccional), `src/lib/plataforma/kitTrace.test.mjs` (14).
- Cuatro alertas: usado sin cobro a la hora (umbral ejemplo 60 min); folio repetido; cobro sin kit (diario); diferencia de arqueo (semanal).
- Pendiente de la fase 1: planificador activo de `auditoria-alertas-programadas`; envío real de push/WhatsApp/correo (simulado); kits en Caja sin internet (no se admiten).
- Detalle: KPI «Kits usados» se corrigió para no contar doble.

**Rama rehecha (2026-12-24):** `feat/kit-trace` se reconstruyó desde `origin/main`. Las migraciones 474–481 **no** son dependencia de Kit Trace (solo 470/471, ya en `main`). Aviso: **QA ya tiene aplicadas las versiones originales 490–493** (mismo contenido, otro número); las nuevas 600–603 son idempotentes, pero conviene confirmarlo antes de aplicarlas. En esta rehechura no se aplicó nada en QA, desarrollo ni producción.

---

## 15. Control de ejecución (Claude Code lo actualiza)

Leyenda: ⬜ pendiente · 🟨 en curso · ✅ hecho y probado · ⛔ no hecho, requiere decisión.

| Fase | Entrega | Migración | Prueba que debe pasar | Estado | Fecha | Commit | Evidencia |
|---|---|---|---|---|---|---|---|
| 1 | Ciclo de 5 estados, caja, tablero, alertas | 600–603 (antes 490–493) | 16 QA + 14 unit | ✅ | 2026-12-17 | `e178177` | corrida QA, navegador |
| 2.0 | Rehacer rama desde `origin/main`, renumerar 490–493 → 600–603, candado Superadministrador | 600–604 | 17/17 QA, 689 unit, build | ✅ | 2026-12-24 | ver `git log` de `feat/kit-trace` | conflictos resueltos en permisos, registro y CajaCobro |
| 2.1 | Catálogo de servicios y precios | 605 | alta/edición/inactivo, precio congelado, lote rechazado si inactivo | ⬜ | | | |
| 2.2 | Etiqueta térmica, reimpresión, destructible | 606 | reimpresión conserva token, registro con motivo | ⬜ | | | |
| 2.3 | Entrega al podólogo y visita abierta | 607–608 | caso de 8.3 completo | ⬜ | | | |
| 2.4 | Lealtad por teléfono y portal | 609–610 | caso de 9.5 completo | ⬜ | | | |
| 2.5 | Supervisión semanal obligatoria | 611 | alertas a 7/14/30 días, impedimento de autosupervisión | ⬜ | | | |
| 2.6 | Cámaras por cubículo ligadas a visita | 612 | cruce simulado ocupación vs kit | ⬜ | | | |
| 2.7 | Control de la caja de 50 | 613 | caso de 12 completo, salto de folio | ⬜ | | | |
| 2.8 | Caso real (47 kits) como escenario de prueba | — | escenario produce usados sin cobro y casos | ⬜ | | | |
| 2.9 | Documentos: REGLAS_NEGOCIO, MATRIZ_ROLES, DICCIONARIO_DATOS, MODELO_ESTADOS, METRICAS | — | revisión cruzada de nombres y estados | ⬜ | | | |
| 3a | Aplicar 600–604 en **desarrollo** | 600–604 | 5 aplicadas, 23 funciones `kit_*`, 0 kits | ✅ | 2026-12-24 | — | consulta a `pieclinic._rannix_migraciones` |
| 3b | Aplicar 600–604 en **QA2** | 600–604 | 5 aplicadas, 23 funciones `kit_*`, 0 kits | ✅ | 2026-12-24 | — | aplicado por la API con el token del dueño; consulta a `pieclinic._rannix_migraciones` |
| 3c | Producción | — | **solo con confirmación escrita de Roberto** (aún no existe) | ⛔ | | | |

**Criterios de «terminado» de cada fase:** (1) migración idempotente aplicada en QA; (2) prueba transaccional pasa; (3) `node --test src/lib` y `npm run build` pasan; (4) pantalla probada en navegador contra QA cuando la fase tiene UI; (5) tabla actualizada; (6) commit.

**Puntos de parada obligatorios:** antes de fase 2.0 (confirmar con Roberto la forma de rehacer la rama), antes de 2.6 (privacidad: confirmar que hay revisión legal o que solo se simula), y antes de fase 3.

---

## 16. Preguntas abiertas y valores por defecto

| # | Pregunta | Defecto mientras tanto |
|---|---|---|
| Q1 | ¿Qué significa «spp»? ¿Es Servicio preventivo ($390)? | No usar monto del caso real |
| Q2 | Reglas reales de lealtad (puntos, beneficios, topes, transferencia) | Ejemplos de la sección 9, marcados revisables |
| Q3 | Recetas y precios reales por tipo de kit | Ejemplos de la semilla de QA |
| Q4 | Umbral de «usado sin cobro» | 60 minutos |
| Q5 | Impresora térmica y tamaño de etiqueta | A4 3×8 y térmica 50×30 configurable |
| Q6 | Material de etiqueta destructible (compra) | Solo se registra la bandera |
| Q7 | Proveedor de cámaras, conteo en el borde, retención | Datos simulados |
| Q8 | Equipo y cámaras reales, sucursal piloto | Piloto sin definir |
| Q9 | Rama | **Resuelta 2026-12-24:** rehecha desde `origin/main` |
| Q10 | ¿Módulo aparte? | **Resuelta 2026-12-24:** no; es parte del sistema de Podólogos, mismo repositorio. Sin precio en pantallas ni documentos |
| Q11 | Aviso de privacidad redactado por abogado | Texto borrador marcado «no válido legalmente» |
| Q13 | ¿Cuándo se abre a otros roles? | Solo Superadministrador |
| Q12 | Tolerancia de salto de folio y vigencia de puntos | 5 folios; sin vencimiento |

---

## 17. Riesgos

- **Privacidad:** cámaras y datos de salud. Mitigación: solo conteos, aviso visible, revisión legal antes de activar, sin imagen guardada.
- **Fricción operativa:** el podólogo debe escanear. Mitigación: un solo escaneo, móvil primero, comisión solo por servicios registrados.
- **Cobro por fuera con otro kit:** cubierto por el candado 5 (orden de uso) y el cruce de cámara.
- **Rama divergida:** puede arrastrar migraciones ajenas al PR. Mitigación: fase 2.0.
- **Datos de lealtad:** un teléfono compartido mezcla expedientes. Mitigación: código de verificación al portal y titular único.
