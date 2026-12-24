-- 610 · Lote y fecha de vencimiento de lo comprado (pedido del dueño, 2026-12-24): «son medicamentos, hay que ver los que se van a vencer».
--   1. compras_lotes: cada renglón de una compra tiene uno o varios lotes (número, vencimiento, piezas).
--   2. compra_registrar recibe en cada línea `lotes` [{numero_lote, caducidad, cantidad}] o, si es uno solo, `numero_lote` y `caducidad`.
--      Un producto marcado «maneja lote» o «maneja caducidad» los exige, igual que la recepción de órdenes (041).
--   3. compra_renglon_lotes_fijar: captura o corrige los lotes de una compra ya registrada.
--   4. prp_vencimientos: lo comprado con vencimiento (más los lotes recibidos por orden de compra), con días que faltan y piezas que pueden quedar.
--      compra_lote_atender marca «revisado» con nota para sacarlo de la lista.
-- NO mueve existencias ni liga el lote al kardex: Caja y los traspasos no preguntan de qué lote sale la pieza, así que la existencia por lote
-- quedaría inflada y «Piezas por sucursal» (563) se bloquearía. Por eso las piezas son «hasta N»: lo menor entre lo comprado y lo que hay hoy en el grupo.
-- Depende de: 040, 327, 400.

create table if not exists piefirme.compras_lotes (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  renglon_id       uuid not null references piefirme.compras_renglones(id) on delete cascade,
  producto_id      uuid not null references piefirme.productos(id),
  numero_lote      text,
  caducidad        date,
  cantidad         numeric(14,3) not null check (cantidad > 0),
  atendido_en      timestamptz,
  atendido_por     uuid references piefirme.perfiles(id) on delete set null,
  atendido_nota    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (numero_lote is not null or caducidad is not null)
);
create unique index if not exists compras_lotes_unico on piefirme.compras_lotes (renglon_id, coalesce(numero_lote, ''), coalesce(caducidad, date '1900-01-01'));
create index if not exists compras_lotes_caducidad on piefirme.compras_lotes (organizacion_id, caducidad) where caducidad is not null;
create index if not exists compras_lotes_producto on piefirme.compras_lotes (producto_id);
grant select on piefirme.compras_lotes to authenticated;
revoke all on piefirme.compras_lotes from anon;
select piefirme_app.c_politicas('compras_lotes', p_ver => array['administrador'], p_ins => array[]::text[], p_upd => array[]::text[], p_del => array[]::text[], p_sede => 'no');
select piefirme_app.c_triggers('compras_lotes');

-- Reemplaza los lotes de un renglón. Conserva lo «atendido» de los que siguen iguales.
create or replace function piefirme_app.compra_lotes_poner(p_renglon uuid, p_lotes jsonb) returns integer
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r piefirme.compras_renglones%rowtype; x jsonb; v_lote text; v_cad date; v_cant numeric; v_suma numeric := 0; n integer := 0; v_ids uuid[] := '{}'; v_id uuid;
begin
  select * into r from piefirme.compras_renglones where id = p_renglon;
  if not found then raise exception 'renglón inexistente' using errcode = 'PF404'; end if;
  if p_lotes is not null and jsonb_typeof(p_lotes) not in ('array', 'null') then raise exception 'los lotes no traen el formato esperado' using errcode = '22023'; end if;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(p_lotes) = 'array' then p_lotes else '[]'::jsonb end) loop
    v_lote := nullif(upper(btrim(coalesce(x ->> 'numero_lote', ''))), '');
    v_cad := nullif(x ->> 'caducidad', '')::date;
    if v_lote is null and v_cad is null then continue; end if;
    v_cant := coalesce(nullif(x ->> 'cantidad', '')::numeric, r.cantidad - v_suma);
    if v_cant is null or v_cant <= 0 then raise exception 'renglón %: las piezas del lote deben ser más de cero', r.orden using errcode = '22023'; end if;
    v_suma := v_suma + v_cant;
    if v_suma > r.cantidad then raise exception 'renglón %: los lotes suman % piezas y solo se compraron %', r.orden, v_suma::float8, r.cantidad::float8 using errcode = '22023'; end if;
    insert into piefirme.compras_lotes as l (organizacion_id, renglon_id, producto_id, numero_lote, caducidad, cantidad)
    values (r.organizacion_id, r.id, r.producto_id, v_lote, v_cad, v_cant)
    on conflict (renglon_id, coalesce(numero_lote, ''), coalesce(caducidad, date '1900-01-01'))
      do update set cantidad = case when l.id = any(v_ids) then l.cantidad + excluded.cantidad else excluded.cantidad end, updated_at = now()
    returning l.id into v_id;
    v_ids := v_ids || v_id; n := n + 1;
  end loop;
  delete from piefirme.compras_lotes where renglon_id = r.id and not (id = any(v_ids));
  return n;
