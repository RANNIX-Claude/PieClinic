-- 451 · Caja: CONCEPTO ABIERTO y NOTA EN PAPEL ligada al ticket (paralelo de diciembre-2026; pedido del dueño 2026-12-14).
--   · Concepto abierto: algo especial que no está en el catálogo se vende con una DESCRIPCIÓN escrita y un MONTO. Se apoya en dos servicios
--     especiales por clínica (servicios.concepto_abierto = 'producto' | 'servicio'), de precio «a valorar», así el cobro, el IVA, el EDR, las
--     comisiones y los controles de precio cotizado (291) siguen siendo los de siempre. «Producto especial» lleva IVA 16 %; «Servicio especial»
--     va exento como los servicios. Ninguno mueve inventario. La descripción es obligatoria y el monto mayor a cero.
--     RPC caja_conceptos_abiertos(): los crea si faltan (clínica nueva) y devuelve sus ids.
--   · Nota en papel: el ticket guarda el folio de la nota en papel (ventas.folio_nota) y su foto (ventas.nota_foto_path, bucket de comprobantes).
--     Se capturan al hacer el ticket o después con venta_nota_adjuntar() (también en un ticket ya cobrado: solo esas dos columnas).
--   · invm_cruce_folio (396) también reconoce el folio de la nota en papel: la nota de venta del día (450) que trae un folio ya capturado en
--     Caja SOLO SE CONCILIA (regla contra el doble descuento).
-- Depende de: 020, 026, 291, 396, 450.
set search_path = piefirme, piefirme_app, extensions;

alter table piefirme.servicios add column if not exists concepto_abierto text check (concepto_abierto in ('producto', 'servicio'));
create unique index if not exists servicios_concepto_abierto_uq on piefirme.servicios (organizacion_id, concepto_abierto) where concepto_abierto is not null;

alter table piefirme.ventas add column if not exists folio_nota text;
alter table piefirme.ventas add column if not exists nota_foto_path text;
create index if not exists ventas_folio_nota_idx on piefirme.ventas (organizacion_id, piefirme_app.invm_folio_norm(folio_nota)) where folio_nota is not null;

-- Crea (si faltan) los dos conceptos abiertos de una clínica
create or replace function piefirme_app.conceptos_abiertos_sembrar(p_org uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  insert into piefirme.servicios (organizacion_id, codigo, nombre, categoria, tipo_precio, iva_tipo, concepto_abierto)
  select p_org, x.codigo, x.nombre, 'Concepto abierto', 'a_valorar', x.iva, x.clase
    from (values ('ABIERTO-PROD', 'Producto especial (concepto abierto)', '16', 'producto'),
                 ('ABIERTO-SERV', 'Servicio especial (concepto abierto)', 'exento', 'servicio')) as x(codigo, nombre, iva, clase)
   where not exists (select 1 from piefirme.servicios s where s.organizacion_id = p_org and s.concepto_abierto = x.clase)
     and not exists (select 1 from piefirme.servicios s where s.organizacion_id = p_org and s.codigo = x.codigo);
  -- si ya existía un servicio con ese código (sembrado a mano), se marca
  update piefirme.servicios s set concepto_abierto = x.clase, tipo_precio = 'a_valorar'
    from (values ('ABIERTO-PROD', 'producto'), ('ABIERTO-SERV', 'servicio')) as x(codigo, clase)
   where s.organizacion_id = p_org and s.codigo = x.codigo and s.concepto_abierto is null
     and not exists (select 1 from piefirme.servicios o where o.organizacion_id = p_org and o.concepto_abierto = x.clase);
end $$;
revoke all on function piefirme_app.conceptos_abiertos_sembrar(uuid) from public, anon, authenticated;

do $$ declare o record; begin
  for o in select id from piefirme.organizaciones loop perform piefirme_app.conceptos_abiertos_sembrar(o.id); end loop;
end $$;

create or replace function piefirme.caja_conceptos_abiertos() returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if v_org is null then raise exception 'sin organización' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.servicios where organizacion_id = v_org and concepto_abierto is not null and estado = 'activo') then
    perform piefirme_app.conceptos_abiertos_sembrar(v_org);
  end if;
  return coalesce((select jsonb_object_agg(s.concepto_abierto, jsonb_build_object('id', s.id, 'nombre', s.nombre, 'iva_tipo', s.iva_tipo))
                     from piefirme.servicios s where s.organizacion_id = v_org and s.concepto_abierto is not null and s.estado = 'activo'), '{}'::jsonb);
end $$;
revoke all on function piefirme.caja_conceptos_abiertos() from public, anon;
grant execute on function piefirme.caja_conceptos_abiertos() to authenticated;

