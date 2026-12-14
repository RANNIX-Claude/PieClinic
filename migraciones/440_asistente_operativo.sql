-- 440 · Asistente operativo: operar el inventario con lenguaje natural («cambia el precio de la faja X a 450»,
-- «pon 12 piezas de Y en Sendero», «da de alta el producto Z en Galerías con 5 piezas a $320»).
-- El navegador interpreta la frase (motor determinista en src/lib/plataforma/asistenteOperativo.js; con llave de IA, el modelo propone),
-- muestra la acción con «antes → después» y SOLO al confirmar llama a una de estas funciones. Todas:
--   · validan organización activa, rol y sucursal (puede_sede) dentro de la función (security definer);
--   · respetan los contratos del sistema: la existencia solo cambia por el kardex (movimiento «ajuste» con referencia «asistente»),
--     el precio es una versión nueva (P-068) y el alta pasa por producto_alta_interno (366);
--   · dejan renglón en asistente_operaciones (frase, parámetros, antes, después, quién) y en bitácora.
-- Quién puede (decidido por defecto, revisable por el dueño):
--   precio y edición de ficha  → administrador
--   existencias y mínimos       → administrador y supervisor (supervisor solo en sus sucursales)
--   alta de producto            → administrador y encargado (como en Caja, 366); encargado solo en su sucursal

-- ───────────────────────────── registro de operaciones del asistente ─────────────────────────────
create table if not exists piefirme.asistente_operaciones (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  usuario_id       uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  sede_id          uuid references piefirme.sedes(id) on delete set null,
  producto_id      uuid references piefirme.productos(id) on delete set null,
  frase            text,
  intencion        text not null,
  parametros       jsonb not null default '{}'::jsonb,
  antes            jsonb,
  despues          jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists asistente_operaciones_org_idx on piefirme.asistente_operaciones (organizacion_id, created_at desc);
create index if not exists asistente_operaciones_prod_idx on piefirme.asistente_operaciones (producto_id, created_at desc);
alter table piefirme.asistente_operaciones enable row level security;
drop policy if exists asistente_operaciones_ver on piefirme.asistente_operaciones;
create policy asistente_operaciones_ver on piefirme.asistente_operaciones for select to authenticated
  using (organizacion_id = (select piefirme_app.org_id())
         and ((select piefirme_app.es_admin()) or (select piefirme_app.es_supervisor()) or usuario_id = (select auth.uid())));
-- sin políticas de escritura: solo las funciones de abajo insertan
revoke all on piefirme.asistente_operaciones from anon;
grant select on piefirme.asistente_operaciones to authenticated;

create or replace view piefirme.prp_asistente_operaciones with (security_invoker = true) as
select o.id, o.organizacion_id, o.created_at, o.intencion, o.frase, o.parametros, o.antes, o.despues,
       o.usuario_id, trim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')) as usuario_nombre,
       o.sede_id, s.nombre as sede_nombre, o.producto_id, p.nombre as producto_nombre, p.sku
  from piefirme.asistente_operaciones o
  left join piefirme.perfiles pf on pf.id = o.usuario_id
  left join piefirme.sedes s on s.id = o.sede_id
  left join piefirme.productos p on p.id = o.producto_id;
grant select on piefirme.prp_asistente_operaciones to authenticated;

-- ───────────────────────────── utilería interna ─────────────────────────────
create or replace function piefirme_app.asis_exigir(p_roles text[], p_sede uuid default null) returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if v_org is null or not piefirme_app.org_activa() then raise exception 'la clínica no está operativa' using errcode = '42501'; end if;
  if not (piefirme_app.rol()::text = any (p_roles)) then
    raise exception 'tu rol (%) no puede hacer esta operación desde el asistente', piefirme_app.rol() using errcode = '42501';
  end if;
  if p_sede is not null then
    if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) then raise exception 'sucursal no encontrada' using errcode = '22023'; end if;
    if not piefirme_app.puede_sede(p_sede) then raise exception 'no tienes acceso a esa sucursal' using errcode = '42501'; end if;
  end if;
  return v_org;
end $$;
revoke all on function piefirme_app.asis_exigir(text[], uuid) from public, anon;
grant execute on function piefirme_app.asis_exigir(text[], uuid) to authenticated;

create or replace function piefirme_app.asis_producto(p_org uuid, p_producto uuid) returns piefirme.productos
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v piefirme.productos;
begin
  select * into v from piefirme.productos where id = p_producto and organizacion_id = p_org;
  if v.id is null then raise exception 'producto no encontrado' using errcode = '22023'; end if;
  return v;
