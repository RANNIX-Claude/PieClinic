-- 611 · Gastos administrativos completos para los estados financieros (pedido del dueño, 2026-12-24).
--   1. conceptos_gasto: catálogo editable bajo cada grupo (Luz, Agua, Renta, Sueldos…). El grupo sigue decidiendo el renglón del estado de resultados.
--   2. gastos.concepto_id y gastos.recurrente_id; los gastos fijos (gastos_recurrentes, 067) también llevan concepto. Al guardar un gasto que viene
--      de un gasto fijo, su próxima fecha avanza sola según la frecuencia.
--   3. La nómina llega a los gastos: hasta hoy marcarla «pagada» no dejaba gasto y «Sueldos y comisiones» salía en cero. Ahora, por sucursal de contrato:
--      un gasto por el neto pagado y otro por lo retenido (IMSS, ISR y otras deducciones). Suma = percepciones − descuentos por incidencias.
--      nomina_registrar_gasto(periodo) sirve para las nóminas pagadas antes de esta migración. No duplica.
-- Depende de: 042, 044, 052, 067, 071.

create table if not exists piefirme.conceptos_gasto (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null default piefirme_app.org_id() references piefirme.organizaciones(id) on delete cascade,
  grupo_id         uuid not null references piefirme.grupos_gasto(id) on delete cascade,
  clave            text not null,
  nombre           text not null check (btrim(nombre) <> ''),
  orden            integer not null default 500,
  activo           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organizacion_id, clave)
);
create index if not exists conceptos_gasto_grupo on piefirme.conceptos_gasto (grupo_id);
grant select, insert, update on piefirme.conceptos_gasto to authenticated;
revoke all on piefirme.conceptos_gasto from anon;
select piefirme_app.c_politicas('conceptos_gasto', p_ver => array['administrador', 'operario', 'encargado'], p_ins => array['administrador'], p_upd => array['administrador'], p_sede => 'no');
select piefirme_app.c_triggers('conceptos_gasto');

create or replace function piefirme_app.sembrar_conceptos_gasto(p_org uuid) returns void
language sql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  insert into piefirme.conceptos_gasto (organizacion_id, grupo_id, clave, nombre, orden)
  select p_org, g.id, c.clave, c.nombre, c.orden
    from (values
      ('renta', 'renta_local', 'Renta del local', 10), ('renta', 'mantenimiento_plaza', 'Cuota de mantenimiento de plaza', 20), ('renta', 'predial', 'Predial', 30),
      ('servicios', 'luz', 'Luz', 10), ('servicios', 'agua', 'Agua', 20), ('servicios', 'gas', 'Gas', 30), ('servicios', 'internet', 'Internet', 40),
      ('servicios', 'telefono', 'Teléfono y celulares', 50), ('servicios', 'seguridad', 'Seguridad y alarma', 60), ('servicios', 'basura', 'Recolección de basura', 70),
      ('servicios', 'rpbi', 'Recolección de residuos biológicos (RPBI)', 80),
      ('nomina_personal', 'sueldos', 'Sueldos y comisiones', 10), ('nomina_personal', 'retenciones_nomina', 'Retenciones de nómina (IMSS, ISR y otras)', 20),
      ('nomina_personal', 'cuotas_patronales', 'IMSS, Infonavit y SAR patronal', 30), ('nomina_personal', 'impuesto_nomina', 'Impuesto sobre nómina', 40),
      ('nomina_personal', 'honorarios_personal', 'Honorarios de personal', 50), ('nomina_personal', 'aguinaldo', 'Aguinaldo', 60), ('nomina_personal', 'finiquitos', 'Finiquitos y liquidaciones', 70),
      ('nomina_personal', 'capacitacion', 'Capacitación', 80), ('nomina_personal', 'uniformes', 'Uniformes', 90),
      ('insumos_curacion', 'material_curacion', 'Material de curación', 10), ('insumos_curacion', 'instrumental', 'Instrumental', 20),
      ('mantenimiento', 'mant_local', 'Mantenimiento del local', 10), ('mantenimiento', 'mant_equipo', 'Mantenimiento de equipo', 20),
      ('combustible', 'gasolina', 'Gasolina', 10), ('publicidad', 'redes_sociales', 'Publicidad en redes sociales', 10), ('publicidad', 'impresos', 'Impresos y anuncios', 20),
      ('licencias_permisos', 'licencia_funcionamiento', 'Licencia de funcionamiento', 10), ('licencias_permisos', 'proteccion_civil', 'Protección civil', 20),
      ('comision_bancaria', 'comision_cuenta', 'Comisiones de la cuenta', 10), ('papeleria', 'papeleria_oficina', 'Papelería y consumibles', 10),
      ('limpieza_aseo', 'articulos_limpieza', 'Artículos de limpieza', 10), ('limpieza_aseo', 'servicio_limpieza', 'Servicio de limpieza', 20),
      ('otros', 'contabilidad', 'Contador y asesoría', 10), ('otros', 'seguros', 'Seguros', 20), ('otros', 'mensajeria', 'Mensajería y paquetería', 30),
      ('otros', 'viaticos', 'Viáticos y transporte', 40), ('otros', 'impuestos', 'Otros impuestos y derechos', 50)
    ) c(grupo, clave, nombre, orden)
    join piefirme.grupos_gasto g on g.organizacion_id = p_org and g.clave = c.grupo
  on conflict (organizacion_id, clave) do nothing
