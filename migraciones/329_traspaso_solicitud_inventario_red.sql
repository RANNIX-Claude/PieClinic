-- 329 · Solicitud de traspaso entre sucursales y consulta de existencias de toda la red.
-- La sucursal que NECESITA un producto lo pide a otra («solicitado», con fecha requerida). La que surte lo ve en su bandeja, lo atiende (pasa a «borrador»:
-- se imprime la cédula, se empaca) y lo envía con la función de siempre (desde ahí es «en tránsito»); la que pidió lo recibe y acepta.
-- Estados: solicitado → borrador → enviado → recibido_completo | recibido_con_diferencias;  cancelado desde solicitado, borrador o enviado (solo Administración si ya salió).
alter table piefirme.traspasos add column if not exists fecha_requerida date;           -- «para cuándo lo necesito»
alter table piefirme.traspasos add column if not exists solicitado_por uuid references piefirme.perfiles(id) on delete set null;
alter table piefirme.traspasos add column if not exists solicitado_en timestamptz;
alter table piefirme.traspasos add column if not exists nota_solicitud text;
alter table piefirme.traspasos drop constraint if exists traspasos_estado_check;
alter table piefirme.traspasos add constraint traspasos_estado_check
  check (estado in ('solicitado', 'borrador', 'enviado', 'recibido_completo', 'recibido_con_diferencias', 'cancelado'));
create index if not exists traspasos_solicitudes_idx on piefirme.traspasos (sede_origen_id, fecha_requerida) where estado = 'solicitado';
drop trigger if exists t_rpc on piefirme.traspasos;
create trigger t_rpc before insert or update on piefirme.traspasos for each row
  execute function piefirme_app.c_exigir_rpc('solicitado,enviado,recibido_completo,recibido_con_diferencias,cancelado');

-- Solicitar: la pide la sucursal DESTINO (la que necesita el producto). p_lineas: [{ "producto_id": uuid, "cantidad": n }]
create or replace function piefirme.traspaso_solicitar(p_origen uuid, p_destino uuid, p_fecha_requerida date, p_lineas jsonb, p_nota text default null) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_id uuid := gen_random_uuid(); l jsonb; v_cant numeric; v_prod uuid;
begin
  perform set_config('app.c_rpc', 'on', true);
  if piefirme_app.rol()::text not in ('administrador', 'recepcion') then raise exception 'sin permiso para solicitar traspasos' using errcode = '42501'; end if;
  if p_origen is null or p_destino is null or p_origen = p_destino then raise exception 'elige una sucursal de origen distinta a la que recibe' using errcode = '22023'; end if;
  if (select count(*) from piefirme.sedes s where s.id in (p_origen, p_destino) and s.organizacion_id = v_org and s.activa) <> 2 then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
  if not piefirme_app.puede_sede(p_destino) then raise exception 'solo puedes solicitar para tu sucursal' using errcode = '42501'; end if;
  if p_fecha_requerida is null or p_fecha_requerida < current_date then raise exception 'indica para cuándo lo necesitas (hoy o una fecha posterior)' using errcode = '22023'; end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'la solicitud no trae productos' using errcode = '22023'; end if;
  insert into piefirme.traspasos (id, organizacion_id, sede_origen_id, sede_destino_id, estado, solicito_id, solicitado_por, solicitado_en, fecha_requerida, nota_solicitud)
  values (v_id, v_org, p_origen, p_destino, 'solicitado', auth.uid(), auth.uid(), now(), p_fecha_requerida, nullif(btrim(coalesce(p_nota, '')), ''));
  for l in select * from jsonb_array_elements(p_lineas) loop
    v_prod := (l ->> 'producto_id')::uuid; v_cant := (l ->> 'cantidad')::numeric;
    if v_cant is null or v_cant <= 0 then raise exception 'la cantidad debe ser mayor que cero' using errcode = '22023'; end if;
    if not exists (select 1 from piefirme.productos p where p.id = v_prod and p.organizacion_id = v_org) then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
    insert into piefirme.traspaso_lineas (organizacion_id, traspaso_id, producto_id, cantidad_enviada) values (v_org, v_id, v_prod, v_cant);
  end loop;
  return v_id;
