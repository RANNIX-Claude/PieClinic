-- 450 · Nota de venta del día por sucursal (pedido del dueño, 2026-12-14).
-- Cada día la sucursal reporta sus notas de venta en papel (con la foto de cada nota) y sus notas de cargo (pagos a proveedor y gastos
-- pagados con el efectivo de la sucursal). El sistema busca cada producto escrito en la nota, presenta los movimientos que va a hacer
-- («¿es correcto?») y, al confirmar, los APLICA una sola vez:
--   · Nota cuyo folio NO está en Caja  → modo «aplica»: salida de inventario (kardex «venta», referencia «nota_venta») + ingresos por forma de pago.
--   · Nota cuyo folio YA está en Caja (encontrado, total distinto o sin cobrar) → modo «concilia»: no mueve nada (Caja ya descontó o descontará).
--     Así no se descuenta dos veces. El cruce usa piefirme_app.invm_cruce_folio (396): folio o folio_offline, sin distinguir mayúsculas.
--   · Cargo «pago a proveedor» con cuenta por pagar → pago en efectivo de caja (abona la cuenta; genera su gasto base caja como cualquier pago).
--   · Cargo «gasto» (o pago a proveedor sin cuenta por pagar) → gasto con método «efectivo de caja de la sucursal».
-- Reglas que se respetan: la existencia puede quedar negativa (P-085, solo aviso); el producto por encargo no mueve inventario (P-087);
-- una nota con fecha anterior a la fecha de arranque de la sucursal (430) no mueve inventario; en corte de conteo inicial no se aplica.
-- Quién: captura Administración, encargado y operario (de su sucursal); aplica Administración, supervisor y encargado;
-- anula lo aplicado solo Administración (con motivo: devuelve inventario y registra el reembolso); revisa Administración o supervisor.
-- Decidido por defecto, revisable: si la nota no trae forma de pago se toma todo en efectivo; el IVA se separa solo de productos con IVA 16 %.

-- ───────────────────────────── 0) métodos de pago «efectivo de caja de la sucursal» ─────────────────────────────
alter table piefirme.gastos drop constraint if exists gastos_metodo_pago_check;
alter table piefirme.gastos add constraint gastos_metodo_pago_check
  check (metodo_pago in ('efectivo_fondo', 'tarjeta_clinica', 'transferencia', 'pagado_por_empleado', 'efectivo_caja'));
alter table piefirme.pagos_proveedor drop constraint if exists pagos_proveedor_forma_pago_check;
alter table piefirme.pagos_proveedor add constraint pagos_proveedor_forma_pago_check
  check (forma_pago in ('transferencia', 'cheque', 'tarjeta_clinica', 'efectivo_caja'));

-- Mismo trigger de 046; solo cambia el método del gasto generado cuando el pago sale del efectivo de la sucursal.
create or replace function piefirme_app.c_pago_prov_bi() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c piefirme.cuentas_por_pagar%rowtype; p piefirme.proveedores%rowtype; v_grupo uuid; v_clave text; v_gasto uuid := gen_random_uuid(); v_iva numeric; v_comp text;
begin
  select * into c from piefirme.cuentas_por_pagar where id = new.cuenta_pagar_id for update;
  if c.estado = 'cancelada' then raise exception 'la cuenta por pagar está cancelada' using errcode = 'PF409'; end if;
  if new.monto > c.saldo + 0.01 then
    raise exception 'el pago ($%) excede el saldo de la cuenta ($%)', new.monto, c.saldo using errcode = 'PF409';
  end if;
  if new.cuenta_bancaria_id is not null and not exists (select 1 from piefirme.cuentas_bancarias b where b.id = new.cuenta_bancaria_id and b.organizacion_id = new.organizacion_id) then
    raise exception 'cuenta bancaria de otra clínica' using errcode = '42501';
  end if;
  if new.forma_pago in ('transferencia', 'cheque') and new.cuenta_bancaria_id is null then
    raise exception 'indica la cuenta bancaria desde la que se paga (P-096)' using errcode = 'PF409';
  end if;
  if c.gasto_id is null then
    select * into p from piefirme.proveedores where id = c.proveedor_id;
    v_clave := case p.categoria when 'mantenimiento_equipo' then 'mantenimiento' when 'operacion' then 'servicios'
                                when 'equipo_instrumental' then 'compras_operativas' else 'insumos_curacion' end;
    select id into v_grupo from piefirme.grupos_gasto where organizacion_id = new.organizacion_id and clave = v_clave;
    v_iva := case when c.importe > 0 then round(new.monto * c.iva / c.importe, 2) else 0 end;
    insert into piefirme.gastos (id, organizacion_id, sede_id, fecha, proveedor_id, grupo_id, metodo_pago, subtotal, iva, total, folio_comprobante, cfdi_uuid,
                               tiene_factura, factura_url, descripcion, origen_captura, origen_modulo, cuenta_por_pagar_id, estado)
    values (v_gasto, new.organizacion_id, c.sede_id, new.fecha, c.proveedor_id, v_grupo,
            case when new.forma_pago = 'tarjeta_clinica' then 'tarjeta_clinica' when new.forma_pago = 'efectivo_caja' then 'efectivo_caja' else 'transferencia' end,
            new.monto - v_iva, v_iva, new.monto, c.folio_factura, c.cfdi_uuid,
            (coalesce(c.archivo_url, '') <> '' or coalesce(c.cfdi_uuid, '') <> ''), c.archivo_url,
            'Pago a proveedor · ' || c.concepto, 'sistema', 'compra', c.id, 'guardado');
    new.gasto_id := v_gasto;
  end if;
  return new;
end $$;

-- ───────────────────────────── 1) tablas ─────────────────────────────
create table if not exists piefirme.nv_reportes (
  id                uuid primary key default gen_random_uuid(),
  organizacion_id   uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id           uuid not null references piefirme.sedes(id) on delete cascade,
  fecha             date not null,
  efectivo_contado  numeric(14,2) check (efectivo_contado is null or efectivo_contado >= 0),   -- lo que la sucursal dice que entrega
  comentario        text,
  revisado_por      uuid references piefirme.perfiles(id) on delete set null,
  revisado_en       timestamptz,
  revision_nota     text,
  creado_por        uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (sede_id, fecha)
);
create index if not exists nv_reportes_org_fecha on piefirme.nv_reportes (organizacion_id, fecha desc);

create table if not exists piefirme.nv_notas (
  id                 uuid primary key default gen_random_uuid(),
  organizacion_id    uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id            uuid not null references piefirme.sedes(id) on delete cascade,
  reporte_id         uuid not null references piefirme.nv_reportes(id) on delete cascade,
  folio              text not null check (btrim(folio) <> ''),
  folio_norm         text not null,
  cliente            text,
  vendedor_id        uuid references piefirme.perfiles(id) on delete set null,
  pago_efectivo      numeric(14,2) not null default 0 check (pago_efectivo >= 0),
  pago_tarjeta       numeric(14,2) not null default 0 check (pago_tarjeta >= 0),
  pago_transferencia numeric(14,2) not null default 0 check (pago_transferencia >= 0),
  referencia_pago    text,
  total              numeric(14,2) not null default 0,
  foto_path          text,
  nota               text,
  estado             text not null default 'capturada' check (estado in ('capturada', 'aplicada', 'conciliada', 'anulada')),
  modo               text check (modo in ('aplica', 'concilia')),
  cruce              text,
  venta_id           uuid references piefirme.ventas(id) on delete set null,
  ingreso_ids        uuid[] not null default '{}',
  aplicada_por       uuid references piefirme.perfiles(id) on delete set null,
  aplicada_en        timestamptz,
  anulada_por        uuid references piefirme.perfiles(id) on delete set null,
  anulada_en         timestamptz,
  anulada_motivo     text,
  creado_por         uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (estado <> 'anulada' or coalesce(btrim(anulada_motivo), '') <> '')
);
create unique index if not exists nv_notas_folio_unico on piefirme.nv_notas (sede_id, folio_norm) where estado <> 'anulada';
create index if not exists nv_notas_reporte on piefirme.nv_notas (reporte_id);
create index if not exists nv_notas_org on piefirme.nv_notas (organizacion_id, sede_id, estado);

