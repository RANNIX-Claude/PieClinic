# Pie Firme — RANNIX (producto propio)

## Producto e implementación
**Pie Firme** es el sistema de administración de clínicas de podología (producto RANNIX). Cada clínica cliente es una **implementación** del mismo sistema, aislada por `organizacion_id`.
**Implementación en curso: Pie Clinic** (cliente fundador). Es la única que se aborda aquí; sus formatos reales, flujos, perfiles y documentos viven en `work/PieClinic`. Cuando Pie Clinic quede terminada y probada, se usará como **modelo para replicar** el sistema en otras clínicas: por eso todo lo propio de Pie Clinic (marca, sedes, precios, formatos en papel, catálogos) debe quedar como configuración o datos de la organización, nunca fijo en el código.

SaaS multi-clínica para clínicas de podología: expediente clínico 100 % digital (con impresión fiel a los formatos en papel de Pie Clinic), agenda y citas multi-sede, portal público de reserva y pago sin cuenta, historial, importación de datos con IA, inventario por sucursal, facturación CFDI, y toda la parte administrativa clonada de IRP (gastos, ingresos, estado de resultados, conciliación, fondo revolvente, RH, bitácora, reportes). Lo usan podólogos, recepción y administradores de cada clínica; el paciente no tiene cuenta.

Reglas de negocio: [`REGLAS_NEGOCIO.md`](REGLAS_NEGOCIO.md) (157 reglas; las no confirmadas por el dueño están marcadas «decidido por defecto, revisable»). Requerimiento: [`REQUERIMIENTO.md`](REQUERIMIENTO.md). Esquema: [`docs/CONVENCIONES_ESQUEMA.md`](docs/CONVENCIONES_ESQUEMA.md) y `docs/esquema/*_resumen.md`. Frontend: [`docs/FRONTEND_ARQUITECTURA.md`](docs/FRONTEND_ARQUITECTURA.md) y `docs/frontend/*.md`. Accesos: [`docs/ACCESOS.md`](docs/ACCESOS.md). Pruebas: [`docs/METODOLOGIA_QA.md`](docs/METODOLOGIA_QA.md).

## Estructura publicada
| Ruta | Qué es | Fuente |
|---|---|---|
| `/` | Portal público (botón Iniciar → `/app/`) | `portal/index.html` |
| `/app/` | La aplicación (React Router `basename="/app"`) | `src/` (Vite `base: "/app/"`) |
| `/aud/` | PWA móvil de captura de Control y Auditoría (Etapa 5; `docs/AUDITORIA_ETAPA5.md`) | `auditoria-movil/` (`vite.config.aud.js`, base `/aud/`, `npm run build:aud`) |
Portal del paciente sin sesión dentro de la app: `/app/reservar/:clinica`, `/app/cita/:token`, `/app/sala/:token` (solo RPC `portal_*`).

## Base de datos compartida (BITDATA)
Un solo proyecto Supabase con VARIOS sistemas, cada uno en su esquema. Pie Firme: **`piefirme`** (tablas, vistas `prp_*`, RPC) y **`piefirme_app`** (helpers de seguridad, no expuestos). Buckets privados `pf-expedientes`, `pf-fotos-clinicas`, `pf-documentos`, `pf-comprobantes`, `pf-importaciones`, `pf-logos` (ruta `<organizacion_id>/…`, URL firmada). Nunca tocar `public`, `comercio_cdmx`, `comercio_img` ni `comercio_docs`. El frontend lee de vistas `prp_*` y escribe en tablas base; el cliente usa `db.schema = 'piefirme'` (VITE_DB_SCHEMA) y las funciones de servidor `Accept-Profile/Content-Profile`.
Seguridad: RLS por `organizacion_id` + rol + sede en toda tabla; vistas `security_invoker`; `anon` solo ejecuta las RPC `portal_*` declaradas en `tests/rls.config.json`.

