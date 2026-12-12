-- 400 · La compra cargada abre su cuenta por pagar (dic-2026).
-- Pedido del dueño: de cada compra saber no solo qué productos trajo y a qué precio, sino cuánto se le debe al proveedor, cuándo vence,
-- cuándo y cómo se pagó. Hasta la 327 una factura cargada solo movía inventario; ahora:
--   1. cuentas_por_pagar.compra_documento_id liga la cuenta por pagar con la factura (una cuenta viva por factura).
--   2. compra_abrir_cuenta_pagar(doc, vence): abre la cuenta de una compra ya cargada (sirve para la carga inicial y para corregir).
--      Importe = total de la factura; si no se leyó, subtotal + IVA; si tampoco, la suma de los renglones (sin IVA, y lo dice el concepto).
--      Vence = la fecha que se indique, o la fecha de la factura + días de crédito del proveedor.
--   3. compra_registrar abre la cuenta por pagar al registrar, salvo que no haya proveedor o se indique abrir_cuenta_pagar=false.
--   4. prp_compras_documentos suma el estado de pago: importe, pagado, saldo, vencimiento, último pago y su forma.
-- El pago se registra donde siempre (Finanzas → Cuentas por pagar, tabla pagos_proveedor), y de ahí se ve en la compra.

alter table piefirme.cuentas_por_pagar add column if not exists compra_documento_id uuid references piefirme.compras_documentos(id) on delete set null;
create unique index if not exists cuentas_por_pagar_compra_viva on piefirme.cuentas_por_pagar (compra_documento_id)
  where compra_documento_id is not null and estado <> 'cancelada';

-- Importe que se le debe por una compra (con IVA cuando se conoce)
create or replace function piefirme_app.compra_importe_cxp(p_doc uuid) returns numeric
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(nullif(d.total, 0), nullif(d.subtotal + d.iva, 0), (select sum(r.importe) from piefirme.compras_renglones r where r.documento_id = d.id), 0)
    from piefirme.compras_documentos d where d.id = p_doc
$$;
revoke all on function piefirme_app.compra_importe_cxp(uuid) from public, anon;

create or replace function piefirme.compra_abrir_cuenta_pagar(p_doc uuid, p_vence date default null) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_org uuid := piefirme_app.org_id();
  d piefirme.compras_documentos%rowtype;
  v_imp numeric; v_iva numeric; v_vence date; v_dias integer; v_id uuid; v_concepto text; v_folio text;
begin
  if piefirme_app.rol()::text <> 'administrador' then raise exception 'solo administración abre cuentas por pagar' using errcode = '42501'; end if;
  select * into d from piefirme.compras_documentos where id = p_doc and organizacion_id = v_org;
  if not found then raise exception 'compra inexistente' using errcode = 'PF404'; end if;
  if d.proveedor_id is null then raise exception 'la compra no tiene proveedor registrado: asígnalo antes de abrir la cuenta por pagar' using errcode = '22023'; end if;
  if exists (select 1 from piefirme.cuentas_por_pagar c where c.compra_documento_id = p_doc and c.estado <> 'cancelada') then
    raise exception 'esta compra ya tiene su cuenta por pagar' using errcode = 'PF409';
  end if;
  v_imp := round(piefirme_app.compra_importe_cxp(p_doc), 2);
  if v_imp <= 0 then raise exception 'la compra no tiene importe: no hay nada que pagar' using errcode = '22023'; end if;
  v_iva := case when d.total > 0 or d.subtotal + d.iva > 0 then least(d.iva, v_imp) else 0 end;
  select coalesce(p.dias_credito, 0) into v_dias from piefirme.proveedores p where p.id = d.proveedor_id;
  v_vence := greatest(coalesce(p_vence, d.fecha + v_dias), d.fecha);
  v_folio := nullif(btrim(coalesce(d.serie, '') || coalesce(d.folio, '')), '');
  v_concepto := 'Compra ' || coalesce(v_folio, 'sin folio') || ' del ' || to_char(d.fecha, 'DD/MM/YYYY')
    || ' (' || (select count(*) from piefirme.compras_renglones r where r.documento_id = p_doc) || ' renglones)'
    || case when d.total > 0 or d.subtotal + d.iva > 0 then '' else ' · importe = suma de renglones sin IVA (la factura no trae totales legibles)' end;
  insert into piefirme.cuentas_por_pagar (organizacion_id, sede_id, proveedor_id, folio_factura, concepto, fecha_emision, fecha_vencimiento, importe, iva,
         cfdi_uuid, archivo_url, compra_documento_id)
  values (v_org, d.sede_id, d.proveedor_id, v_folio, v_concepto, d.fecha, v_vence, v_imp, v_iva, d.uuid_fiscal, d.archivo_path, p_doc)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function piefirme.compra_abrir_cuenta_pagar(uuid, date) from public, anon;