create table if not exists piefirme.nv_renglones (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  nota_id          uuid not null references piefirme.nv_notas(id) on delete cascade,
  orden            smallint not null default 0,
  tipo             text not null default 'producto' check (tipo in ('producto', 'servicio', 'otro')),
  texto            text,                                               -- lo que dice la nota en papel
  producto_id      uuid references piefirme.productos(id) on delete restrict,
  servicio_id      uuid references piefirme.servicios(id) on delete restrict,
  cantidad         numeric(14,3) not null default 1 check (cantidad > 0),
  precio_unitario  numeric(14,2) not null default 0 check (precio_unitario >= 0),
  importe          numeric(14,2) generated always as (round(cantidad * precio_unitario, 2)) stored,
  precio_lista     numeric(14,2),                                      -- precio de catálogo al capturar (para el aviso de precio distinto)
  movimiento_id    uuid references piefirme.movimientos_inventario(id) on delete set null,
  check (tipo <> 'servicio' or producto_id is null),
  check (tipo <> 'producto' or servicio_id is null)
);
create index if not exists nv_renglones_nota on piefirme.nv_renglones (nota_id, orden);
create index if not exists nv_renglones_producto on piefirme.nv_renglones (organizacion_id, producto_id) where producto_id is not null;

create table if not exists piefirme.nv_cargos (
  id                 uuid primary key default gen_random_uuid(),
  organizacion_id    uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id            uuid not null references piefirme.sedes(id) on delete cascade,
  reporte_id         uuid not null references piefirme.nv_reportes(id) on delete cascade,
  tipo               text not null check (tipo in ('pago_proveedor', 'gasto')),
  proveedor_id       uuid references piefirme.proveedores(id) on delete set null,
  cuenta_pagar_id    uuid references piefirme.cuentas_por_pagar(id) on delete set null,
  grupo_clave        text,                                             -- rubro del gasto (grupos_gasto.clave); por omisión «otros»
  concepto           text not null check (btrim(concepto) <> ''),
  monto              numeric(14,2) not null check (monto > 0),
  folio_comprobante  text,
  foto_path          text,
  estado             text not null default 'capturado' check (estado in ('capturado', 'aplicado', 'anulado')),
  pago_proveedor_id  uuid references piefirme.pagos_proveedor(id) on delete set null,
  gasto_id           uuid references piefirme.gastos(id) on delete set null,
  aplicado_por       uuid references piefirme.perfiles(id) on delete set null,
  aplicado_en        timestamptz,
  anulado_por        uuid references piefirme.perfiles(id) on delete set null,
  anulado_en         timestamptz,
  anulado_motivo     text,
  creado_por         uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  check (tipo <> 'pago_proveedor' or proveedor_id is not null),
  check (estado <> 'anulado' or coalesce(btrim(anulado_motivo), '') <> '')
);
create index if not exists nv_cargos_reporte on piefirme.nv_cargos (reporte_id);

-- El kardex acepta la referencia «nota_venta» sin cambios (referencia_tipo es texto libre).

-- ───────────────────────────── 2) seguridad: lectura por RLS, escritura solo por funciones ─────────────────────────────
alter table piefirme.nv_reportes enable row level security;
alter table piefirme.nv_notas enable row level security;
alter table piefirme.nv_renglones enable row level security;
alter table piefirme.nv_cargos enable row level security;

create or replace function piefirme_app.nv_puede_ver(p_sede uuid) returns boolean
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(piefirme_app.rol()::text in ('administrador', 'supervisor')
              or (piefirme_app.rol()::text in ('encargado', 'operario') and piefirme_app.puede_sede(p_sede)), false)
$$;
revoke all on function piefirme_app.nv_puede_ver(uuid) from public, anon;
grant execute on function piefirme_app.nv_puede_ver(uuid) to authenticated;

drop policy if exists nv_reportes_sel on piefirme.nv_reportes;
create policy nv_reportes_sel on piefirme.nv_reportes for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and piefirme_app.nv_puede_ver(sede_id));
drop policy if exists nv_notas_sel on piefirme.nv_notas;
create policy nv_notas_sel on piefirme.nv_notas for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and piefirme_app.nv_puede_ver(sede_id));
drop policy if exists nv_cargos_sel on piefirme.nv_cargos;
create policy nv_cargos_sel on piefirme.nv_cargos for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id()) and piefirme_app.nv_puede_ver(sede_id));
drop policy if exists nv_renglones_sel on piefirme.nv_renglones;
create policy nv_renglones_sel on piefirme.nv_renglones for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id())
         and exists (select 1 from piefirme.nv_notas n where n.id = nota_id and piefirme_app.nv_puede_ver(n.sede_id)));
revoke all on piefirme.nv_reportes, piefirme.nv_notas, piefirme.nv_renglones, piefirme.nv_cargos from anon;
revoke insert, update, delete on piefirme.nv_reportes, piefirme.nv_notas, piefirme.nv_renglones, piefirme.nv_cargos from authenticated;
grant select on piefirme.nv_reportes, piefirme.nv_notas, piefirme.nv_renglones, piefirme.nv_cargos to authenticated;

-- Contexto y permiso por acción: captura | aplica | anula | revisa
create or replace function piefirme_app.nv_exigir(p_sede uuid, p_accion text) returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); r text := piefirme_app.rol()::text;
begin
  if v_org is null then raise exception 'sesión sin clínica' using errcode = '42501'; end if;
  if not piefirme_app.org_activa() then raise exception 'la clínica está en solo lectura' using errcode = '42501'; end if;
  if p_sede is not null and not exists (select 1 from piefirme.sedes s where s.id = p_sede and s.organizacion_id = v_org) then
    raise exception 'sucursal de otra clínica' using errcode = '42501';
  end if;
  if p_accion = 'captura' and not (r = 'administrador' or (r in ('encargado', 'operario') and piefirme_app.puede_sede(p_sede))) then
    raise exception 'solo Administración o el personal de la sucursal captura notas de venta' using errcode = '42501';
  elsif p_accion = 'aplica' and not (r in ('administrador', 'supervisor') or (r = 'encargado' and piefirme_app.puede_sede(p_sede))) then
    raise exception 'solo Administración, supervisión o el encargado de la sucursal aplican el reporte' using errcode = '42501';
  elsif p_accion = 'anula' and r <> 'administrador' then
    raise exception 'solo Administración anula lo ya aplicado' using errcode = '42501';
  elsif p_accion = 'revisa' and r not in ('administrador', 'supervisor') then
    raise exception 'solo Administración o supervisión revisan el reporte' using errcode = '42501';
  elsif p_accion = 'ver' and not piefirme_app.nv_puede_ver(p_sede) then
    raise exception 'sin acceso a esa sucursal' using errcode = '42501';
  end if;
  return v_org;
end $$;
revoke all on function piefirme_app.nv_exigir(uuid, text) from public, anon;

create or replace function piefirme_app.nv_reporte_de(p_reporte uuid) returns piefirme.nv_reportes
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r piefirme.nv_reportes%rowtype;
begin
  select * into r from piefirme.nv_reportes where id = p_reporte and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'reporte inexistente' using errcode = 'PF404'; end if;
  return r;
end $$;
revoke all on function piefirme_app.nv_reporte_de(uuid) from public, anon;

-- ───────────────────────────── 3) captura ─────────────────────────────
create or replace function piefirme.nv_reporte_abrir(p_sede uuid, p_fecha date) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.nv_exigir(p_sede, 'captura'); v_id uuid;
begin
  if p_fecha is null then raise exception 'indica la fecha del reporte' using errcode = '22023'; end if;
  if p_fecha > piefirme_app.hoy_org(v_org) then raise exception 'no se reporta un día que aún no llega' using errcode = '22023'; end if;
  insert into piefirme.nv_reportes (organizacion_id, sede_id, fecha) values (v_org, p_sede, p_fecha)
  on conflict (sede_id, fecha) do nothing returning id into v_id;
  return coalesce(v_id, (select id from piefirme.nv_reportes where sede_id = p_sede and fecha = p_fecha));
end $$;