end $$;

-- Atender: la sucursal que surte acepta la solicitud (puede surtir menos: p_cantidades = [{ "linea_id": uuid, "cantidad": n }]; 0 = quitar el renglón) y queda en borrador,
-- listo para imprimir la cédula, empacar y enviar.
create or replace function piefirme.traspaso_atender(p_traspaso uuid, p_cantidades jsonb default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; c jsonb; v_l piefirme.traspaso_lineas%rowtype; v_cant numeric;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found or t.organizacion_id <> piefirme_app.org_id() then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado <> 'solicitado' then raise exception 'la solicitud ya está %', t.estado using errcode = 'PF409'; end if;
  if piefirme_app.rol()::text not in ('administrador', 'recepcion') or not piefirme_app.puede_sede(t.sede_origen_id) then raise exception 'solo la sucursal que surte atiende la solicitud' using errcode = '42501'; end if;
  if p_cantidades is not null and jsonb_typeof(p_cantidades) = 'array' then
    for c in select * from jsonb_array_elements(p_cantidades) loop
      select * into v_l from piefirme.traspaso_lineas where id = (c ->> 'linea_id')::uuid and traspaso_id = t.id;
      if not found then raise exception 'renglón inexistente' using errcode = 'PF404'; end if;
      v_cant := (c ->> 'cantidad')::numeric;
      if v_cant is null or v_cant < 0 or v_cant > v_l.cantidad_enviada then raise exception 'solo puedes surtir hasta lo solicitado (%)', v_l.cantidad_enviada using errcode = '22023'; end if;
      if v_cant = 0 then delete from piefirme.traspaso_lineas where id = v_l.id; else update piefirme.traspaso_lineas set cantidad_enviada = v_cant where id = v_l.id; end if;
    end loop;
  end if;
  if not exists (select 1 from piefirme.traspaso_lineas where traspaso_id = t.id) then raise exception 'no queda nada por surtir: rechaza la solicitud' using errcode = 'PF409'; end if;
  update piefirme.traspasos set estado = 'borrador' where id = t.id;
end $$;

-- Cancelar / rechazar: ahora también desde «solicitado» (la sucursal que surte rechaza con motivo, o la que pidió la retira).
create or replace function piefirme.traspaso_cancelar(p_traspaso uuid, p_motivo text) returns void
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; l record;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado not in ('solicitado', 'borrador', 'enviado') then raise exception 'el traspaso está %, no se cancela', t.estado using errcode = 'PF409'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'el motivo es obligatorio' using errcode = '22023'; end if;
  if piefirme_app.rol()::text not in ('administrador', 'recepcion') or not (piefirme_app.puede_sede(t.sede_origen_id) or piefirme_app.puede_sede(t.sede_destino_id)) then
    raise exception 'sin permiso' using errcode = '42501';
  end if;
  if t.estado = 'enviado' then
    if not piefirme_app.es_admin() then raise exception 'solo Administración cancela un traspaso ya enviado' using errcode = '42501'; end if;
    for l in select * from piefirme.traspaso_lineas where traspaso_id = t.id loop
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio, nota)
      values (t.organizacion_id, t.sede_origen_id, l.producto_id, l.lote_id, 'traspaso_entrada', l.cantidad_enviada, l.costo_unitario, 'traspaso', t.id, t.folio, 'cancelación: ' || p_motivo);
    end loop;
  end if;
  update piefirme.traspasos set estado = 'cancelado', cancelado_motivo = p_motivo where id = t.id;
end $$;