$$;
revoke all on function piefirme_app.sembrar_conceptos_gasto(uuid) from public, anon, authenticated;
create or replace function piefirme_app.t_sembrar_conceptos_gasto() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin perform piefirme_app.sembrar_conceptos_gasto(new.id); return null; end $$;
drop trigger if exists t_sembrar_fin_conceptos on piefirme.organizaciones;   -- por orden alfabético corre después de t_sembrar_fin (grupos)
create trigger t_sembrar_fin_conceptos after insert on piefirme.organizaciones for each row execute function piefirme_app.t_sembrar_conceptos_gasto();
select piefirme_app.sembrar_conceptos_gasto(id) from piefirme.organizaciones;

alter table piefirme.gastos_recurrentes add column if not exists concepto_id uuid references piefirme.conceptos_gasto(id) on delete set null;
alter table piefirme.gastos add column if not exists concepto_id uuid references piefirme.conceptos_gasto(id) on delete set null;
alter table piefirme.gastos add column if not exists recurrente_id uuid references piefirme.gastos_recurrentes(id) on delete set null;
alter table piefirme.gastos add column if not exists periodo_nomina_id uuid references piefirme.periodos_nomina(id) on delete restrict;
create index if not exists gastos_concepto on piefirme.gastos (concepto_id) where concepto_id is not null;
create index if not exists gastos_periodo_nomina on piefirme.gastos (periodo_nomina_id) where periodo_nomina_id is not null;

-- El concepto debe ser de la misma clínica y del grupo elegido
create or replace function piefirme_app.gasto_concepto_bi() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if new.concepto_id is not null and not exists (select 1 from piefirme.conceptos_gasto c where c.id = new.concepto_id and c.organizacion_id = new.organizacion_id and c.grupo_id = new.grupo_id) then
    raise exception 'el concepto no pertenece al grupo de gasto elegido' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists t_z_concepto on piefirme.gastos;
create trigger t_z_concepto before insert or update of concepto_id, grupo_id on piefirme.gastos for each row execute function piefirme_app.gasto_concepto_bi();
drop trigger if exists t_z_concepto on piefirme.gastos_recurrentes;
create trigger t_z_concepto before insert or update of concepto_id, grupo_id on piefirme.gastos_recurrentes for each row execute function piefirme_app.gasto_concepto_bi();

-- Gasto fijo registrado → avanza su próxima fecha
create or replace function piefirme_app.gasto_recurrente_ai() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r piefirme.gastos_recurrentes%rowtype; v date; v_mes date;
begin
  select * into r from piefirme.gastos_recurrentes where id = new.recurrente_id and organizacion_id = new.organizacion_id for update;
  if not found then raise exception 'gasto fijo inexistente' using errcode = 'PF404'; end if;
  v := case r.frecuencia when 'semanal' then r.proxima_fecha + 7 when 'quincenal' then r.proxima_fecha + 15
            when 'mensual' then (r.proxima_fecha + interval '1 month')::date when 'bimestral' then (r.proxima_fecha + interval '2 months')::date
            else (r.proxima_fecha + interval '1 year')::date end;
  if r.frecuencia in ('mensual', 'bimestral') and r.dia_del_mes is not null then
    v_mes := date_trunc('month', v)::date;
    v := v_mes + (least(r.dia_del_mes::int, extract(day from (v_mes + interval '1 month' - interval '1 day'))::int) - 1);
  end if;
  update piefirme.gastos_recurrentes set ultima_generada = new.fecha, proxima_fecha = v, activo = activo and (fecha_fin is null or v <= fecha_fin) where id = r.id;
  return null;