create or replace function piefirme.nv_reporte_actualizar(p_reporte uuid, p_efectivo_contado numeric, p_comentario text default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r piefirme.nv_reportes := piefirme_app.nv_reporte_de(p_reporte);
begin
  perform piefirme_app.nv_exigir(r.sede_id, 'captura');
  if r.revisado_en is not null then raise exception 'el reporte ya fue revisado' using errcode = 'PF409'; end if;
  update piefirme.nv_reportes set efectivo_contado = p_efectivo_contado, comentario = nullif(btrim(coalesce(p_comentario, '')), ''), updated_at = now() where id = r.id;
end $$;

-- p_nota: {id?, folio, cliente, vendedor_id, pago_efectivo, pago_tarjeta, pago_transferencia, referencia_pago, foto_path, nota,
--          renglones: [{tipo, texto, producto_id, servicio_id, cantidad, precio_unitario}]}
create or replace function piefirme.nv_nota_guardar(p_reporte uuid, p_nota jsonb) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  r piefirme.nv_reportes := piefirme_app.nv_reporte_de(p_reporte);
  v_org uuid := piefirme_app.nv_exigir(r.sede_id, 'captura');
  v_id uuid := nullif(p_nota->>'id', '')::uuid; v_folio text := btrim(coalesce(p_nota->>'folio', '')); v_norm text;
  x jsonb; i int := 0; v_total numeric := 0; v_tipo text; v_prod uuid; v_serv uuid; v_cant numeric; v_precio numeric; v_lista numeric;
  v_ef numeric := coalesce(nullif(p_nota->>'pago_efectivo', '')::numeric, 0);
  v_ta numeric := coalesce(nullif(p_nota->>'pago_tarjeta', '')::numeric, 0);
  v_tr numeric := coalesce(nullif(p_nota->>'pago_transferencia', '')::numeric, 0);
  v_foto text := nullif(p_nota->>'foto_path', ''); v_vend uuid := nullif(p_nota->>'vendedor_id', '')::uuid; v_estado text;
begin
  if r.revisado_en is not null then raise exception 'el reporte ya fue revisado: no se agregan notas' using errcode = 'PF409'; end if;
  v_norm := piefirme_app.invm_folio_norm(v_folio);
  if v_norm is null then raise exception 'escribe el folio de la nota' using errcode = '22023'; end if;
  if jsonb_typeof(p_nota->'renglones') is distinct from 'array' or jsonb_array_length(p_nota->'renglones') = 0 then
    raise exception 'la nota necesita al menos un renglón' using errcode = '22023';
  end if;
  if v_foto is not null and split_part(v_foto, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if v_vend is not null and not exists (select 1 from piefirme.perfiles pf where pf.id = v_vend and pf.organizacion_id = v_org) then
    raise exception 'vendedor de otra clínica' using errcode = '42501';
  end if;
  if exists (select 1 from piefirme.nv_notas n where n.sede_id = r.sede_id and n.folio_norm = v_norm and n.estado <> 'anulada' and n.id is distinct from v_id) then
    raise exception 'el folio % ya se reportó en esta sucursal', v_folio using errcode = 'PF409';
  end if;
  if v_id is null then
    insert into piefirme.nv_notas (organizacion_id, sede_id, reporte_id, folio, folio_norm) values (v_org, r.sede_id, r.id, v_folio, v_norm) returning id into v_id;
  else
    select estado into v_estado from piefirme.nv_notas where id = v_id and reporte_id = r.id for update;
    if not found then raise exception 'nota inexistente en este reporte' using errcode = 'PF404'; end if;
    if v_estado <> 'capturada' then raise exception 'la nota ya está % : no se edita (Administración puede anularla)', v_estado using errcode = 'PF409'; end if;
    delete from piefirme.nv_renglones where nota_id = v_id;
  end if;
  for x in select * from jsonb_array_elements(p_nota->'renglones') loop
    i := i + 1;
    v_tipo := coalesce(nullif(x->>'tipo', ''), 'producto');
    v_prod := case when v_tipo = 'producto' then nullif(x->>'producto_id', '')::uuid end;
    v_serv := case when v_tipo = 'servicio' then nullif(x->>'servicio_id', '')::uuid end;
    v_cant := coalesce(nullif(x->>'cantidad', '')::numeric, 1);
    v_precio := coalesce(nullif(x->>'precio_unitario', '')::numeric, 0);
    if v_tipo not in ('producto', 'servicio', 'otro') then raise exception 'tipo de renglón inválido' using errcode = '22023'; end if;
    if v_cant <= 0 or v_precio < 0 then raise exception 'renglón %: cantidad y precio deben ser positivos', i using errcode = '22023'; end if;
    if v_prod is not null and not exists (select 1 from piefirme.productos p where p.id = v_prod and p.organizacion_id = v_org) then raise exception 'producto de otra clínica' using errcode = '42501'; end if;
    if v_serv is not null and not exists (select 1 from piefirme.servicios s where s.id = v_serv and s.organizacion_id = v_org) then raise exception 'servicio de otra clínica' using errcode = '42501'; end if;
    if v_prod is null and v_serv is null and coalesce(btrim(x->>'texto'), '') = '' then raise exception 'renglón %: escribe qué se vendió', i using errcode = '22023'; end if;
    v_lista := case when v_prod is not null then piefirme_app.producto_precio_catalogo(v_prod)
                    when v_serv is not null then piefirme.precio_de_lista('servicio', v_serv) end;
    insert into piefirme.nv_renglones (organizacion_id, nota_id, orden, tipo, texto, producto_id, servicio_id, cantidad, precio_unitario, precio_lista)
    values (v_org, v_id, i, v_tipo, nullif(btrim(coalesce(x->>'texto', '')), ''), v_prod, v_serv, v_cant, v_precio, v_lista);
    v_total := v_total + round(v_cant * v_precio, 2);
  end loop;
  if v_ef + v_ta + v_tr = 0 then v_ef := v_total; end if;   -- sin forma de pago: todo en efectivo (por omisión, revisable)
  update piefirme.nv_notas set folio = v_folio, folio_norm = v_norm, cliente = nullif(btrim(coalesce(p_nota->>'cliente', '')), ''), vendedor_id = v_vend,
         pago_efectivo = v_ef, pago_tarjeta = v_ta, pago_transferencia = v_tr, referencia_pago = nullif(btrim(coalesce(p_nota->>'referencia_pago', '')), ''),
         foto_path = v_foto, nota = nullif(btrim(coalesce(p_nota->>'nota', '')), ''), total = v_total, updated_at = now()
   where id = v_id;
  return v_id;
end $$;

create or replace function piefirme.nv_nota_eliminar(p_nota uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare n piefirme.nv_notas%rowtype;
begin
  select * into n from piefirme.nv_notas where id = p_nota and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'nota inexistente' using errcode = 'PF404'; end if;
  perform piefirme_app.nv_exigir(n.sede_id, 'captura');
  if n.estado <> 'capturada' then raise exception 'la nota ya está %: no se borra (Administración puede anularla)', n.estado using errcode = 'PF409'; end if;
  delete from piefirme.nv_notas where id = p_nota;
end $$;

-- p_cargo: {id?, tipo, proveedor_id, cuenta_pagar_id, grupo_clave, concepto, monto, folio_comprobante, foto_path}
create or replace function piefirme.nv_cargo_guardar(p_reporte uuid, p_cargo jsonb) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  r piefirme.nv_reportes := piefirme_app.nv_reporte_de(p_reporte);
  v_org uuid := piefirme_app.nv_exigir(r.sede_id, 'captura');
  v_id uuid := nullif(p_cargo->>'id', '')::uuid; v_tipo text := coalesce(nullif(p_cargo->>'tipo', ''), 'gasto');
  v_prov uuid := nullif(p_cargo->>'proveedor_id', '')::uuid; v_cxp uuid := nullif(p_cargo->>'cuenta_pagar_id', '')::uuid;
  v_monto numeric := nullif(p_cargo->>'monto', '')::numeric; v_foto text := nullif(p_cargo->>'foto_path', '');
  v_grupo text := nullif(p_cargo->>'grupo_clave', ''); v_estado text; c piefirme.cuentas_por_pagar%rowtype;
begin
  if r.revisado_en is not null then raise exception 'el reporte ya fue revisado' using errcode = 'PF409'; end if;
  if v_tipo not in ('pago_proveedor', 'gasto') then raise exception 'tipo de cargo inválido' using errcode = '22023'; end if;
  if v_monto is null or v_monto <= 0 then raise exception 'el monto debe ser mayor a cero' using errcode = '22023'; end if;
  if coalesce(btrim(p_cargo->>'concepto'), '') = '' then raise exception 'escribe el concepto del cargo' using errcode = '22023'; end if;
  if v_foto is not null and split_part(v_foto, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if v_prov is not null and not exists (select 1 from piefirme.proveedores p where p.id = v_prov and p.organizacion_id = v_org) then raise exception 'proveedor de otra clínica' using errcode = '42501'; end if;
  if v_tipo = 'pago_proveedor' and v_prov is null then raise exception 'elige el proveedor al que se pagó' using errcode = '22023'; end if;
  if v_cxp is not null then
    select * into c from piefirme.cuentas_por_pagar where id = v_cxp and organizacion_id = v_org;
    if not found then raise exception 'cuenta por pagar inexistente' using errcode = 'PF404'; end if;
    if c.proveedor_id is distinct from v_prov then raise exception 'la cuenta por pagar es de otro proveedor' using errcode = '22023'; end if;
  end if;
  if v_grupo is not null and not exists (select 1 from piefirme.grupos_gasto g where g.organizacion_id = v_org and g.clave = v_grupo) then
    raise exception 'rubro de gasto inexistente' using errcode = '22023';
  end if;
  if v_id is null then
    insert into piefirme.nv_cargos (organizacion_id, sede_id, reporte_id, tipo, proveedor_id, cuenta_pagar_id, grupo_clave, concepto, monto, folio_comprobante, foto_path)
    values (v_org, r.sede_id, r.id, v_tipo, v_prov, case when v_tipo = 'pago_proveedor' then v_cxp end, v_grupo, btrim(p_cargo->>'concepto'), v_monto,
            nullif(btrim(coalesce(p_cargo->>'folio_comprobante', '')), ''), v_foto)
    returning id into v_id;
  else
    select estado into v_estado from piefirme.nv_cargos where id = v_id and reporte_id = r.id for update;
    if not found then raise exception 'cargo inexistente en este reporte' using errcode = 'PF404'; end if;
    if v_estado <> 'capturado' then raise exception 'el cargo ya está %', v_estado using errcode = 'PF409'; end if;
    update piefirme.nv_cargos set tipo = v_tipo, proveedor_id = v_prov, cuenta_pagar_id = case when v_tipo = 'pago_proveedor' then v_cxp end, grupo_clave = v_grupo,
           concepto = btrim(p_cargo->>'concepto'), monto = v_monto, folio_comprobante = nullif(btrim(coalesce(p_cargo->>'folio_comprobante', '')), ''), foto_path = v_foto
     where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function piefirme.nv_cargo_eliminar(p_cargo uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare k piefirme.nv_cargos%rowtype;
begin
  select * into k from piefirme.nv_cargos where id = p_cargo and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'cargo inexistente' using errcode = 'PF404'; end if;
  perform piefirme_app.nv_exigir(k.sede_id, 'captura');
  if k.estado <> 'capturado' then raise exception 'el cargo ya está %: no se borra', k.estado using errcode = 'PF409'; end if;
  delete from piefirme.nv_cargos where id = p_cargo;
end $$;

-- ───────────────────────────── 4) búsqueda de lo escrito en la nota ─────────────────────────────
-- Busca productos (y servicios) por código exacto o por TODAS las palabras escritas (sin acentos ni mayúsculas); si ninguno trae todas,
-- devuelve los que traen más palabras. Cada resultado trae precio de catálogo y existencia en la sucursal.
create or replace function piefirme.nv_buscar(p_texto text, p_sede uuid, p_limite integer default 12) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.nv_exigir(p_sede, 'ver'); v_t text := piefirme_app.texto_normalizado(p_texto); v_cod text := upper(btrim(coalesce(p_texto, '')));
        v_pal text[]; v_n int; res jsonb;
begin
  if v_t is null then return '[]'::jsonb; end if;
  v_pal := array(select w from unnest(string_to_array(v_t, ' ')) w where length(w) >= 2 or w ~ '^[0-9]+$');
  v_n := greatest(cardinality(v_pal), 1);
  with cand as (
    select 'producto' as tipo, p.id, p.nombre, p.sku, p.codigo_barras, p.marca, p.talla, p.color, p.tipo as ptipo,
           case when upper(p.codigo_barras) = v_cod or upper(p.sku) = v_cod or upper(p.clave_alterna) = v_cod then 1000
                else (select count(*) from unnest(v_pal) w
                       where (' ' || coalesce(piefirme_app.texto_normalizado(concat_ws(' ', p.nombre, p.marca, p.modelo, p.talla, p.color, p.sku)), '') || ' ') like '% ' || w || '%') * 10 end as puntos
      from piefirme.productos p where p.organizacion_id = v_org and p.estado in ('activo', 'provisional')
    union all
    select 'servicio', s.id, s.nombre, s.codigo, null, null, null, null, null,
           case when upper(s.codigo) = v_cod then 1000
                else (select count(*) from unnest(v_pal) w
                       where (' ' || coalesce(piefirme_app.texto_normalizado(concat_ws(' ', s.nombre, s.codigo, array_to_string(s.alias, ' '))), '') || ' ') like '% ' || w || '%') * 10 end
      from piefirme.servicios s where s.organizacion_id = v_org and s.estado = 'activo'
  ), mejor as (select max(puntos) m from cand)
  select coalesce(jsonb_agg(x order by x->>'orden'), '[]'::jsonb) into res from (
    select jsonb_build_object('tipo', c.tipo, 'id', c.id, 'nombre', c.nombre, 'sku', c.sku, 'codigo_barras', c.codigo_barras, 'marca', c.marca, 'talla', c.talla, 'color', c.color,
             'mueve_inventario', c.tipo = 'producto' and c.ptipo = 'venta',
             'precio', case when c.tipo = 'producto' then piefirme_app.producto_precio_catalogo(c.id) else piefirme.precio_de_lista('servicio', c.id) end,
             'existencia', case when c.tipo = 'producto' then coalesce((select i.existencia from piefirme.inventario_sede i where i.sede_id = p_sede and i.producto_id = c.id), 0) end,
             'coincide_todo', c.puntos >= v_n * 10,
             'orden', lpad((2000 - c.puntos)::text, 5, '0') || c.nombre) as x
      from cand c, mejor
     where c.puntos > 0 and c.puntos >= least(mejor.m, v_n * 10)
     order by c.puntos desc, c.nombre limit greatest(least(coalesce(p_limite, 12), 50), 1)) z;
  return res;
end $$;

-- ───────────────────────────── 5) vista previa: lo que se va a hacer y las alertas ─────────────────────────────
-- Recorre lo pendiente en orden (notas por folio, luego cargos) y proyecta la existencia de la sucursal nota por nota.
-- Alerta «bloquea»: impide aplicar esa nota o cargo. Alerta «aviso»: se aplica igual, pero queda a la vista.
create or replace function piefirme_app.nv_previa(p_reporte uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  r piefirme.nv_reportes%rowtype; s piefirme.sedes%rowtype; n record; l record; k record;
  v_exist jsonb := '{}'::jsonb; v_antes numeric; v_desp numeric; x jsonb; v_cruce text; v_modo text;
  v_alertas jsonb; v_movs jsonb; v_ingr jsonb; v_notas jsonb := '[]'::jsonb; v_cargos jsonb := '[]'::jsonb;
  v_corte boolean; v_antes_arranque boolean; c piefirme.cuentas_por_pagar%rowtype; v_saldo jsonb := '{}'::jsonb; v_s numeric;
  t_ventas numeric := 0; t_ef numeric := 0; t_ta numeric := 0; t_tr numeric := 0; t_cargos numeric := 0; t_cargos_pend numeric := 0;
  n_pend int := 0; n_bloq int := 0; v_iva numeric; v_grav numeric;
begin
  select * into r from piefirme.nv_reportes where id = p_reporte;
  select * into s from piefirme.sedes where id = r.sede_id;
  v_corte := exists (select 1 from piefirme.conteos_fisicos cf where cf.sede_id = r.sede_id and cf.tipo = 'inicial' and cf.corte_en is not null and cf.estado in ('borrador', 'capturado'));
  v_antes_arranque := s.fecha_arranque is not null and r.fecha < s.fecha_arranque;

  for n in select * from piefirme.nv_notas where reporte_id = r.id order by (estado = 'anulada'), folio_norm, created_at loop
    v_alertas := '[]'::jsonb; v_movs := '[]'::jsonb; v_ingr := '[]'::jsonb;
    if n.estado = 'capturada' then
      x := piefirme_app.invm_cruce_folio(r.organizacion_id, r.sede_id, n.folio, n.total);
      v_cruce := x->>'cruce';
      v_modo := case when v_cruce in ('encontrado', 'monto_distinto', 'sin_cobrar') then 'concilia' else 'aplica' end;
      if not exists (select 1 from piefirme.nv_renglones where nota_id = n.id) then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'bloquea', 'texto', 'La nota no tiene renglones');
      end if;
      if abs(n.pago_efectivo + n.pago_tarjeta + n.pago_transferencia - n.total) >= 0.005 then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'bloquea', 'texto', format('Las formas de pago suman $%s y la nota es por $%s', to_char(n.pago_efectivo + n.pago_tarjeta + n.pago_transferencia, 'FM999,999,990.00'), to_char(n.total, 'FM999,999,990.00')));
      end if;
      if n.foto_path is null then v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', 'Sin foto de la nota'); end if;
      if v_cruce = 'encontrado' then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'info', 'texto', 'El folio ya está cobrado en Caja: solo se concilia (no se descuenta otra vez)');
      elsif v_cruce = 'monto_distinto' then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', format('El folio está en Caja por $%s y la nota dice $%s: se concilia, revisar la diferencia', to_char((x->>'total_sistema')::numeric, 'FM999,999,990.00'), to_char(n.total, 'FM999,999,990.00')));
      elsif v_cruce = 'sin_cobrar' then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', 'El folio está en Caja pero sin cobrar: Caja descontará al cobrarlo; aquí solo se concilia');
      elsif v_cruce = 'cancelada' then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', 'Ese folio está CANCELADO en Caja; la nota se aplicará como venta');
      elsif v_cruce = 'otra_sucursal' then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', format('Ese folio existe en Caja de otra sucursal (%s); aquí se aplica como venta propia', x->>'sede_venta'));
      end if;
      if v_modo = 'aplica' and v_corte then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'bloquea', 'texto', 'La sucursal está en corte de conteo inicial: no se registran ventas hasta aprobar o cancelar el conteo');
      end if;
      if v_modo = 'aplica' and v_antes_arranque then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'info', 'texto', format('Fecha anterior al arranque de la sucursal (%s): se registra el ingreso sin mover inventario', to_char(s.fecha_arranque, 'DD/MM/YYYY')));
      end if;
      v_grav := 0;
      for l in select g.*, p.nombre as pnombre, p.tipo as ptipo, p.iva_tipo as piva, sv.nombre as snombre, sv.iva_tipo as siva
                 from piefirme.nv_renglones g left join piefirme.productos p on p.id = g.producto_id left join piefirme.servicios sv on sv.id = g.servicio_id
                where g.nota_id = n.id order by g.orden loop
        if l.tipo = 'producto' and l.producto_id is null then
          v_alertas := v_alertas || jsonb_build_object('nivel', 'bloquea', 'texto', format('«%s» no está ligado a un producto del catálogo: búscalo o márcalo como «otro»', coalesce(l.texto, 'renglón ' || l.orden)));
        elsif l.tipo = 'otro' then
          v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', format('«%s» va como concepto libre: no mueve inventario', coalesce(l.texto, 'renglón ' || l.orden)));
        end if;
        if l.precio_lista is not null and abs(l.precio_lista - l.precio_unitario) >= 0.005 then
          v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', format('%s: precio de nota $%s, precio de lista $%s', coalesce(l.pnombre, l.snombre, l.texto), to_char(l.precio_unitario, 'FM999,999,990.00'), to_char(l.precio_lista, 'FM999,999,990.00')));
        end if;
        if coalesce(l.piva, l.siva) = '16' then v_grav := v_grav + l.importe; end if;
        if v_modo = 'aplica' and l.producto_id is not null then
          if l.ptipo <> 'venta' then
            v_alertas := v_alertas || jsonb_build_object('nivel', 'info', 'texto', format('%s es por encargo: no mueve inventario', l.pnombre));
          elsif not v_antes_arranque then
            v_antes := coalesce((v_exist->>l.producto_id::text)::numeric,
                                (select i.existencia from piefirme.inventario_sede i where i.sede_id = r.sede_id and i.producto_id = l.producto_id), 0);
            v_desp := v_antes - l.cantidad;
            v_exist := v_exist || jsonb_build_object(l.producto_id::text, v_desp);
            v_movs := v_movs || jsonb_build_object('producto_id', l.producto_id, 'producto', l.pnombre, 'cantidad', -l.cantidad, 'existencia_antes', v_antes, 'existencia_despues', v_desp);
            if v_desp < 0 then
              v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', format('%s: la existencia quedaría en %s (se permite, revisar inventario)', l.pnombre, trim(to_char(v_desp, 'FM999,990.###'))));
            end if;
          end if;
        end if;
      end loop;
      if v_modo = 'aplica' then
        v_iva := round(v_grav - v_grav / 1.16, 2);
        if n.pago_efectivo > 0 then v_ingr := v_ingr || jsonb_build_object('forma', 'efectivo', 'importe', n.pago_efectivo); end if;
        if n.pago_tarjeta > 0 then v_ingr := v_ingr || jsonb_build_object('forma', 'tarjeta', 'importe', n.pago_tarjeta); end if;
        if n.pago_transferencia > 0 then v_ingr := v_ingr || jsonb_build_object('forma', 'transferencia', 'importe', n.pago_transferencia); end if;
      end if;
      n_pend := n_pend + 1;
      if exists (select 1 from jsonb_array_elements(v_alertas) a where a->>'nivel' = 'bloquea') then n_bloq := n_bloq + 1; end if;
    else
      v_cruce := n.cruce; v_modo := n.modo;
    end if;
    if n.estado <> 'anulada' then
      t_ventas := t_ventas + n.total; t_ef := t_ef + n.pago_efectivo; t_ta := t_ta + n.pago_tarjeta; t_tr := t_tr + n.pago_transferencia;
    end if;
    v_notas := v_notas || jsonb_build_object('id', n.id, 'folio', n.folio, 'estado', n.estado, 'total', n.total, 'modo', v_modo, 'cruce', v_cruce,
      'venta_id', coalesce(n.venta_id, nullif(x->>'venta_id', '')::uuid), 'alertas', v_alertas, 'movimientos', v_movs, 'ingresos', v_ingr, 'iva', case when v_modo = 'aplica' and n.estado = 'capturada' then v_iva end);
    x := null;
  end loop;

  for k in select g.*, pv.nombre as proveedor from piefirme.nv_cargos g left join piefirme.proveedores pv on pv.id = g.proveedor_id
            where g.reporte_id = r.id order by (g.estado = 'anulado'), g.created_at loop
    v_alertas := '[]'::jsonb; x := null;
    if k.estado = 'capturado' then
      if k.foto_path is null then v_alertas := v_alertas || jsonb_build_object('nivel', 'aviso', 'texto', 'Sin foto del comprobante'); end if;
      if k.tipo = 'pago_proveedor' and k.cuenta_pagar_id is not null then
        select * into c from piefirme.cuentas_por_pagar where id = k.cuenta_pagar_id;
        v_s := coalesce((v_saldo->>c.id::text)::numeric, c.saldo);
        if c.estado = 'cancelada' then
          v_alertas := v_alertas || jsonb_build_object('nivel', 'bloquea', 'texto', 'La cuenta por pagar está cancelada');
        elsif k.monto > v_s + 0.01 then
          v_alertas := v_alertas || jsonb_build_object('nivel', 'bloquea', 'texto', format('El pago ($%s) excede el saldo de la cuenta ($%s)', to_char(k.monto, 'FM999,999,990.00'), to_char(v_s, 'FM999,999,990.00')));
        else
          x := jsonb_build_object('efecto', 'abono', 'cuenta', coalesce(c.folio_factura, c.concepto), 'saldo_antes', v_s, 'saldo_despues', v_s - k.monto);
          v_saldo := v_saldo || jsonb_build_object(c.id::text, v_s - k.monto);
        end if;
      elsif k.tipo = 'pago_proveedor' then
        v_alertas := v_alertas || jsonb_build_object('nivel', 'info', 'texto', 'Sin cuenta por pagar ligada: se registra como gasto del proveedor');
        x := jsonb_build_object('efecto', 'gasto', 'rubro', coalesce(k.grupo_clave, 'insumos_curacion'));
      else
        x := jsonb_build_object('efecto', 'gasto', 'rubro', coalesce(k.grupo_clave, 'otros'));
      end if;
      t_cargos_pend := t_cargos_pend + k.monto; n_pend := n_pend + 1;
      if exists (select 1 from jsonb_array_elements(v_alertas) a where a->>'nivel' = 'bloquea') then n_bloq := n_bloq + 1; end if;
    end if;
    if k.estado <> 'anulado' then t_cargos := t_cargos + k.monto; end if;
    v_cargos := v_cargos || jsonb_build_object('id', k.id, 'estado', k.estado, 'tipo', k.tipo, 'monto', k.monto, 'proveedor', k.proveedor, 'alertas', v_alertas, 'efecto', x);
  end loop;

  return jsonb_build_object('notas', v_notas, 'cargos', v_cargos, 'pendientes', n_pend, 'bloqueados', n_bloq,
    'totales', jsonb_build_object('ventas', t_ventas, 'efectivo', t_ef, 'tarjeta', t_ta, 'transferencia', t_tr, 'cargos', t_cargos,
                                  'efectivo_a_entregar', t_ef - t_cargos, 'efectivo_contado', r.efectivo_contado,
                                  'diferencia_efectivo', case when r.efectivo_contado is not null then r.efectivo_contado - (t_ef - t_cargos) end));