grant execute on function piefirme.compra_abrir_cuenta_pagar(uuid, date) to authenticated;

create or replace function piefirme.compra_registrar(p_doc jsonb, p_lineas jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_org uuid := piefirme_app.org_id();
  v_sede uuid := nullif(p_doc ->> 'sede_id', '')::uuid;
  v_fecha date := nullif(p_doc ->> 'fecha', '')::date;
  v_prov uuid := nullif(p_doc ->> 'proveedor_id', '')::uuid;
  v_uuid text := nullif(btrim(coalesce(p_doc ->> 'uuid_fiscal', '')), '');
  v_fuente text := coalesce(p_doc ->> 'fuente', 'manual');
  v_doc uuid := gen_random_uuid();
  v_folio text; v_mov uuid; l jsonb; n integer := 0; i integer := 0; v_costo numeric; v_cant numeric; v_cxp uuid;
begin
  if piefirme_app.rol()::text <> 'administrador' then raise exception 'solo administración registra compras' using errcode = '42501'; end if;
  if v_sede is null or not exists (select 1 from piefirme.sedes s where s.id = v_sede and s.organizacion_id = v_org) then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
  if not piefirme_app.puede_sede(v_sede) then raise exception 'sin acceso a esa sucursal' using errcode = '42501'; end if;
  if v_fecha is null then raise exception 'falta la fecha de la compra' using errcode = '22023'; end if;
  if v_fecha > current_date + 1 then raise exception 'la fecha de la compra es futura' using errcode = '22023'; end if;
  if v_fuente not in ('xml', 'pdf', 'imagen', 'excel', 'manual') then raise exception 'fuente inválida' using errcode = '22023'; end if;
  if coalesce(p_doc ->> 'moneda', 'MXN') <> 'MXN' then raise exception 'por ahora solo se cargan compras en pesos (MXN)' using errcode = '22023'; end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'la compra no trae renglones' using errcode = '22023'; end if;
  if v_prov is not null and not exists (select 1 from piefirme.proveedores p where p.id = v_prov and p.organizacion_id = v_org) then raise exception 'proveedor inexistente' using errcode = 'PF404'; end if;
  if v_uuid is not null and exists (select 1 from piefirme.compras_documentos d where d.organizacion_id = v_org and d.uuid_fiscal = v_uuid) then
    raise exception 'esta factura ya se cargó (UUID %)', v_uuid using errcode = 'PF409';
  end if;

  v_folio := coalesce(nullif(btrim(coalesce(p_doc ->> 'serie', '') || coalesce(p_doc ->> 'folio', '')), ''), 'COMPRA-' || left(v_doc::text, 8));
  insert into piefirme.compras_documentos (id, organizacion_id, sede_id, proveedor_id, proveedor_texto, rfc_emisor, fecha, serie, folio, uuid_fiscal, moneda,
         subtotal, iva, total, fuente, archivo_path, renglones_omitidos, nota)
  values (v_doc, v_org, v_sede, v_prov, nullif(p_doc ->> 'proveedor_texto', ''), nullif(upper(coalesce(p_doc ->> 'rfc_emisor', '')), ''), v_fecha, nullif(p_doc ->> 'serie', ''),
          nullif(p_doc ->> 'folio', ''), v_uuid, 'MXN', coalesce(nullif(p_doc ->> 'subtotal', '')::numeric, 0), coalesce(nullif(p_doc ->> 'iva', '')::numeric, 0),
          coalesce(nullif(p_doc ->> 'total', '')::numeric, 0), v_fuente, nullif(p_doc ->> 'archivo_path', ''), coalesce(nullif(p_doc ->> 'omitidos', '')::integer, 0), nullif(p_doc ->> 'nota', ''));

  for l in select * from jsonb_array_elements(p_lineas) loop
    i := i + 1;
    v_cant := (l ->> 'cantidad')::numeric; v_costo := (l ->> 'costo_unitario')::numeric;
    if v_cant is null or v_cant <= 0 then raise exception 'renglón %: la cantidad debe ser mayor que cero', i using errcode = '22023'; end if;
    if v_costo is null or v_costo < 0 then raise exception 'renglón %: falta el costo', i using errcode = '22023'; end if;
    if not exists (select 1 from piefirme.productos p where p.id = (l ->> 'producto_id')::uuid and p.organizacion_id = v_org) then raise exception 'renglón %: producto inexistente', i using errcode = 'PF404'; end if;
    -- el movimiento de kardex (+) en la sucursal; el trigger recalcula existencia, costo promedio e histórico de costos
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio, nota, fecha)
    values (v_org, v_sede, (l ->> 'producto_id')::uuid, 'compra', v_cant, v_costo, 'compra_doc', v_doc, v_folio,
            'Compra capturada (' || v_fuente || ')', v_fecha::timestamptz + interval '12 hours')
    returning id into v_mov;
    insert into piefirme.compras_renglones (organizacion_id, sede_id, documento_id, orden, producto_id, descripcion, clave_proveedor, cantidad, costo_unitario, descuento, importe, movimiento_id)
    values (v_org, v_sede, v_doc, i, (l ->> 'producto_id')::uuid, coalesce(nullif(l ->> 'descripcion', ''), 'Sin descripción'), nullif(l ->> 'clave_proveedor', ''), v_cant, v_costo,
            coalesce(nullif(l ->> 'descuento', '')::numeric, 0), coalesce(nullif(l ->> 'importe', '')::numeric, round(v_cant * v_costo, 2)), v_mov);
    -- lo que surte el proveedor y a qué costo (alimenta la ficha del proveedor)
    if v_prov is not null then
      insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id, sku_proveedor, ultimo_costo, ultima_compra)
      values (v_org, v_prov, (l ->> 'producto_id')::uuid, nullif(l ->> 'clave_proveedor', ''), v_costo, v_fecha)
      on conflict (proveedor_id, producto_id) do update
        set ultimo_costo = excluded.ultimo_costo, ultima_compra = excluded.ultima_compra,
            sku_proveedor = coalesce(excluded.sku_proveedor, piefirme.proveedor_productos.sku_proveedor), updated_at = now();
    end if;
    n := n + 1;
  end loop;
  -- 400: la factura abre su cuenta por pagar (lo que se le debe al proveedor); se paga en Finanzas → Cuentas por pagar.
  -- Sin proveedor registrado no hay a quién deberle; con importe 0 no hay deuda; abrir_cuenta_pagar=false la omite (ya pagada de contado desde caja).
  if v_prov is not null and coalesce(nullif(p_doc ->> 'abrir_cuenta_pagar', '')::boolean, true) and piefirme_app.compra_importe_cxp(v_doc) > 0 then
    v_cxp := piefirme.compra_abrir_cuenta_pagar(v_doc, nullif(p_doc ->> 'fecha_vencimiento', '')::date);
  end if;
  return jsonb_build_object('documento_id', v_doc, 'folio', v_folio, 'renglones', n, 'cuenta_pagar_id', v_cxp,
    'vence', (select c.fecha_vencimiento from piefirme.cuentas_por_pagar c where c.id = v_cxp));
