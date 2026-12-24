-- Datos FICTICIOS para scripts/vista-local.mjs (solo base local desechable): 2 sucursales, 12 meses de gastos, compras con lotes, 8 personas.
insert into piefirme.organizaciones (id, nombre, estado) values ('11111111-1111-1111-1111-111111111111', 'Clínica de prueba', 'activa');
insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('aaaaaaaa-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'A', 'Sucursal Norte'), ('aaaaaaaa-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'B', 'Sucursal Sur');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000f001', 'local@prueba.test');
insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('00000000-0000-0000-0000-00000000f001', '11111111-1111-1111-1111-111111111111', 'administrador', 'Local', '{}');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000f001', false), set_config('request.jwt.claim.role', 'authenticated', false);
insert into piefirme.proveedores (organizacion_id, clave, nombre, categoria) select '11111111-1111-1111-1111-111111111111', 'P' || n, x, c from (values (1, 'Laboratorio Ficticio', 'insumos'), (2, 'Ortopedia Ejemplo', 'plantillas_ortesis'), (3, 'Papelería de Prueba', 'operacion'), (4, 'Calzado Muestra', 'plantillas_ortesis')) v(n, x, c);
insert into piefirme.productos (organizacion_id, sku, nombre, categoria, tipo, iva_tipo, estado, maneja_lote, maneja_caducidad)
  select '11111111-1111-1111-1111-111111111111', 'SKU-' || n, (array['Crema antimicótica', 'Antibiótico tópico', 'Gasa estéril', 'Venda elástica', 'Plantilla de gel', 'Férula'])[n], case when n < 4 then 'Farmacia' else 'Ortopedia' end, 'venta', 'exento', 'activo', n = 2, n = 2 from generate_series(1, 6) n;
do $$ declare i int; pv uuid; pr record; ls jsonb; begin
  for i in 1..24 loop
    select id into pv from piefirme.proveedores order by clave offset i % 4 limit 1;
    select jsonb_agg(jsonb_build_object('producto_id', id, 'cantidad', 5 + i, 'costo_unitario', 20 + i * 3) || case when categoria = 'Farmacia' then jsonb_build_object('numero_lote', 'L' || (100 + i), 'caducidad', current_date - 40 + i * 17) else '{}'::jsonb end) into ls from (select * from piefirme.productos order by sku offset i % 4 limit 3) x;
    perform piefirme.compra_registrar(jsonb_build_object('sede_id', case when i % 2 = 0 then 'aaaaaaaa-0000-0000-0000-00000000000a' else 'aaaaaaaa-0000-0000-0000-00000000000b' end, 'proveedor_id', pv, 'fecha', current_date - i * 14, 'folio', 'F-' || (1000 + i), 'subtotal', 1000 + i * 90, 'total', 1000 + i * 90, 'fuente', 'manual'), ls);
  end loop; end $$;
insert into piefirme.gastos (organizacion_id, sede_id, fecha, grupo_id, concepto_id, metodo_pago, subtotal, iva, total, proveedor_texto, descripcion, cfdi_uuid, tiene_factura)
  select c.organizacion_id, s.id, (date_trunc('month', current_date) - make_interval(months => m) + interval '4 days')::date, c.grupo_id, c.id, 'transferencia', v, round(v * .16, 2), v + round(v * .16, 2), 'Proveedor de ' || c.nombre, c.nombre || ' del mes', gen_random_uuid()::text, true
    from piefirme.conceptos_gasto c cross join piefirme.sedes s cross join generate_series(0, 11) m cross join lateral (select 700 + (abs(hashtext(c.clave || m || s.clave)) % 9000)::numeric as v) z
   where c.organizacion_id = '11111111-1111-1111-1111-111111111111' and c.clave in ('luz', 'agua', 'renta_local', 'internet', 'telefono', 'limpieza', 'publicidad', 'papeleria');
insert into piefirme.gastos_recurrentes (organizacion_id, sede_id, grupo_id, concepto_id, concepto, monto, frecuencia, dia_del_mes, fecha_inicio, proxima_fecha)
  select c.organizacion_id, 'aaaaaaaa-0000-0000-0000-00000000000a', c.grupo_id, c.id, c.nombre || ' Norte', 4500, 'mensual', 5, current_date - 90, current_date + (case c.clave when 'luz' then -3 when 'renta_local' then 4 else 20 end) from piefirme.conceptos_gasto c where c.organizacion_id = '11111111-1111-1111-1111-111111111111' and c.clave in ('luz', 'renta_local', 'internet');