end $$;
revoke all on function piefirme_app.nv_previa(uuid) from public, anon;

-- Detalle completo del reporte para la pantalla: encabezado, notas con renglones, cargos y la vista previa.
create or replace function piefirme.nv_reporte_detalle(p_reporte uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r piefirme.nv_reportes := piefirme_app.nv_reporte_de(p_reporte); v_cap boolean := piefirme_app.rol()::text in ('administrador', 'supervisor');
begin
  perform piefirme_app.nv_exigir(r.sede_id, 'ver');
  return jsonb_build_object(
    'reporte', (select to_jsonb(x) || jsonb_build_object('sede', s.nombre, 'revisado_por_nombre', (select pf.nombre from piefirme.perfiles pf where pf.id = x.revisado_por))
                  from piefirme.nv_reportes x join piefirme.sedes s on s.id = x.sede_id where x.id = r.id),
    'notas', coalesce((select jsonb_agg(to_jsonb(n) || jsonb_build_object(
                 'vendedor', (select concat_ws(' ', pf.nombre, pf.apellidos) from piefirme.perfiles pf where pf.id = n.vendedor_id),
                 'aplicada_por_nombre', (select pf.nombre from piefirme.perfiles pf where pf.id = n.aplicada_por),
                 'renglones', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'orden', g.orden, 'tipo', g.tipo, 'texto', g.texto, 'producto_id', g.producto_id,
                        'servicio_id', g.servicio_id, 'nombre', coalesce(p.nombre, sv.nombre), 'sku', p.sku, 'cantidad', g.cantidad, 'precio_unitario', g.precio_unitario,
                        'importe', g.importe, 'precio_lista', g.precio_lista, 'movimiento_id', g.movimiento_id) order by g.orden)
                      from piefirme.nv_renglones g left join piefirme.productos p on p.id = g.producto_id left join piefirme.servicios sv on sv.id = g.servicio_id
                     where g.nota_id = n.id), '[]'::jsonb)) order by n.folio_norm, n.created_at)
               from piefirme.nv_notas n where n.reporte_id = r.id), '[]'::jsonb),
    'cargos', coalesce((select jsonb_agg(to_jsonb(k) || jsonb_build_object('proveedor', pv.nombre,
                 'cuenta', (select coalesce(c.folio_factura, c.concepto) from piefirme.cuentas_por_pagar c where c.id = k.cuenta_pagar_id)) order by k.created_at)
               from piefirme.nv_cargos k left join piefirme.proveedores pv on pv.id = k.proveedor_id where k.reporte_id = r.id), '[]'::jsonb),
    'previa', piefirme_app.nv_previa(r.id),
    'puede', jsonb_build_object('capturar', r.revisado_en is null and (piefirme_app.rol()::text = 'administrador' or (piefirme_app.rol()::text in ('encargado', 'operario') and piefirme_app.puede_sede(r.sede_id))),
                                'aplicar', piefirme_app.rol()::text in ('administrador', 'supervisor') or (piefirme_app.rol()::text = 'encargado' and piefirme_app.puede_sede(r.sede_id)),
                                'anular', piefirme_app.rol()::text = 'administrador', 'revisar', v_cap));
