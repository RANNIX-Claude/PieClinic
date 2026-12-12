// Consulta completa de productos (dic-2026): solo propietarios (administrador) y supervisora. Ruta propia para no tocar las del clúster de inventario.
import { lazy } from 'react'

export default [
  { path: '/inventario/consulta-completa', element: lazy(() => import('../pages/plataforma/inventario/ConsultaCompleta.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Consulta completa de productos', cap: 'inventario.ver_costos' },
]