insert into piefirme.empleados (id, organizacion_id, sede_id, numero_empleado, nombre, apellido_pat, puesto, esquema_contratacion, estado, fecha_ingreso, fecha_nacimiento, salario_periodo, periodicidad_pago)
  select ('88888888-0000-0000-0000-00000000000' || n)::uuid, '11111111-1111-1111-1111-111111111111', (case when n % 2 = 0 then 'aaaaaaaa-0000-0000-0000-00000000000a' else 'aaaaaaaa-0000-0000-0000-00000000000b' end)::uuid, 'E00' || n, 'Persona', 'Ficticia ' || n, (array['podologo', 'recepcion', 'apoyo'])[1 + n % 3], 'nomina', 'activo', current_date - n * 300, date '1980-01-01' + n * 900, 5000 + n * 400, 'quincenal' from generate_series(1, 8) n;
insert into piefirme.asistencia (organizacion_id, sede_id, empleado_id, fecha, hora_entrada, hora_salida, minutos_retardo, estado)
  select e.organizacion_id, e.sede_id, e.id, d::date, case when x < 9 then d + interval '9 hours' + make_interval(mins => x * 4) end, case when x between 1 and 8 then d + interval '18 hours' end, case when x between 6 and 8 then x * 4 else 0 end, case when x >= 9 then 'falta' when x > 5 then 'retardo' else 'presente' end
    from piefirme.empleados e cross join generate_series(current_date - 45, current_date - 1, interval '1 day') d cross join lateral (select abs(hashtext(e.numero_empleado || d::text)) % 10 x) z where extract(isodow from d) < 7;
-- En el sistema los minutos los calcula el proceso de checadas
update piefirme.asistencia set minutos_trabajados = round(extract(epoch from (hora_salida - hora_entrada)) / 60) where hora_salida is not null and hora_entrada is not null;
insert into piefirme.empleado_documentos (organizacion_id, empleado_id, tipo, nombre, storage_path, vence_el)
  select e.organizacion_id, e.id, t, t || '.pdf', e.organizacion_id || '/' || e.id || '/' || t || '.pdf', case when t = 'ine' then current_date + (abs(hashtext(e.numero_empleado)) % 90) - 30 end from piefirme.empleados e cross join unnest(array['contrato', 'ine', 'curp', 'rfc', 'nss', 'comprobante_domicilio']) t where abs(hashtext(e.numero_empleado || t)) % 4 > 0;
insert into piefirme.periodos_nomina (id, organizacion_id, desde, hasta, fecha_pago, estado) select ('66666666-0000-0000-0000-00000000000' || n)::uuid, '11111111-1111-1111-1111-111111111111', d, d + 14, d + 14, 'calculada' from (select n, (date_trunc('month', current_date) - make_interval(months => n))::date d from generate_series(1, 5) n) x;
insert into piefirme.prenomina (organizacion_id, periodo_id, empleado_id, sede_id, esquema_contratacion, dias_trabajados, salario_periodo, comision, imss, isr)
  select e.organizacion_id, p.id, e.id, e.sede_id, e.esquema_contratacion, 15, e.salario_periodo, 300, 150, 420 from piefirme.empleados e cross join piefirme.periodos_nomina p;
update piefirme.periodos_nomina set estado = 'autorizada' where estado = 'calculada';
update piefirme.periodos_nomina set estado = 'pagada' where estado = 'autorizada' and desde < date_trunc('month', current_date) - interval '1 month';
alter table piefirme.periodos_nomina disable trigger t_z_gasto;   -- la más reciente queda como las pagadas antes de la 611
update piefirme.periodos_nomina set estado = 'pagada' where estado = 'autorizada';
alter table piefirme.periodos_nomina enable trigger t_z_gasto;
select piefirme.edr_recalcular(extract(year from d)::int, extract(month from d)::int) from generate_series(date_trunc('year', current_date), current_date, interval '1 month') d;