end $$;

-- ───────────────────────────── 6) aplicar ─────────────────────────────
-- Aplica TODO lo pendiente del reporte en una transacción. Si algo pendiente tiene una alerta que bloquea, no aplica nada y lo dice.
create or replace function piefirme.nv_aplicar(p_reporte uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  r piefirme.nv_reportes := piefirme_app.nv_reporte_de(p_reporte);
  v_org uuid := piefirme_app.nv_exigir(r.sede_id, 'aplica');
  pv jsonb; e jsonb; n piefirme.nv_notas%rowtype; k piefirme.nv_cargos%rowtype; l record; v_mov uuid; v_ids uuid[]; v_ing uuid;
  v_cuando timestamptz; v_iva numeric; v_tot numeric; v_clas text; v_grupo uuid; v_pago uuid; v_gasto uuid; v_tz text; v_cxp piefirme.cuentas_por_pagar%rowtype;
  a_notas int := 0; a_conc int := 0; a_movs int := 0; a_cargos int := 0; v_bloq text;
begin
  perform 1 from piefirme.nv_reportes where id = r.id for update;
  if r.revisado_en is not null then raise exception 'el reporte ya fue revisado' using errcode = 'PF409'; end if;
  pv := piefirme_app.nv_previa(r.id);
  if (pv->>'pendientes')::int = 0 then raise exception 'no hay nada pendiente por aplicar' using errcode = 'PF409'; end if;
  if (pv->>'bloqueados')::int > 0 then
    select string_agg(coalesce('Nota ' || (z->>'folio'), 'Cargo') || ': ' || (a->>'texto'), ' · ') into v_bloq
      from (select jsonb_array_elements(pv->'notas') z union all select jsonb_array_elements(pv->'cargos')) q, jsonb_array_elements(z->'alertas') a
     where a->>'nivel' = 'bloquea';
    raise exception 'Hay % pendiente(s) que no se pueden aplicar: %', pv->>'bloqueados', v_bloq using errcode = 'PF409';
  end if;
  select coalesce(o.zona_horaria, 'America/Mexico_City') into v_tz from piefirme.organizaciones o where o.id = v_org;
  v_cuando := least(now(), (r.fecha + time '20:00') at time zone v_tz);
  perform set_config('app.c_rpc', 'on', true);

  for e in select * from jsonb_array_elements(pv->'notas') loop
    continue when e->>'estado' <> 'capturada';
    select * into n from piefirme.nv_notas where id = (e->>'id')::uuid for update;
    if e->>'modo' = 'concilia' then
      update piefirme.nv_notas set estado = 'conciliada', modo = 'concilia', cruce = e->>'cruce', venta_id = nullif(e->>'venta_id', '')::uuid,
             aplicada_por = auth.uid(), aplicada_en = now(), updated_at = now() where id = n.id;
      a_conc := a_conc + 1;
      continue;
    end if;
    -- inventario: los movimientos que mostró la vista previa
    for l in select g.id as renglon_id, g.producto_id, g.cantidad from piefirme.nv_renglones g join piefirme.productos p on p.id = g.producto_id
              where g.nota_id = n.id and g.tipo = 'producto' and p.tipo = 'venta' and exists (select 1 from jsonb_array_elements(e->'movimientos') m where (m->>'producto_id')::uuid = g.producto_id)
              order by g.orden loop
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota, usuario_id, fecha)
      values (v_org, n.sede_id, l.producto_id, 'venta', -l.cantidad, 'nota_venta', n.id, n.folio, 'Nota de venta del ' || to_char(r.fecha, 'DD/MM/YYYY'), auth.uid(), v_cuando)
      returning id into v_mov;
      update piefirme.nv_renglones set movimiento_id = v_mov where id = l.renglon_id;
      a_movs := a_movs + 1;
    end loop;
    -- dinero: un ingreso por forma de pago, IVA prorrateado
    v_ids := '{}'; v_iva := coalesce((e->>'iva')::numeric, 0); v_tot := nullif(n.total, 0);
    select case when bool_and(g.tipo = 'producto') then 'producto' when bool_and(g.tipo <> 'producto') then 'servicio' else 'mixto' end into v_clas
      from piefirme.nv_renglones g where g.nota_id = n.id;
    for l in select * from (values ('efectivo', n.pago_efectivo), ('tarjeta', n.pago_tarjeta), ('transferencia', n.pago_transferencia)) f(forma, importe) where f.importe > 0 loop
      insert into piefirme.ingresos (organizacion_id, sede_id, fecha_pago, forma_pago, importe, iva, clasificacion, podologo_id, referencia, concepto, origen_registro)
      values (v_org, n.sede_id, r.fecha, l.forma, l.importe, least(l.importe, round(v_iva * l.importe / coalesce(v_tot, l.importe), 2)), coalesce(v_clas, 'mixto'),
              (select pf.id from piefirme.perfiles pf where pf.id = n.vendedor_id and pf.rol::text = 'podologo'),
              coalesce(n.referencia_pago, n.folio), 'Nota de venta ' || n.folio || coalesce(' · ' || n.cliente, ''), 'automatico')
      returning id into v_ing;
      v_ids := v_ids || v_ing;
    end loop;
    update piefirme.nv_notas set estado = 'aplicada', modo = 'aplica', cruce = e->>'cruce', ingreso_ids = v_ids,
           aplicada_por = auth.uid(), aplicada_en = now(), updated_at = now() where id = n.id;
    a_notas := a_notas + 1;
  end loop;

  for e in select * from jsonb_array_elements(pv->'cargos') loop
    continue when e->>'estado' <> 'capturado';
    select * into k from piefirme.nv_cargos where id = (e->>'id')::uuid for update;
    v_pago := null; v_gasto := null;
    if k.tipo = 'pago_proveedor' and k.cuenta_pagar_id is not null then
      insert into piefirme.pagos_proveedor (organizacion_id, sede_id, cuenta_pagar_id, fecha, monto, forma_pago, referencia, autorizado_por, nota)
      select c.organizacion_id, c.sede_id, c.id, r.fecha, k.monto, 'efectivo_caja', coalesce(k.folio_comprobante, 'Caja ' || (select s.nombre from piefirme.sedes s where s.id = k.sede_id)),
             coalesce(auth.uid(), k.creado_por), 'Pagado con efectivo de la sucursal (nota de cargo del ' || to_char(r.fecha, 'DD/MM/YYYY') || '): ' || k.concepto
        from piefirme.cuentas_por_pagar c where c.id = k.cuenta_pagar_id
      returning id, gasto_id into v_pago, v_gasto;
    else
      select id into v_grupo from piefirme.grupos_gasto where organizacion_id = v_org
         and clave = coalesce(k.grupo_clave, case when k.tipo = 'pago_proveedor' then 'insumos_curacion' else 'otros' end);
      if v_grupo is null then select id into v_grupo from piefirme.grupos_gasto where organizacion_id = v_org order by (clave = 'otros') desc limit 1; end if;
      insert into piefirme.gastos (organizacion_id, sede_id, fecha, proveedor_id, grupo_id, metodo_pago, subtotal, iva, total, folio_comprobante, ticket_url,
                                 descripcion, origen_captura, origen_modulo, estado)
      values (v_org, k.sede_id, r.fecha, k.proveedor_id, v_grupo, 'efectivo_caja', k.monto, 0, k.monto, k.folio_comprobante, k.foto_path,
              'Nota de cargo de la sucursal · ' || k.concepto, 'sistema', 'otro', 'guardado')
      returning id into v_gasto;
    end if;
    update piefirme.nv_cargos set estado = 'aplicado', pago_proveedor_id = v_pago, gasto_id = v_gasto, aplicado_por = auth.uid(), aplicado_en = now() where id = k.id;
    a_cargos := a_cargos + 1;
  end loop;

  return jsonb_build_object('notas_aplicadas', a_notas, 'notas_conciliadas', a_conc, 'movimientos', a_movs, 'cargos_aplicados', a_cargos);
