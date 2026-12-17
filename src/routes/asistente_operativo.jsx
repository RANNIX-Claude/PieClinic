// Asistente operativo (lenguaje natural con confirmación; migraciones 440 y 480). Por ahora SOLO el Superadministrador (rol 'rannix');
// cada operación la vuelve a validar la base (asistente_* revisa rol y sucursal; sa_* exige es_rannix()).
import { lazy } from 'react'

export default [
  { path: '/asistente-operativo', element: lazy(() => import('../pages/plataforma/asistente/AsistenteOperativo.jsx')), roles: ['rannix'], titulo: 'Asistente operativo' },
]