-- Existencias de TODA la red para la consulta de producto: cada sucursal puede ver cuánto hay en las demás (sin costos). Por texto (SKU, código de barras, modelo,
-- palabras del nombre/color/talla) o por modelo exacto. Una fila por variante × sucursal activa.
create or replace function piefirme.inventario_red(p_texto text default null, p_modelo text default null, p_limite integer default 300)
returns table (producto_id uuid, sku text, modelo text, color text, talla text, nombre text, categoria text, marca text, codigo_barras text, imagen_path text,
               precio_lista numeric, sede_id uuid, sede_nombre text, existencia numeric, minimo numeric)
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); t text := lower(btrim(coalesce(p_texto, '')));
begin
  if piefirme_app.rol()::text not in ('administrador', 'recepcion', 'podologo') then raise exception 'sin permiso' using errcode = '42501'; end if;
  return query
  with prod as (
    select p.* from piefirme.productos p
     where p.organizacion_id = v_org and p.estado <> 'pausado'
       and ( (p_modelo is not null and p.modelo = p_modelo)
          or (p_modelo is null and t <> ''
              and ( lower(p.sku) = t or p.codigo_barras = btrim(p_texto) or lower(coalesce(p.clave_alterna, '')) = t or lower(coalesce(p.modelo, '')) = t
                 or (length(t) >= 2 and not exists (
                      select 1 from unnest(string_to_array(t, ' ')) w
                       where w <> '' and lower(p.nombre || ' ' || p.sku || ' ' || coalesce(p.modelo, '') || ' ' || coalesce(p.color, '') || ' ' || coalesce(p.talla, '') || ' ' || coalesce(p.marca, '')) not like '%' || w || '%')))))
     order by p.modelo nulls last, p.sku limit greatest(1, least(coalesce(p_limite, 300), 1000)))
  select pr.id, pr.sku, pr.modelo, pr.color, pr.talla, pr.nombre, pr.categoria, pr.marca, pr.codigo_barras, pr.imagen_path,
         piefirme.precio_vigente('producto', pr.id, null, null)::numeric, s.id, s.nombre, coalesce(i.existencia, 0), coalesce(i.minimo, 0)
    from prod pr cross join piefirme.sedes s
    left join piefirme.inventario_sede i on i.producto_id = pr.id and i.sede_id = s.id
   where s.organizacion_id = v_org and s.activa
   order by pr.modelo nulls last, pr.sku, s.nombre;
end $$;

revoke all on function piefirme.traspaso_solicitar(uuid, uuid, date, jsonb, text), piefirme.traspaso_atender(uuid, jsonb), piefirme.inventario_red(text, text, integer) from public, anon;
grant execute on function piefirme.traspaso_solicitar(uuid, uuid, date, jsonb, text), piefirme.traspaso_atender(uuid, jsonb), piefirme.inventario_red(text, text, integer) to authenticated;

-- Vista: las mismas columnas de siempre y, AL FINAL, los datos de la solicitud.
create or replace view piefirme.prp_traspasos with (security_invoker = true) as
SELECT t.id,
    t.organizacion_id,
    t.folio,
    t.estado,
    t.sede_origen_id,
    so.nombre AS sede_origen,
    t.sede_destino_id,
    sd.nombre AS sede_destino,
    t.fecha_envio,
    t.fecha_estimada,
    t.solicito_id,
    t.responsable_envio_id,
    t.transporte,
    t.comentarios,
    t.partidas,
    t.unidades,
    (CASE WHEN piefirme_app.ve_costos() THEN t.valor_total END)::numeric(14,2) AS valor_total,
    t.enviado_en,
    t.recibido_en,
    t.recibio_por,
    t.cancelado_motivo,
    t.created_at,
    ( SELECT count(*) AS count
           FROM piefirme.traspaso_lineas l
          WHERE ((l.traspaso_id = t.id) AND (COALESCE(l.cantidad_recibida, l.cantidad_enviada) < l.cantidad_enviada))) AS partidas_con_diferencia,
    t.fecha_requerida,
    t.solicitado_en,
    t.solicitado_por,
    t.nota_solicitud
   FROM ((piefirme.traspasos t
     JOIN piefirme.sedes so ON ((so.id = t.sede_origen_id)))
     JOIN piefirme.sedes sd ON ((sd.id = t.sede_destino_id)));