end $$;

-- ───────────────────────────── 7) anular (solo Administración) y revisar ─────────────────────────────
create or replace function piefirme.nv_nota_anular(p_nota uuid, p_motivo text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare n piefirme.nv_notas%rowtype; m record; i record; v_new uuid;
begin
  select * into n from piefirme.nv_notas where id = p_nota and organizacion_id = piefirme_app.org_id() for update;
  if not found then raise exception 'nota inexistente' using errcode = 'PF404'; end if;
  perform piefirme_app.nv_exigir(n.sede_id, 'anula');
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'escribe el motivo de la anulación' using errcode = '22023'; end if;
  if n.estado = 'anulada' then raise exception 'la nota ya está anulada' using errcode = 'PF409'; end if;
  if n.estado = 'aplicada' then
    perform set_config('app.c_rpc', 'on', true);
    for m in select * from piefirme.movimientos_inventario where referencia_tipo = 'nota_venta' and referencia_id = n.id and tipo = 'venta' loop
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio, nota)
      values (m.organizacion_id, m.sede_id, m.producto_id, m.lote_id, 'devolucion_cliente', -m.cantidad, m.costo_unitario, 'nota_venta', n.id, n.folio, 'Anulación de la nota: ' || btrim(p_motivo));
    end loop;
    for i in select * from piefirme.ingresos x where x.id = any (n.ingreso_ids) and not x.es_reembolso loop
      v_new := gen_random_uuid();
      insert into piefirme.ingresos (id, organizacion_id, sede_id, fecha_pago, forma_pago, importe, iva, clasificacion, renglon_id, podologo_id, referencia, concepto, origen_registro, es_reembolso, ingreso_origen_id)
      values (v_new, i.organizacion_id, i.sede_id, piefirme_app.hoy_org(i.organizacion_id), i.forma_pago, i.importe, i.iva, i.clasificacion, i.renglon_id, i.podologo_id, i.referencia,
              'Anulación de la nota de venta ' || n.folio, 'automatico', true, i.id);
    end loop;
  end if;
  update piefirme.nv_notas set estado = 'anulada', anulada_por = auth.uid(), anulada_en = now(), anulada_motivo = btrim(p_motivo), updated_at = now() where id = n.id;
