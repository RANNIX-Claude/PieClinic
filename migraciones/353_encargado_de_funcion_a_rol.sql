-- 353: «Encargado de sucursal» deja de ser una función de Recepción y pasa a ser un ROL (350). Quien tenía esa función (siendo operario) pasa al rol nuevo;
-- la función se retira de perfiles.funciones (el valor sigue permitido en la restricción por compatibilidad, pero ya no se ofrece en pantalla).
update piefirme.perfiles set rol = 'encargado', funciones = array_remove(funciones, 'encargado')
 where rol = 'operario' and 'encargado' = any (funciones);
update piefirme.perfiles set funciones = array_remove(funciones, 'encargado') where 'encargado' = any (funciones);
