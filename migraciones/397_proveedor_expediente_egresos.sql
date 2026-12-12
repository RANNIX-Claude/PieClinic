-- 397 · Expediente completo del proveedor y hoja de egresos a proveedores (dic-2026).
-- Pedido del dueño: en Proveedores (tabla y mosaico) se entra al expediente y ahí se ve TODO: datos generales, la documentación
-- que se le pide (n contratos con su vigencia, constancia fiscal, opinión de cumplimiento, acta, etc.), las compras con su detalle y
-- los n documentos con que se compró (factura, nota de compra, fotos), lo que se le debe (cuentas por pagar) y cómo se le pagó.
-- Los pagos a proveedores de insumos son EGRESOS y tienen su propia hoja, aparte de la sección de Gastos.
--
-- 1. proveedor_documentos: más tipos, folio, vigencia desde/hasta, monto, descripción y liga opcional a una compra, una orden o un pago.
-- 2. prp_proveedor_documentos: el documento con su estado de vigencia y la compra/orden/pago al que pertenece.
-- 3. prp_proveedores_resumen: cifras por proveedor para la tabla y el mosaico (comprado, saldo, vencido, pagado, contratos).
-- 4. prp_proveedor_estado_cuenta: cargos (cuentas por pagar) y abonos (pagos) para el estado de cuenta con saldo corrido.
-- 5. prp_egresos_proveedor: hoja de pagos a proveedores (egresos), con cuenta de origen, quién autorizó y comprobantes.
-- Todo es lectura sobre tablas que ya filtran por rol (solo Administración ve compras, cuentas y pagos): vistas security_invoker.

-- ───────────── 1. documentos del proveedor ─────────────
alter table piefirme.proveedor_documentos drop constraint if exists proveedor_documentos_tipo_check;
alter table piefirme.proveedor_documentos add constraint proveedor_documentos_tipo_check check (tipo in (
  'contrato', 'convenio', 'constancia_fiscal', 'opinion_cumplimiento', 'acta_constitutiva', 'poder_representante', 'identificacion',
  'comprobante_domicilio', 'estado_cuenta_bancario', 'cotizacion', 'lista_precios', 'factura', 'nota_compra', 'comprobante_pago', 'garantia', 'otro'));

alter table piefirme.proveedor_documentos
  add column if not exists folio               text,
  add column if not exists vigente_desde       date,
  add column if not exists monto               numeric(14,2),
  add column if not exists descripcion         text,
  add column if not exists compra_documento_id uuid references piefirme.compras_documentos(id) on delete set null,
  add column if not exists orden_compra_id     uuid references piefirme.ordenes_compra(id) on delete set null,
  add column if not exists pago_id             uuid references piefirme.pagos_proveedor(id) on delete set null,
  add column if not exists mime                text,
  add column if not exists tamano_kb           integer;

alter table piefirme.proveedor_documentos drop constraint if exists proveedor_documentos_monto_check;
alter table piefirme.proveedor_documentos add constraint proveedor_documentos_monto_check check (monto is null or monto >= 0);
alter table piefirme.proveedor_documentos drop constraint if exists proveedor_documentos_vigencia_check;
alter table piefirme.proveedor_documentos add constraint proveedor_documentos_vigencia_check
  check (vigente_desde is null or vigente_hasta is null or vigente_desde <= vigente_hasta);

create index if not exists proveedor_documentos_compra_idx on piefirme.proveedor_documentos (compra_documento_id) where compra_documento_id is not null;
create index if not exists proveedor_documentos_orden_idx on piefirme.proveedor_documentos (orden_compra_id) where orden_compra_id is not null;
create index if not exists proveedor_documentos_pago_idx on piefirme.proveedor_documentos (pago_id) where pago_id is not null;

-- Un documento ligado a una compra, orden o pago debe ser del mismo proveedor (y de la misma organización).
create or replace function piefirme_app.c_proveedor_documento_liga() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if new.compra_documento_id is not null and not exists (select 1 from piefirme.compras_documentos d
       where d.id = new.compra_documento_id and d.organizacion_id = new.organizacion_id and d.proveedor_id = new.proveedor_id) then
    raise exception 'la compra no es de este proveedor' using errcode = '22023';
  end if;
  if new.orden_compra_id is not null and not exists (select 1 from piefirme.ordenes_compra o
       where o.id = new.orden_compra_id and o.organizacion_id = new.organizacion_id and o.proveedor_id = new.proveedor_id) then
    raise exception 'la orden de compra no es de este proveedor' using errcode = '22023';
  end if;
  if new.pago_id is not null and not exists (select 1 from piefirme.pagos_proveedor g join piefirme.cuentas_por_pagar c on c.id = g.cuenta_pagar_id
       where g.id = new.pago_id and g.organizacion_id = new.organizacion_id and c.proveedor_id = new.proveedor_id) then
    raise exception 'el pago no es de este proveedor' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists t_proveedor_documento_liga on piefirme.proveedor_documentos;