end $$;

create or replace function piefirme.nv_cargo_anular(p_cargo uuid, p_motivo text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare k piefirme.nv_cargos%rowtype;
begin
  select * into k from piefirme.nv_cargos where id = p_cargo and organizacion_id = piefirme_app.org_id() for update;
  if not found then raise exception 'cargo inexistente' using errcode = 'PF404'; end if;
  perform piefirme_app.nv_exigir(k.sede_id, 'anula');
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'escribe el motivo de la anulación' using errcode = '22023'; end if;
  if k.estado = 'anulado' then raise exception 'el cargo ya está anulado' using errcode = 'PF409'; end if;
  if k.estado = 'aplicado' then
    perform set_config('app.c_rpc', 'on', true);
    if k.pago_proveedor_id is not null then
      if exists (select 1 from piefirme.conciliaciones c where c.pago_proveedor_id = k.pago_proveedor_id) then
        raise exception 'el pago ya está conciliado con el banco: anúlalo desde Cuentas por pagar' using errcode = 'PF409';
      end if;
      delete from piefirme.pagos_proveedor where id = k.pago_proveedor_id;   -- c_pago_prov_ai recalcula lo pagado de la cuenta
    end if;
    if k.gasto_id is not null then
      update piefirme.gastos set estado = 'anulado', anulado_motivo = 'Nota de cargo anulada: ' || btrim(p_motivo) where id = k.gasto_id and estado <> 'anulado';
    end if;
  end if;
  update piefirme.nv_cargos set estado = 'anulado', anulado_por = auth.uid(), anulado_en = now(), anulado_motivo = btrim(p_motivo) where id = k.id;
end $$;

create or replace function piefirme.nv_revisar(p_reporte uuid, p_nota text default null, p_quitar boolean default false) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare r piefirme.nv_reportes := piefirme_app.nv_reporte_de(p_reporte);
begin
  perform piefirme_app.nv_exigir(r.sede_id, 'revisa');
  if p_quitar then
    update piefirme.nv_reportes set revisado_por = null, revisado_en = null, revision_nota = null, updated_at = now() where id = r.id;
    return;
  end if;
  if (piefirme_app.nv_previa(r.id)->>'pendientes')::int > 0 then raise exception 'aplica primero lo pendiente del reporte' using errcode = 'PF409'; end if;
  update piefirme.nv_reportes set revisado_por = auth.uid(), revisado_en = now(), revision_nota = nullif(btrim(coalesce(p_nota, '')), ''), updated_at = now() where id = r.id;
end $$;

-- ───────────────────────────── 8) reporte de ventas por día (mes completo) ─────────────────────────────
create or replace function piefirme.nv_resumen(p_desde date, p_hasta date, p_sede uuid default null) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); res jsonb;
begin
  if v_org is null then raise exception 'sesión sin clínica' using errcode = '42501'; end if;
  if p_sede is not null then perform piefirme_app.nv_exigir(p_sede, 'ver'); end if;
  if p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'periodo inválido (máximo 400 días)' using errcode = '22023'; end if;
  with dias as (
    select r.id, r.sede_id, s.nombre as sede, r.fecha, r.efectivo_contado, r.revisado_en is not null as revisado,
           coalesce(sum(n.total) filter (where n.estado <> 'anulada'), 0) as ventas,
           coalesce(sum(n.pago_efectivo) filter (where n.estado <> 'anulada'), 0) as efectivo,
           coalesce(sum(n.pago_tarjeta) filter (where n.estado <> 'anulada'), 0) as tarjeta,
           coalesce(sum(n.pago_transferencia) filter (where n.estado <> 'anulada'), 0) as transferencia,
           count(n.id) filter (where n.estado <> 'anulada') as notas,
           count(n.id) filter (where n.estado = 'aplicada') as aplicadas,
           count(n.id) filter (where n.estado = 'conciliada') as conciliadas,
           count(n.id) filter (where n.estado = 'capturada') as notas_pendientes,
           count(n.id) filter (where n.estado = 'anulada') as anuladas
      from piefirme.nv_reportes r join piefirme.sedes s on s.id = r.sede_id
      left join piefirme.nv_notas n on n.reporte_id = r.id
     where r.organizacion_id = v_org and r.fecha between p_desde and p_hasta and (p_sede is null or r.sede_id = p_sede) and piefirme_app.nv_puede_ver(r.sede_id)
     group by r.id, s.nombre
  ), cargos as (
    select k.reporte_id, coalesce(sum(k.monto) filter (where k.estado <> 'anulado'), 0) as cargos, count(*) filter (where k.estado = 'capturado') as cargos_pendientes
      from piefirme.nv_cargos k where k.reporte_id in (select id from dias) group by k.reporte_id
  ), filas as (
    select d.*, coalesce(c.cargos, 0) as cargos, coalesce(c.cargos_pendientes, 0) as cargos_pendientes,
           d.efectivo - coalesce(c.cargos, 0) as efectivo_a_entregar,
           case when d.efectivo_contado is not null then d.efectivo_contado - (d.efectivo - coalesce(c.cargos, 0)) end as diferencia_efectivo
      from dias d left join cargos c on c.reporte_id = d.id
  ), top as (
    select p.nombre, p.sku, sum(g.cantidad) as piezas, sum(g.importe) as importe
      from piefirme.nv_renglones g join piefirme.nv_notas n on n.id = g.nota_id join filas f on f.id = n.reporte_id join piefirme.productos p on p.id = g.producto_id
     where n.estado in ('aplicada', 'conciliada') group by p.nombre, p.sku order by sum(g.importe) desc limit 15
  )
  select jsonb_build_object(
    'dias', coalesce((select jsonb_agg(to_jsonb(f) order by f.fecha, f.sede) from filas f), '[]'::jsonb),
    'por_sede', coalesce((select jsonb_agg(x order by x->>'sede') from (select jsonb_build_object('sede_id', sede_id, 'sede', sede, 'dias', count(*), 'ventas', sum(ventas), 'efectivo', sum(efectivo),
        'tarjeta', sum(tarjeta), 'transferencia', sum(transferencia), 'cargos', sum(cargos), 'efectivo_a_entregar', sum(efectivo_a_entregar), 'notas', sum(notas),
        'pendientes', sum(notas_pendientes + cargos_pendientes), 'revisados', count(*) filter (where revisado), 'diferencia_efectivo', sum(diferencia_efectivo)) x
        from filas group by sede_id, sede) z), '[]'::jsonb),
    'totales', (select jsonb_build_object('ventas', coalesce(sum(ventas), 0), 'efectivo', coalesce(sum(efectivo), 0), 'tarjeta', coalesce(sum(tarjeta), 0),
        'transferencia', coalesce(sum(transferencia), 0), 'cargos', coalesce(sum(cargos), 0), 'efectivo_a_entregar', coalesce(sum(efectivo_a_entregar), 0),
        'notas', coalesce(sum(notas), 0), 'reportes', count(*), 'pendientes', coalesce(sum(notas_pendientes + cargos_pendientes), 0)) from filas),
    'productos', coalesce((select jsonb_agg(to_jsonb(t)) from top t), '[]'::jsonb)) into res;
  return res;