## Módulos del frontend (`src/pages/`)
`clinico/` (pacientes, historia, consulta, fotos, planes, pie diabético, plantillas, quejas, esterilización, CRM) · `comercial/` + `portal/` (agenda, caja, facturación, catálogo y precios, paquetes, portal público) · `finanzas/` (dashboard, resumen semanal, ingresos, gastos, EDR, conciliación, fondo revolvente, cuentas, reportes, bitácora) · `plataforma/` (inventario, compras, proveedores, RH, comisiones, mantenimiento, importación IA, usuarios, configuración, suscripción, asistente, exportación, panel RANNIX). Cada área registra sus rutas en `src/routes/<área>.jsx` y su menú en `src/menu/<área>*.js`.
**Control y Auditoría** (grupo AUDITORÍA del menú, `src/pages/auditoria/`, tablas `ctl_*` en `piefirme`, migraciones 200–282 más las de Etapa 1 en 290–299; PWA móvil en `/aud/`): conteos a ciegas, cierres de turno con doble firma, casos y ajustes autorizados con separación de funciones, custodia (sellos, talonarios, alto valor), servicios ligados a cobro, reportes, tablero del dueño y alertas con techo diario. Etapas 0, 2, 3, 4, 5, 6, 7 y 8 hechas y probadas en QA; la Etapa 1 (precio no editable, cancelaciones con bloqueo y cajón en Caja) está en curso. Especificación: [`docs/AUDITORIA_ESPECIFICACION.md`](docs/AUDITORIA_ESPECIFICACION.md); arquitectura y reglas: [`docs/AUDITORIA_ARQUITECTURA.md`](docs/AUDITORIA_ARQUITECTURA.md); una nota por etapa en `docs/AUDITORIA_ETAPA<n>.md`. Pruebas: `node --test src/lib/auditoria` y `scripts/test-auditoria-*-qa.mjs` (contra QA; NO correr dos suites a la vez: se bloquean por candados compartidos). **Aún no está en producción** (migraciones 200–282 sin aplicar al esquema `pieclinic`); los envíos de alertas son simulados y no hay planificador.

## Roles, cuentas de prueba, móvil, utilerías y warehouse (migración 062)
- Roles de clínica: `administrador`, `podologo`, `recepcion`. **Superadministrador** = perfil `administrador` + fila en `rannix_staff` (RPC `soy_rannix()`; `lib/permisos.js` → `fijarSuperadmin`): opera la clínica como administrador y suma el panel RANNIX. Cuentas de prueba (clave `123456`, solo QA): `a@g.com` superadmin · `m@g.com` administrador · `p@g.com` podólogo · `r@g.com` recepción — `scripts/qa-usuarios-prueba.mjs` (alta y `--quitar`), documentadas en `docs/ACCESOS.md` y visibles en el login salvo `VITE_ENTORNO=prod` (el botón de cada cuenta solo escribe el usuario, la contraseña se teclea; `a@g.com` ya no se ofrece ahí). Permisos verificados en la base con `scripts/verificar-roles.mjs qa`.
- Historial de 12 meses (nov-2025 → oct-2026): semillas `supabase/semillas/E_01…E_04` (E_04 cobra la agenda de p@g.com por mes, con `app.ignorar_cierre` como las demás semillas) con `scripts/cargar-historial.mjs` y `scripts/cargar-semilla.mjs` (idempotentes). Limpieza: `scripts/limpiar-datos-prueba.mjs` (solo organizaciones con `parametros.es_prueba`).
- Móvil por rol: `src/pages/inicio/InicioMovil.jsx` (accesos, cifras y agenda del día por rol) + barra inferior por rol en `MobileShell`; el resto de pantallas son las mismas, responsivas.
- Utilerías (grupo UTILERÍAS, **visible solo para el Superadministrador**; el administrador de la clínica ya no lo ve, capacidad `utilerias.usar`): bitácora, usuarios y roles, catálogos, configuración, **Salud y errores** (`log_errores`, RPC `salud_sistema`), **Datos de prueba** (RPC `resumen_datos`), importar/exportar y **Data warehouse**.
- Data warehouse: vistas `piefirme.dw_dim_*`, `dw_fact_*`, `dw_kpi_*` (solo administradores, paciente anonimizado) + tablero ejecutivo en `/analisis/ejecutivo`. Diccionario: [`docs/DW_DICCIONARIO.md`](docs/DW_DICCIONARIO.md). Exportación: módulo Data warehouse o `scripts/exportar-dw.mjs`.

