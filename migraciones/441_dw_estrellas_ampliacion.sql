-- 441 · Data warehouse: ampliación de las estrellas (devoluciones, promociones y cupones, caja, facturación, planes y monedero, pedidos
-- especiales, pagos a proveedor y todo el entorno de recursos humanos: registros de checada, incidencias, bonos, capacitación,
-- evaluaciones, sueldos y movimientos).
-- Sigue las reglas de la 062 y la 398: vistas security_invoker, solo administración (es_admin) + RLS por clínica, paciente anonimizado,
-- zona America/Mexico_City, llave de tiempo fecha_key = AAAAMMDD, tableros en tablas dw_kpi_* que refresca dw_refrescar().
-- No toca ninguna vista anterior salvo dw_kpi_resumen_temas (se reemplaza con las mismas columnas), dw_refrescar (ahora 24 tableros),
-- dw_catalogo y dw_metricas (se les suman filas; el contenido de la 398 queda en dw_catalogo_base / dw_metricas_base).
-- Depende de: 062, 398 y las tablas de 021, 023, 025–027, 041, 046, 050–052, 064, 068, 320, 334, 337, 360, 361, 390.
set search_path = piefirme, piefirme_app, extensions;

-- Re-aplicable: se retiran primero los objetos nuevos de esta migración.
drop table if exists piefirme.dw_kpi_devoluciones_mes, piefirme.dw_kpi_promociones_mes, piefirme.dw_kpi_caja_mes, piefirme.dw_kpi_ofertas_mes,
                     piefirme.dw_kpi_monedero_mes, piefirme.dw_kpi_facturacion_mes, piefirme.dw_kpi_pedidos_mes, piefirme.dw_kpi_pagos_proveedor_mes,
                     piefirme.dw_kpi_rh_desarrollo_mes, piefirme.dw_kpi_cuentas_cobrar cascade;
drop view if exists piefirme.dw_calc_kpi_devoluciones_mes, piefirme.dw_calc_kpi_promociones_mes, piefirme.dw_calc_kpi_caja_mes, piefirme.dw_calc_kpi_ofertas_mes,
                    piefirme.dw_calc_kpi_monedero_mes, piefirme.dw_calc_kpi_facturacion_mes, piefirme.dw_calc_kpi_pedidos_mes, piefirme.dw_calc_kpi_pagos_proveedor_mes,
                    piefirme.dw_calc_kpi_rh_desarrollo_mes, piefirme.dw_calc_kpi_cuentas_cobrar cascade;
drop view if exists piefirme.dw_dim_oferta, piefirme.dw_dim_promocion, piefirme.dw_dim_tipo_incidencia,
                    piefirme.dw_fact_devoluciones, piefirme.dw_fact_devoluciones_ticket, piefirme.dw_fact_devoluciones_proveedor,
                    piefirme.dw_fact_promociones_impresas, piefirme.dw_fact_descuentos_oferta, piefirme.dw_fact_monedero, piefirme.dw_fact_gift_cards,
                    piefirme.dw_fact_gift_card_mov, piefirme.dw_fact_anticipos, piefirme.dw_fact_planes, piefirme.dw_fact_membresias,
                    piefirme.dw_fact_cuentas_cobrar, piefirme.dw_fact_caja_turnos, piefirme.dw_fact_movimientos_caja, piefirme.dw_fact_facturas,
                    piefirme.dw_fact_notas_credito, piefirme.dw_fact_pedidos_especiales, piefirme.dw_fact_pagos_proveedor, piefirme.dw_fact_inv_reportes_venta,
                    piefirme.dw_fact_checadas, piefirme.dw_fact_incidencias, piefirme.dw_fact_bonos, piefirme.dw_fact_capacitaciones,
                    piefirme.dw_fact_evaluaciones, piefirme.dw_fact_sueldo_historial, piefirme.dw_fact_movimientos_empleado cascade;

-- ═════════════════════════════ DIMENSIONES NUEVAS ═════════════════════════════
-- Oferta: planes, membresías, gift cards y promociones de catálogo.
create or replace view piefirme.dw_dim_oferta with (security_invoker = true) as
select o.id as oferta_id, o.organizacion_id, o.codigo, o.nombre, o.tipo, o.estado, o.vigente_desde, o.vigente_hasta, o.descuento_pct, o.sesiones_total,
       o.caducidad_meses, coalesce(o.usable_otra_sede, false) as usable_otra_sede, o.usos, o.limite_usos, o.monto_saldo
  from piefirme.ofertas o where (select piefirme_app.es_admin());

-- Promoción = cupón o leyenda que se imprime en el ticket.
create or replace view piefirme.dw_dim_promocion with (security_invoker = true) as
select p.id as promocion_id, p.organizacion_id, p.sede_id, p.nombre, p.titulo, p.codigo, p.fecha_inicio, p.fecha_fin, p.dias_semana, p.activa,
       p.tope_impresiones, p.impresiones, coalesce(p.imprimir_en_ticket, false) as imprimir_en_ticket
  from piefirme.promociones p where (select piefirme_app.es_admin());

create or replace view piefirme.dw_dim_tipo_incidencia with (security_invoker = true) as
select t.id as tipo_incidencia_id, t.organizacion_id, t.clave, t.descripcion, t.descuenta, t.requiere_monto, t.activo
  from piefirme.tipos_incidencia_rh t where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · DEVOLUCIONES ═════════════════════════════