end $$;

-- Cuentas por pagar abiertas de un proveedor (para ligar el pago de una nota de cargo). Solo se muestra folio, concepto y saldo.
create or replace function piefirme.nv_cuentas_proveedor(p_proveedor uuid) returns jsonb
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'folio', c.folio_factura, 'concepto', c.concepto, 'saldo', c.saldo, 'vence', c.fecha_vencimiento) order by c.fecha_vencimiento), '[]'::jsonb)
    from piefirme.cuentas_por_pagar c
   where c.organizacion_id = piefirme_app.org_id() and c.proveedor_id = p_proveedor and c.estado in ('programada', 'parcial') and c.saldo > 0
     and piefirme_app.rol()::text in ('administrador', 'supervisor', 'encargado', 'operario')
$$;

-- Proveedores activos (id y nombre) para la nota de cargo: el personal de sucursal no lee la tabla de proveedores.
create or replace function piefirme.nv_proveedores() returns jsonb
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre) order by p.nombre), '[]'::jsonb)
    from piefirme.proveedores p
   where p.organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'supervisor', 'encargado', 'operario')
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'piefirme.nv_reporte_abrir(uuid, date)', 'piefirme.nv_reporte_actualizar(uuid, numeric, text)', 'piefirme.nv_nota_guardar(uuid, jsonb)',
    'piefirme.nv_nota_eliminar(uuid)', 'piefirme.nv_cargo_guardar(uuid, jsonb)', 'piefirme.nv_cargo_eliminar(uuid)', 'piefirme.nv_buscar(text, uuid, integer)',
    'piefirme.nv_reporte_detalle(uuid)', 'piefirme.nv_aplicar(uuid)', 'piefirme.nv_nota_anular(uuid, text)', 'piefirme.nv_cargo_anular(uuid, text)',
    'piefirme.nv_revisar(uuid, text, boolean)', 'piefirme.nv_resumen(date, date, uuid)', 'piefirme.nv_cuentas_proveedor(uuid)', 'piefirme.nv_proveedores()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