## Inventario (decisiones del dueño, nov-2026)
- **Conteo inicial** es una pantalla de CAPTURA móvil (`plataforma/inventario/ConteoInicial.jsx`): botón Escanear → hoja con existencia y precio registrados + campos de nueva existencia y nuevo precio → Guardar. Producto nuevo: foto de la caja (OCR en el navegador con tesseract.js, SIN IA) que pone nombre, precio y código sugeridos; botón «Producto sin código» genera un EAN interno. Solo administración fija precios. La existencia entra al inventario al aprobar el conteo.
- Los códigos de proveedor son **alfanuméricos (SKU)**; se dibujan y leen como Code 128 (`Códigos de productos`). `producto_por_codigo` busca por código de barras, SKU y clave alterna.
- **Costos solo para administrador y supervisor** (`inventario.ver_costos`; migraciones 270–271 enmascaran las vistas `prp_*`). Recepción y podología ven solo el precio de lista. Limitación abierta: cinco tablas base siguen legibles con costos por la API.
- **Análisis de inventario** (`/inventario/analisis`, vista `prp_inventario_analisis`): el inventario es uno solo para el grupo de sucursales; solo administrador y supervisor.

## Producción real de Pie Clinic (distinta de QA)
- QA = proyecto Supabase `cruvkwgziksavetxtrvk`, esquema `piefirme` (buckets `pf-`). **Producción = proyecto `esximvxedczymlueyzfb`, esquema `pieclinic` (buckets `pc-`)**, comparte proyecto con otro sistema; sitio https://pieclinic.netlify.app (rama `main` de GitHub, despliegue automático). Ver `PIECLINIC.md`.
- Las migraciones se aplican a producción con: `node scripts/clonar-esquema.mjs pieclinic <carpeta>` y `node --env-file=.env.local scripts/aplicar-por-api.mjs esximvxedczymlueyzfb <carpeta con solo las pendientes> pieclinic` (token `SB_TOKEN` en `.env.local`, nunca en el fuente). Antes se consulta `pieclinic._rannix_migraciones`; **solo con confirmación explícita del dueño** y tras `notify pgrst, 'reload schema'`. Aplicadas hasta la **271** (faltan 280–282 de servicios y las de auditoría 200–260; ver arriba).
- Producción NO debe llevar datos de prueba ni semillas (solo existen en QA). Tiene el catálogo cargado (2,880 productos) y 5 ventas y 2 turnos de prueba del 24-nov que no se pueden borrar sin el procedimiento especial (ventas inmutables).
- Para subir a GitHub solo un cambio sin arrastrar commits locales sin terminar (p. ej. auditoría): `git worktree add` desde `origin/main`, `cherry-pick` y `push HEAD:main`.

## Integraciones (todas en modo SIMULADO hasta que haya llaves; se rotulan en pantalla)
Clip (anticipos), PAC de facturación, IA (importación, dictado, asistente), mensajería (WhatsApp/SMS/correo), video. Adaptadores en `src/lib/adaptadores/`; funciones de servidor en `netlify/functions/` (llaves solo en variables de entorno de Netlify, jamás `VITE_`).

## Comandos
- `node scripts/validar-sql-local.mjs [--semillas]` — aplica todas las migraciones en PGlite (BD desechable), revisa RLS, políticas abiertas, vistas, funciones anon y que nada quede fuera de `piefirme*`.
- `node --test src/lib` — pruebas de la lógica (más de 250).
- `npm run build` — app en `dist/app`, PWA de auditoría en `dist/aud` y portal en `dist/`.
- `npm run migrate:qa -- migraciones/NNN_x.sql` · `npm run test:rls` — cuando exista la base QA (el registro de migraciones vive en `piefirme._rannix_migraciones`).

## Flujo de trabajo y permisos de Claude
Se desarrolla contra QA. Todo cambio de esquema = archivo numerado en `migraciones/` (aplicado primero a QA). Libre: editar, commits locales, probar en QA, leer producción con `SELECT`. Pide confirmación: `git push`, cualquier script `prod`, despliegues. Nunca credenciales de producción en el fuente; `service_role` solo servidor. Quien construye no juzga: `qa-tester` no lee el código.

## Deuda conocida y trampas
- Los nombres de columnas de varias vistas `prp_*` salen de los resúmenes de esquema y falta confirmarlos contra una base real.
- Todo se validó solo en PGlite; falta `test-rls.mjs` contra QA, `/qa-todo` y las llaves externas (Clip, PAC, IA, mensajería, video).
- Los mockups (`docs/mockups`) tienen cifras de ejemplo inconsistentes entre sí (ver `docs/DECISIONES_CONTRADICCIONES.md`); la fuente de verdad son `REGLAS_NEGOCIO.md` y los formatos reales de Pie Clinic.
- `docs/formatos_reales/` contiene fotos de formatos de una clínica: no subir ni compartir fuera del análisis local.