-- Un renglón de concepto abierto exige descripción propia y monto (corre antes de t_venta_linea_bi: «t_venta_linea_b_…» < «t_venta_linea_bi»)
create or replace function piefirme_app.venta_linea_concepto_bi() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare s piefirme.servicios%rowtype;
begin
  if new.tipo = 'servicio' and new.servicio_id is not null and new.plan_adquirido_id is null then
    select * into s from piefirme.servicios where id = new.servicio_id;
    if found and s.concepto_abierto is not null then
      if coalesce(btrim(new.descripcion), '') = '' or btrim(new.descripcion) = s.nombre then
        raise exception 'concepto_abierto: describe qué se vende en el concepto abierto' using errcode = '22023';
      end if;
      if coalesce(new.precio_unitario, 0) <= 0 and new.tipo_precio = 'fijo' then
        raise exception 'concepto_abierto: captura el monto de «%»', btrim(new.descripcion) using errcode = '22023';
      end if;
      new.descripcion := btrim(new.descripcion);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists t_venta_linea_b_concepto on piefirme.venta_lineas;
create trigger t_venta_linea_b_concepto before insert on piefirme.venta_lineas for each row execute function piefirme_app.venta_linea_concepto_bi();

-- Adjuntar el folio y la foto de la nota en papel a un ticket (también ya cobrado): administrador, encargado u operario de la sucursal, o supervisor
create or replace function piefirme.venta_nota_adjuntar(p_venta uuid, p_folio_nota text, p_foto text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.ventas%rowtype; v_rol text := piefirme_app.rol()::text;
begin
  select * into v from piefirme.ventas where id = p_venta for update;
  if not found or v.organizacion_id <> piefirme_app.org_id() then raise exception 'ticket inexistente' using errcode = 'PF404'; end if;
  if not (v_rol in ('administrador', 'supervisor') or (v_rol in ('encargado', 'operario') and piefirme_app.puede_sede(v.sede_id))) then
    raise exception 'sin permiso para adjuntar la nota a este ticket' using errcode = '42501';
  end if;
  if p_foto is not null and split_part(p_foto, '/', 1) <> v.organizacion_id::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  update piefirme.ventas set folio_nota = coalesce(nullif(btrim(coalesce(p_folio_nota, '')), ''), folio_nota), nota_foto_path = coalesce(p_foto, nota_foto_path) where id = v.id;
  insert into piefirme.bitacora (organizacion_id, sede_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v.organizacion_id, v.sede_id, auth.uid(), 'nota_papel_adjunta', 'ventas', v.id::text, jsonb_build_object('folio_nota', p_folio_nota, 'foto', p_foto is not null));
end $$;
revoke all on function piefirme.venta_nota_adjuntar(uuid, text, text) from public, anon;
grant execute on function piefirme.venta_nota_adjuntar(uuid, text, text) to authenticated;

-- Cruce de folio: también contra el folio de la nota en papel capturado en Caja
create or replace function piefirme_app.invm_cruce_folio(p_org uuid, p_sede uuid, p_folio text, p_monto numeric) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, pg_temp as $$
declare f text := piefirme_app.invm_folio_norm(p_folio); v record; c text;
begin
  if f is null then return jsonb_build_object('cruce', 'sin_folio'); end if;
  select ve.id, ve.sede_id, ve.estado, ve.total, s.nombre sede into v
    from piefirme.ventas ve join piefirme.sedes s on s.id = ve.sede_id
   where ve.organizacion_id = p_org
     and (piefirme_app.invm_folio_norm(ve.folio) = f or piefirme_app.invm_folio_norm(ve.folio_offline) = f or piefirme_app.invm_folio_norm(ve.folio_nota) = f)
   order by (ve.sede_id = p_sede) desc, (ve.estado <> 'cancelada') desc, ve.created_at desc limit 1;
  if not found then return jsonb_build_object('cruce', 'no_encontrado'); end if;
  c := case when v.sede_id <> p_sede then 'otra_sucursal'
            when v.estado = 'cancelada' then 'cancelada'
            when v.estado in ('por_cobrar', 'cuenta_abierta') then 'sin_cobrar'
            when p_monto is not null and abs(v.total - p_monto) >= 0.005 then 'monto_distinto'
            else 'encontrado' end;
  return jsonb_build_object('cruce', c, 'venta_id', v.id, 'total_sistema', v.total, 'estado_venta', v.estado, 'sede_venta', v.sede);
end $$;
revoke all on function piefirme_app.invm_cruce_folio(uuid, uuid, text, numeric) from public, anon;

notify pgrst, 'reload schema';
