-- 396 · Reporte de venta (nota a mano + ticket) cruzado contra las ventas reales de Caja.
-- Antes: el reporte solo comparaba el total de la nota contra el total del ticket que tecleaba el empleado.
-- Ahora: el folio se busca en piefirme.ventas (folio o folio_offline, solo letras y números, sin distinguir mayúsculas) y se compara
-- la sucursal, el estado y el total del sistema. El cruce se calcula EN VIVO al listar: una venta capturada sin
-- señal que se sincroniza después aparece como «encontrada» sin volver a reportar.
-- Al reportar, un folio que no cuadra con el sistema manda el reporte a «por revisar».
-- No descuenta existencia (eso lo hace Caja al cobrar el ticket); es el respaldo para conciliar.

create or replace function piefirme_app.invm_folio_norm(p text) returns text
language sql immutable set search_path = pg_temp as $$ select nullif(upper(regexp_replace(coalesce(p, ''), '[^[:alnum:]]+', '', 'g')), '') $$;

-- Cruce de un folio: devuelve {cruce, venta_id, total_sistema, estado_venta, sede_venta}.
-- cruce ∈ sin_folio | no_encontrado | otra_sucursal | cancelada | sin_cobrar | monto_distinto | encontrado
create or replace function piefirme_app.invm_cruce_folio(p_org uuid, p_sede uuid, p_folio text, p_monto numeric) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, pg_temp as $$
declare f text := piefirme_app.invm_folio_norm(p_folio); v record; c text;
begin
  if f is null then return jsonb_build_object('cruce', 'sin_folio'); end if;
  select ve.id, ve.sede_id, ve.estado, ve.total, s.nombre sede into v
    from piefirme.ventas ve join piefirme.sedes s on s.id = ve.sede_id
   where ve.organizacion_id = p_org
     and (piefirme_app.invm_folio_norm(ve.folio) = f or piefirme_app.invm_folio_norm(ve.folio_offline) = f)
   order by (ve.sede_id = p_sede) desc, ve.created_at desc limit 1;
  if not found then return jsonb_build_object('cruce', 'no_encontrado'); end if;
  c := case when v.sede_id <> p_sede then 'otra_sucursal'
            when v.estado = 'cancelada' then 'cancelada'
            when v.estado in ('por_cobrar', 'cuenta_abierta') then 'sin_cobrar'
            when p_monto is not null and abs(v.total - p_monto) >= 0.005 then 'monto_distinto'
            else 'encontrado' end;
  return jsonb_build_object('cruce', c, 'venta_id', v.id, 'total_sistema', v.total, 'estado_venta', v.estado, 'sede_venta', v.sede);
end $$;
revoke all on function piefirme_app.invm_cruce_folio(uuid, uuid, text, numeric), piefirme_app.invm_folio_norm(text) from public, anon;

create or replace function piefirme.invm_venta_reportar(p_folio text, p_monto_nota numeric, p_monto_ticket numeric, p_nota_foto text, p_ticket_foto text, p_comentario text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid; v_sede uuid := (c->>'sede')::uuid; v_est text := 'reportado'; v_id uuid; x jsonb;
begin
  if p_nota_foto is null and p_ticket_foto is null then raise exception 'manda al menos la foto de la nota o del ticket' using errcode = '22023'; end if;
  if (p_nota_foto is not null and split_part(p_nota_foto, '/', 1) <> v_org::text) or (p_ticket_foto is not null and split_part(p_ticket_foto, '/', 1) <> v_org::text) then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  x := piefirme_app.invm_cruce_folio(v_org, v_sede, p_folio, coalesce(p_monto_ticket, p_monto_nota));
  if p_nota_foto is null or p_ticket_foto is null or p_monto_nota is distinct from p_monto_ticket or x->>'cruce' <> 'encontrado' then v_est := 'por_revisar'; end if;
  insert into piefirme.inv_reportes_venta (organizacion_id, sede_id, folio_ticket, monto_nota, monto_ticket, nota_foto_path, ticket_foto_path, estado, comentario)
  values (v_org, v_sede, nullif(btrim(coalesce(p_folio, '')), ''), p_monto_nota, p_monto_ticket, p_nota_foto, p_ticket_foto, v_est, nullif(btrim(coalesce(p_comentario, '')), ''))
  returning id into v_id;
  -- Al empleado solo se le dice si el folio está en el sistema (sin el total del sistema).
  return jsonb_build_object('id', v_id, 'estado', v_est, 'cruce', x->>'cruce');
end $$;

create or replace function piefirme.invm_ventas_lista(p_estado text default null) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'sede', s.nombre, 'folio', r.folio_ticket, 'monto_nota', r.monto_nota, 'monto_ticket', r.monto_ticket,
      'nota_foto_path', r.nota_foto_path, 'ticket_foto_path', r.ticket_foto_path, 'estado', r.estado, 'comentario', r.comentario, 'por', pf.nombre, 'cuando', r.creado_en)
      || piefirme_app.invm_cruce_folio(r.organizacion_id, r.sede_id, r.folio_ticket, coalesce(r.monto_ticket, r.monto_nota)) order by r.creado_en desc)
    from (select * from piefirme.inv_reportes_venta where organizacion_id = piefirme_app.org_id() and (p_estado is null or estado = p_estado) order by creado_en desc limit 200) r
    join piefirme.sedes s on s.id = r.sede_id left join piefirme.perfiles pf on pf.id = r.creado_por), '[]'::jsonb);
end $$;

-- Conciliar de un jalón los reportes cuyo folio cuadra con el sistema y cuya nota cuadra con el ticket.
create or replace function piefirme.invm_ventas_conciliar_cuadradas() returns integer
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare n integer;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  update piefirme.inv_reportes_venta r set estado = 'conciliado', revisado_por = auth.uid(), revisado_en = now()
   where r.organizacion_id = piefirme_app.org_id() and r.estado <> 'conciliado'
     and r.nota_foto_path is not null and r.ticket_foto_path is not null and r.monto_nota is not distinct from r.monto_ticket
     and piefirme_app.invm_cruce_folio(r.organizacion_id, r.sede_id, r.folio_ticket, r.monto_ticket)->>'cruce' = 'encontrado';
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function piefirme.invm_venta_reportar(text, numeric, numeric, text, text, text), piefirme.invm_ventas_lista(text), piefirme.invm_ventas_conciliar_cuadradas() from public, anon;
grant execute on function piefirme.invm_venta_reportar(text, numeric, numeric, text, text, text), piefirme.invm_ventas_lista(text), piefirme.invm_ventas_conciliar_cuadradas() to authenticated;