end $$;
revoke all on function piefirme_app.compra_lotes_poner(uuid, jsonb) from public, anon, authenticated;

create or replace function piefirme.compra_renglon_lotes_fijar(p_renglon uuid, p_lotes jsonb) returns integer
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.es_admin() is not true or piefirme_app.org_activa() is not true then raise exception 'solo administración captura lotes de compras' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.compras_renglones where id = p_renglon and organizacion_id = piefirme_app.org_id()) then raise exception 'renglón inexistente' using errcode = 'PF404'; end if;
  return piefirme_app.compra_lotes_poner(p_renglon, p_lotes);
end $$;
revoke all on function piefirme.compra_renglon_lotes_fijar(uuid, jsonb) from public, anon;
grant execute on function piefirme.compra_renglon_lotes_fijar(uuid, jsonb) to authenticated;

create or replace function piefirme.compra_lote_atender(p_lote uuid, p_nota text, p_deshacer boolean default false) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.es_admin() is not true or piefirme_app.org_activa() is not true then raise exception 'solo administración atiende vencimientos' using errcode = '42501'; end if;
  if not p_deshacer and length(btrim(coalesce(p_nota, ''))) < 3 then raise exception 'escribe qué se hizo con las piezas' using errcode = '22023'; end if;
  update piefirme.compras_lotes
     set atendido_en = case when p_deshacer then null else now() end, atendido_por = case when p_deshacer then null else auth.uid() end,
         atendido_nota = case when p_deshacer then null else btrim(p_nota) end
   where id = p_lote and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'lote inexistente' using errcode = 'PF404'; end if;
end $$;
revoke all on function piefirme.compra_lote_atender(uuid, text, boolean) from public, anon;
grant execute on function piefirme.compra_lote_atender(uuid, text, boolean) to authenticated;

-- compra_registrar: igual que en la 400 más los lotes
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
  v_folio text; v_mov uuid; l jsonb; n integer := 0; i integer := 0; v_costo numeric; v_cant numeric; v_cxp uuid; v_ren uuid; v_lotes jsonb; v_prod piefirme.productos%rowtype;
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
    -- 610: lote y vencimiento; se exigen si el producto así está marcado en el catálogo
    v_lotes := case when jsonb_typeof(l -> 'lotes') = 'array' and jsonb_array_length(l -> 'lotes') > 0 then l -> 'lotes'
                    when nullif(btrim(coalesce(l ->> 'numero_lote', '')), '') is not null or nullif(l ->> 'caducidad', '') is not null
                      then jsonb_build_array(jsonb_build_object('numero_lote', l ->> 'numero_lote', 'caducidad', l ->> 'caducidad', 'cantidad', v_cant)) end;
    select * into v_prod from piefirme.productos p where p.id = (l ->> 'producto_id')::uuid;
    if v_prod.maneja_lote and (v_lotes is null or exists (select 1 from jsonb_array_elements(v_lotes) x where nullif(btrim(coalesce(x ->> 'numero_lote', '')), '') is null)) then
      raise exception 'renglón %: % exige número de lote', i, v_prod.nombre using errcode = '22023'; end if;
    if v_prod.maneja_caducidad and (v_lotes is null or exists (select 1 from jsonb_array_elements(v_lotes) x where nullif(x ->> 'caducidad', '') is null)) then
      raise exception 'renglón %: % exige fecha de vencimiento', i, v_prod.nombre using errcode = '22023'; end if;
    -- el movimiento de kardex (+) en la sucursal; el trigger recalcula existencia, costo promedio e histórico de costos
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio, nota, fecha)
    values (v_org, v_sede, (l ->> 'producto_id')::uuid, 'compra', v_cant, v_costo, 'compra_doc', v_doc, v_folio,
            'Compra capturada (' || v_fuente || ')', v_fecha::timestamptz + interval '12 hours')
    returning id into v_mov;
    insert into piefirme.compras_renglones (organizacion_id, sede_id, documento_id, orden, producto_id, descripcion, clave_proveedor, cantidad, costo_unitario, descuento, importe, movimiento_id)
    values (v_org, v_sede, v_doc, i, (l ->> 'producto_id')::uuid, coalesce(nullif(l ->> 'descripcion', ''), 'Sin descripción'), nullif(l ->> 'clave_proveedor', ''), v_cant, v_costo,
            coalesce(nullif(l ->> 'descuento', '')::numeric, 0), coalesce(nullif(l ->> 'importe', '')::numeric, round(v_cant * v_costo, 2)), v_mov)
    returning id into v_ren;
    if v_lotes is not null then perform piefirme_app.compra_lotes_poner(v_ren, v_lotes); end if;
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