end $$;

revoke all on function piefirme.compra_registrar(jsonb, jsonb) from public, anon;
grant execute on function piefirme.compra_registrar(jsonb, jsonb) to authenticated;

-- Compra con su estado de pago (columnas nuevas al final para no romper a quien ya lee la vista)
create or replace view piefirme.prp_compras_documentos with (security_invoker = true) as
  select d.*, s.nombre as sede_nombre, coalesce(p.nombre, d.proveedor_texto) as proveedor_nombre,
         (select count(*) from piefirme.compras_renglones r where r.documento_id = d.id)::integer as renglones,
         (select coalesce(sum(r.cantidad), 0) from piefirme.compras_renglones r where r.documento_id = d.id) as piezas,
         c.id as cuenta_pagar_id, c.importe as cxp_importe, c.pagado as cxp_pagado, c.saldo as cxp_saldo, c.fecha_vencimiento as cxp_vence,
         case when c.id is null then 'sin_cuenta'
              when c.estado in ('pagada', 'cancelada') then c.estado
              when c.fecha_vencimiento < current_date then 'vencida'
              else c.estado end as estado_pago,
         g.fecha as ultimo_pago_fecha, g.forma_pago as ultimo_pago_forma, g.referencia as ultimo_pago_referencia,
         (select count(*) from piefirme.pagos_proveedor g2 where g2.cuenta_pagar_id = c.id)::integer as pagos
    from piefirme.compras_documentos d
    join piefirme.sedes s on s.id = d.sede_id
    left join piefirme.proveedores p on p.id = d.proveedor_id
    left join lateral (select c0.* from piefirme.cuentas_por_pagar c0 where c0.compra_documento_id = d.id
                        order by (c0.estado = 'cancelada'), c0.created_at desc limit 1) c on true
    left join lateral (select g0.fecha, g0.forma_pago, g0.referencia from piefirme.pagos_proveedor g0 where g0.cuenta_pagar_id = c.id
                        order by g0.fecha desc, g0.created_at desc limit 1) g on true;
