# Mensajería (migración 530)

Pedido del dueño, 2026-12-22. Sección **MENSAJERÍA** del menú, para todos los roles de la clínica, incluidos supervisor e inventarista. Solo comunica al personal: los avisos a clientes por WhatsApp, SMS o correo son otra cosa y siguen simulados.

| Opción | Ruta | Qué hace |
|---|---|---|
| Chat | `/mensajeria/chat` (`?c=<conversación>`) | Directo entre dos personas, grupos y canales; responder citando, editar (15 min), eliminar (deja la marca), archivos, quién leyó, fijar, silenciar y buscar |
| Mensajes internos | `/mensajeria/mensajes` (`?m=`, `?v=` carpeta) | Con asunto, para y copia, borradores, responder, reenviar, archivar, papelera y acuse de lectura |
| Pantallas con falla | `/mensajeria/fallas` (`?f=`) | Cualquiera reporta la pantalla que falla con su captura; la ven todos, todos comentan y pueden marcar «A mí también me pasa» |

«Reportar esta pantalla» también está en el menú del usuario y en el aviso «Algo salió mal en esta pantalla» (ahí adjunta el detalle del error). El icono del encabezado suma lo pendiente de las tres.

## Quién puede qué
| Acción | Quién |
|---|---|
| Chat directo, mensajes a personas, reportar y comentar fallas | Todos |
| Crear grupos | Administrador, supervisor, encargada |
| Crear canales (toda la clínica, sucursal, puesto) | Administrador |
| Mensaje a toda la clínica o a un puesto | Administrador |
| Mensaje a una sucursal completa | Administrador; supervisor y encargada solo las suyas |
| Cambiar el estado de una falla | Administrador o quien la reportó; resolver exige decir cómo quedó |
| Ver el detalle técnico de una falla | Administrador |

- Un chat directo solo lo leen sus dos personas; **Administración no lo ve**.
- Los miembros de un canal se actualizan solos al cambiar puesto, sucursales o estado del usuario. De un canal no se sale: se silencia.
- Una persona dada de baja deja de entrar y no se le puede escribir. Con la clínica en solo lectura se consulta, pero no se escribe.

## Cómo está hecho
- Todo pasa por funciones `com_*`, `correo_*` y `falla_*` (security definer). Las tablas **no admiten escritura directa**: con las políticas de la 070, quien creaba un chat podía meter a un tercero y el autor mover su mensaje de conversación.
- Lectura por marca de agua (`com_hilo_miembros.leido_hasta`). `com_mensaje_lecturas` queda como historia.
- Los identificadores los genera el equipo: reintentar un envío con mala señal no duplica.
- Archivos en el bucket privado `pf-mensajes` (10 MB; imágenes, PDF, Excel, Word, texto): `<org>/chat/<conversación>/` (miembros), `<org>/correo/<autor>/` (autor y destinatarios), `<org>/falla/<autor>/` (toda la clínica).
- Se actualiza consultando cada pocos segundos (3 s el chat abierto, 20 s los contadores). **No hay notificaciones con la app cerrada.**
- Lógica en `src/lib/comunicacion/reglas.js`; acceso a datos en `datos.js`; pantallas en `src/pages/comunicacion/`; piezas globales en `src/components/comunicacion/`.

## Pruebas
`node scripts/test-comunicacion-local.mjs` (77, base desechable) y `node --test src/lib/comunicacion`.

## Pendiente o sin probar
- «Tomar captura» usa el permiso del navegador para compartir pantalla: solo en computadora y sin probar con una persona. En celular se adjunta la captura.
- No se probó con teléfonos reales ni en las apps instalables `/inv/` y `/aud/`, que no incluyen Mensajería.
- El muro de publicaciones (`feed_*`) sigue sin pantalla.
