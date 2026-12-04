-- 336 · Inventario móvil por sucursal · valor de enum del rol «inventarista» (empleado de sucursal que cuenta, fotografía y propone precios).
-- Va solo en su archivo: un valor de enum nuevo no puede usarse en la misma transacción que lo crea. ADITIVA.
alter type piefirme.rol_usuario add value if not exists 'inventarista';