-- Devolución de venta, una fila por renglón devuelto (cliente). Destino: monedero, efectivo o tarjeta.
create or replace view piefirme.dw_fact_devoluciones with (security_invoker = true) as
select d.id as devolucion_id, d.organizacion_id, d.sede_id, d.venta_id, d.venta_linea_id, l.producto_id, l.servicio_id, l.tipo,
       coalesce(dp.nombre, p.categoria) as linea, p.marca, v.paciente_id, v.cajero_id,
       to_char(d.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (d.created_at at time zone 'America/Mexico_City')::date as fecha,
       d.cantidad, d.monto, coalesce(d.reingresa_inventario, false) as reingresa_inventario, d.motivo,
       coalesce(d.destino, t.destino) as destino, t.id as devolucion_ticket_id, t.folio as folio_devolucion, t.estado_reembolso,
       (d.cancelacion_id is not null) as por_cancelacion,
       case when l.tipo = 'producto' then round(d.cantidad * coalesce(p.costo_promedio, 0), 2) end as costo_estimado
  from piefirme.devoluciones_venta d
  left join piefirme.venta_lineas l on l.id = d.venta_linea_id
  left join piefirme.ventas v on v.id = d.venta_id
  left join piefirme.devoluciones_ticket t on t.id = d.devolucion_ticket_id
  left join piefirme.productos p on p.id = l.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where (select piefirme_app.es_admin());

-- Devolución a nivel ticket: cuánto regresó al monedero y cuánto se reembolsó, y cuánto tardó el reembolso.
create or replace view piefirme.dw_fact_devoluciones_ticket with (security_invoker = true) as
select t.id as devolucion_ticket_id, t.organizacion_id, t.sede_id, t.venta_id, t.folio, t.destino, t.motivo, t.estado_reembolso,
       to_char(t.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (t.created_at at time zone 'America/Mexico_City')::date as fecha,
       t.monto_total, coalesce(t.monto_monedero, 0) as monto_monedero, coalesce(t.monto_reembolso, 0) as monto_reembolso,
       case when t.reembolsado_en is not null then round((extract(epoch from t.reembolsado_en - t.created_at) / 86400)::numeric, 1) end as dias_reembolso
  from piefirme.devoluciones_ticket t where (select piefirme_app.es_admin());

-- Devolución a proveedor (mercancía regresada y crédito recibido).
create or replace view piefirme.dw_fact_devoluciones_proveedor with (security_invoker = true) as
select d.id as devolucion_id, d.organizacion_id, d.sede_id, d.proveedor_id, d.producto_id, coalesce(dp.nombre, p.categoria) as linea, p.marca,
       to_char(d.fecha, 'YYYYMMDD')::int as fecha_key, d.fecha, d.cantidad, coalesce(d.monto_credito, 0) as monto_credito, d.motivo
  from piefirme.devoluciones_proveedor d
  left join piefirme.productos p on p.id = d.producto_id
  left join piefirme.departamentos dp on dp.id = p.departamento_id
 where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · PROMOCIONES, CUPONES Y OFERTAS ═════════════════════════════
-- Cupón o leyenda impresa en un ticket; muestra qué venta lo recibió.
create or replace view piefirme.dw_fact_promociones_impresas with (security_invoker = true) as
select i.id as impacto_id, i.organizacion_id, i.sede_id, i.promocion_id, i.venta_id,
       to_char(i.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (i.created_at at time zone 'America/Mexico_City')::date as fecha,
       coalesce((select sum(l.base_neta) from piefirme.venta_lineas l where l.venta_id = i.venta_id), 0) as venta_base_neta
  from piefirme.promocion_impactos i where (select piefirme_app.es_admin());

-- Descuento aplicado por una oferta (plan, membresía, promoción de catálogo) a un renglón de venta.
create or replace view piefirme.dw_fact_descuentos_oferta with (security_invoker = true) as
select u.id as uso_id, u.organizacion_id, u.sede_id, u.oferta_id, u.venta_id, u.venta_linea_id, u.paciente_id,
       to_char(u.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (u.created_at at time zone 'America/Mexico_City')::date as fecha,
       o.tipo as tipo_oferta, o.nombre as oferta, u.monto_descuento, coalesce(u.reversado, false) as reversado, u.motivo
  from piefirme.usos_promocion u left join piefirme.ofertas o on o.id = u.oferta_id where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · SALDOS DEL CLIENTE (monedero, gift cards, planes, anticipos, cobranza) ═════════════════════════════
create or replace view piefirme.dw_fact_monedero with (security_invoker = true) as
select m.id as movimiento_id, m.organizacion_id, m.sede_id, m.paciente_id, m.venta_id, m.devolucion_id,
       to_char(m.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (m.created_at at time zone 'America/Mexico_City')::date as fecha,
       m.tipo, abs(m.monto) as monto, case when m.tipo = 'cargo_pago' then -abs(m.monto) else abs(m.monto) end as monto_con_signo, m.saldo_despues
  from piefirme.monedero_movimientos m where (select piefirme_app.es_admin());

-- Tarjeta de regalo: una fila por tarjeta emitida.
create or replace view piefirme.dw_fact_gift_cards with (security_invoker = true) as
select g.id as gift_card_id, g.organizacion_id, g.sede_venta_id as sede_id, g.oferta_id, g.venta_id, to_char(g.fecha_venta, 'YYYYMMDD')::int as fecha_key, g.fecha_venta as fecha,
       g.caduca_el, g.estado, g.monto_inicial, g.saldo, round(g.monto_inicial - g.saldo, 2) as consumido,
       (g.caduca_el is not null and g.caduca_el < current_date and g.saldo > 0) as saldo_vencido
  from piefirme.gift_cards g where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_gift_card_mov with (security_invoker = true) as
select m.id as movimiento_id, g.id as gift_card_id, m.organizacion_id, coalesce(m.sede_id, g.sede_venta_id) as sede_id, m.venta_id,
       to_char(m.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (m.created_at at time zone 'America/Mexico_City')::date as fecha,
       m.tipo, m.monto, m.saldo_despues
  from piefirme.gift_card_movimientos m join piefirme.gift_cards g on g.id = m.gift_card_id where (select piefirme_app.es_admin());

-- Anticipos (portal, mostrador, liga de pago): de la reserva al reembolso.
create or replace view piefirme.dw_fact_anticipos with (security_invoker = true) as
select a.id as anticipo_id, a.organizacion_id, a.sede_id, a.paciente_id, a.cita_id, a.venta_id, a.folio, a.origen, a.metodo, a.estado, a.reembolso_estado,
       to_char(a.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (a.created_at at time zone 'America/Mexico_City')::date as fecha,
       a.monto, coalesce(a.reembolso_monto, 0) as reembolso_monto, (a.estado = 'aplicado') as aplicado, (a.estado = 'pagado') as sin_aplicar,
       case when a.aplicado_en is not null and a.pagado_en is not null then round((extract(epoch from a.aplicado_en - a.pagado_en) / 86400)::numeric, 1) end as dias_a_aplicar
  from piefirme.anticipos a where (select piefirme_app.es_admin());

-- Planes de tratamiento comprados (paquetes de sesiones).
create or replace view piefirme.dw_fact_planes with (security_invoker = true) as
select p.id as plan_id, p.organizacion_id, p.sede_compra_id as sede_id, p.paciente_id, p.oferta_id, p.venta_id, to_char(p.fecha_compra, 'YYYYMMDD')::int as fecha_key, p.fecha_compra as fecha,
       p.caduca_el, p.estado, p.sesiones_total, p.sesiones_usadas, round(100.0 * p.sesiones_usadas / nullif(p.sesiones_total, 0), 1) as pct_uso,
       p.precio_total, coalesce(p.saldo_pendiente, 0) as saldo_pendiente, coalesce(p.usable_otra_sede, false) as usable_otra_sede,
       (p.caduca_el is not null and p.caduca_el < current_date and p.sesiones_usadas < p.sesiones_total and p.estado = 'vigente') as por_caducar_sin_usar
  from piefirme.planes_adquiridos p where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_membresias with (security_invoker = true) as
select m.id as membresia_id, m.organizacion_id, m.sede_venta_id as sede_id, m.paciente_id, m.oferta_id, m.venta_id, to_char(m.inicio, 'YYYYMMDD')::int as fecha_key, m.inicio as fecha,
       m.vencimiento, m.estado, (m.vencimiento < current_date and m.estado = 'vigente') as vencida_sin_renovar
  from piefirme.membresias_paciente m where (select piefirme_app.es_admin());

-- Cuentas por cobrar (cobranza): importe, cobrado y saldo.
create or replace view piefirme.dw_fact_cuentas_cobrar with (security_invoker = true) as
select c.id as cxc_id, c.organizacion_id, c.sede_id, c.paciente_id, c.venta_id, to_char(c.fecha_emision, 'YYYYMMDD')::int as fecha_key, c.fecha_emision as fecha,
       c.fecha_limite, c.origen_tipo, c.clasificacion, c.estado, c.importe, coalesce(c.cobrado, 0) as cobrado, coalesce(c.saldo, 0) as saldo,
       (coalesce(c.saldo, 0) > 0 and c.fecha_limite is not null and c.fecha_limite < current_date and c.estado <> 'cancelada') as vencida
  from piefirme.cuentas_por_cobrar c where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · CAJA Y FACTURACIÓN ═════════════════════════════
-- Turno de caja con su corte: lo vendido por medio de pago y la diferencia de efectivo.
create or replace view piefirme.dw_fact_caja_turnos with (security_invoker = true) as
select t.id as turno_id, c.id as corte_id, t.organizacion_id, t.sede_id, t.cajero_id, t.caja, t.estado,
       to_char(coalesce(t.cierre_en, t.apertura_en) at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key,
       (coalesce(t.cierre_en, t.apertura_en) at time zone 'America/Mexico_City')::date as fecha,
       round((extract(epoch from coalesce(t.cierre_en, now()) - t.apertura_en) / 3600)::numeric, 1) as horas_turno,
       coalesce(c.ventas_total, 0) as ventas_total, coalesce(c.cobros_total, 0) as cobros_total, coalesce(c.ventas_efectivo, 0) as ventas_efectivo,
       coalesce(c.ventas_tarjeta, 0) as ventas_tarjeta, coalesce(c.ventas_transferencia, 0) as ventas_transferencia, coalesce(c.ventas_clip, 0) as ventas_clip,
       coalesce(c.ventas_gift_card, 0) as ventas_gift_card, coalesce(c.ventas_monedero, 0) as ventas_monedero, coalesce(c.anticipos_aplicados, 0) as anticipos_aplicados,
       coalesce(c.cortesias, 0) as cortesias, coalesce(c.retiros, 0) as retiros, coalesce(c.cancelaciones_total, 0) as cancelaciones_total,
       coalesce(c.numero_cancelaciones, 0) as numero_cancelaciones, t.fondo_inicial, t.efectivo_esperado, t.efectivo_contado,
       coalesce(t.diferencia, 0) as diferencia, abs(coalesce(t.diferencia, 0)) as diferencia_abs, (abs(coalesce(t.diferencia, 0)) >= 0.01) as con_diferencia,
       (t.justificacion is not null and btrim(t.justificacion) <> '') as justificada
  from piefirme.turnos_caja t left join piefirme.cortes_caja c on c.turno_id = t.id where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_movimientos_caja with (security_invoker = true) as
select m.id as movimiento_id, m.organizacion_id, m.sede_id, m.turno_id, m.venta_id, m.gasto_id,
       to_char(m.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (m.created_at at time zone 'America/Mexico_City')::date as fecha,
       m.tipo, m.concepto, m.monto
  from piefirme.movimientos_caja m where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_facturas with (security_invoker = true) as
select f.id as factura_id, f.organizacion_id, f.sede_id, f.venta_id, f.paciente_id, f.serie, f.folio, f.estado, f.tipo_comprobante,
       to_char(coalesce(f.fecha_timbrado, f.fecha_emision, f.created_at) at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key,
       (coalesce(f.fecha_timbrado, f.fecha_emision, f.created_at) at time zone 'America/Mexico_City')::date as fecha,
       coalesce(f.es_global, false) as es_global, coalesce(f.publico_general, false) as publico_general, f.forma_pago, f.metodo_pago, f.pac_modo,
       coalesce(f.subtotal, 0) as subtotal, coalesce(f.descuento, 0) as descuento, coalesce(f.iva_trasladado, 0) as iva, coalesce(f.total, 0) as total
  from piefirme.facturas f where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_notas_credito with (security_invoker = true) as
select n.id as nota_credito_id, n.organizacion_id, n.sede_id, n.factura_origen_id, n.folio, n.tipo, n.estado, coalesce(n.devolver_dinero, false) as devolver_dinero,
       to_char(n.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (n.created_at at time zone 'America/Mexico_City')::date as fecha, n.importe
  from piefirme.notas_credito n where (select piefirme_app.es_admin());

-- Conciliación de reportes de venta del inventario móvil (nota + ticket) contra Caja.
create or replace view piefirme.dw_fact_inv_reportes_venta with (security_invoker = true) as
select r.id as reporte_id, r.organizacion_id, r.sede_id, r.folio_ticket, r.estado,
       to_char(r.creado_en at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (r.creado_en at time zone 'America/Mexico_City')::date as fecha,
       r.monto_nota, r.monto_ticket, round(coalesce(r.monto_nota, 0) - coalesce(r.monto_ticket, 0), 2) as diferencia, (r.revisado_en is not null) as revisado
  from piefirme.inv_reportes_venta r where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · COMPRAS (pedidos especiales y pagos) ═════════════════════════════
-- Pedido especial a proveedor (zapato, plantilla, aditamento): del anticipo a la entrega.
create or replace view piefirme.dw_fact_pedidos_especiales with (security_invoker = true) as
select p.id as pedido_id, p.organizacion_id, p.sede_id, p.proveedor_id, p.paciente_id, p.folio, p.estado,
       to_char(p.created_at at time zone 'America/Mexico_City', 'YYYYMMDD')::int as fecha_key, (p.created_at at time zone 'America/Mexico_City')::date as fecha,
       p.fecha_prometida, coalesce(p.total, 0) as total, coalesce(p.anticipo_monto, 0) as anticipo_monto, coalesce(p.saldo, 0) as saldo, coalesce(p.saldo_cobrado, 0) as saldo_cobrado,
       (select count(*) from piefirme.pedido_especial_lineas l where l.pedido_id = p.id) as renglones,
       (select coalesce(sum(l.cantidad), 0) from piefirme.pedido_especial_lineas l where l.pedido_id = p.id) as unidades,
       (p.estado = 'entregado') as entregado, (p.estado = 'cancelado') as cancelado, (p.estado = 'en_espera') as en_espera,
       case when p.entregado_en is not null then round((extract(epoch from p.entregado_en - p.created_at) / 86400)::numeric, 1) end as dias_ciclo,
       case when p.recibido_en is not null and p.mensaje_enviado_en is not null then round((extract(epoch from p.recibido_en - p.mensaje_enviado_en) / 86400)::numeric, 1) end as dias_proveedor,
       case when p.entregado_en is not null and p.fecha_prometida is not null then ((p.entregado_en at time zone 'America/Mexico_City')::date <= p.fecha_prometida) end as a_tiempo
  from piefirme.pedidos_especiales p where (select piefirme_app.es_admin());

-- Pago a proveedor: contra el vencimiento de la cuenta por pagar.
create or replace view piefirme.dw_fact_pagos_proveedor with (security_invoker = true) as
select pp.id as pago_id, pp.organizacion_id, pp.sede_id, c.proveedor_id, pp.cuenta_pagar_id, to_char(pp.fecha, 'YYYYMMDD')::int as fecha_key, pp.fecha,
       pp.forma_pago, pp.monto, c.fecha_vencimiento, case when c.fecha_vencimiento is not null then (pp.fecha - c.fecha_vencimiento) end as dias_vs_vencimiento,
       case when c.fecha_vencimiento is not null then (pp.fecha <= c.fecha_vencimiento) end as a_tiempo
  from piefirme.pagos_proveedor pp left join piefirme.cuentas_por_pagar c on c.id = pp.cuenta_pagar_id where (select piefirme_app.es_admin());

-- ═════════════════════════════ HECHOS · RECURSOS HUMANOS (registros y desarrollo) ═════════════════════════════
-- Checadas (entradas y salidas). asignacion_id presente = la persona estaba cubriendo otra sucursal ese día.
create or replace view piefirme.dw_fact_checadas with (security_invoker = true) as
select c.id as checada_id, c.organizacion_id, c.sede_id, c.empleado_id, to_char(c.fecha, 'YYYYMMDD')::int as fecha_key, c.fecha,
       extract(hour from c.fecha_hora at time zone 'America/Mexico_City')::int as hora, c.operacion, c.origen, (c.asignacion_id is not null) as es_cobertura
  from piefirme.checadas c where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_incidencias with (security_invoker = true) as
select i.id as incidencia_id, i.organizacion_id, i.sede_id, i.empleado_id, i.tipo_id as tipo_incidencia_id, t.clave as tipo, to_char(i.fecha, 'YYYYMMDD')::int as fecha_key, i.fecha,
       i.fecha_fin, (coalesce(i.fecha_fin, i.fecha) - i.fecha + 1) as dias, coalesce(i.descuenta, false) as descuenta, coalesce(i.monto, 0) as monto, i.estado
  from piefirme.incidencias_rh i left join piefirme.tipos_incidencia_rh t on t.id = i.tipo_id where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_bonos with (security_invoker = true) as
select b.id as bono_id, b.organizacion_id, b.sede_id, b.empleado_id, b.esquema_id, to_char(b.periodo_inicio, 'YYYYMMDD')::int as fecha_key, b.periodo_inicio as fecha,
       b.periodo_fin, b.periodo_etiqueta, b.base_valor, b.meta_valor, coalesce(b.monto, 0) as monto, coalesce(b.cumple_condiciones, false) as cumple_condiciones, b.estado,
       (b.pagado_en is not null) as pagado
  from piefirme.bonos_calculados b where (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_capacitaciones with (security_invoker = true) as
select c.id as capacitacion_id, c.organizacion_id, e.sede_id, c.empleado_id, to_char(c.fecha_inicio, 'YYYYMMDD')::int as fecha_key, c.fecha_inicio as fecha, c.fecha_fin,
       c.curso, c.modalidad, c.estado, coalesce(c.horas, 0) as horas, c.calificacion, coalesce(c.costo, 0) as costo, coalesce(c.constancia, false) as constancia
  from piefirme.empleado_capacitaciones c join piefirme.empleados e on e.id = c.empleado_id where c.fecha_inicio is not null and (select piefirme_app.es_admin());

create or replace view piefirme.dw_fact_evaluaciones with (security_invoker = true) as
select v.id as evaluacion_id, v.organizacion_id, e.sede_id, v.empleado_id, to_char(v.fecha, 'YYYYMMDD')::int as fecha_key, v.fecha, v.periodo, v.nivel, v.calificacion
  from piefirme.empleado_evaluaciones v join piefirme.empleados e on e.id = v.empleado_id where (select piefirme_app.es_admin());

-- Cambios de sueldo (el sueldo vigente es dato sensible: solo administración).
create or replace view piefirme.dw_fact_sueldo_historial with (security_invoker = true) as
select h.id as cambio_id, h.organizacion_id, e.sede_id, h.empleado_id, to_char(h.fecha_inicio, 'YYYYMMDD')::int as fecha_key, h.fecha_inicio as fecha, h.tipo, h.motivo,
       h.sueldo_anterior, h.sueldo_nuevo, round(100.0 * (h.sueldo_nuevo - h.sueldo_anterior) / nullif(h.sueldo_anterior, 0), 1) as incremento_pct
  from piefirme.empleado_sueldo_historial h join piefirme.empleados e on e.id = h.empleado_id where (select piefirme_app.es_admin());

-- Movimientos del expediente: alta, baja, cambio de sede y cambio de puesto.
create or replace view piefirme.dw_fact_movimientos_empleado with (security_invoker = true) as
select m.id as movimiento_id, m.organizacion_id, coalesce(m.sede_destino_id, m.sede_origen_id) as sede_id, m.sede_origen_id, m.sede_destino_id, m.empleado_id,
       to_char(m.fecha, 'YYYYMMDD')::int as fecha_key, m.fecha, m.tipo, m.motivo
  from piefirme.empleado_movimientos m where (select piefirme_app.es_admin());

-- ═════════════════════════════ TABLEROS (cálculo; se materializan en dw_kpi_*) ═════════════════════════════
-- DEVOLUCIONES · sede × mes × tipo × línea × destino
create or replace view piefirme.dw_calc_kpi_devoluciones_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM') as anio_mes, coalesce(f.tipo, 'sin dato') as tipo, coalesce(f.linea, 'Sin línea') as linea,
       coalesce(f.destino, 'sin destino') as destino, count(distinct f.venta_id) as tickets, count(*) as renglones, sum(f.cantidad) as unidades,
       round(sum(f.monto), 2) as monto, round(coalesce(sum(f.costo_estimado), 0), 2) as costo,
       count(*) filter (where f.reingresa_inventario) as renglones_reingresados, count(*) filter (where f.por_cancelacion) as renglones_por_cancelacion
  from piefirme.dw_fact_devoluciones f group by 1, 2, 3, 4, 5, 6;

-- PROMOCIONES · cupones impresos y descuentos de oferta, por nombre × sede × mes
create or replace view piefirme.dw_calc_kpi_promociones_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM') as anio_mes, 'Cupón impreso'::text as tipo, coalesce(p.nombre, 'Sin promoción') as nombre,
       count(*) as usos, round(sum(f.venta_base_neta), 2) as ventas_asociadas, 0::numeric as descuento, 0::bigint as reversos
  from piefirme.dw_fact_promociones_impresas f left join piefirme.promociones p on p.id = f.promocion_id group by 1, 2, 3, 5
union all
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM'), 'Descuento de oferta', coalesce(f.oferta, 'Sin oferta'),
       count(*) filter (where not f.reversado), 0::numeric, round(coalesce(sum(f.monto_descuento) filter (where not f.reversado), 0), 2), count(*) filter (where f.reversado)
  from piefirme.dw_fact_descuentos_oferta f group by 1, 2, 3, 5;

-- CAJA · sede × mes: turnos, ventas por medio, retiros, cancelaciones y diferencias de efectivo
create or replace view piefirme.dw_calc_kpi_caja_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM') as anio_mes, count(*) as turnos, round(sum(f.horas_turno), 1) as horas_turno,
       round(sum(f.ventas_total), 2) as ventas_total, round(sum(f.ventas_efectivo), 2) as ventas_efectivo, round(sum(f.ventas_tarjeta), 2) as ventas_tarjeta,
       round(sum(f.ventas_transferencia), 2) as ventas_transferencia, round(sum(f.ventas_clip), 2) as ventas_clip, round(sum(f.ventas_gift_card), 2) as ventas_gift_card,
       round(sum(f.ventas_monedero), 2) as ventas_monedero, round(sum(f.retiros), 2) as retiros, round(sum(f.cortesias), 2) as cortesias,
       round(sum(f.cancelaciones_total), 2) as cancelaciones_monto, sum(f.numero_cancelaciones) as cancelaciones,
       round(sum(f.diferencia), 2) as diferencia_neta, round(sum(f.diferencia_abs), 2) as diferencia_abs, count(*) filter (where f.con_diferencia) as turnos_con_diferencia,
       round(100.0 * count(*) filter (where f.con_diferencia) / nullif(count(*), 0), 1) as pct_turnos_con_diferencia
  from piefirme.dw_fact_caja_turnos f where f.estado <> 'abierto' group by 1, 2, 3;

-- OFERTAS · planes, membresías, gift cards y anticipos: lo vendido, lo consumido y el saldo vivo
create or replace view piefirme.dw_calc_kpi_ofertas_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM') as anio_mes, 'Plan de sesiones'::text as tipo, count(*) as vendidos, round(sum(f.precio_total), 2) as importe,
       round(sum(f.saldo_pendiente), 2) as saldo, round(100.0 * sum(f.sesiones_usadas) / nullif(sum(f.sesiones_total), 0), 1) as pct_consumo, count(*) filter (where f.por_caducar_sin_usar) as en_riesgo
  from piefirme.dw_fact_planes f where f.estado <> 'cancelado' group by 1, 2, 3
union all
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM'), 'Membresía', count(*), 0::numeric, 0::numeric, null::numeric, count(*) filter (where f.vencida_sin_renovar)
  from piefirme.dw_fact_membresias f where f.estado <> 'cancelada' group by 1, 2, 3
union all
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM'), 'Gift card', count(*), round(sum(f.monto_inicial), 2), round(sum(f.saldo), 2),
       round(100.0 * sum(f.consumido) / nullif(sum(f.monto_inicial), 0), 1), count(*) filter (where f.saldo_vencido)
  from piefirme.dw_fact_gift_cards f where f.estado <> 'cancelada' group by 1, 2, 3
union all
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM'), 'Anticipo', count(*), round(sum(f.monto), 2), round(coalesce(sum(f.monto) filter (where f.sin_aplicar), 0), 2),
       round(100.0 * coalesce(sum(f.monto) filter (where f.aplicado), 0) / nullif(sum(f.monto), 0), 1), count(*) filter (where f.estado = 'vencido')
  from piefirme.dw_fact_anticipos f where f.estado not in ('pendiente') group by 1, 2, 3;

-- MONEDERO · sede × mes × tipo de movimiento
create or replace view piefirme.dw_calc_kpi_monedero_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, to_char(f.fecha, 'YYYY-MM') as anio_mes, f.tipo, count(*) as movimientos, count(distinct f.paciente_id) as pacientes,
       round(sum(f.monto), 2) as monto
  from piefirme.dw_fact_monedero f group by 1, 2, 3, 4;

-- FACTURACIÓN · sede × mes: facturas vigentes y canceladas, globales y notas de crédito
create or replace view piefirme.dw_calc_kpi_facturacion_mes with (security_invoker = true) as
with fa as (
  select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes,
         count(*) filter (where estado = 'vigente' and tipo_comprobante = 'I') as facturas, count(*) filter (where estado in ('cancelada', 'cancelacion_en_proceso')) as canceladas,
         count(*) filter (where estado = 'vigente' and es_global) as globales, count(*) filter (where estado = 'borrador') as borradores,
         coalesce(sum(total) filter (where estado = 'vigente' and tipo_comprobante = 'I'), 0) as facturado, coalesce(sum(iva) filter (where estado = 'vigente' and tipo_comprobante = 'I'), 0) as iva
    from piefirme.dw_fact_facturas group by 1, 2, 3),
 nc as (
  select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as notas, coalesce(sum(importe), 0) as importe
    from piefirme.dw_fact_notas_credito where estado = 'emitida' group by 1, 2, 3),
 k as (select organizacion_id, sede_id, anio_mes from fa union select organizacion_id, sede_id, anio_mes from nc)
select k.organizacion_id, k.sede_id, k.anio_mes, coalesce(fa.facturas, 0) as facturas, coalesce(fa.canceladas, 0) as canceladas, coalesce(fa.globales, 0) as globales,
       coalesce(fa.borradores, 0) as borradores, round(coalesce(fa.facturado, 0), 2) as facturado, round(coalesce(fa.iva, 0), 2) as iva,
       coalesce(nc.notas, 0) as notas_credito, round(coalesce(nc.importe, 0), 2) as notas_credito_importe
  from k left join fa on (fa.organizacion_id, fa.sede_id, fa.anio_mes) = (k.organizacion_id, k.sede_id, k.anio_mes)
         left join nc on (nc.organizacion_id, nc.sede_id, nc.anio_mes) = (k.organizacion_id, k.sede_id, k.anio_mes);

-- PEDIDOS ESPECIALES · proveedor × sede × mes
create or replace view piefirme.dw_calc_kpi_pedidos_mes with (security_invoker = true) as
select f.organizacion_id, f.sede_id, f.proveedor_id, coalesce(pr.nombre, 'Sin proveedor') as proveedor, to_char(f.fecha, 'YYYY-MM') as anio_mes,
       count(*) as pedidos, sum(f.unidades) as unidades, round(sum(f.total), 2) as total, round(sum(f.anticipo_monto), 2) as anticipos, round(sum(f.saldo_cobrado), 2) as saldos_cobrados,
       count(*) filter (where f.entregado) as entregados, count(*) filter (where f.cancelado) as cancelados, count(*) filter (where f.en_espera) as en_espera,
       round(avg(f.dias_ciclo), 1) as dias_ciclo_prom, round(avg(f.dias_proveedor), 1) as dias_proveedor_prom,
       round(100.0 * count(*) filter (where f.a_tiempo) / nullif(count(*) filter (where f.a_tiempo is not null), 0), 1) as pct_a_tiempo
  from piefirme.dw_fact_pedidos_especiales f left join piefirme.proveedores pr on pr.id = f.proveedor_id group by 1, 2, 3, 4, 5;

-- PAGOS A PROVEEDOR · proveedor × sede × mes: lo pagado, la puntualidad y lo devuelto
create or replace view piefirme.dw_calc_kpi_pagos_proveedor_mes with (security_invoker = true) as
with pg as (
  select organizacion_id, sede_id, proveedor_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as pagos, sum(monto) as pagado,
         count(*) filter (where a_tiempo) as a_tiempo, count(*) filter (where a_tiempo is not null) as con_vencimiento, avg(dias_vs_vencimiento) as dias_prom
    from piefirme.dw_fact_pagos_proveedor group by 1, 2, 3, 4),
 dv as (
  select organizacion_id, sede_id, proveedor_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as devoluciones, sum(cantidad) as unidades, sum(monto_credito) as credito
    from piefirme.dw_fact_devoluciones_proveedor group by 1, 2, 3, 4),
 k as (select organizacion_id, sede_id, proveedor_id, anio_mes from pg union select organizacion_id, sede_id, proveedor_id, anio_mes from dv)
select k.organizacion_id, k.sede_id, k.proveedor_id, coalesce(pr.nombre, 'Sin proveedor') as proveedor, k.anio_mes,
       coalesce(pg.pagos, 0) as pagos, round(coalesce(pg.pagado, 0), 2) as pagado,
       round(100.0 * pg.a_tiempo / nullif(pg.con_vencimiento, 0), 1) as pct_a_tiempo, round(pg.dias_prom, 1) as dias_vs_vencimiento_prom,
       coalesce(dv.devoluciones, 0) as devoluciones, coalesce(dv.unidades, 0) as unidades_devueltas, round(coalesce(dv.credito, 0), 2) as credito_devoluciones
  from k left join pg on (pg.organizacion_id, pg.sede_id, pg.proveedor_id, pg.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.proveedor_id, k.anio_mes)
         left join dv on (dv.organizacion_id, dv.sede_id, dv.proveedor_id, dv.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.proveedor_id, k.anio_mes)
         left join piefirme.proveedores pr on pr.id = k.proveedor_id;

-- RH · registros y desarrollo, sede × mes: checadas, incidencias, bonos, capacitación, evaluaciones, sueldos y movimientos
create or replace view piefirme.dw_calc_kpi_rh_desarrollo_mes with (security_invoker = true) as
with ch as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as checadas, count(*) filter (where es_cobertura) as checadas_cobertura from piefirme.dw_fact_checadas group by 1, 2, 3),
 inc as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as incidencias, sum(dias) as dias_incidencia,
                coalesce(sum(monto) filter (where descuenta), 0) as descuentos from piefirme.dw_fact_incidencias where estado <> 'anulada' group by 1, 2, 3),
 bo as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as bonos, coalesce(sum(monto), 0) as bonos_monto,
               count(*) filter (where cumple_condiciones) as bonos_cumplidos from piefirme.dw_fact_bonos group by 1, 2, 3),
 ca as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as capacitaciones, sum(horas) as horas_capacitacion, sum(costo) as costo_capacitacion
          from piefirme.dw_fact_capacitaciones where estado is distinct from 'cancelada' group by 1, 2, 3),
 ev as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as evaluaciones, avg(calificacion) as calificacion_prom from piefirme.dw_fact_evaluaciones group by 1, 2, 3),
 sd as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) as cambios_sueldo, avg(incremento_pct) as incremento_prom from piefirme.dw_fact_sueldo_historial group by 1, 2, 3),
 mv as (select organizacion_id, sede_id, to_char(fecha, 'YYYY-MM') as anio_mes, count(*) filter (where tipo = 'cambio_sede') as cambios_sede,
               count(*) filter (where tipo = 'cambio_puesto') as cambios_puesto from piefirme.dw_fact_movimientos_empleado group by 1, 2, 3),
 k as (select organizacion_id, sede_id, anio_mes from ch union select organizacion_id, sede_id, anio_mes from inc union select organizacion_id, sede_id, anio_mes from bo
       union select organizacion_id, sede_id, anio_mes from ca union select organizacion_id, sede_id, anio_mes from ev union select organizacion_id, sede_id, anio_mes from sd
       union select organizacion_id, sede_id, anio_mes from mv)
select k.organizacion_id, k.sede_id, k.anio_mes, coalesce(ch.checadas, 0) as checadas, coalesce(ch.checadas_cobertura, 0) as checadas_cobertura,
       coalesce(inc.incidencias, 0) as incidencias, coalesce(inc.dias_incidencia, 0) as dias_incidencia, round(coalesce(inc.descuentos, 0), 2) as descuentos_incidencias,
       coalesce(bo.bonos, 0) as bonos, round(coalesce(bo.bonos_monto, 0), 2) as bonos_monto, coalesce(bo.bonos_cumplidos, 0) as bonos_cumplidos,
       coalesce(ca.capacitaciones, 0) as capacitaciones, round(coalesce(ca.horas_capacitacion, 0), 1) as horas_capacitacion, round(coalesce(ca.costo_capacitacion, 0), 2) as costo_capacitacion,
       coalesce(ev.evaluaciones, 0) as evaluaciones, round(ev.calificacion_prom, 1) as calificacion_prom,
       coalesce(sd.cambios_sueldo, 0) as cambios_sueldo, round(sd.incremento_prom, 1) as incremento_sueldo_prom,
       coalesce(mv.cambios_sede, 0) as cambios_sede, coalesce(mv.cambios_puesto, 0) as cambios_puesto
  from k left join ch on (ch.organizacion_id, ch.sede_id, ch.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.anio_mes)
         left join inc on (inc.organizacion_id, inc.sede_id, inc.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.anio_mes)
         left join bo on (bo.organizacion_id, bo.sede_id, bo.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.anio_mes)
         left join ca on (ca.organizacion_id, ca.sede_id, ca.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.anio_mes)
         left join ev on (ev.organizacion_id, ev.sede_id, ev.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.anio_mes)
         left join sd on (sd.organizacion_id, sd.sede_id, sd.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.anio_mes)
         left join mv on (mv.organizacion_id, mv.sede_id, mv.anio_mes) is not distinct from (k.organizacion_id, k.sede_id, k.anio_mes);

-- COBRANZA · foto actual por sede × clasificación
create or replace view piefirme.dw_calc_kpi_cuentas_cobrar with (security_invoker = true) as
select f.organizacion_id, f.sede_id, f.clasificacion, count(*) filter (where f.saldo > 0 and f.estado <> 'cancelada') as cuentas_abiertas,
       round(coalesce(sum(f.saldo) filter (where f.estado <> 'cancelada'), 0), 2) as saldo, count(*) filter (where f.vencida) as cuentas_vencidas,
       round(coalesce(sum(f.saldo) filter (where f.vencida), 0), 2) as saldo_vencido,
       round(avg(current_date - f.fecha_limite) filter (where f.vencida), 0) as dias_vencido_prom
  from piefirme.dw_fact_cuentas_cobrar f group by 1, 2, 3;

-- ═════════════════════════════ INSTANTÁNEAS (tablas dw_kpi_* nuevas) ═════════════════════════════
do $$
declare n text;
begin
  foreach n in array array['devoluciones_mes', 'promociones_mes', 'caja_mes', 'ofertas_mes', 'monedero_mes', 'facturacion_mes', 'pedidos_mes', 'pagos_proveedor_mes',
                           'rh_desarrollo_mes', 'cuentas_cobrar'] loop
    execute format('create table if not exists piefirme.dw_kpi_%s (like piefirme.dw_calc_kpi_%s)', n, n);
    execute format('alter table piefirme.dw_kpi_%s enable row level security', n);
    execute format('drop policy if exists dw_sel on piefirme.dw_kpi_%s', n);
    execute format('create policy dw_sel on piefirme.dw_kpi_%s for select to authenticated using (organizacion_id = piefirme_app.org_id() and (select piefirme_app.es_admin()))', n);
    execute format('revoke all on piefirme.dw_kpi_%s from anon', n);
    execute format('revoke insert, update, delete, truncate on piefirme.dw_kpi_%s from authenticated', n);
    execute format('revoke all on piefirme.dw_calc_kpi_%s from authenticated, anon', n);
  end loop;
end $$;

-- Refresco por lotes. Los 24 tableros juntos pasan del tiempo máximo de una llamada de la API, así que se recalculan en tres lotes que la
-- aplicación llama en secuencia (src/lib/warehouse.js). Sin lote (null) los recalcula todos, solo útil desde una conexión sin ese límite.
drop function if exists piefirme.dw_refrescar();
create or replace function piefirme.dw_refrescar(p_lote text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare o uuid := piefirme_app.org_id(); n text; c bigint; r jsonb := '{}'::jsonb; lista text[];
begin
  if o is null or not piefirme_app.es_admin() then raise exception 'Solo administración'; end if;
  lista := case p_lote
    when 'base' then array['mensual_sede', 'servicio_mes', 'producto_mes', 'podologo_mes', 'metodo_pago_mes', 'gasto_grupo_mes', 'inventario', 'pacientes']
    when 'temas' then array['compras_mes', 'proveedor_mes', 'ventas_linea_mes', 'inventario_rotacion', 'traspasos_mes', 'rh_mes']
    when 'ampliacion' then array['devoluciones_mes', 'promociones_mes', 'caja_mes', 'ofertas_mes', 'monedero_mes', 'facturacion_mes', 'pedidos_mes', 'pagos_proveedor_mes',
                                 'rh_desarrollo_mes', 'cuentas_cobrar']
    when null then array['mensual_sede', 'servicio_mes', 'producto_mes', 'podologo_mes', 'metodo_pago_mes', 'gasto_grupo_mes', 'inventario', 'pacientes',
                         'compras_mes', 'proveedor_mes', 'ventas_linea_mes', 'inventario_rotacion', 'traspasos_mes', 'rh_mes',
                         'devoluciones_mes', 'promociones_mes', 'caja_mes', 'ofertas_mes', 'monedero_mes', 'facturacion_mes', 'pedidos_mes', 'pagos_proveedor_mes',
                         'rh_desarrollo_mes', 'cuentas_cobrar']
    else null end;
  if lista is null then raise exception 'Lote desconocido: % (base, temas o ampliacion)', p_lote; end if;
  foreach n in array lista loop
    execute format('delete from piefirme.dw_kpi_%s where organizacion_id = $1', n) using o;
    execute format('insert into piefirme.dw_kpi_%s select * from piefirme.dw_calc_kpi_%s where organizacion_id = $1', n, n) using o;
    get diagnostics c = row_count;
    r := r || jsonb_build_object(n, c);
  end loop;
  insert into piefirme.dw_actualizacion (organizacion_id, actualizado_en, actualizado_por, filas) values (o, now(), auth.uid(), r)
  on conflict (organizacion_id) do update set actualizado_en = now(), actualizado_por = auth.uid(), filas = piefirme.dw_actualizacion.filas || excluded.filas;
  return r;
end $$;
revoke all on function piefirme.dw_refrescar(text) from public, anon;
grant execute on function piefirme.dw_refrescar(text) to authenticated;

-- ═════════════════════════════ RESUMEN EJECUTIVO POR TEMA (ampliado) ═════════════════════════════
-- Mismas columnas que en la 398; ahora con devoluciones, promociones, caja, planes y saldos, facturación, pedidos especiales y más RH.
create or replace view piefirme.dw_kpi_resumen_temas with (security_invoker = true) as
with ven as (select organizacion_id, anio_mes, sum(ventas) as ventas, sum(margen) as margen, sum(unidades) as unidades from piefirme.dw_kpi_ventas_linea_mes group by 1, 2),
     tot as (select organizacion_id, anio_mes, sum(ventas) as ventas_total from piefirme.dw_kpi_mensual_sede group by 1, 2),
     dev as (select organizacion_id, anio_mes, sum(monto) as monto, sum(unidades) as unidades, sum(tickets) as tickets from piefirme.dw_kpi_devoluciones_mes group by 1, 2),
     pro as (select organizacion_id, anio_mes, sum(usos) filter (where tipo = 'Cupón impreso') as cupones, sum(descuento) as descuento from piefirme.dw_kpi_promociones_mes group by 1, 2),
     caj as (select organizacion_id, anio_mes, sum(turnos_con_diferencia) as con_dif, sum(diferencia_abs) as dif_abs, sum(cancelaciones_monto) as cancel, sum(retiros) as retiros from piefirme.dw_kpi_caja_mes group by 1, 2),
     ofe as (select organizacion_id, anio_mes, sum(importe) filter (where tipo = 'Plan de sesiones') as planes, sum(importe) filter (where tipo = 'Gift card') as gift,
                    sum(importe) filter (where tipo = 'Anticipo') as anticipos from piefirme.dw_kpi_ofertas_mes group by 1, 2),
     fac as (select organizacion_id, anio_mes, sum(facturado) as facturado, sum(notas_credito_importe) as notas from piefirme.dw_kpi_facturacion_mes group by 1, 2),
     ped as (select organizacion_id, anio_mes, sum(pedidos) as pedidos, sum(total) as total, sum(entregados) as entregados from piefirme.dw_kpi_pedidos_mes group by 1, 2),
     com as (select organizacion_id, anio_mes, sum(importe_ordenado) as importe, sum(ordenes) as ordenes from piefirme.dw_kpi_compras_mes group by 1, 2),
     prv as (select organizacion_id, anio_mes, sum(importe_recibido) as recibido,
                    round(100.0 * sum(pct_a_tiempo * recepciones) / nullif(sum(recepciones) filter (where pct_a_tiempo is not null), 0), 1) as pct_a_tiempo
               from piefirme.dw_kpi_proveedor_mes group by 1, 2),
     pgp as (select organizacion_id, anio_mes, sum(pagado) as pagado, sum(credito_devoluciones) as credito from piefirme.dw_kpi_pagos_proveedor_mes group by 1, 2),
     tra as (select organizacion_id, anio_mes, sum(valor_enviado) as valor, sum(valor_diferencia) as dif from piefirme.dw_kpi_traspasos_mes group by 1, 2),
     rh as (select organizacion_id, anio_mes, sum(plantilla) as plantilla, sum(altas) as altas, sum(bajas) as bajas, sum(nomina_percepciones) as nomina, sum(faltas) as faltas
              from piefirme.dw_kpi_rh_mes group by 1, 2),
     rhd as (select organizacion_id, anio_mes, sum(incidencias) as incidencias, sum(bonos_monto) as bonos, sum(horas_capacitacion) as horas_cap, sum(costo_capacitacion) as costo_cap
               from piefirme.dw_kpi_rh_desarrollo_mes group by 1, 2),
     meses as (select organizacion_id, anio_mes from ven union select organizacion_id, anio_mes from dev union select organizacion_id, anio_mes from pro
               union select organizacion_id, anio_mes from caj union select organizacion_id, anio_mes from ofe union select organizacion_id, anio_mes from fac
               union select organizacion_id, anio_mes from ped union select organizacion_id, anio_mes from com union select organizacion_id, anio_mes from prv
               union select organizacion_id, anio_mes from pgp union select organizacion_id, anio_mes from tra union select organizacion_id, anio_mes from rh
               union select organizacion_id, anio_mes from rhd),
     p as (select to_char(current_date, 'YYYY-MM') as actual, to_char(current_date - interval '1 month', 'YYYY-MM') as anterior, to_char(current_date, 'YYYY') as anio),
     largo as (
       select m.organizacion_id, k.tema, k.metrica, k.unidad, k.orden, k.suma_anio,
              sum(k.valor) filter (where m.anio_mes = p.actual) as mes_actual,
              sum(k.valor) filter (where m.anio_mes = p.anterior) as mes_anterior,
              case when k.suma_anio then sum(k.valor) filter (where left(m.anio_mes, 4) = p.anio and m.anio_mes <= p.actual) end as acumulado_anio
         from meses m cross join p
         left join ven on (ven.organizacion_id, ven.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join tot on (tot.organizacion_id, tot.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join dev on (dev.organizacion_id, dev.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join pro on (pro.organizacion_id, pro.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join caj on (caj.organizacion_id, caj.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join ofe on (ofe.organizacion_id, ofe.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join fac on (fac.organizacion_id, fac.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join ped on (ped.organizacion_id, ped.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join com on (com.organizacion_id, com.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join prv on (prv.organizacion_id, prv.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join pgp on (pgp.organizacion_id, pgp.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join tra on (tra.organizacion_id, tra.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join rh  on (rh.organizacion_id, rh.anio_mes) = (m.organizacion_id, m.anio_mes)
         left join rhd on (rhd.organizacion_id, rhd.anio_mes) = (m.organizacion_id, m.anio_mes)
         cross join lateral (values
           ('Ventas', 'ventas_producto', 'MXN', 1, true, ven.ventas), ('Ventas', 'margen_producto', 'MXN', 2, true, ven.margen),
           ('Ventas', 'unidades_vendidas', 'unidades', 3, true, ven.unidades),
           ('Devoluciones', 'monto_devuelto', 'MXN', 4, true, dev.monto), ('Devoluciones', 'unidades_devueltas', 'unidades', 5, true, dev.unidades),
           ('Devoluciones', 'devoluciones_pct_ventas', '%', 6, false, round(100.0 * dev.monto / nullif(tot.ventas_total, 0), 1)),
           ('Promociones', 'cupones_impresos', 'cupones', 7, true, pro.cupones::numeric), ('Promociones', 'descuento_ofertas', 'MXN', 8, true, pro.descuento),
           ('Planes y saldos', 'planes_vendidos', 'MXN', 9, true, ofe.planes), ('Planes y saldos', 'gift_cards_emitidas', 'MXN', 10, true, ofe.gift),
           ('Planes y saldos', 'anticipos_recibidos', 'MXN', 11, true, ofe.anticipos),
           ('Caja', 'turnos_con_diferencia', 'turnos', 12, true, caj.con_dif::numeric), ('Caja', 'diferencia_efectivo_abs', 'MXN', 13, true, caj.dif_abs),
           ('Caja', 'cancelaciones_monto', 'MXN', 14, true, caj.cancel), ('Caja', 'retiros_de_caja', 'MXN', 15, true, caj.retiros),
           ('Facturación', 'facturado', 'MXN', 16, true, fac.facturado), ('Facturación', 'notas_de_credito', 'MXN', 17, true, fac.notas),
           ('Compras', 'compras_ordenadas', 'MXN', 18, true, com.importe), ('Compras', 'ordenes_de_compra', 'órdenes', 19, true, com.ordenes::numeric),
           ('Compras', 'mercancia_recibida', 'MXN', 20, true, prv.recibido), ('Compras', 'entregas_a_tiempo_pct', '%', 21, false, prv.pct_a_tiempo),
           ('Compras', 'pagado_a_proveedores', 'MXN', 22, true, pgp.pagado), ('Compras', 'credito_devoluciones_proveedor', 'MXN', 23, true, pgp.credito),
           ('Pedidos especiales', 'pedidos_especiales', 'pedidos', 24, true, ped.pedidos::numeric), ('Pedidos especiales', 'pedidos_entregados', 'pedidos', 25, true, ped.entregados::numeric),
           ('Pedidos especiales', 'valor_pedidos_especiales', 'MXN', 26, true, ped.total),
           ('Traspasos', 'valor_traspasado', 'MXN', 27, true, tra.valor), ('Traspasos', 'valor_diferencias_traspaso', 'MXN', 28, true, tra.dif),
           ('Recursos humanos', 'plantilla', 'personas', 29, false, rh.plantilla::numeric), ('Recursos humanos', 'altas', 'personas', 30, true, rh.altas::numeric),
           ('Recursos humanos', 'bajas', 'personas', 31, true, rh.bajas::numeric), ('Recursos humanos', 'costo_nomina', 'MXN', 32, true, rh.nomina),
           ('Recursos humanos', 'faltas', 'días', 33, true, rh.faltas::numeric), ('Recursos humanos', 'incidencias_rh', 'incidencias', 34, true, rhd.incidencias::numeric),
           ('Recursos humanos', 'bonos_calculados', 'MXN', 35, true, rhd.bonos), ('Recursos humanos', 'horas_capacitacion', 'h', 36, true, rhd.horas_cap)
         ) k(tema, metrica, unidad, orden, suma_anio, valor)
        group by 1, 2, 3, 4, 5, 6)
select organizacion_id, tema, metrica, unidad, round(mes_actual, 2) as mes_actual, round(mes_anterior, 2) as mes_anterior,
       round(100.0 * (mes_actual - mes_anterior) / nullif(mes_anterior, 0), 1) as variacion_pct, round(acumulado_anio, 2) as acumulado_anio
  from largo order by orden;

-- ═════════════════════════════ CATÁLOGO Y MÉTRICAS ═════════════════════════════
-- La lista de la 398 queda en dw_catalogo_base / dw_metricas_base; dw_catalogo y dw_metricas son esa lista más las filas de esta migración.
do $$ begin
  if exists (select 1 from pg_views where schemaname = 'piefirme' and viewname = 'dw_catalogo')
     and not exists (select 1 from pg_views where schemaname = 'piefirme' and viewname = 'dw_catalogo_base') then
    alter view piefirme.dw_catalogo rename to dw_catalogo_base;
  end if;
  if exists (select 1 from pg_views where schemaname = 'piefirme' and viewname = 'dw_metricas')
     and not exists (select 1 from pg_views where schemaname = 'piefirme' and viewname = 'dw_metricas_base') then
    alter view piefirme.dw_metricas rename to dw_metricas_base;
  end if;
end $$;

create or replace view piefirme.dw_catalogo with (security_invoker = true) as
select * from piefirme.dw_catalogo_base
union all
select * from (values
  ('dw_dim_oferta', 'dimensión', 'oferta', 'Planes, membresías, gift cards y promociones de catálogo con vigencia y descuento', 'oferta_id', 'Promociones'),
  ('dw_dim_promocion', 'dimensión', 'promoción / cupón', 'Cupones y leyendas que se imprimen en el ticket, con vigencia y tope', 'promocion_id', 'Promociones'),
  ('dw_dim_tipo_incidencia', 'dimensión', 'tipo de incidencia', 'Catálogo de incidencias de RH (falta, permiso, incapacidad…) y si descuenta', 'tipo_incidencia_id', 'Recursos humanos'),
  ('dw_fact_devoluciones', 'hecho', 'renglón devuelto', 'Devolución de venta por renglón: producto, línea, marca, monto, destino (monedero, efectivo, tarjeta), reingreso a inventario y costo', 'devolucion_id', 'Devoluciones'),
  ('dw_fact_devoluciones_ticket', 'hecho', 'devolución de ticket', 'Total devuelto por ticket: monedero, reembolso y días que tardó el reembolso', 'devolucion_ticket_id', 'Devoluciones'),
  ('dw_fact_devoluciones_proveedor', 'hecho', 'devolución a proveedor', 'Mercancía regresada al proveedor y crédito recibido', 'devolucion_id', 'Devoluciones'),
  ('dw_fact_promociones_impresas', 'hecho', 'cupón impreso', 'Cada impresión de una promoción en un ticket, con la venta que lo recibió', 'impacto_id', 'Promociones'),
  ('dw_fact_descuentos_oferta', 'hecho', 'descuento de oferta', 'Descuento aplicado por una oferta a un renglón de venta, con reversos', 'uso_id', 'Promociones'),
  ('dw_fact_monedero', 'hecho', 'movimiento de monedero', 'Abonos por devolución, cargos por pago y reversas del monedero del cliente', 'movimiento_id', 'Planes y saldos'),
  ('dw_fact_gift_cards', 'hecho', 'gift card emitida', 'Tarjetas de regalo: monto inicial, saldo, consumido y saldo vencido', 'gift_card_id', 'Planes y saldos'),
  ('dw_fact_gift_card_mov', 'hecho', 'movimiento de gift card', 'Cargos y abonos de cada tarjeta', 'movimiento_id', 'Planes y saldos'),
  ('dw_fact_anticipos', 'hecho', 'anticipo', 'Anticipos por origen y método, aplicados, sin aplicar y reembolsados', 'anticipo_id', 'Planes y saldos'),
  ('dw_fact_planes', 'hecho', 'plan comprado', 'Planes de sesiones: sesiones usadas, % de uso, saldo y riesgo de caducar sin usar', 'plan_id', 'Planes y saldos'),
  ('dw_fact_membresias', 'hecho', 'membresía', 'Membresías por vigencia y estado', 'membresia_id', 'Planes y saldos'),
  ('dw_fact_cuentas_cobrar', 'hecho', 'cuenta por cobrar', 'Cobranza: importe, cobrado, saldo y vencimiento', 'cxc_id', 'Planes y saldos'),
  ('dw_fact_caja_turnos', 'hecho', 'turno de caja', 'Turno con su corte: ventas por medio de pago, retiros, cancelaciones y diferencia de efectivo', 'turno_id', 'Caja'),
  ('dw_fact_movimientos_caja', 'hecho', 'movimiento de caja', 'Retiros, gastos, devoluciones y depósitos de caja', 'movimiento_id', 'Caja'),
  ('dw_fact_inv_reportes_venta', 'hecho', 'reporte de venta (inventario móvil)', 'Nota contra ticket reportado desde el inventario móvil y su diferencia', 'reporte_id', 'Caja'),
  ('dw_fact_facturas', 'hecho', 'factura (CFDI)', 'Facturas por estado, tipo, global o de cliente, con subtotal, IVA y total', 'factura_id', 'Facturación'),
  ('dw_fact_notas_credito', 'hecho', 'nota de crédito', 'Notas de crédito por devolución, descuento o bonificación', 'nota_credito_id', 'Facturación'),
  ('dw_fact_pedidos_especiales', 'hecho', 'pedido especial', 'Pedidos a proveedor (zapato, plantilla, aditamento): anticipo, saldo, días de ciclo y entrega a tiempo', 'pedido_id', 'Pedidos especiales'),
  ('dw_fact_pagos_proveedor', 'hecho', 'pago a proveedor', 'Pagos contra el vencimiento de la cuenta por pagar', 'pago_id', 'Compras'),
  ('dw_fact_checadas', 'hecho', 'checada', 'Entradas y salidas del personal, con marca de cobertura en otra sucursal', 'checada_id', 'Recursos humanos'),
  ('dw_fact_incidencias', 'hecho', 'incidencia de RH', 'Faltas, permisos e incapacidades con días y descuento', 'incidencia_id', 'Recursos humanos'),
  ('dw_fact_bonos', 'hecho', 'bono calculado', 'Bonos por periodo: base, meta, monto y si cumplió', 'bono_id', 'Recursos humanos'),
  ('dw_fact_capacitaciones', 'hecho', 'capacitación', 'Cursos tomados: horas, costo, calificación y constancia', 'capacitacion_id', 'Recursos humanos'),
  ('dw_fact_evaluaciones', 'hecho', 'evaluación de desempeño', 'Evaluaciones por periodo con calificación y nivel', 'evaluacion_id', 'Recursos humanos'),
  ('dw_fact_sueldo_historial', 'hecho', 'cambio de sueldo', 'Sueldo anterior y nuevo con porcentaje de incremento', 'cambio_id', 'Recursos humanos'),
  ('dw_fact_movimientos_empleado', 'hecho', 'movimiento de expediente', 'Altas, bajas, cambios de sede y cambios de puesto', 'movimiento_id', 'Recursos humanos'),
  ('dw_kpi_devoluciones_mes', 'tablero', 'sede × mes × tipo × línea × destino', 'Tickets, unidades, monto, costo, reingresos y devoluciones por cancelación', 'sede_id, anio_mes, tipo, linea, destino', 'Devoluciones'),
  ('dw_kpi_promociones_mes', 'tablero', 'promoción × sede × mes', 'Cupones impresos con las ventas asociadas y descuentos de oferta con reversos', 'tipo, nombre, sede_id, anio_mes', 'Promociones'),
  ('dw_kpi_ofertas_mes', 'tablero', 'tipo × sede × mes', 'Planes, membresías, gift cards y anticipos: vendidos, importe, saldo, % de consumo y en riesgo', 'tipo, sede_id, anio_mes', 'Planes y saldos'),
  ('dw_kpi_monedero_mes', 'tablero', 'tipo × sede × mes', 'Movimientos, pacientes y monto del monedero', 'tipo, sede_id, anio_mes', 'Planes y saldos'),
  ('dw_kpi_cuentas_cobrar', 'tablero', 'sede × clasificación', 'Cobranza abierta, vencida y días de atraso', 'sede_id, clasificacion', 'Planes y saldos'),
  ('dw_kpi_caja_mes', 'tablero', 'sede × mes', 'Turnos, ventas por medio, retiros, cancelaciones y turnos con diferencia de efectivo', 'sede_id, anio_mes', 'Caja'),
  ('dw_kpi_facturacion_mes', 'tablero', 'sede × mes', 'Facturas vigentes y canceladas, globales, IVA y notas de crédito', 'sede_id, anio_mes', 'Facturación'),
  ('dw_kpi_pedidos_mes', 'tablero', 'proveedor × sede × mes', 'Pedidos especiales, anticipos, entregados, cancelados, días de ciclo y entrega a tiempo', 'proveedor_id, sede_id, anio_mes', 'Pedidos especiales'),
  ('dw_kpi_pagos_proveedor_mes', 'tablero', 'proveedor × sede × mes', 'Pagos, puntualidad contra vencimiento y devoluciones a proveedor', 'proveedor_id, sede_id, anio_mes', 'Compras'),
  ('dw_kpi_rh_desarrollo_mes', 'tablero', 'sede × mes', 'Checadas, incidencias, bonos, capacitación, evaluaciones, cambios de sueldo, sede y puesto', 'sede_id, anio_mes', 'Recursos humanos')
) v(objeto, tipo, grano, descripcion, llaves, tema);

create or replace view piefirme.dw_metricas with (security_invoker = true) as
select * from piefirme.dw_metricas_base
union all
select * from (values
  ('monto_devuelto', 'Σ monto de renglones devueltos', 'dw_fact_devoluciones', 'MXN', 'Devoluciones'),
  ('devoluciones_pct_ventas', '100 × monto devuelto ÷ ventas del mes', 'dw_kpi_devoluciones_mes', '%', 'Devoluciones'),
  ('unidades_devueltas', 'Σ cantidad de renglones devueltos', 'dw_fact_devoluciones', 'unidades', 'Devoluciones'),
  ('dias_reembolso', 'Promedio de (reembolso − devolución) en devoluciones a tarjeta', 'dw_fact_devoluciones_ticket', 'días', 'Devoluciones'),
  ('credito_devoluciones_proveedor', 'Σ crédito recibido por devoluciones a proveedor', 'dw_fact_devoluciones_proveedor', 'MXN', 'Devoluciones'),
  ('cupones_impresos', 'Conteo de impresiones de promociones en tickets', 'dw_fact_promociones_impresas', 'cupones', 'Promociones'),
  ('descuento_ofertas', 'Σ descuento de ofertas sin reversar', 'dw_fact_descuentos_oferta', 'MXN', 'Promociones'),
  ('planes_vendidos', 'Σ precio total de planes no cancelados', 'dw_fact_planes', 'MXN', 'Planes y saldos'),
  ('pct_consumo_plan', '100 × sesiones usadas ÷ sesiones compradas', 'dw_kpi_ofertas_mes', '%', 'Planes y saldos'),
  ('gift_cards_emitidas', 'Σ monto inicial de gift cards no canceladas', 'dw_fact_gift_cards', 'MXN', 'Planes y saldos'),
  ('anticipos_recibidos', 'Σ monto de anticipos pagados', 'dw_fact_anticipos', 'MXN', 'Planes y saldos'),
  ('saldo_cobranza', 'Σ saldo de cuentas por cobrar no canceladas', 'dw_kpi_cuentas_cobrar', 'MXN', 'Planes y saldos'),
  ('turnos_con_diferencia', 'Turnos cerrados con |diferencia de efectivo| ≥ 0.01', 'dw_fact_caja_turnos', 'turnos', 'Caja'),
  ('diferencia_efectivo_abs', 'Σ |diferencia| de efectivo de turnos cerrados', 'dw_fact_caja_turnos', 'MXN', 'Caja'),
  ('cancelaciones_monto', 'Σ cancelaciones registradas en el corte', 'dw_fact_caja_turnos', 'MXN', 'Caja'),
  ('retiros_de_caja', 'Σ retiros del corte', 'dw_fact_caja_turnos', 'MXN', 'Caja'),
  ('facturado', 'Σ total de facturas vigentes de ingreso', 'dw_fact_facturas', 'MXN', 'Facturación'),
  ('notas_de_credito', 'Σ importe de notas de crédito emitidas', 'dw_fact_notas_credito', 'MXN', 'Facturación'),
  ('pedidos_especiales', 'Conteo de pedidos especiales creados', 'dw_fact_pedidos_especiales', 'pedidos', 'Pedidos especiales'),
  ('dias_ciclo_pedido', 'Promedio de (entrega − solicitud) de pedidos entregados', 'dw_fact_pedidos_especiales', 'días', 'Pedidos especiales'),
  ('pagado_a_proveedores', 'Σ pagos a proveedor', 'dw_fact_pagos_proveedor', 'MXN', 'Compras'),
  ('pagos_a_tiempo_pct', '100 × pagos con fecha ≤ vencimiento ÷ pagos con vencimiento', 'dw_kpi_pagos_proveedor_mes', '%', 'Compras'),
  ('incidencias_rh', 'Incidencias de RH no anuladas', 'dw_fact_incidencias', 'incidencias', 'Recursos humanos'),
  ('bonos_calculados', 'Σ monto de bonos calculados', 'dw_fact_bonos', 'MXN', 'Recursos humanos'),
  ('horas_capacitacion', 'Σ horas de cursos no cancelados', 'dw_fact_capacitaciones', 'h', 'Recursos humanos'),
  ('calificacion_evaluaciones', 'Promedio de calificación de evaluaciones de desempeño', 'dw_fact_evaluaciones', 'puntos', 'Recursos humanos'),
  ('incremento_sueldo_pct', '100 × (sueldo nuevo − anterior) ÷ anterior; promedio', 'dw_fact_sueldo_historial', '%', 'Recursos humanos')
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

-- Que la API (PostgREST) vea de inmediato las vistas y la nueva firma de dw_refrescar.
notify pgrst, 'reload schema';
