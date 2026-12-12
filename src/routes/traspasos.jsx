// Rutas de la sección TRASPASOS (dic-2026). La pantalla principal /traspasos (solicitar, autorizar, surtir, enviar, recibir y aclarar)
// sigue declarada en pages/plataforma/inventario/rutas.jsx; aquí van el registro por producto y la bandeja de conflictos.
import { lazy } from 'react'
import { rolesCon } from '../lib/permisos'

export default [
  { path: '/traspasos/partidas', element: lazy(() => import('../pages/plataforma/traspasos/TraspasosPartidas.jsx')), roles: [...rolesCon('inventario.ver'), 'supervisor'], titulo: 'Productos traspasados', cap: 'inventario.ver' },
  { path: '/traspasos/conflictos', element: lazy(() => import('../pages/plataforma/traspasos/TraspasosConflicto.jsx')), roles: [...rolesCon('inventario.ver'), 'supervisor'], titulo: 'Traspasos en conflicto', cap: 'inventario.ver' },
]