end $$;
revoke all on function piefirme_app.asis_producto(uuid, uuid) from public, anon;
grant execute on function piefirme_app.asis_producto(uuid, uuid) to authenticated;

-- ───────────────────────────── existencias: fijar, sumar o restar en una sucursal ─────────────────────────────
create or replace function piefirme.asistente_existencia(p_producto uuid, p_sede uuid, p_cantidad numeric, p_modo text default 'fijar', p_frase text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.asis_exigir(array['administrador', 'supervisor'], p_sede);
        v_prod piefirme.productos := piefirme_app.asis_producto(v_org, p_producto);
        v_antes numeric; v_delta numeric; v_op uuid := gen_random_uuid(); v_mov uuid;
begin
  if p_sede is null then raise exception 'indica la sucursal' using errcode = '22023'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'la cantidad debe ser cero o mayor' using errcode = '22023'; end if;
  if coalesce(p_modo, 'fijar') not in ('fijar', 'sumar', 'restar') then raise exception 'modo inválido' using errcode = '22023'; end if;
  insert into piefirme.inventario_sede (organizacion_id, sede_id, producto_id, existencia) values (v_org, p_sede, p_producto, 0)
  on conflict (sede_id, producto_id) do nothing;
  select existencia into v_antes from piefirme.inventario_sede where sede_id = p_sede and producto_id = p_producto for update;
  v_delta := case p_modo when 'sumar' then p_cantidad when 'restar' then -p_cantidad else p_cantidad - v_antes end;
  insert into piefirme.asistente_operaciones (id, organizacion_id, sede_id, producto_id, frase, intencion, parametros, antes, despues)
  values (v_op, v_org, p_sede, p_producto, left(p_frase, 500), 'existencia', jsonb_build_object('modo', p_modo, 'cantidad', p_cantidad),
          jsonb_build_object('existencia', v_antes), jsonb_build_object('existencia', v_antes + v_delta));
  if v_delta <> 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, nota)
    values (v_org, p_sede, p_producto, 'ajuste', v_delta, 'asistente', v_op, left('Asistente: ' || coalesce(p_frase, p_modo || ' ' || p_cantidad), 500))
    returning id into v_mov;
  end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'actualizar', 'inventario_sede', p_producto::text,
          jsonb_build_object('origen', 'asistente', 'operacion', v_op, 'producto', v_prod.nombre, 'antes', v_antes, 'despues', v_antes + v_delta));
  return jsonb_build_object('operacion_id', v_op, 'movimiento_id', v_mov, 'producto', v_prod.nombre, 'antes', v_antes, 'despues', v_antes + v_delta, 'diferencia', v_delta);
end $$;

-- ───────────────────────────── mínimo y máximo por sucursal ─────────────────────────────
create or replace function piefirme.asistente_minmax(p_producto uuid, p_sede uuid, p_minimo numeric default null, p_maximo numeric default null, p_frase text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.asis_exigir(array['administrador', 'supervisor'], p_sede);
        v_prod piefirme.productos := piefirme_app.asis_producto(v_org, p_producto);
        v_i piefirme.inventario_sede; v_op uuid := gen_random_uuid();
begin
  if p_sede is null then raise exception 'indica la sucursal' using errcode = '22023'; end if;
  if p_minimo is null and p_maximo is null then raise exception 'indica el mínimo o el máximo' using errcode = '22023'; end if;
  if coalesce(p_minimo, 0) < 0 or coalesce(p_maximo, 0) < 0 then raise exception 'mínimo y máximo no pueden ser negativos' using errcode = '22023'; end if;
  insert into piefirme.inventario_sede (organizacion_id, sede_id, producto_id, existencia) values (v_org, p_sede, p_producto, 0)
  on conflict (sede_id, producto_id) do nothing;
  select * into v_i from piefirme.inventario_sede where sede_id = p_sede and producto_id = p_producto for update;
  if coalesce(p_minimo, v_i.minimo) > coalesce(p_maximo, v_i.maximo, 'infinity'::numeric) then raise exception 'el mínimo no puede ser mayor que el máximo' using errcode = '22023'; end if;
  update piefirme.inventario_sede set minimo = coalesce(p_minimo, minimo), maximo = coalesce(p_maximo, maximo), updated_at = now() where id = v_i.id;
  insert into piefirme.asistente_operaciones (id, organizacion_id, sede_id, producto_id, frase, intencion, parametros, antes, despues)
  values (v_op, v_org, p_sede, p_producto, left(p_frase, 500), 'minmax', jsonb_build_object('minimo', p_minimo, 'maximo', p_maximo),
          jsonb_build_object('minimo', v_i.minimo, 'maximo', v_i.maximo), jsonb_build_object('minimo', coalesce(p_minimo, v_i.minimo), 'maximo', coalesce(p_maximo, v_i.maximo)));
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'actualizar', 'inventario_sede', p_producto::text, jsonb_build_object('origen', 'asistente', 'operacion', v_op, 'minimo', p_minimo, 'maximo', p_maximo));
  return jsonb_build_object('operacion_id', v_op, 'producto', v_prod.nombre, 'minimo', coalesce(p_minimo, v_i.minimo), 'maximo', coalesce(p_maximo, v_i.maximo));