create trigger t_proveedor_documento_liga before insert or update on piefirme.proveedor_documentos
  for each row execute function piefirme_app.c_proveedor_documento_liga();

-- ───────────── 2. documentos con vigencia ─────────────
drop view if exists piefirme.prp_proveedor_documentos;
create view piefirme.prp_proveedor_documentos with (security_invoker = true) as
select d.id, d.organizacion_id, d.proveedor_id, d.tipo, d.nombre, d.folio, d.descripcion, d.monto, d.archivo_path, d.mime, d.tamano_kb,
       d.vigente_desde, d.vigente_hasta,
       case when d.vigente_hasta is null then 'sin_vigencia'
            when d.vigente_hasta < current_date then 'vencido'
            when d.vigente_desde is not null and d.vigente_desde > current_date then 'por_iniciar'
            when d.vigente_hasta <= current_date + 30 then 'por_vencer'
            else 'vigente' end as vigencia,
       case when d.vigente_hasta is null then null else d.vigente_hasta - current_date end as dias_para_vencer,
       d.compra_documento_id, cd.fecha as compra_fecha, nullif(coalesce(cd.serie, '') || coalesce(cd.folio, ''), '') as compra_folio,
       d.orden_compra_id, oc.folio as orden_folio, oc.fecha as orden_fecha,
       d.pago_id, pg.fecha as pago_fecha, pg.monto as pago_monto,
       d.subido_por, nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), '') as subido_por_nombre, d.created_at
  from piefirme.proveedor_documentos d
  left join piefirme.compras_documentos cd on cd.id = d.compra_documento_id
  left join piefirme.ordenes_compra oc on oc.id = d.orden_compra_id
  left join piefirme.pagos_proveedor pg on pg.id = d.pago_id
  left join piefirme.perfiles pf on pf.id = d.subido_por;

-- ───────────── 3. resumen por proveedor (tabla y mosaico) ─────────────
drop view if exists piefirme.prp_proveedores_resumen;
create view piefirme.prp_proveedores_resumen with (security_invoker = true) as
select p.id as proveedor_id, p.organizacion_id,
       o.ordenes_12m, o.ordenado_12m, o.ultima_orden,
       c.compras_12m, c.comprado_docs_12m, c.ultima_factura,
       coalesce(o.ordenado_12m, 0) + coalesce(c.comprado_docs_12m, 0) as comprado_12m,
       greatest(o.ultima_orden, c.ultima_factura) as ultima_compra,
       x.cuentas_abiertas, x.saldo_pagar, x.saldo_vencido, x.proximo_vencimiento,
       g.pagos_12m, g.pagado_12m, g.ultimo_pago,
       dd.contratos, dd.contratos_vigentes, dd.contratos_por_vencer, dd.documentos, dd.documentos_vencidos
  from piefirme.proveedores p
  left join lateral (select count(*)::int as ordenes_12m, coalesce(sum(oc.total), 0) as ordenado_12m,
                            (select max(o2.fecha) from piefirme.ordenes_compra o2 where o2.proveedor_id = p.id and o2.estado <> 'cancelada') as ultima_orden
                       from piefirme.ordenes_compra oc
                      where oc.proveedor_id = p.id and oc.estado <> 'cancelada' and oc.fecha >= current_date - 365) o on true
  left join lateral (select count(*)::int as compras_12m, coalesce(sum(nullif(cd.total, 0)), sum(cd.subtotal), 0) as comprado_docs_12m,
                            (select max(c2.fecha) from piefirme.compras_documentos c2 where c2.proveedor_id = p.id) as ultima_factura
                       from piefirme.compras_documentos cd
                      where cd.proveedor_id = p.id and cd.fecha >= current_date - 365) c on true
  left join lateral (select count(*)::int as cuentas_abiertas, coalesce(sum(cp.saldo), 0) as saldo_pagar,
                            coalesce(sum(cp.saldo) filter (where cp.fecha_vencimiento < current_date), 0) as saldo_vencido,
                            min(cp.fecha_vencimiento) as proximo_vencimiento
                       from piefirme.cuentas_por_pagar cp
                      where cp.proveedor_id = p.id and cp.estado not in ('pagada', 'cancelada')) x on true
  left join lateral (select count(*)::int as pagos_12m, coalesce(sum(pg.monto), 0) as pagado_12m,
                            (select max(g2.fecha) from piefirme.pagos_proveedor g2 join piefirme.cuentas_por_pagar c3 on c3.id = g2.cuenta_pagar_id where c3.proveedor_id = p.id) as ultimo_pago
                       from piefirme.pagos_proveedor pg join piefirme.cuentas_por_pagar cp on cp.id = pg.cuenta_pagar_id
                      where cp.proveedor_id = p.id and pg.fecha >= current_date - 365) g on true
  left join lateral (select count(*) filter (where d.tipo in ('contrato', 'convenio'))::int as contratos,
                            count(*) filter (where d.tipo in ('contrato', 'convenio') and (d.vigente_hasta is null or d.vigente_hasta >= current_date)
                                             and (d.vigente_desde is null or d.vigente_desde <= current_date))::int as contratos_vigentes,
                            count(*) filter (where d.tipo in ('contrato', 'convenio') and d.vigente_hasta between current_date and current_date + 30)::int as contratos_por_vencer,
                            count(*)::int as documentos,
                            count(*) filter (where d.vigente_hasta < current_date)::int as documentos_vencidos
                       from piefirme.proveedor_documentos d where d.proveedor_id = p.id) dd on true;

