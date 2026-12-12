-- 398 · Data warehouse: una estrella por tema (ventas, compras, inventario, traspasos, recursos humanos).
-- Amplía la migración 062 SIN romper nada: las vistas existentes solo ganan columnas al final; todo lo demás es nuevo.
-- Mismas reglas del warehouse: vistas security_invoker, solo administración (es_admin) + RLS por clínica, paciente anonimizado,
-- zona America/Mexico_City, llave de tiempo fecha_key = AAAAMMDD, tableros materializados en tablas dw_kpi_* que refresca dw_refrescar().
-- Depende de: 062, 076, 331, 371, 041, 327, 050-052, 064.
-- Nota de modelo: el sistema no tiene una tabla de «fabricantes» separada; la marca del producto (productos.marca) hace de fabricante y se
-- modela como dimensión dw_dim_marca. La «línea de producto» es el departamento (productos.departamento_id) o, si no tiene, productos.categoria (dw_dim_linea); se lleva como texto `linea`.
set search_path = piefirme, piefirme_app, extensions;

-- Re-aplicable: se retiran primero los objetos nuevos de esta migración (las vistas de la 062 solo se reemplazan y ganan columnas al final).
drop view if exists piefirme.dw_kpi_resumen_temas cascade;
drop table if exists piefirme.dw_kpi_compras_mes, piefirme.dw_kpi_proveedor_mes, piefirme.dw_kpi_ventas_linea_mes, piefirme.dw_kpi_inventario_rotacion,
                     piefirme.dw_kpi_traspasos_mes, piefirme.dw_kpi_rh_mes cascade;
drop view if exists piefirme.dw_calc_kpi_compras_mes, piefirme.dw_calc_kpi_proveedor_mes, piefirme.dw_calc_kpi_ventas_linea_mes,
                    piefirme.dw_calc_kpi_inventario_rotacion, piefirme.dw_calc_kpi_traspasos_mes, piefirme.dw_calc_kpi_rh_mes cascade;
drop view if exists piefirme.dw_dim_linea, piefirme.dw_fact_compras_oc, piefirme.dw_fact_recepciones, piefirme.dw_fact_compras_documentos,
                    piefirme.dw_fact_conteos, piefirme.dw_fact_mermas, piefirme.dw_fact_traspasos cascade;

-- ═════════════════════════════ DIMENSIONES NUEVAS Y AMPLIADAS ═════════════════════════════
-- Producto: ahora con línea, tipo de producto, modelo/color/talla, unidades y margen objetivo (columnas nuevas al final).
create or replace view piefirme.dw_dim_producto with (security_invoker = true) as
select p.id as producto_id, p.organizacion_id, p.sku, p.nombre, p.categoria, p.marca, p.tipo, p.costo_promedio, p.estado,
       p.departamento_id as linea_id, coalesce(dp.nombre, p.categoria) as linea, p.tipo_producto_id, tp.nombre as tipo_producto,
       p.modelo_id, p.modelo, p.color, p.talla, p.unidad_compra, p.unidad_venta, p.margen_objetivo_pct, p.codigo_barras,
       (p.provisional_en is not null) as es_provisional
  from piefirme.productos p
  left join piefirme.departamentos dp on dp.id = p.departamento_id
  left join piefirme.tipos_producto tp on tp.id = p.tipo_producto_id
 where (select piefirme_app.es_admin());

-- Proveedor: condiciones comerciales al final.
create or replace view piefirme.dw_dim_proveedor with (security_invoker = true) as
select p.id as proveedor_id, p.organizacion_id, p.clave, p.nombre, p.categoria, p.es_laboratorio, p.activo, p.dias_credito,
       p.razon_social, p.rfc, p.dias_entrega, p.anticipo_pct
  from piefirme.proveedores p where (select piefirme_app.es_admin());

-- Línea de producto = departamento si existe; si no, la categoría del producto (así se captura hoy el catálogo).
create or replace view piefirme.dw_dim_linea with (security_invoker = true) as
select p.organizacion_id, coalesce(d.nombre, p.categoria, 'Sin línea') as linea, count(*) as productos, count(*) filter (where p.estado = 'activo') as productos_activos,
       count(distinct p.marca) as marcas
  from piefirme.productos p left join piefirme.departamentos d on d.id = p.departamento_id
 where (select piefirme_app.es_admin())
 group by 1, 2;

create or replace view piefirme.dw_dim_tipo_producto with (security_invoker = true) as
select t.id as tipo_producto_id, t.organizacion_id, t.nombre, t.orden, t.activo
  from piefirme.tipos_producto t where (select piefirme_app.es_admin());

-- Marca = fabricante (el sistema no distingue). Una fila por marca con su peso en el catálogo.
create or replace view piefirme.dw_dim_marca with (security_invoker = true) as
select p.organizacion_id, p.marca, count(*) as productos, count(*) filter (where p.estado = 'activo') as productos_activos,
       count(distinct coalesce(p.departamento_id::text, p.categoria)) as lineas
  from piefirme.productos p
 where p.marca is not null and btrim(p.marca) <> '' and (select piefirme_app.es_admin())
 group by 1, 2;

create or replace view piefirme.dw_dim_modelo with (security_invoker = true) as
select m.id as modelo_id, m.organizacion_id, m.codigo, m.nombre, m.marca, m.categoria as linea, m.tipo, m.estado, m.precio_base,
       (select count(*) from piefirme.productos p where p.modelo_id = m.id) as variantes
  from piefirme.producto_modelos m where (select piefirme_app.es_admin());

-- Empleado (RH): sin CURP, RFC, NSS, banco ni domicilio; solo atributos de análisis.
create or replace view piefirme.dw_dim_empleado with (security_invoker = true) as
select e.id as empleado_id, e.organizacion_id, e.sede_id, e.numero_empleado,
       trim(e.nombre || ' ' || coalesce(e.apellido_pat, '')) as nombre, e.puesto, e.esquema_contratacion, e.estado, e.tipo_jornada, e.periodicidad_pago,
       e.fecha_ingreso, e.fecha_baja, e.motivo_baja,
       case when e.fecha_ingreso is null then null
            else round((extract(epoch from (coalesce(e.fecha_baja, current_date)::timestamp - e.fecha_ingreso::timestamp)) / 86400 / 30.4375)::numeric, 1) end as antiguedad_meses
  from piefirme.empleados e where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · VENTAS (ampliado) ═════════════════════════════