end $$;

-- ───────────────────────────── precio (lista o por sucursal) ─────────────────────────────
-- Corrección el mismo día: si ya hay una versión que empieza hoy, se corrige esa (la anterior queda en bitácora y en asistente_operaciones).
create or replace function piefirme_app.precios_antes_actualizar() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.precio_correccion', true), '') = 'on' and new.precio is distinct from old.precio
     and new.vigente_desde is not distinct from old.vigente_desde and new.sede_id is not distinct from old.sede_id
     and new.servicio_id is not distinct from old.servicio_id and new.producto_id is not distinct from old.producto_id
     and new.oferta_id is not distinct from old.oferta_id then
    return new;
  end if;
  if new.precio is distinct from old.precio or new.vigente_desde is distinct from old.vigente_desde
     or new.sede_id is distinct from old.sede_id or new.servicio_id is distinct from old.servicio_id
     or new.producto_id is distinct from old.producto_id or new.oferta_id is distinct from old.oferta_id then
    raise exception 'el precio no se sobrescribe: crea una versión nueva (P-068)' using errcode = 'PF409';
  end if;
  return new;
end $$;

create or replace function piefirme.asistente_precio(p_producto uuid, p_precio numeric, p_sede uuid default null, p_desde date default null, p_frase text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.asis_exigir(array['administrador'], p_sede);
        v_prod piefirme.productos := piefirme_app.asis_producto(v_org, p_producto);
        v_hoy date := piefirme_app.hoy_org(v_org); v_desde date; v_antes numeric; v_mismo uuid; v_op uuid := gen_random_uuid(); v_futura date;
begin
  if p_precio is null or p_precio < 0 then raise exception 'el precio debe ser cero o mayor' using errcode = '22023'; end if;
  v_desde := greatest(coalesce(p_desde, v_hoy), v_hoy);
  v_antes := piefirme.precio_vigente('producto', p_producto, p_sede, v_desde);
  select min(vigente_desde) into v_futura from piefirme.precios
   where organizacion_id = v_org and item_tipo = 'producto' and producto_id = p_producto and sede_id is not distinct from p_sede and vigente_desde > v_desde;
  if v_futura is not null then
    raise exception 'ya hay un cambio de precio programado para el %; cámbialo desde el catálogo', to_char(v_futura, 'DD/MM/YYYY') using errcode = 'PF409';
  end if;
  select id into v_mismo from piefirme.precios
   where organizacion_id = v_org and item_tipo = 'producto' and producto_id = p_producto and sede_id is not distinct from p_sede and vigente_desde = v_desde;
  if v_mismo is not null then
    perform set_config('app.precio_correccion', 'on', true);
    update piefirme.precios set precio = p_precio, motivo = 'Corrección (asistente)' where id = v_mismo;
    perform set_config('app.precio_correccion', '', true);
  else
    insert into piefirme.precios (organizacion_id, item_tipo, producto_id, sede_id, vigente_desde, precio, tipo_precio, motivo)
    values (v_org, 'producto', p_producto, p_sede, v_desde, p_precio, 'fijo', 'Ajuste (asistente)');
  end if;
  if p_sede is not null and not v_prod.precio_por_sede then
    update piefirme.productos set precio_por_sede = true, updated_at = now() where id = p_producto;
  end if;
  insert into piefirme.asistente_operaciones (id, organizacion_id, sede_id, producto_id, frase, intencion, parametros, antes, despues)
  values (v_op, v_org, p_sede, p_producto, left(p_frase, 500), 'precio', jsonb_build_object('precio', p_precio, 'desde', v_desde, 'correccion_mismo_dia', v_mismo is not null),
          jsonb_build_object('precio', v_antes), jsonb_build_object('precio', p_precio));
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'actualizar', 'precios', p_producto::text,
          jsonb_build_object('origen', 'asistente', 'operacion', v_op, 'producto', v_prod.nombre, 'antes', v_antes, 'despues', p_precio, 'desde', v_desde));
  return jsonb_build_object('operacion_id', v_op, 'producto', v_prod.nombre, 'antes', v_antes, 'despues', p_precio, 'desde', v_desde, 'correccion', v_mismo is not null);