end $$;
drop trigger if exists t_z_recurrente on piefirme.gastos;
create trigger t_z_recurrente after insert on piefirme.gastos for each row when (new.recurrente_id is not null) execute function piefirme_app.gasto_recurrente_ai();

-- ───────────── nómina pagada → gasto ─────────────
create or replace function piefirme_app.nomina_a_gasto(p_periodo uuid) returns integer
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare per piefirme.periodos_nomina%rowtype; s record; v_grupo uuid; v_sueldos uuid; v_ret uuid; v_fecha date; n integer := 0; v_txt text;
begin
  select * into per from piefirme.periodos_nomina where id = p_periodo for update;
  if not found or per.estado <> 'pagada' then raise exception 'solo una nómina pagada se registra como gasto' using errcode = 'PF409'; end if;
  if exists (select 1 from piefirme.gastos where periodo_nomina_id = per.id and estado <> 'anulado') then return 0; end if;
  select id into v_grupo from piefirme.grupos_gasto where organizacion_id = per.organizacion_id and clave = 'nomina_personal';
  if v_grupo is null then raise exception 'falta el grupo de gasto «Nómina / Personal»' using errcode = 'PF409'; end if;
  select id into v_sueldos from piefirme.conceptos_gasto where organizacion_id = per.organizacion_id and clave = 'sueldos' and grupo_id = v_grupo;
  select id into v_ret from piefirme.conceptos_gasto where organizacion_id = per.organizacion_id and clave = 'retenciones_nomina' and grupo_id = v_grupo;
  v_fecha := coalesce(per.fecha_pago, per.hasta);
  v_txt := 'Nómina ' || per.periodicidad || ' del ' || to_char(per.desde, 'DD/MM/YYYY') || ' al ' || to_char(per.hasta, 'DD/MM/YYYY');
  for s in select sede_id, count(*) as personas, sum(neto) as neto, sum(imss + isr + otras_deducciones) as retenido from piefirme.prenomina where periodo_id = per.id group by sede_id loop
    if s.neto > 0 then
      insert into piefirme.gastos (organizacion_id, sede_id, fecha, grupo_id, concepto_id, metodo_pago, subtotal, iva, total, descripcion, origen_captura, origen_modulo, estado, periodo_nomina_id)
      values (per.organizacion_id, s.sede_id, v_fecha, v_grupo, v_sueldos, 'transferencia', s.neto, 0, s.neto, v_txt || ' · neto de ' || s.personas || ' persona(s)', 'sistema', 'nomina', 'guardado', per.id);
      n := n + 1;
    end if;
    if s.retenido > 0 then
      insert into piefirme.gastos (organizacion_id, sede_id, fecha, grupo_id, concepto_id, metodo_pago, subtotal, iva, total, descripcion, origen_captura, origen_modulo, estado, periodo_nomina_id)
      values (per.organizacion_id, s.sede_id, v_fecha, v_grupo, v_ret, 'transferencia', s.retenido, 0, s.retenido, v_txt || ' · retenciones (IMSS, ISR y otras)', 'sistema', 'nomina', 'guardado', per.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function piefirme_app.nomina_a_gasto(uuid) from public, anon, authenticated;

create or replace function piefirme_app.t_nomina_pagada() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin perform piefirme_app.nomina_a_gasto(new.id); return null; end $$;
drop trigger if exists t_z_gasto on piefirme.periodos_nomina;
create trigger t_z_gasto after update of estado on piefirme.periodos_nomina for each row when (new.estado = 'pagada' and old.estado is distinct from 'pagada') execute function piefirme_app.t_nomina_pagada();

create or replace function piefirme.nomina_registrar_gasto(p_periodo uuid) returns integer
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.es_admin() is not true or piefirme_app.org_activa() is not true then raise exception 'solo Administración' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.periodos_nomina where id = p_periodo and organizacion_id = piefirme_app.org_id()) then raise exception 'periodo inexistente' using errcode = 'PF404'; end if;
  return piefirme_app.nomina_a_gasto(p_periodo);
