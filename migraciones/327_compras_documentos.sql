-- 327 · Compras capturadas desde un documento (factura XML/CFDI, PDF, imagen, Excel) o a mano, sin pasar por una orden de compra.
-- Cada renglón confirmado entra al kardex como movimiento «compra» (+) en la sucursal elegida, con su costo; de ahí salen la existencia
-- (compras − ventas), el costo promedio y el histórico de costos (los mueve el trigger c_kardex_ai de siempre).
-- Dos tablas: el documento (proveedor, fecha, folio, UUID fiscal, totales, archivo de origen) y sus renglones ligados a productos.
-- La única puerta de escritura es piefirme.compra_registrar (security definer): valida sucursal, UUID repetido, producto y costo.

create table piefirme.compras_documentos (
  id                uuid primary key default gen_random_uuid(),
  organizacion_id   uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id           uuid not null references piefirme.sedes(id),
  proveedor_id      uuid references piefirme.proveedores(id) on delete set null,
  proveedor_texto   text,                                   -- nombre tal como viene en el documento
  rfc_emisor        text,
  fecha             date not null,
  serie             text,
  folio             text,
  uuid_fiscal       text,                                   -- UUID del timbre CFDI; una factura no se carga dos veces
  moneda            text not null default 'MXN' check (moneda = 'MXN'),
  subtotal          numeric(14,2) not null default 0 check (subtotal >= 0),
  iva               numeric(14,2) not null default 0 check (iva >= 0),
  total             numeric(14,2) not null default 0 check (total >= 0),
  fuente            text not null check (fuente in ('xml', 'pdf', 'imagen', 'excel', 'manual')),
  archivo_path      text,                                   -- bucket pf-comprobantes: <organizacion_id>/compras/<id>.<ext>
  renglones_omitidos integer not null default 0 check (renglones_omitidos >= 0),   -- renglones del documento que no se ligaron a un producto
  nota              text,
  capturado_por     uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  sintetico         boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index compras_documentos_uuid_unico on piefirme.compras_documentos (organizacion_id, uuid_fiscal) where uuid_fiscal is not null;
create index on piefirme.compras_documentos (organizacion_id, sede_id, fecha desc);
create index on piefirme.compras_documentos (organizacion_id, proveedor_id, fecha desc);

create table piefirme.compras_renglones (
  id                uuid primary key default gen_random_uuid(),
  organizacion_id   uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id           uuid not null references piefirme.sedes(id),
  documento_id      uuid not null references piefirme.compras_documentos(id) on delete cascade,
  orden             integer not null,
  producto_id       uuid not null references piefirme.productos(id),
  descripcion       text not null,                          -- como viene en el documento
  clave_proveedor   text,                                   -- NoIdentificacion / clave del proveedor
  cantidad          numeric(14,3) not null check (cantidad > 0),
  costo_unitario    numeric(14,4) not null check (costo_unitario >= 0),   -- precio de compra SIN IVA
  descuento         numeric(14,2) not null default 0 check (descuento >= 0),
  importe           numeric(14,2) not null default 0 check (importe >= 0),
  movimiento_id     uuid references piefirme.movimientos_inventario(id) on delete set null,
  created_at        timestamptz not null default now(),
  unique (documento_id, orden)
);
create index on piefirme.compras_renglones (organizacion_id, producto_id);
create index on piefirme.compras_renglones (documento_id);

-- Solo administración ve las compras (traen costos); nadie escribe directo: se registra por la función.
select piefirme_app.c_politicas('compras_documentos', p_ver => array['administrador'], p_ins => array[]::text[], p_upd => array[]::text[], p_del => array[]::text[], p_sede => 'no');
select piefirme_app.c_politicas('compras_renglones', p_ver => array['administrador'], p_ins => array[]::text[], p_upd => array[]::text[], p_del => array[]::text[], p_sede => 'no');
select piefirme_app.c_triggers('compras_documentos');

-- ───────────────────────────── registrar una compra ─────────────────────────────
-- p_doc: { sede_id, proveedor_id?, proveedor_texto?, rfc_emisor?, fecha, serie?, folio?, uuid_fiscal?, moneda?, subtotal?, iva?, total?, fuente, archivo_path?, omitidos?, nota? }
-- p_lineas: [{ producto_id, descripcion, clave_proveedor?, cantidad, costo_unitario, descuento?, importe? }]  (el costo va SIN IVA)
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
  v_folio text; v_mov uuid; l jsonb; n integer := 0; i integer := 0; v_costo numeric; v_cant numeric;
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
  return jsonb_build_object('documento_id', v_doc, 'folio', v_folio, 'renglones', n);
end $$;

revoke all on function piefirme.compra_registrar(jsonb, jsonb) from public, anon;
grant execute on function piefirme.compra_registrar(jsonb, jsonb) to authenticated;

-- Lectura para la app: documento con proveedor y sucursal; renglones con el producto. Solo administración (las tablas ya filtran por rol).
create or replace view piefirme.prp_compras_documentos with (security_invoker = true) as
  select d.*, s.nombre as sede_nombre, coalesce(p.nombre, d.proveedor_texto) as proveedor_nombre,
         (select count(*) from piefirme.compras_renglones r where r.documento_id = d.id)::integer as renglones,
         (select coalesce(sum(r.cantidad), 0) from piefirme.compras_renglones r where r.documento_id = d.id) as piezas
    from piefirme.compras_documentos d
    join piefirme.sedes s on s.id = d.sede_id
    left join piefirme.proveedores p on p.id = d.proveedor_id;
