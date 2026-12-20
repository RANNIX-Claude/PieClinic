-- 497 · Registro de entrada y salida, FASE 2 (solo la vista): prp_checadas expone la ubicación, la bandera
-- de fuera de zona, la marca de diferida y el sello de cada checada (campos añadidos en la 496).
-- ADITIVA: las columnas anteriores de la vista no cambian de nombre ni de orden; los campos nuevos van al final.
-- Depende de: 051 (prp_checadas original), 496 (columnas nuevas de checadas).

create or replace view piefirme.prp_checadas with (security_invoker = true) as
select c.id, c.organizacion_id, c.sede_id, c.empleado_id, c.operacion, c.fecha_hora, c.fecha, c.origen, c.notas,
       coalesce(e.numero_empleado, c.numero_empleado_ext) as numero_empleado,
       coalesce(trim(concat_ws(' ', e.nombre, e.apellido_pat, e.apellido_mat)), '(sin empleado)') as nombre_completo,
       c.latitud, c.longitud, c.precision_gps_m, c.distancia_m, c.sin_ubicacion, c.fuera_de_zona,
       c.diferida, c.capturada_en, c.sellada
  from piefirme.checadas c
  left join piefirme.empleados e on e.id = c.empleado_id;

notify pgrst, 'reload schema';