end $$;

-- ───────────────────────────── ficha del producto ─────────────────────────────
create or replace function piefirme.asistente_producto_editar(p_producto uuid, p_cambios jsonb, p_frase text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.asis_exigir(array['administrador']);
        v_prod piefirme.productos := piefirme_app.asis_producto(v_org, p_producto);
        v_permitidos text[] := array['nombre', 'categoria', 'marca', 'modelo', 'color', 'talla', 'presentacion', 'estado', 'codigo_barras', 'clave_alterna', 'descripcion_web'];
        k text; v_antes jsonb := '{}'::jsonb; v_nuevo jsonb := '{}'::jsonb; v_val text; v_op uuid := gen_random_uuid();
begin
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' or p_cambios = '{}'::jsonb then raise exception 'no hay cambios' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if not k = any (v_permitidos) then raise exception 'el asistente no puede cambiar «%»', k using errcode = '22023'; end if;
    v_val := nullif(btrim(p_cambios ->> k), '');
    if k in ('nombre', 'categoria') and v_val is null then raise exception 'el % no puede quedar vacío', k using errcode = '22023'; end if;
    if k = 'estado' and v_val not in ('activo', 'pausado', 'sin_existencia') then raise exception 'estado inválido' using errcode = '22023'; end if;
    if k = 'codigo_barras' and v_val is not null and exists (select 1 from piefirme.productos where organizacion_id = v_org and id <> p_producto
         and (codigo_barras = v_val or sku = v_val or clave_alterna = v_val)) then
      raise exception 'ese código ya lo tiene otro producto' using errcode = 'PF409';
    end if;
    v_antes := v_antes || jsonb_build_object(k, to_jsonb(v_prod) -> k);
    v_nuevo := v_nuevo || jsonb_build_object(k, v_val);
  end loop;
  update piefirme.productos p set
    nombre = case when v_nuevo ? 'nombre' then v_nuevo ->> 'nombre' else p.nombre end,
    categoria = case when v_nuevo ? 'categoria' then v_nuevo ->> 'categoria' else p.categoria end,
    marca = case when v_nuevo ? 'marca' then v_nuevo ->> 'marca' else p.marca end,
    modelo = case when v_nuevo ? 'modelo' then v_nuevo ->> 'modelo' else p.modelo end,
    color = case when v_nuevo ? 'color' then v_nuevo ->> 'color' else p.color end,
    talla = case when v_nuevo ? 'talla' then v_nuevo ->> 'talla' else p.talla end,
    presentacion = case when v_nuevo ? 'presentacion' then v_nuevo ->> 'presentacion' else p.presentacion end,
    estado = case when v_nuevo ? 'estado' then v_nuevo ->> 'estado' else p.estado end,
    codigo_barras = case when v_nuevo ? 'codigo_barras' then v_nuevo ->> 'codigo_barras' else p.codigo_barras end,
    clave_alterna = case when v_nuevo ? 'clave_alterna' then v_nuevo ->> 'clave_alterna' else p.clave_alterna end,
    descripcion_web = case when v_nuevo ? 'descripcion_web' then v_nuevo ->> 'descripcion_web' else p.descripcion_web end,
    updated_at = now()
  where p.id = p_producto;
  insert into piefirme.asistente_operaciones (id, organizacion_id, producto_id, frase, intencion, parametros, antes, despues)
  values (v_op, v_org, p_producto, left(p_frase, 500), 'producto_editar', p_cambios, v_antes, v_nuevo);
  return jsonb_build_object('operacion_id', v_op, 'producto', coalesce(v_nuevo ->> 'nombre', v_prod.nombre), 'antes', v_antes, 'despues', v_nuevo);
end $$;

-- ───────────────────────────── alta de producto (nuevo o existente) en una sucursal ─────────────────────────────
-- p_producto null → producto nuevo (producto_alta_interno: precio, línea, código propio o interno). Con p_producto → solo lo habilita en la sucursal.
create or replace function piefirme.asistente_producto_alta(p_sede uuid, p_producto uuid default null, p_nombre text default null, p_categoria text default null,
  p_precio numeric default null, p_marca text default null, p_codigo text default null, p_costo numeric default 0, p_existencia numeric default 0,
  p_minimo numeric default null, p_maximo numeric default null, p_modelo text default null, p_color text default null, p_talla text default null, p_frase text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.asis_exigir(array['administrador', 'encargado'], p_sede);
        v_id uuid := p_producto; v_alta jsonb; v_nuevo boolean := p_producto is null; v_prod piefirme.productos; v_op uuid := gen_random_uuid(); v_ya boolean;
begin
  if p_sede is null then raise exception 'indica la sucursal' using errcode = '22023'; end if;
  if coalesce(p_existencia, 0) < 0 then raise exception 'la existencia no puede ser negativa' using errcode = '22023'; end if;
  if v_nuevo then
    v_alta := piefirme.producto_alta_interno(p_nombre, p_categoria, p_precio, p_marca, p_modelo, p_color, p_talla, coalesce(p_costo, 0), '16', null, 'venta', p_codigo);
    v_id := (v_alta ->> 'id')::uuid;
  end if;
  v_prod := piefirme_app.asis_producto(v_org, v_id);
  select exists (select 1 from piefirme.inventario_sede where sede_id = p_sede and producto_id = v_id) into v_ya;
  insert into piefirme.inventario_sede (organizacion_id, sede_id, producto_id, existencia, minimo, maximo)
  values (v_org, p_sede, v_id, 0, coalesce(p_minimo, 0), p_maximo)
  on conflict (sede_id, producto_id) do update set minimo = coalesce(p_minimo, piefirme.inventario_sede.minimo), maximo = coalesce(p_maximo, piefirme.inventario_sede.maximo), updated_at = now();
  insert into piefirme.asistente_operaciones (id, organizacion_id, sede_id, producto_id, frase, intencion, parametros, antes, despues)
  values (v_op, v_org, p_sede, v_id, left(p_frase, 500), 'producto_alta',
          jsonb_build_object('nuevo', v_nuevo, 'nombre', v_prod.nombre, 'categoria', v_prod.categoria, 'precio', p_precio, 'existencia', p_existencia, 'minimo', p_minimo, 'maximo', p_maximo),
          jsonb_build_object('en_sucursal', v_ya), jsonb_build_object('en_sucursal', true, 'existencia', coalesce(p_existencia, 0)));
  if coalesce(p_existencia, 0) > 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, nota)
    values (v_org, p_sede, v_id, 'ajuste', p_existencia, 'asistente', v_op, left('Asistente (alta en sucursal): ' || coalesce(p_frase, v_prod.nombre), 500));
  end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), p_sede, 'crear', 'inventario_sede', v_id::text, jsonb_build_object('origen', 'asistente', 'operacion', v_op, 'producto', v_prod.nombre, 'nuevo', v_nuevo, 'existencia', p_existencia));
  return jsonb_build_object('operacion_id', v_op, 'producto_id', v_id, 'producto', v_prod.nombre, 'sku', v_prod.sku, 'codigo_barras', v_prod.codigo_barras,
                            'nuevo', v_nuevo, 'ya_estaba', v_ya, 'existencia', coalesce(p_existencia, 0));
end $$;

-- ───────────────────────────── permisos de ejecución ─────────────────────────────
revoke all on function piefirme.asistente_existencia(uuid, uuid, numeric, text, text) from public, anon;
revoke all on function piefirme.asistente_minmax(uuid, uuid, numeric, numeric, text) from public, anon;
revoke all on function piefirme.asistente_precio(uuid, numeric, uuid, date, text) from public, anon;
revoke all on function piefirme.asistente_producto_editar(uuid, jsonb, text) from public, anon;
revoke all on function piefirme.asistente_producto_alta(uuid, uuid, text, text, numeric, text, text, numeric, numeric, numeric, numeric, text, text, text, text) from public, anon;
grant execute on function piefirme.asistente_existencia(uuid, uuid, numeric, text, text) to authenticated;
grant execute on function piefirme.asistente_minmax(uuid, uuid, numeric, numeric, text) to authenticated;
grant execute on function piefirme.asistente_precio(uuid, numeric, uuid, date, text) to authenticated;
grant execute on function piefirme.asistente_producto_editar(uuid, jsonb, text) to authenticated;
grant execute on function piefirme.asistente_producto_alta(uuid, uuid, text, text, numeric, text, text, numeric, numeric, numeric, numeric, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
