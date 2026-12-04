-- 350: el rol «recepcion» pasa a llamarse «operario» EN LA BASE (decisión del dueño, 2026-12-04) y nace el rol «encargado» (encargado de la sucursal).
-- El valor se renombra aquí; la reescritura de políticas, funciones y datos que citaban 'recepcion' va en 351 (un valor nuevo no se puede usar en la misma transacción que lo crea).
alter type piefirme.rol_usuario rename value 'recepcion' to 'operario';
alter type piefirme.rol_usuario add value if not exists 'encargado';