-- Se añade línea, marca y costo estimado (costo promedio vigente × cantidad) para medir margen por línea y marca.
create or replace view piefirme.dw_fact_ventas with (security_invoker = true) as
select l.id as linea_id, v.id as venta_id, v.organizacion_id, v.sede_id, l.servicio_id, l.producto_id, v.paciente_id, v.podologo_id, v.cajero_id,
       to_char(coalesce(v.cobrada_en, v.created_at) at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key,
       (coalesce(v.cobrada_en, v.created_at) at time zone 'America/Mexico_City')::date as fecha,
       l.tipo, v.origen, v.estado, l.cantidad, l.importe_bruto, l.descuento, l.importe, l.base_neta, l.iva_monto,
       p.departamento_id as producto_linea_id, p.marca as producto_marca,
       case when l.tipo = 'producto' then round(l.cantidad * coalesce(p.costo_promedio, 0), 2) end as costo_estimado,
       case when l.tipo = 'producto' then round(l.base_neta - l.cantidad * coalesce(p.costo_promedio, 0), 2) end as margen_estimado,
       coalesce(dp.nombre, p.categoria) as producto_linea
  from piefirme.venta_lineas l join piefirme.ventas v on v.id = l.venta_id
  left join piefirme.productos p on p.id = l.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where v.estado not in ('por_cobrar', 'cancelada') and (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · COMPRAS ═════════════════════════════
-- Orden de compra, una fila por renglón. Pendiente = pedido − recibido. Variación de costo contra el último costo conocido.
create or replace view piefirme.dw_fact_compras_oc with (security_invoker = true) as
select l.id as oc_linea_id, o.id as oc_id, o.folio, o.organizacion_id, o.sede_id, o.proveedor_id, l.producto_id, coalesce(dp.nombre, p.categoria) as linea, p.marca,
       to_char(o.fecha, 'YYYYMMDD')::int as fecha_key, o.fecha, o.entrega_esperada, o.estado, o.estado_pago, o.dias_credito,
       l.cantidad, coalesce(l.cantidad_recibida, 0) as cantidad_recibida, greatest(l.cantidad - coalesce(l.cantidad_recibida, 0), 0) as cantidad_pendiente,
       l.costo_unitario, l.ultimo_costo, l.base_neta, l.iva_monto, l.importe,
       case when coalesce(l.ultimo_costo, 0) > 0 then round(100.0 * (l.costo_unitario - l.ultimo_costo) / l.ultimo_costo, 1) end as variacion_costo_pct,
       round(greatest(l.cantidad - coalesce(l.cantidad_recibida, 0), 0) * l.costo_unitario, 2) as importe_pendiente
  from piefirme.oc_lineas l
  join piefirme.ordenes_compra o on o.id = l.oc_id
  left join piefirme.productos p on p.id = l.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where o.estado <> 'cancelada' and (select piefirme_app.es_admin());

-- Recepción de mercancía, una fila por renglón recibido. Mide cumplimiento del proveedor (días contra la fecha esperada) y costo real contra lo pedido.
create or replace view piefirme.dw_fact_recepciones with (security_invoker = true) as
select rl.id as recepcion_linea_id, r.id as recepcion_id, r.folio, r.organizacion_id, r.sede_id, o.proveedor_id, rl.producto_id, coalesce(dp.nombre, p.categoria) as linea, p.marca,
       to_char(r.fecha, 'YYYYMMDD')::int as fecha_key, r.fecha, r.estado, o.id as oc_id, o.entrega_esperada,
       rl.cantidad_recibida, rl.costo_real, l.costo_unitario as costo_oc,
       round(rl.cantidad_recibida * coalesce(rl.costo_real, 0), 2) as importe_recibido,
       case when coalesce(l.costo_unitario, 0) > 0 and rl.costo_real is not null then round(100.0 * (rl.costo_real - l.costo_unitario) / l.costo_unitario, 1) end as variacion_costo_pct,
       (r.fecha - o.fecha) as dias_desde_oc,
       case when o.entrega_esperada is not null then (r.fecha - o.entrega_esperada) end as dias_vs_esperada,
       case when o.entrega_esperada is not null then (r.fecha <= o.entrega_esperada) end as a_tiempo
  from piefirme.recepcion_lineas rl
  join piefirme.recepciones r on r.id = rl.recepcion_id
  left join piefirme.oc_lineas l on l.id = rl.oc_linea_id
  left join piefirme.ordenes_compra o on o.id = r.oc_id
  left join piefirme.productos p on p.id = rl.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where (select piefirme_app.es_admin());

-- Compras capturadas por documento (factura/nota de proveedor, importadas o manuales): renglón por renglón.
create or replace view piefirme.dw_fact_compras_documentos with (security_invoker = true) as
select g.id as renglon_id, d.id as documento_id, d.organizacion_id, d.sede_id, d.proveedor_id, g.producto_id, coalesce(dp.nombre, p.categoria) as linea, p.marca,
       to_char(d.fecha, 'YYYYMMDD')::int as fecha_key, d.fecha, d.serie, d.folio, d.uuid_fiscal, d.fuente,
       g.cantidad, g.costo_unitario, coalesce(g.descuento, 0) as descuento, g.importe
  from piefirme.compras_renglones g
  join piefirme.compras_documentos d on d.id = g.documento_id
  left join piefirme.productos p on p.id = g.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · INVENTARIO ═════════════════════════════
create or replace view piefirme.dw_fact_inventario_mov with (security_invoker = true) as
select m.id as movimiento_id, m.organizacion_id, m.sede_id, m.producto_id, to_char(m.fecha at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key,
       (m.fecha at time zone 'America/Mexico_City')::date as fecha, m.tipo, m.cantidad, m.costo_unitario, m.costo_total,
       p.departamento_id as linea_id, p.marca, m.referencia_tipo, m.referencia_folio, coalesce(dp.nombre, p.categoria) as linea
  from piefirme.movimientos_inventario m left join piefirme.productos p on p.id = m.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_existencias with (security_invoker = true) as
select i.id as existencia_id, i.organizacion_id, i.sede_id, i.producto_id, i.existencia, i.minimo, i.maximo, p.costo_promedio,
       round(i.existencia * coalesce(p.costo_promedio, 0), 2) as valuacion, (i.existencia < i.minimo) as bajo_minimo,
       p.departamento_id as linea_id, p.marca, (i.existencia > coalesce(i.maximo, 1e12)) as sobre_maximo,
       coalesce(dp.nombre, p.categoria) as linea
  from piefirme.inventario_sede i join piefirme.productos p on p.id = i.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id where (select piefirme_app.es_admin());

-- Conteos físicos: esperado contra contado, con valor del ajuste a costo promedio.
create or replace view piefirme.dw_fact_conteos with (security_invoker = true) as
select cl.id as conteo_linea_id, c.id as conteo_id, c.folio, c.organizacion_id, c.sede_id, cl.producto_id, coalesce(dp.nombre, p.categoria) as linea, p.marca,
       to_char(c.fecha, 'YYYYMMDD')::int as fecha_key, c.fecha, c.estado, cl.esperado, cl.contado, coalesce(cl.ajuste, 0) as ajuste,
       round(abs(coalesce(cl.ajuste, 0)) * coalesce(p.costo_promedio, 0), 2) as valor_ajuste_abs,
       round(coalesce(cl.ajuste, 0) * coalesce(p.costo_promedio, 0), 2) as valor_ajuste
  from piefirme.conteo_lineas cl
  join piefirme.conteos_fisicos c on c.id = cl.conteo_id
  left join piefirme.productos p on p.id = cl.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where (select piefirme_app.es_admin());

-- Mermas (merma, caducidad, daño, reclamación de traspaso) con su costo.
create or replace view piefirme.dw_fact_mermas with (security_invoker = true) as
select m.id as merma_id, m.folio, m.organizacion_id, m.sede_id, m.producto_id, coalesce(dp.nombre, p.categoria) as linea, p.marca,
       to_char(m.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (m.created_at at time zone 'America/Mexico_City')::date as fecha,
       m.tipo, m.motivo, m.estado, coalesce(m.es_reclamacion, false) as es_reclamacion, abs(m.cantidad) as cantidad,
       coalesce(abs(mi.costo_total), round(abs(m.cantidad) * coalesce(p.costo_promedio, 0), 2)) as costo_total
  from piefirme.mermas m
  left join piefirme.productos p on p.id = m.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
  left join piefirme.movimientos_inventario mi on mi.id = m.movimiento_id
 where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · TRASPASOS ═════════════════════════════
-- Una fila por partida. Diferencia = enviado − recibido (solo cuando ya se recibió). Tránsito en días entre envío y recepción.
create or replace view piefirme.dw_fact_traspasos with (security_invoker = true) as
select tl.id as traspaso_linea_id, t.id as traspaso_id, t.folio, t.organizacion_id, t.sede_origen_id, t.sede_destino_id, tl.producto_id,
       coalesce(dp.nombre, p.categoria) as linea, p.marca,
       to_char(coalesce(t.fecha_envio, (t.created_at at time zone 'America/Mexico_City')::date), 'YYYYMMDD')::int as fecha_key,
       coalesce(t.fecha_envio, (t.created_at at time zone 'America/Mexico_City')::date) as fecha, t.estado,
       tl.cantidad_enviada, tl.cantidad_recibida, tl.costo_unitario,
       case when t.estado in ('recibido_completo', 'recibido_con_diferencias') then tl.cantidad_enviada - coalesce(tl.cantidad_recibida, 0) end as cantidad_diferencia,
       round(tl.cantidad_enviada * coalesce(tl.costo_unitario, 0), 2) as valor_enviado,
       case when t.estado in ('recibido_completo', 'recibido_con_diferencias')
            then round((tl.cantidad_enviada - coalesce(tl.cantidad_recibida, 0)) * coalesce(tl.costo_unitario, 0), 2) end as valor_diferencia,
       case when t.recibido_en is not null and t.enviado_en is not null then round((extract(epoch from t.recibido_en - t.enviado_en) / 86400)::numeric, 1) end as dias_transito
  from piefirme.traspaso_lineas tl
  join piefirme.traspasos t on t.id = tl.traspaso_id
  left join piefirme.productos p on p.id = tl.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · RECURSOS HUMANOS ═════════════════════════════
create or replace view piefirme.dw_fact_asistencia with (security_invoker = true) as
select a.id as asistencia_id, a.organizacion_id, a.sede_id, a.empleado_id, to_char(a.fecha, 'YYYYMMDD')::int as fecha_key, a.fecha, a.estado,
       coalesce(a.minutos_trabajados, 0) as minutos_trabajados, coalesce(a.minutos_retardo, 0) as minutos_retardo,
       (a.estado = 'falta')::int as faltas, (a.estado = 'retardo')::int as retardos, (a.estado in ('presente', 'retardo'))::int as dias_trabajados
  from piefirme.asistencia a where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_vacaciones with (security_invoker = true) as
select v.id as vacacion_id, v.organizacion_id, v.sede_id, v.empleado_id, to_char(v.fecha_inicio, 'YYYYMMDD')::int as fecha_key, v.fecha_inicio, v.fecha_fin,
       v.anio, v.estado, v.dias, coalesce(v.monto, 0) as monto, coalesce(v.prima, 0) as prima
  from piefirme.vacaciones_detalle v where (select piefirme_app.es_admin());

-- Prenómina por empleado y periodo: percepciones, deducciones y neto.
create or replace view piefirme.dw_fact_nomina with (security_invoker = true) as
select n.id as prenomina_id, n.organizacion_id, n.sede_id, n.empleado_id, n.periodo_id, to_char(pe.fecha_pago, 'YYYYMMDD')::int as fecha_key, pe.fecha_pago as fecha,
       pe.desde, pe.hasta, pe.periodicidad, pe.estado as estado_periodo, n.esquema_contratacion, n.dias_trabajados,
       coalesce(n.salario_periodo, 0) as salario_periodo, coalesce(n.comision, 0) as comision, coalesce(n.bono, 0) as bono,
       coalesce(n.percepcion_total, 0) as percepcion_total, coalesce(n.deduccion_total, 0) as deduccion_total,
       coalesce(n.imss, 0) as imss, coalesce(n.isr, 0) as isr, coalesce(n.neto, 0) as neto
  from piefirme.prenomina n join piefirme.periodos_nomina pe on pe.id = n.periodo_id
 where (select piefirme_app.es_admin());

-- Altas y bajas de personal (una fila por evento) para medir rotación.
create or replace view piefirme.dw_fact_movimiento_personal with (security_invoker = true) as
select e.id as empleado_id, e.organizacion_id, e.sede_id, 'alta'::text as evento, to_char(e.fecha_ingreso, 'YYYYMMDD')::int as fecha_key, e.fecha_ingreso as fecha,
       e.puesto, null::text as motivo, 1 as altas, 0 as bajas
  from piefirme.empleados e where e.fecha_ingreso is not null and (select piefirme_app.es_admin())
union all
select e.id, e.organizacion_id, e.sede_id, 'baja', to_char(e.fecha_baja, 'YYYYMMDD')::int, e.fecha_baja, e.puesto, e.motivo_baja, 0, 1
  from piefirme.empleados e where e.fecha_baja is not null and (select piefirme_app.es_admin());

-- Dónde trabajó cada persona cada día cuando se le asignó una sede distinta (cobertura y rotación entre sucursales).
create or replace view piefirme.dw_fact_asignaciones with (security_invoker = true) as
select a.id as asignacion_id, a.organizacion_id, a.sede_id, a.empleado_id, to_char(a.fecha, 'YYYYMMDD')::int as fecha_key, a.fecha, a.origen
  from piefirme.empleado_asignaciones a where (select piefirme_app.es_admin());

-- ═════════════════════════════ TABLEROS POR TEMA (cálculo; se materializan en dw_kpi_*) ═════════════════════════════
-- COMPRAS · proveedor × línea × marca × sede × mes
create or replace view piefirme.dw_calc_kpi_compras_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, f.proveedor_id, coalesce(pr.nombre, 'Sin proveedor') as proveedor, coalesce(f.linea, 'Sin línea') as linea,
       coalesce(f.marca, 'Sin marca') as marca, to_char(f.fecha, 'YYYY-MM') as anio_mes,
       count(distinct f.oc_id) as ordenes, sum(f.cantidad) as unidades_pedidas, sum(f.cantidad_recibida) as unidades_recibidas,
       round(sum(f.base_neta), 2) as importe_ordenado, round(sum(f.importe_pendiente), 2) as importe_pendiente,
       round(100.0 * sum(f.cantidad_recibida) / nullif(sum(f.cantidad), 0), 1) as pct_surtido,
       round(avg(f.variacion_costo_pct), 1) as variacion_costo_prom_pct
  from piefirme.dw_fact_compras_oc f
  left join piefirme.proveedores pr on pr.id = f.proveedor_id

 group by 1, 2, 3, 4, 5, 6, 7;

-- COMPRAS · desempeño del proveedor: cumplimiento de entrega y costo real, proveedor × sede × mes
create or replace view piefirme.dw_calc_kpi_proveedor_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, f.proveedor_id, coalesce(pr.nombre, 'Sin proveedor') as proveedor, to_char(f.fecha, 'YYYY-MM') as anio_mes,
       count(distinct f.recepcion_id) as recepciones, sum(f.cantidad_recibida) as unidades_recibidas, round(sum(f.importe_recibido), 2) as importe_recibido,
       round(avg(f.dias_desde_oc), 1) as dias_promedio_entrega,
       round(100.0 * count(*) filter (where f.a_tiempo) / nullif(count(*) filter (where f.a_tiempo is not null), 0), 1) as pct_a_tiempo,
       round(avg(f.variacion_costo_pct), 1) as variacion_costo_prom_pct
  from piefirme.dw_fact_recepciones f
  left join piefirme.proveedores pr on pr.id = f.proveedor_id
 group by 1, 2, 3, 4, 5;

-- VENTAS · línea × marca × sede × mes (solo producto: unidades, venta, costo, margen)
create or replace view piefirme.dw_calc_kpi_ventas_linea_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, coalesce(f.producto_linea, 'Sin línea') as linea, coalesce(f.producto_marca, 'Sin marca') as marca,
       to_char(f.fecha, 'YYYY-MM') as anio_mes, count(distinct f.venta_id) as tickets, sum(f.cantidad) as unidades,
       round(sum(f.base_neta), 2) as ventas, round(sum(f.descuento), 2) as descuentos, round(sum(f.costo_estimado), 2) as costo, round(sum(f.margen_estimado), 2) as margen,
       round(100.0 * sum(f.margen_estimado) / nullif(sum(f.base_neta), 0), 1) as margen_pct
  from piefirme.dw_fact_ventas f

 where f.tipo = 'producto'
 group by 1, 2, 3, 4, 5;

-- INVENTARIO · sede × línea: valuación, cobertura, rotación y mermas. Ventas de los últimos 90 días contra la existencia actual.
create or replace view piefirme.dw_calc_kpi_inventario_rotacion with (security_invoker = true) as
with ex as (
  select organizacion_id, sede_id, coalesce(linea, 'Sin línea') as linea, count(*) as productos, sum(existencia) as existencia, sum(valuacion) as valuacion,
         count(*) filter (where bajo_minimo) as bajo_minimo, count(*) filter (where sobre_maximo) as sobre_maximo
    from piefirme.dw_fact_existencias group by 1, 2, 3),
 vt as (
  select organizacion_id, sede_id, coalesce(producto_linea, 'Sin línea') as linea, sum(cantidad) as unidades_90d, sum(costo_estimado) as costo_90d, count(distinct producto_id) as productos_con_venta
    from piefirme.dw_fact_ventas where tipo = 'producto' and fecha >= current_date - 90 group by 1, 2, 3),
 mm as (
  select organizacion_id, sede_id, coalesce(linea, 'Sin línea') as linea, sum(costo_total) as merma_90d
    from piefirme.dw_fact_mermas where fecha >= current_date - 90 and estado <> 'rechazada' group by 1, 2, 3)
select ex.organizacion_id, ex.sede_id, ex.linea, ex.productos, round(ex.existencia, 1) as existencia,
       round(ex.valuacion, 2) as valuacion, ex.bajo_minimo, ex.sobre_maximo, coalesce(vt.unidades_90d, 0) as unidades_vendidas_90d,
       round(coalesce(vt.costo_90d, 0), 2) as costo_vendido_90d, ex.productos - coalesce(vt.productos_con_venta, 0) as productos_sin_venta_90d,
       round(coalesce(vt.costo_90d, 0) * (365.0 / 90) / nullif(ex.valuacion, 0), 2) as rotacion_anual,
       round(ex.existencia / nullif(coalesce(vt.unidades_90d, 0) / 90.0, 0), 0) as dias_cobertura,
       round(coalesce(mm.merma_90d, 0), 2) as merma_90d
  from ex
  left join vt on vt.organizacion_id = ex.organizacion_id and vt.sede_id = ex.sede_id and vt.linea = ex.linea
  left join mm on mm.organizacion_id = ex.organizacion_id and mm.sede_id = ex.sede_id and mm.linea = ex.linea
;

-- TRASPASOS · origen × destino × mes (solo envíos reales: sin borradores ni cancelados)
create or replace view piefirme.dw_calc_kpi_traspasos_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_origen_id, f.sede_destino_id, to_char(f.fecha, 'YYYY-MM') as anio_mes,
       count(distinct f.traspaso_id) as traspasos, count(*) as partidas, sum(f.cantidad_enviada) as unidades_enviadas, sum(f.cantidad_recibida) as unidades_recibidas,
       coalesce(sum(f.cantidad_diferencia) filter (where f.cantidad_diferencia <> 0), 0) as unidades_diferencia,
       round(sum(f.valor_enviado), 2) as valor_enviado, round(coalesce(sum(f.valor_diferencia), 0), 2) as valor_diferencia,
       round(avg(f.dias_transito), 1) as dias_transito_prom,
       round(100.0 * count(distinct f.traspaso_id) filter (where f.estado = 'recibido_con_diferencias') / nullif(count(distinct f.traspaso_id) filter (where f.estado in ('recibido_completo', 'recibido_con_diferencias')), 0), 1) as pct_con_diferencias
  from piefirme.dw_fact_traspasos f
 where f.estado not in ('borrador', 'cancelado')
 group by 1, 2, 3, 4;

-- RECURSOS HUMANOS · sede × mes: plantilla, rotación, asistencia, vacaciones y costo de nómina
create or replace view piefirme.dw_calc_kpi_rh_mes with (security_invoker = true) as
with meses as (
  select distinct anio_mes, (to_date(anio_mes || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date as fin_mes
    from piefirme.dw_dim_tiempo where fecha between date '2025-01-01' and current_date),
 grid as (select s.organizacion_id, s.sede_id, m.anio_mes, m.fin_mes from piefirme.dw_dim_sede s cross join meses m),
 pl as (
  select g.organizacion_id, g.sede_id, g.anio_mes, count(*) as plantilla
    from grid g join piefirme.dw_dim_empleado e on e.organizacion_id = g.organizacion_id and e.sede_id = g.sede_id
     and e.fecha_ingreso <= g.fin_mes and (e.fecha_baja is null or e.fecha_baja > g.fin_mes)
   group by 1, 2, 3),
 mv as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, sum(altas) as altas, sum(bajas) as bajas from piefirme.dw_fact_movimiento_personal group by 1, 2, 3),
 asi as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, sum(minutos_trabajados) as minutos, sum(minutos_retardo) as retardo_min,
                sum(faltas) as faltas, sum(retardos) as retardos, sum(dias_trabajados) as dias_trabajados
           from piefirme.dw_fact_asistencia group by 1, 2, 3),
 vac as (select organizacion_id, sede_id, to_char(fecha_inicio, 'YYYY-MM') as anio_mes, sum(dias) as dias_vacaciones
           from piefirme.dw_fact_vacaciones where estado in ('autorizada', 'tomada') group by 1, 2, 3),
 nom as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, sum(percepcion_total) as percepciones, sum(neto) as neto, sum(comision) as comisiones
           from piefirme.dw_fact_nomina group by 1, 2, 3),
 ing as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes,
                sum(importe) filter (where not es_reembolso) - coalesce(sum(importe) filter (where es_reembolso), 0) as ingresos
           from piefirme.dw_fact_ingresos group by 1, 2, 3)
select g.organizacion_id, g.sede_id, g.anio_mes, coalesce(pl.plantilla, 0) as plantilla, coalesce(mv.altas, 0) as altas, coalesce(mv.bajas, 0) as bajas,
       round(100.0 * coalesce(mv.bajas, 0) / nullif(pl.plantilla, 0), 1) as rotacion_pct,
       round(coalesce(asi.minutos, 0) / 60.0, 1) as horas_trabajadas, coalesce(asi.dias_trabajados, 0) as dias_trabajados,
       coalesce(asi.faltas, 0) as faltas, coalesce(asi.retardos, 0) as retardos, coalesce(asi.retardo_min, 0) as minutos_retardo,
       round(100.0 * coalesce(asi.faltas, 0) / nullif(coalesce(asi.faltas, 0) + coalesce(asi.dias_trabajados, 0), 0), 1) as ausentismo_pct,
       coalesce(vac.dias_vacaciones, 0) as dias_vacaciones,
       round(coalesce(nom.percepciones, 0), 2) as nomina_percepciones, round(coalesce(nom.neto, 0), 2) as nomina_neto, round(coalesce(nom.comisiones, 0), 2) as nomina_comisiones,
       round(100.0 * coalesce(nom.percepciones, 0) / nullif(ing.ingresos, 0), 1) as nomina_pct_ingresos
  from grid g
  left join pl on (pl.organizacion_id, pl.sede_id, pl.anio_mes) = (g.organizacion_id, g.sede_id, g.anio_mes)
  left join mv on (mv.organizacion_id, mv.sede_id, mv.anio_mes) = (g.organizacion_id, g.sede_id, g.anio_mes)
  left join asi on (asi.organizacion_id, asi.sede_id, asi.anio_mes) = (g.organizacion_id, g.sede_id, g.anio_mes)
  left join vac on (vac.organizacion_id, vac.sede_id, vac.anio_mes) = (g.organizacion_id, g.sede_id, g.anio_mes)
  left join nom on (nom.organizacion_id, nom.sede_id, nom.anio_mes) = (g.organizacion_id, g.sede_id, g.anio_mes)
  left join ing on (ing.organizacion_id, ing.sede_id, ing.anio_mes) = (g.organizacion_id, g.sede_id, g.anio_mes)
 where coalesce(pl.plantilla, 0) + coalesce(mv.altas, 0) + coalesce(mv.bajas, 0) + coalesce(asi.minutos, 0) + coalesce(nom.percepciones, 0) > 0;

-- ═════════════════════════════ INSTANTÁNEAS (tablas dw_kpi_* nuevas) ═════════════════════════════
do $$
declare n text;
begin
  foreach n in array array['compras_mes', 'proveedor_mes', 'ventas_linea_mes', 'inventario_rotacion', 'traspasos_mes', 'rh_mes'] loop
    execute format('create table if not exists piefirme.dw_kpi_%s (like piefirme.dw_calc_kpi_%s)', n, n);
    execute format('alter table piefirme.dw_kpi_%s enable row level security', n);
    execute format('drop policy if exists dw_sel on piefirme.dw_kpi_%s', n);
    execute format('create policy dw_sel on piefirme.dw_kpi_%s for select to authenticated using (organizacion_id = piefirme_app.org_id() and (select piefirme_app.es_admin()))', n);
    execute format('revoke all on piefirme.dw_kpi_%s from anon', n);
    execute format('revoke insert, update, delete, truncate on piefirme.dw_kpi_%s from authenticated', n);
    execute format('revoke all on piefirme.dw_calc_kpi_%s from authenticated, anon', n);
  end loop;
end $$;

-- Refresco: ahora recalcula los 14 tableros (los 8 de la 062 y los 6 nuevos).
create or replace function piefirme.dw_refrescar() returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare o uuid := piefirme_app.org_id(); n text; c bigint; r jsonb := '{}'::jsonb;
begin
  if o is null or not piefirme_app.es_admin() then raise exception 'Solo administración'; end if;
  foreach n in array array['mensual_sede', 'servicio_mes', 'producto_mes', 'podologo_mes', 'metodo_pago_mes', 'gasto_grupo_mes', 'inventario', 'pacientes',
                           'compras_mes', 'proveedor_mes', 'ventas_linea_mes', 'inventario_rotacion', 'traspasos_mes', 'rh_mes'] loop
    execute format('delete from piefirme.dw_kpi_%s where organizacion_id = $1', n) using o;
    execute format('insert into piefirme.dw_kpi_%s select * from piefirme.dw_calc_kpi_%s where organizacion_id = $1', n, n) using o;
    get diagnostics c = row_count;
    r := r || jsonb_build_object(n, c);
  end loop;
  insert into piefirme.dw_actualizacion (organizacion_id, actualizado_en, actualizado_por, filas) values (o, now(), auth.uid(), r)
  on conflict (organizacion_id) do update set actualizado_en = now(), actualizado_por = auth.uid(), filas = excluded.filas;
  return r;
end $$;
revoke all on function piefirme.dw_refrescar() from public, anon;
grant execute on function piefirme.dw_refrescar() to authenticated;

-- ═════════════════════════════ RESUMEN EJECUTIVO POR TEMA ═════════════════════════════
-- Una fila por métrica: mes en curso contra mes anterior y acumulado del año, con el tema al que pertenece (tarjetas de dirección).
create or replace view piefirme.dw_kpi_resumen_temas with (security_invoker = true) as
with ven as (select organizacion_id, anio_mes, sum(ventas) as ventas, sum(margen) as margen, sum(unidades) as unidades from piefirme.dw_kpi_ventas_linea_mes group by 1, 2),
     com as (select organizacion_id, anio_mes, sum(importe_ordenado) as importe, sum(ordenes) as ordenes from piefirme.dw_kpi_compras_mes group by 1, 2),
     prv as (select organizacion_id, anio_mes, sum(importe_recibido) as recibido,
                    round(100.0 * sum(pct_a_tiempo * recepciones) / nullif(sum(recepciones) filter (where pct_a_tiempo is not null), 0), 1) as pct_a_tiempo
               from piefirme.dw_kpi_proveedor_mes group by 1, 2),
     tra as (select organizacion_id, anio_mes, sum(valor_enviado) as valor, sum(valor_diferencia) as dif from piefirme.dw_kpi_traspasos_mes group by 1, 2),
     rh as (select organizacion_id, anio_mes, sum(plantilla) as plantilla, sum(altas) as altas, sum(bajas) as bajas, sum(nomina_percepciones) as nomina, sum(faltas) as faltas
              from piefirme.dw_kpi_rh_mes group by 1, 2),
     meses as (select organizacion_id, anio_mes from ven union select organizacion_id, anio_mes from com union select organizacion_id, anio_mes from prv
               union select organizacion_id, anio_mes from tra union select organizacion_id, anio_mes from rh),
     p as (select to_char(current_date, 'YYYY-MM') as actual, to_char(current_date - interval '1 month', 'YYYY-MM') as anterior, to_char(current_date, 'YYYY') as anio),
     largo as (
       select m.organizacion_id, k.tema, k.metrica, k.unidad, k.orden, k.suma_anio,
              sum(k.valor) filter (where m.anio_mes = p.actual) as mes_actual,
              sum(k.valor) filter (where m.anio_mes = p.anterior) as mes_anterior,
              case when k.suma_anio then sum(k.valor) filter (where left(m.anio_mes, 4) = p.anio and m.anio_mes <= p.actual) end as acumulado_anio
         from meses m cross join p
         left join ven on (ven.organizacion_id, ven.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join com on (com.organizacion_id, com.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join prv on (prv.organizacion_id, prv.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join tra on (tra.organizacion_id, tra.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join rh  on (rh.organizacion_id, rh.anio_mes) = (m.organizacion_id, m.anio_mes)
         cross join lateral (values
           ('Ventas', 'ventas_producto', 'MXN', 1, true, ven.ventas), ('Ventas', 'margen_producto', 'MXN', 2, true, ven.margen),
           ('Ventas', 'unidades_vendidas', 'unidades', 3, true, ven.unidades),
           ('Compras', 'compras_ordenadas', 'MXN', 4, true, com.importe), ('Compras', 'ordenes_de_compra', 'órdenes', 5, true, com.ordenes::numeric),
           ('Compras', 'mercancia_recibida', 'MXN', 6, true, prv.recibido), ('Compras', 'entregas_a_tiempo_pct', '%', 7, false, prv.pct_a_tiempo),
           ('Traspasos', 'valor_traspasado', 'MXN', 8, true, tra.valor), ('Traspasos', 'valor_diferencias_traspaso', 'MXN', 9, true, tra.dif),
           ('Recursos humanos', 'plantilla', 'personas', 10, false, rh.plantilla::numeric), ('Recursos humanos', 'altas', 'personas', 11, true, rh.altas::numeric),
           ('Recursos humanos', 'bajas', 'personas', 12, true, rh.bajas::numeric), ('Recursos humanos', 'costo_nomina', 'MXN', 13, true, rh.nomina),
           ('Recursos humanos', 'faltas', 'días', 14, true, rh.faltas::numeric)
         ) k(tema, metrica, unidad, orden, suma_anio, valor)
        group by 1, 2, 3, 4, 5, 6)
select organizacion_id, tema, metrica, unidad, round(mes_actual, 2) as mes_actual, round(mes_anterior, 2) as mes_anterior,
       round(100.0 * (mes_actual - mes_anterior) / nullif(mes_anterior, 0), 1) as variacion_pct, round(acumulado_anio, 2) as acumulado_anio
  from largo order by orden;

-- ═════════════════════════════ CATÁLOGO Y MÉTRICAS (con tema) ═════════════════════════════
create or replace view piefirme.dw_catalogo with (security_invoker = true) as
select * from (values
  ('dw_dim_tiempo', 'dimensión', 'día', 'Calendario 2024-2028: año, trimestre, mes, semana ISO, día, fin de semana', 'fecha_key', 'Común'),
  ('dw_dim_sede', 'dimensión', 'sede', 'Sucursales de la clínica', 'sede_id', 'Común'),
  ('dw_dim_servicio', 'dimensión', 'servicio', 'Catálogo de servicios clínicos con categoría y duración', 'servicio_id', 'Ventas'),
  ('dw_dim_producto', 'dimensión', 'producto', 'Catálogo de productos con línea, marca, tipo, modelo, color, talla, unidades y costo promedio', 'producto_id', 'Inventario'),
  ('dw_dim_linea', 'dimensión', 'línea de producto', 'Líneas del catálogo (departamento o, si no hay, categoría) con productos y marcas', 'linea', 'Inventario'),
  ('dw_dim_tipo_producto', 'dimensión', 'tipo de producto', 'Tipos de producto (zapato, plantilla, aditamento…)', 'tipo_producto_id', 'Inventario'),
  ('dw_dim_marca', 'dimensión', 'marca / fabricante', 'Marcas del catálogo con su peso (productos y líneas); la marca hace de fabricante', 'marca', 'Inventario'),
  ('dw_dim_modelo', 'dimensión', 'modelo', 'Modelos con sus variantes de color y talla', 'modelo_id', 'Inventario'),
  ('dw_dim_podologo', 'dimensión', 'podólogo', 'Podólogos (cédula profesional, sede base)', 'podologo_id', 'Agenda y clínico'),
  ('dw_dim_paciente', 'dimensión', 'paciente (anonimizado)', 'Sexo, grupo de edad, diabetes, canal de origen, municipio; sin datos personales', 'paciente_id', 'Agenda y clínico'),
  ('dw_dim_proveedor', 'dimensión', 'proveedor', 'Proveedores y laboratorios con condiciones de crédito y entrega', 'proveedor_id', 'Compras'),
  ('dw_dim_grupo_gasto', 'dimensión', 'grupo de gasto', 'Grupos del catálogo de gastos', 'grupo_id', 'Finanzas'),
  ('dw_dim_metodo_pago', 'dimensión', 'método de pago', 'Efectivo, tarjeta, Clip, transferencia, anticipo, gift card', 'metodo', 'Ventas'),
  ('dw_dim_empleado', 'dimensión', 'empleado', 'Personal con puesto, esquema, estado, antigüedad; sin CURP, RFC, NSS ni banco', 'empleado_id', 'Recursos humanos'),
  ('dw_fact_citas', 'hecho', 'cita', 'Una fila por cita: estado, origen, precio, espera, banderas atendida/no asistió/cancelada', 'cita_id', 'Agenda y clínico'),
  ('dw_fact_consultas', 'hecho', 'consulta', 'Consultas clínicas con diagnósticos, procedimientos y firma', 'consulta_id', 'Agenda y clínico'),
  ('dw_fact_quejas', 'hecho', 'queja', 'Quejas y su resolución', 'queja_id', 'Calidad'),
  ('dw_fact_encuestas', 'hecho', 'encuesta respondida', 'Calificación de satisfacción', 'encuesta_id', 'Calidad'),
  ('dw_fact_ventas', 'hecho', 'línea de venta', 'Renglón de ticket cobrado: importe, descuento, base neta, IVA, línea, marca, costo y margen estimados', 'linea_id', 'Ventas'),
  ('dw_fact_pagos', 'hecho', 'pago', 'Pagos por método aplicados a ventas cobradas', 'pago_id', 'Ventas'),
  ('dw_fact_compras_oc', 'hecho', 'renglón de orden de compra', 'Pedido, recibido, pendiente, costo y variación contra el último costo', 'oc_linea_id', 'Compras'),
  ('dw_fact_recepciones', 'hecho', 'renglón recibido', 'Mercancía recibida: costo real, días contra la fecha esperada y entrega a tiempo', 'recepcion_linea_id', 'Compras'),
  ('dw_fact_compras_documentos', 'hecho', 'renglón de documento de compra', 'Facturas y notas de proveedor capturadas: cantidad, costo, importe', 'renglon_id', 'Compras'),
  ('dw_fact_cuentas_pagar', 'hecho', 'cuenta por pagar', 'Facturas de proveedor con saldo y vencimiento', 'cxp_id', 'Compras'),
  ('dw_fact_inventario_mov', 'hecho', 'movimiento de inventario', 'Compras, ventas, ajustes, mermas y traspasos con costo, línea y marca', 'movimiento_id', 'Inventario'),
  ('dw_fact_existencias', 'hecho', 'existencia (foto actual)', 'Existencia por sede y producto, mínimo, máximo, valuación, bajo mínimo y sobre máximo', 'existencia_id', 'Inventario'),
  ('dw_fact_conteos', 'hecho', 'renglón de conteo físico', 'Esperado contra contado y valor del ajuste', 'conteo_linea_id', 'Inventario'),
  ('dw_fact_mermas', 'hecho', 'merma', 'Mermas, caducidades, daños y reclamaciones con costo', 'merma_id', 'Inventario'),
  ('dw_fact_traspasos', 'hecho', 'partida de traspaso', 'Enviado, recibido, diferencia, valor y días en tránsito entre sedes', 'traspaso_linea_id', 'Traspasos'),
  ('dw_fact_ingresos', 'hecho', 'ingreso', 'Ingresos del módulo de finanzas por clasificación y forma de pago', 'ingreso_id', 'Finanzas'),
  ('dw_fact_gastos', 'hecho', 'gasto', 'Gastos no anulados por grupo, proveedor y método de pago', 'gasto_id', 'Finanzas'),
  ('dw_fact_asistencia', 'hecho', 'asistencia', 'Jornada del personal: minutos trabajados, retardos y faltas', 'asistencia_id', 'Recursos humanos'),
  ('dw_fact_comisiones', 'hecho', 'comisión', 'Comisiones calculadas por empleado', 'comision_id', 'Recursos humanos'),
  ('dw_fact_vacaciones', 'hecho', 'periodo de vacaciones', 'Días, monto y prima por empleado', 'vacacion_id', 'Recursos humanos'),
  ('dw_fact_nomina', 'hecho', 'prenómina por empleado y periodo', 'Percepciones, deducciones, IMSS, ISR y neto', 'prenomina_id', 'Recursos humanos'),
  ('dw_fact_movimiento_personal', 'hecho', 'alta o baja de personal', 'Eventos de ingreso y salida para medir rotación', 'empleado_id, evento', 'Recursos humanos'),
  ('dw_fact_asignaciones', 'hecho', 'asignación diaria a sede', 'Cobertura y rotación del personal entre sucursales', 'asignacion_id', 'Recursos humanos'),
  ('dw_kpi_mensual_sede', 'tablero', 'sede × mes', 'Citas, no-show, ventas, ticket, ingresos, gastos, utilidad, calificación, comisiones, horas', 'sede_id, anio_mes', 'Dirección'),
  ('dw_kpi_mensual_org', 'tablero', 'organización × mes', 'Consolidado mensual de la clínica con margen', 'anio_mes', 'Dirección'),
  ('dw_kpi_resumen', 'tablero', 'métrica', 'Mes actual vs mes anterior y acumulado del año', 'metrica', 'Dirección'),
  ('dw_kpi_resumen_temas', 'tablero', 'tema × métrica', 'Tarjetas ejecutivas de ventas, compras, traspasos y recursos humanos: mes actual, anterior y acumulado', 'tema, metrica', 'Dirección'),
  ('dw_kpi_servicio_mes', 'tablero', 'servicio × sede × mes', 'Tickets, unidades, ventas y descuentos por servicio', 'servicio_id, sede_id, anio_mes', 'Ventas'),
  ('dw_kpi_producto_mes', 'tablero', 'producto × sede × mes', 'Unidades, ventas y margen por producto', 'producto_id, sede_id, anio_mes', 'Ventas'),
  ('dw_kpi_ventas_linea_mes', 'tablero', 'línea × marca × sede × mes', 'Unidades, ventas, descuentos, costo y margen de producto', 'linea, marca, sede_id, anio_mes', 'Ventas'),
  ('dw_kpi_metodo_pago_mes', 'tablero', 'método × sede × mes', 'Mezcla de medios de pago', 'metodo, sede_id, anio_mes', 'Ventas'),
  ('dw_kpi_podologo_mes', 'tablero', 'podólogo × mes', 'Productividad: atendidas, no-show, ingreso atendido, espera', 'podologo_id, anio_mes', 'Agenda y clínico'),
  ('dw_kpi_pacientes', 'tablero', 'perfil de paciente', 'Pacientes por grupo de edad, sexo, diabetes y canal', 'grupo_edad, sexo, diabetes, canal_origen', 'Agenda y clínico'),
  ('dw_kpi_gasto_grupo_mes', 'tablero', 'grupo de gasto × sede × mes', 'Gasto por grupo', 'grupo, sede_id, anio_mes', 'Finanzas'),
  ('dw_kpi_compras_mes', 'tablero', 'proveedor × línea × marca × sede × mes', 'Órdenes, importe ordenado, pendiente, % surtido y variación de costo', 'proveedor_id, linea, marca, sede_id, anio_mes', 'Compras'),
  ('dw_kpi_proveedor_mes', 'tablero', 'proveedor × sede × mes', 'Desempeño del proveedor: días de entrega, % a tiempo, costo real contra pedido', 'proveedor_id, sede_id, anio_mes', 'Compras'),
  ('dw_kpi_inventario', 'tablero', 'sede × categoría', 'Productos, bajo mínimo y valuación', 'sede_id, categoria', 'Inventario'),
  ('dw_kpi_inventario_rotacion', 'tablero', 'sede × línea', 'Valuación, cobertura en días, rotación anual, sin venta a 90 días, bajo mínimo, sobre máximo y mermas', 'sede_id, linea', 'Inventario'),
  ('dw_kpi_traspasos_mes', 'tablero', 'origen × destino × mes', 'Traspasos, unidades, valor, diferencias, días en tránsito y % con diferencias', 'sede_origen_id, sede_destino_id, anio_mes', 'Traspasos'),
  ('dw_kpi_rh_mes', 'tablero', 'sede × mes', 'Plantilla, altas, bajas, rotación, horas, faltas, ausentismo, vacaciones y costo de nómina', 'sede_id, anio_mes', 'Recursos humanos')
) v(objeto, tipo, grano, descripcion, llaves, tema);

create or replace view piefirme.dw_metricas with (security_invoker = true) as
select * from (values
  ('ventas', 'Σ base_neta de líneas de ventas cobradas (sin IVA)', 'dw_fact_ventas', 'MXN', 'Ventas'),
  ('tickets', 'Conteo distinto de ventas cobradas', 'dw_fact_ventas', 'tickets', 'Ventas'),
  ('ticket_promedio', 'ventas ÷ tickets', 'dw_kpi_mensual_sede', 'MXN', 'Ventas'),
  ('ventas_producto', 'Σ base_neta de renglones de tipo producto', 'dw_kpi_ventas_linea_mes', 'MXN', 'Ventas'),
  ('margen_producto', 'ventas de producto − (cantidad × costo promedio vigente)', 'dw_kpi_ventas_linea_mes', 'MXN', 'Ventas'),
  ('margen_producto_pct', '100 × margen_producto ÷ ventas_producto', 'dw_kpi_ventas_linea_mes', '%', 'Ventas'),
  ('ingresos', 'Σ importe de ingresos − reembolsos', 'dw_fact_ingresos', 'MXN', 'Finanzas'),
  ('gastos', 'Σ total de gastos no anulados', 'dw_fact_gastos', 'MXN', 'Finanzas'),
  ('utilidad', 'ingresos − gastos', 'dw_kpi_mensual_sede', 'MXN', 'Finanzas'),
  ('margen_pct', '100 × utilidad ÷ ingresos', 'dw_kpi_mensual_org', '%', 'Finanzas'),
  ('cxp_vencidas', 'Cuentas por pagar con saldo > 0 y vencimiento < hoy', 'dw_fact_cuentas_pagar', 'cuentas', 'Compras'),
  ('citas_agendadas', 'Conteo de citas del mes (todos los estados)', 'dw_fact_citas', 'citas', 'Agenda y clínico'),
  ('citas_atendidas', 'Citas en estado atendida', 'dw_fact_citas', 'citas', 'Agenda y clínico'),
  ('no_shows', 'Citas en estado no_asistio', 'dw_fact_citas', 'citas', 'Agenda y clínico'),
  ('tasa_no_show_pct', '100 × no_shows ÷ (citas agendadas − canceladas)', 'dw_kpi_mensual_sede', '%', 'Agenda y clínico'),
  ('pacientes_primera_vez', 'Citas atendidas con primera_vez = verdadero', 'dw_fact_citas', 'pacientes', 'Agenda y clínico'),
  ('consultas', 'Conteo de consultas clínicas', 'dw_fact_consultas', 'consultas', 'Agenda y clínico'),
  ('espera_promedio_min', 'Promedio de (inicio de atención − llegada) en minutos', 'dw_fact_citas', 'min', 'Agenda y clínico'),
  ('calificacion_promedio', 'Promedio de calificación de encuestas respondidas', 'dw_fact_encuestas', '1-5', 'Calidad'),
  ('compras_ordenadas', 'Σ base_neta de renglones de órdenes de compra no canceladas', 'dw_fact_compras_oc', 'MXN', 'Compras'),
  ('importe_pendiente', 'Σ (pedido − recibido) × costo unitario de órdenes no canceladas', 'dw_fact_compras_oc', 'MXN', 'Compras'),
  ('pct_surtido', '100 × Σ recibido ÷ Σ pedido', 'dw_kpi_compras_mes', '%', 'Compras'),
  ('variacion_costo_pct', '100 × (costo de la orden − último costo) ÷ último costo; promedio', 'dw_fact_compras_oc', '%', 'Compras'),
  ('mercancia_recibida', 'Σ cantidad recibida × costo real', 'dw_fact_recepciones', 'MXN', 'Compras'),
  ('entregas_a_tiempo_pct', '100 × recepciones con fecha ≤ fecha esperada ÷ recepciones con fecha esperada', 'dw_kpi_proveedor_mes', '%', 'Compras'),
  ('dias_promedio_entrega', 'Promedio de (fecha de recepción − fecha de la orden)', 'dw_kpi_proveedor_mes', 'días', 'Compras'),
  ('valuacion', 'Σ existencia × costo promedio', 'dw_fact_existencias', 'MXN', 'Inventario'),
  ('bajo_minimo', 'Productos con existencia < mínimo', 'dw_fact_existencias', 'productos', 'Inventario'),
  ('sobre_maximo', 'Productos con existencia > máximo', 'dw_fact_existencias', 'productos', 'Inventario'),
  ('rotacion_anual', 'Costo vendido de los últimos 90 días × 365/90 ÷ valuación', 'dw_kpi_inventario_rotacion', 'veces', 'Inventario'),
  ('dias_cobertura', 'Existencia ÷ (unidades vendidas en 90 días ÷ 90)', 'dw_kpi_inventario_rotacion', 'días', 'Inventario'),
  ('productos_sin_venta_90d', 'Productos con existencia y sin venta en 90 días', 'dw_kpi_inventario_rotacion', 'productos', 'Inventario'),
  ('merma_costo', 'Σ costo de mermas, caducidades y daños', 'dw_fact_mermas', 'MXN', 'Inventario'),
  ('valor_ajuste_conteo', 'Σ ajuste de conteo físico × costo promedio (con signo y absoluto)', 'dw_fact_conteos', 'MXN', 'Inventario'),
  ('valor_traspasado', 'Σ cantidad enviada × costo de traspasos enviados o recibidos', 'dw_fact_traspasos', 'MXN', 'Traspasos'),
  ('valor_diferencias_traspaso', 'Σ (enviado − recibido) × costo en traspasos ya recibidos', 'dw_fact_traspasos', 'MXN', 'Traspasos'),
  ('pct_con_diferencias', '100 × traspasos recibidos con diferencias ÷ traspasos recibidos', 'dw_kpi_traspasos_mes', '%', 'Traspasos'),
  ('dias_transito', 'Promedio de (recepción − envío) del traspaso', 'dw_fact_traspasos', 'días', 'Traspasos'),
  ('plantilla', 'Empleados con ingreso ≤ fin de mes y sin baja o baja posterior', 'dw_kpi_rh_mes', 'personas', 'Recursos humanos'),
  ('altas', 'Empleados con fecha de ingreso en el mes', 'dw_fact_movimiento_personal', 'personas', 'Recursos humanos'),
  ('bajas', 'Empleados con fecha de baja en el mes', 'dw_fact_movimiento_personal', 'personas', 'Recursos humanos'),
  ('rotacion_pct', '100 × bajas del mes ÷ plantilla al cierre del mes', 'dw_kpi_rh_mes', '%', 'Recursos humanos'),
  ('horas_trabajadas', 'Σ minutos trabajados ÷ 60', 'dw_fact_asistencia', 'h', 'Recursos humanos'),
  ('ausentismo_pct', '100 × faltas ÷ (faltas + días trabajados)', 'dw_kpi_rh_mes', '%', 'Recursos humanos'),
  ('dias_vacaciones', 'Σ días de vacaciones autorizadas o tomadas con inicio en el mes', 'dw_fact_vacaciones', 'días', 'Recursos humanos'),
  ('costo_nomina', 'Σ percepción total de la prenómina por fecha de pago', 'dw_fact_nomina', 'MXN', 'Recursos humanos'),
  ('nomina_pct_ingresos', '100 × percepciones de nómina ÷ ingresos', 'dw_kpi_rh_mes', '%', 'Recursos humanos'),
  ('comisiones', 'Σ comisión calculada', 'dw_fact_comisiones', 'MXN', 'Recursos humanos')
) v(metrica, formula, fuente, unidad, tema);

-- ═════════════════════════════ PERMISOS (solo lectura para la API) ═════════════════════════════
do $$
declare v record;
begin
  for v in select viewname from pg_views where schemaname = 'piefirme' and viewname like 'dw\_%' and viewname not like 'dw\_calc\_%' loop
    execute format('revoke all on piefirme.%I from anon', v.viewname);
    execute format('revoke insert, update, delete, truncate on piefirme.%I from authenticated', v.viewname);
    execute format('grant select on piefirme.%I to authenticated, service_role', v.viewname);
  end loop;
end $$;