-- ───────────── 4. estado de cuenta (cargos y abonos) ─────────────
drop view if exists piefirme.prp_proveedor_estado_cuenta;
create view piefirme.prp_proveedor_estado_cuenta with (security_invoker = true) as
select c.organizacion_id, c.proveedor_id, c.sede_id, 'cargo'::text as movimiento, c.id as cuenta_pagar_id, null::uuid as pago_id,
       c.fecha_emision as fecha, coalesce(c.folio_factura, 'Pendiente de factura') as documento, c.concepto,
       c.importe as cargo, 0::numeric(14,2) as abono, null::text as forma_pago, c.fecha_vencimiento, c.created_at
  from piefirme.cuentas_por_pagar c
 where c.estado <> 'cancelada'
union all
select g.organizacion_id, c.proveedor_id, g.sede_id, 'abono', c.id, g.id,
       g.fecha, coalesce(nullif(g.referencia, ''), 'Pago ' || g.forma_pago), 'Pago a factura ' || coalesce(c.folio_factura, 'pendiente'),
       0, g.monto, g.forma_pago, null::date, g.created_at
  from piefirme.pagos_proveedor g join piefirme.cuentas_por_pagar c on c.id = g.cuenta_pagar_id;

-- ───────────── 5. hoja de egresos a proveedores ─────────────
drop view if exists piefirme.prp_egresos_proveedor;
create view piefirme.prp_egresos_proveedor with (security_invoker = true) as
select g.id, g.organizacion_id, g.sede_id, s.nombre as sede_nombre, g.fecha, to_char(g.fecha, 'YYYY-MM') as periodo,
       g.monto, g.forma_pago, g.referencia, g.nota,
       c.id as cuenta_pagar_id, c.folio_factura, c.concepto, c.importe as importe_factura, c.saldo as saldo_factura,
       c.fecha_vencimiento, (g.fecha > c.fecha_vencimiento) as pagado_tarde,
       p.id as proveedor_id, p.clave as proveedor_clave, p.nombre as proveedor_nombre, p.categoria as proveedor_categoria,
       g.cuenta_bancaria_id, case when cb.id is null then null else cb.banco || ' · ' || cb.alias || ' ··' || cb.terminacion end as cuenta_origen,
       g.autorizado_por, nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), '') as autorizado_por_nombre,
       exists (select 1 from piefirme.conciliaciones k where k.pago_proveedor_id = g.id) as conciliado,
       (select count(*) from piefirme.proveedor_documentos d where d.pago_id = g.id)::int as comprobantes,
       g.gasto_id, g.created_at
  from piefirme.pagos_proveedor g
  join piefirme.cuentas_por_pagar c on c.id = g.cuenta_pagar_id
  join piefirme.proveedores p on p.id = c.proveedor_id
  join piefirme.sedes s on s.id = g.sede_id
  left join piefirme.cuentas_bancarias cb on cb.id = g.cuenta_bancaria_id
  left join piefirme.perfiles pf on pf.id = g.autorizado_por;

grant select on piefirme.prp_proveedor_documentos, piefirme.prp_proveedores_resumen, piefirme.prp_proveedor_estado_cuenta, piefirme.prp_egresos_proveedor to authenticated;
revoke all on piefirme.prp_proveedor_documentos, piefirme.prp_proveedores_resumen, piefirme.prp_proveedor_estado_cuenta, piefirme.prp_egresos_proveedor from anon;

notify pgrst, 'reload schema';