-- Renglones de compra con su documento, proveedor, producto y lotes (detalle, reporte y analítica de proveedores)
create or replace view piefirme.prp_compras_renglones with (security_invoker = true) as
  select r.id, r.organizacion_id, r.sede_id, s.nombre as sede_nombre, r.documento_id, d.fecha, nullif(coalesce(d.serie, '') || coalesce(d.folio, ''), '') as folio, d.fuente,
         d.proveedor_id, coalesce(p.nombre, d.proveedor_texto) as proveedor_nombre, p.categoria as proveedor_categoria,
         r.orden, r.producto_id, r.descripcion, r.clave_proveedor, r.cantidad, r.costo_unitario, r.descuento, r.importe,
         pr.sku, pr.nombre as producto_nombre, pr.marca, pr.categoria as linea, pr.color, pr.talla, pr.maneja_lote, pr.maneja_caducidad,
         x.lotes, x.lotes_texto, x.vence, coalesce(x.piezas_con_lote, 0) as piezas_con_lote
    from piefirme.compras_renglones r
    join piefirme.compras_documentos d on d.id = r.documento_id
    join piefirme.sedes s on s.id = r.sede_id
    join piefirme.productos pr on pr.id = r.producto_id
    left join piefirme.proveedores p on p.id = d.proveedor_id
    left join lateral (select jsonb_agg(jsonb_build_object('id', l.id, 'numero_lote', l.numero_lote, 'caducidad', l.caducidad, 'cantidad', l.cantidad) order by l.caducidad nulls last, l.numero_lote) as lotes,
                              string_agg(coalesce(l.numero_lote, 'sin número'), ', ' order by l.caducidad nulls last, l.numero_lote) as lotes_texto,
                              min(l.caducidad) as vence, sum(l.cantidad) as piezas_con_lote
                         from piefirme.compras_lotes l where l.renglon_id = r.id) x on true;

-- Lo que vence: compras con vencimiento + lotes de órdenes recibidas (esos sí llevan existencia propia)
create or replace view piefirme.prp_vencimientos with (security_invoker = true) as
  select v.*, (v.caducidad - current_date) as dias,
         case when v.caducidad < current_date then 'vencido' when v.caducidad <= current_date + 30 then '30'
              when v.caducidad <= current_date + 60 then '60'
              when v.caducidad <= current_date + piefirme_app.c_param(v.organizacion_id, 'dias_caducidad_proxima', 90)::int then 'proximo' else 'vigente' end as situacion
    from (
      select l.id, 'compra'::text as origen, l.organizacion_id, r.sede_id, s.nombre as sede_nombre, l.producto_id, pr.sku, pr.nombre as producto_nombre, pr.marca, pr.categoria as linea,
             l.numero_lote, l.caducidad, l.cantidad as comprado,
             greatest(least(l.cantidad, coalesce((select sum(i.existencia) from piefirme.inventario_sede i where i.producto_id = l.producto_id), 0)), 0) as piezas,
             r.costo_unitario, d.id as documento_id, nullif(coalesce(d.serie, '') || coalesce(d.folio, ''), '') as folio, d.fecha as fecha_compra,
             d.proveedor_id, coalesce(p.nombre, d.proveedor_texto) as proveedor_nombre, l.atendido_en, l.atendido_nota
        from piefirme.compras_lotes l
        join piefirme.compras_renglones r on r.id = l.renglon_id
        join piefirme.compras_documentos d on d.id = r.documento_id
        join piefirme.sedes s on s.id = r.sede_id
        join piefirme.productos pr on pr.id = l.producto_id
        left join piefirme.proveedores p on p.id = d.proveedor_id
       where l.caducidad is not null
      union all
      select l.id, 'recepcion', l.organizacion_id, l.sede_id, s.nombre, l.producto_id, pr.sku, pr.nombre, pr.marca, pr.categoria,
             l.numero_lote, l.caducidad, null::numeric, greatest(l.existencia, 0), nullif(pr.costo_promedio, 0), null::uuid, null::text, l.recibido_en,
             l.proveedor_id, p.nombre, null::timestamptz, null::text
        from piefirme.lotes_producto l
        join piefirme.sedes s on s.id = l.sede_id
        join piefirme.productos pr on pr.id = l.producto_id
        left join piefirme.proveedores p on p.id = l.proveedor_id
       where l.caducidad is not null and (select piefirme_app.es_admin())
    ) v;
grant select on piefirme.prp_compras_renglones, piefirme.prp_vencimientos to authenticated;
revoke all on piefirme.prp_compras_renglones, piefirme.prp_vencimientos from anon;