end $$;
revoke all on function piefirme.nomina_registrar_gasto(uuid) from public, anon;
grant execute on function piefirme.nomina_registrar_gasto(uuid) to authenticated;

-- ───────────── vistas (columnas nuevas al final) ─────────────
create or replace view piefirme.prp_gastos with (security_invoker = true) as
select g.id, g.organizacion_id, g.sede_id, s.nombre as sede_nombre, g.compartido, g.fecha, g.proveedor_id, coalesce(p.nombre, g.proveedor_texto) as proveedor_nombre, g.proveedor_texto,
       g.grupo_id, gr.nombre as grupo_nombre, gr.clave as grupo_clave, g.metodo_pago, g.fondo_id, g.subtotal, g.iva, g.total, coalesce(g.ticket_total, g.total) as ticket_total,
       g.folio_comprobante, g.cfdi_uuid, g.tiene_factura, g.factura_url, g.ticket_url, g.descripcion, g.origen_captura, g.origen_modulo,
       g.pagado_por_perfil_id, g.pagado_por_nombre, g.reembolsado, g.reembolsado_en, g.cuenta_por_pagar_id, g.ajuste_de_id, g.estado, g.created_at,
       (g.total >= piefirme_app.c_param(g.organizacion_id, 'comprobante_gasto_desde', 2000)) as exige_comprobante,
       (g.tiene_factura and (coalesce(g.factura_url, '') <> '' or coalesce(g.cfdi_uuid, '') <> '')) as comprobante_ok,
       (select coalesce(sum(d.subtotal), 0) from piefirme.gasto_lineas d where d.gasto_id = g.id) as suma_detalle,
       (select count(*) from piefirme.gasto_lineas d where d.gasto_id = g.id) as num_lineas,
       piefirme_app.c_semana_inicio(g.organizacion_id, g.fecha) as semana_inicio,
       piefirme_app.c_semana_etiqueta(g.organizacion_id, g.fecha) as semana,
       g.concepto_id, cg.nombre as concepto_nombre, g.recurrente_id, g.periodo_nomina_id, er.nombre as renglon_nombre, er.tipo as renglon_tipo, g.anulado_motivo
  from piefirme.gastos g
  left join piefirme.sedes s on s.id = g.sede_id
  join piefirme.grupos_gasto gr on gr.id = g.grupo_id
  left join piefirme.proveedores p on p.id = g.proveedor_id
  left join piefirme.conceptos_gasto cg on cg.id = g.concepto_id
  left join piefirme.edr_renglones er on er.id = gr.renglon_id;

create or replace view piefirme.prp_gastos_recurrentes with (security_invoker = true) as
select g.id, g.organizacion_id, g.sede_id, s.nombre as sede_nombre, g.grupo_id, gg.nombre as grupo_nombre, g.proveedor_id, p.nombre as proveedor_nombre,
       g.concepto, g.monto, g.metodo_pago, g.frecuencia, g.dia_del_mes, g.fecha_inicio, g.fecha_fin, g.proxima_fecha, g.ultima_generada, g.activo, g.notas,
       g.concepto_id, cg.nombre as concepto_nombre
  from piefirme.gastos_recurrentes g
  left join piefirme.sedes s on s.id = g.sede_id
  left join piefirme.grupos_gasto gg on gg.id = g.grupo_id
  left join piefirme.proveedores p on p.id = g.proveedor_id
  left join piefirme.conceptos_gasto cg on cg.id = g.concepto_id;

create or replace view piefirme.prp_conceptos_gasto with (security_invoker = true) as
  select c.id, c.organizacion_id, c.grupo_id, g.nombre as grupo_nombre, g.clave as grupo_clave, c.clave, c.nombre, c.orden, c.activo, r.nombre as renglon_nombre, g.orden as grupo_orden, g.permite_fondo
    from piefirme.conceptos_gasto c join piefirme.grupos_gasto g on g.id = c.grupo_id left join piefirme.edr_renglones r on r.id = g.renglon_id;
grant select on piefirme.prp_conceptos_gasto to authenticated;
revoke all on piefirme.prp_conceptos_gasto from anon;
