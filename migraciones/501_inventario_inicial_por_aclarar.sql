-- 501 · Inventario inicial · «Por aclarar» (pedido del dueño, 2026-12-21).
-- Un producto capturado en el conteo inicial que no se puede resolver en el momento (sin precio, precio distinto entre sucursales, producto nuevo sin datos)
-- se MARCA «por aclarar»: ya no bloquea a su sucursal. Al aplicar la sucursal, ese producto se deja fuera de la existencia (lo contado queda registrado en la
-- marca) y aparece en la sección «Por aclarar» hasta que Administración lo resuelva:
--   · aplicar → cuando ya tiene datos y precio, lo contado entra a la existencia de su sucursal (movimiento «conteo» con el folio del conteo);
--   · descartar → decisión explícita de que no entra, con nota.
-- Nada se pierde ni se aplica a escondidas: la marca guarda piezas, motivo, nota, quién y cuándo. Solo Administración marca y resuelve.
-- inventario_inicial_aplicar (369) se redefine: los marcados no cuentan como bloqueo y quedan fuera de los movimientos.

create table if not exists piefirme.inv_por_aclarar (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  sede_id          uuid not null references piefirme.sedes(id) on delete cascade,
  conteo_id        uuid not null references piefirme.conteos_fisicos(id) on delete cascade,
  producto_id      uuid not null references piefirme.productos(id) on delete cascade,
  motivo           text not null check (motivo in ('sin_precio', 'precio_distinto', 'producto_nuevo', 'otro')),
  nota             text,
  piezas           numeric(14,3) not null check (piezas >= 0),
  estado           text not null default 'pendiente' check (estado in ('pendiente', 'aplicado', 'descartado')),
  marcado_por      uuid default auth.uid(),
  marcado_en       timestamptz not null default now(),
  resuelto_por     uuid,
  resuelto_en      timestamptz,
  resuelto_nota    text
);
create unique index if not exists inv_por_aclarar_unico on piefirme.inv_por_aclarar (conteo_id, producto_id) where estado = 'pendiente';
create index if not exists inv_por_aclarar_org on piefirme.inv_por_aclarar (organizacion_id, estado);
alter table piefirme.inv_por_aclarar enable row level security;
drop policy if exists inv_pa_sel on piefirme.inv_por_aclarar;
create policy inv_pa_sel on piefirme.inv_por_aclarar for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.rol()::text in ('administrador', 'supervisor'));
revoke all on piefirme.inv_por_aclarar from anon;
grant select on piefirme.inv_por_aclarar to authenticated;

-- ───────────────────────────── marcar ─────────────────────────────
create or replace function piefirme.invm_por_aclarar_marcar(p_conteo uuid, p_producto uuid, p_motivo text, p_nota text default null) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); c piefirme.conteos_fisicos%rowtype; v_pz numeric; v_id uuid;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración marca productos por aclarar' using errcode = '42501'; end if;
  if p_motivo is null or p_motivo not in ('sin_precio', 'precio_distinto', 'producto_nuevo', 'otro') then raise exception 'motivo inválido' using errcode = '22023'; end if;
  select * into c from piefirme.conteos_fisicos where id = p_conteo and organizacion_id = v_org;
  if not found or c.tipo <> 'inicial' then raise exception 'conteo inexistente' using errcode = 'PF404'; end if;
  if c.estado not in ('borrador', 'capturado') then raise exception 'el inventario inicial de esta sucursal ya está %: ya no se puede marcar', c.estado using errcode = 'PF409'; end if;
  select coalesce(sum(cantidad), 0) into v_pz from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto;
  if not exists (select 1 from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto) then raise exception 'este producto no se contó en esta sucursal' using errcode = 'PF404'; end if;
  select id into v_id from piefirme.inv_por_aclarar where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente';
  if v_id is null then
    insert into piefirme.inv_por_aclarar (organizacion_id, sede_id, conteo_id, producto_id, motivo, nota, piezas)
    values (v_org, c.sede_id, p_conteo, p_producto, p_motivo, nullif(btrim(coalesce(p_nota, '')), ''), v_pz) returning id into v_id;
  else
    update piefirme.inv_por_aclarar set motivo = p_motivo, nota = nullif(btrim(coalesce(p_nota, '')), ''), piezas = v_pz where id = v_id;
  end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'inventario_por_aclarar', v_id::text, jsonb_build_object('accion', 'marcar', 'conteo', c.folio, 'producto_id', p_producto, 'motivo', p_motivo, 'piezas', v_pz));
  return v_id;
end $$;
revoke all on function piefirme.invm_por_aclarar_marcar(uuid, uuid, text, text) from public, anon;
grant execute on function piefirme.invm_por_aclarar_marcar(uuid, uuid, text, text) to authenticated;

-- ───────────────────────────── resolver: quitar marca / aplicar / descartar ─────────────────────────────
create or replace function piefirme.invm_por_aclarar_resolver(p_id uuid, p_accion text, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); a piefirme.inv_por_aclarar%rowtype; c piefirme.conteos_fisicos%rowtype; p piefirme.productos%rowtype;
        v_pz numeric; v_actual numeric; v_delta numeric; v_precio numeric;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración resuelve los productos por aclarar' using errcode = '42501'; end if;
  if p_accion is null or p_accion not in ('quitar', 'aplicar', 'descartar') then raise exception 'acción inválida' using errcode = '22023'; end if;
  select * into a from piefirme.inv_por_aclarar where id = p_id and organizacion_id = v_org for update;
  if not found then raise exception 'registro inexistente' using errcode = 'PF404'; end if;
  if a.estado <> 'pendiente' then raise exception 'ya está resuelto (%)', a.estado using errcode = 'PF409'; end if;
  select * into c from piefirme.conteos_fisicos where id = a.conteo_id;
  select * into p from piefirme.productos where id = a.producto_id;

  if p_accion = 'quitar' then
    if c.estado not in ('borrador', 'capturado') then raise exception 'la sucursal ya se aplicó: usa «Aplicar al inventario» o «Descartar»' using errcode = 'PF409'; end if;
    delete from piefirme.inv_por_aclarar where id = a.id;
    insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
    values (v_org, auth.uid(), 'actualizar', 'inventario_por_aclarar', a.id::text, jsonb_build_object('accion', 'quitar_marca', 'producto_id', a.producto_id));
    return jsonb_build_object('ok', true, 'accion', 'quitar');
  end if;

  if p_accion = 'descartar' then
    if p_nota is null or length(btrim(p_nota)) = 0 then raise exception 'escribe por qué se descarta' using errcode = '22023'; end if;
    update piefirme.inv_por_aclarar set estado = 'descartado', resuelto_por = auth.uid(), resuelto_en = now(), resuelto_nota = btrim(p_nota) where id = a.id;
    insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
    values (v_org, auth.uid(), 'actualizar', 'inventario_por_aclarar', a.id::text, jsonb_build_object('accion', 'descartar', 'producto_id', a.producto_id, 'piezas', a.piezas, 'nota', btrim(p_nota)));
    return jsonb_build_object('ok', true, 'accion', 'descartar');
  end if;

  -- aplicar: el producto ya debe tener datos y precio
  if p.estado = 'provisional' then raise exception 'el producto sigue provisional: complétalo primero (Diferencias de precios → Guardar y dar de alta)' using errcode = 'PF409'; end if;
  if exists (select 1 from piefirme.conteo_capturas k join piefirme.conteos_fisicos cf on cf.id = k.conteo_id
              where k.organizacion_id = v_org and cf.tipo = 'inicial' and cf.estado in ('borrador', 'capturado') and k.producto_id = a.producto_id and k.precio_observado is not null
              group by k.producto_id having count(distinct k.precio_observado) > 1) then
    raise exception 'las sucursales siguen con precios distintos para este producto: decídelo en Diferencias de precios' using errcode = 'PF409';
  end if;
  select pr.precio into v_precio from piefirme.precios pr
   where pr.producto_id = a.producto_id and pr.item_tipo = 'producto' and pr.sede_id is null
     and pr.vigente_desde <= piefirme_app.hoy_org(v_org) and (pr.vigente_hasta is null or pr.vigente_hasta >= piefirme_app.hoy_org(v_org)) order by pr.vigente_desde desc limit 1;
  if coalesce(v_precio, 0) <= 0 then raise exception 'el producto no tiene precio de venta: fíjalo primero en Diferencias de precios' using errcode = 'PF409'; end if;

  if c.estado in ('borrador', 'capturado') then
    -- la sucursal sigue abierta: basta con quitar la marca; entrará con el resto al aplicarla
    update piefirme.inv_por_aclarar set estado = 'aplicado', resuelto_por = auth.uid(), resuelto_en = now(), resuelto_nota = 'La sucursal sigue abierta: entra con el resto al aplicarla' where id = a.id;
    return jsonb_build_object('ok', true, 'accion', 'aplicar', 'movimiento', false);
  end if;
  select coalesce(sum(cantidad), 0) into v_pz from piefirme.conteo_capturas where conteo_id = a.conteo_id and producto_id = a.producto_id;
  select coalesce(sum(existencia), 0) into v_actual from piefirme.inventario_sede where sede_id = a.sede_id and producto_id = a.producto_id;
  v_delta := v_pz - v_actual;
  perform set_config('app.c_rpc', 'on', true);
  if v_delta <> 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (v_org, a.sede_id, a.producto_id, 'conteo', v_delta, 'conteo', c.id, c.folio, 'inventario inicial: producto aclarado y aplicado');
  end if;
  update piefirme.inv_por_aclarar set estado = 'aplicado', piezas = v_pz, resuelto_por = auth.uid(), resuelto_en = now(), resuelto_nota = nullif(btrim(coalesce(p_nota, '')), '') where id = a.id;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'inventario_por_aclarar', a.id::text, jsonb_build_object('accion', 'aplicar', 'conteo', c.folio, 'producto_id', a.producto_id, 'contado', v_pz, 'antes', v_actual, 'ajuste', v_delta, 'precio', v_precio));
  return jsonb_build_object('ok', true, 'accion', 'aplicar', 'movimiento', v_delta <> 0, 'contado', v_pz, 'ajuste', v_delta);
end $$;
revoke all on function piefirme.invm_por_aclarar_resolver(uuid, text, text) from public, anon;
grant execute on function piefirme.invm_por_aclarar_resolver(uuid, text, text) to authenticated;

-- ───────────────────────────── aplicar sucursal: los marcados no bloquean y quedan fuera ─────────────────────────────
create or replace function piefirme.inventario_inicial_aplicar(p_sede uuid default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); c record; o record; z record; r jsonb; v_sedes jsonb := '[]'::jsonb; v_prov int; v_conf int; v_pa int; v_pe int; v_valor numeric; v_aclarar int;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración de una clínica activa' using errcode = '42501'; end if;
  for c in
    select cf.id, cf.sede_id, cf.folio, s.nombre as sede from piefirme.conteos_fisicos cf join piefirme.sedes s on s.id = cf.sede_id
     where cf.organizacion_id = v_org and cf.tipo = 'inicial' and cf.estado in ('borrador', 'capturado') and (p_sede is null or cf.sede_id = p_sede)
       and exists (select 1 from piefirme.conteo_capturas k where k.conteo_id = cf.id)
     order by s.nombre
  loop
    -- lo marcado «por aclarar» no bloquea (ni entra a la existencia)
    select count(distinct k.producto_id) into v_prov from piefirme.conteo_capturas k join piefirme.productos p on p.id = k.producto_id
     where k.conteo_id = c.id and p.estado = 'provisional'
       and not exists (select 1 from piefirme.inv_por_aclarar a where a.conteo_id = c.id and a.producto_id = k.producto_id and a.estado = 'pendiente');
    select count(distinct k.producto_id) into v_conf from piefirme.conteo_capturas k
     where k.conteo_id = c.id and k.producto_id in (select piefirme.inv_precios_en_conflicto(v_org))
       and not exists (select 1 from piefirme.inv_por_aclarar a where a.conteo_id = c.id and a.producto_id = k.producto_id and a.estado = 'pendiente');
    if v_prov > 0 or v_conf > 0 then
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'bloqueada', 'provisionales', v_prov, 'conflictos', v_conf));
      continue;
    end if;
    begin
      v_pa := 0; v_pe := 0;
      for o in select * from piefirme.inv_precios_observados io where io.conteo_id = c.id and io.estado = 'pendiente'
                  and not exists (select 1 from piefirme.inv_por_aclarar a where a.conteo_id = c.id and a.producto_id = io.producto_id and a.estado = 'pendiente')
                order by io.propuesto_en desc loop
        begin
          perform piefirme.conteo_precio_fijar(o.conteo_id, o.producto_id, o.precio, true);
          update piefirme.inv_precios_observados set estado = 'aprobado', resuelto_por = auth.uid(), resuelto_en = now() where id = o.id;
          v_pa := v_pa + 1;
        exception when others then v_pe := v_pe + 1;
        end;
      end loop;
      for z in select id from piefirme.conteo_zonas where conteo_id = c.id and estado = 'abierta' loop perform piefirme.conteo_zona_cerrar(z.id); end loop;
      -- los marcados quedan fuera del conteo que se aprueba: su cantidad queda guardada en la marca
      update piefirme.inv_por_aclarar a set piezas = coalesce((select sum(k.cantidad) from piefirme.conteo_capturas k where k.conteo_id = c.id and k.producto_id = a.producto_id), a.piezas)
       where a.conteo_id = c.id and a.estado = 'pendiente';
      get diagnostics v_aclarar = row_count;
      delete from piefirme.conteo_lineas cl where cl.conteo_id = c.id and cl.lote_id is null
         and cl.producto_id in (select a.producto_id from piefirme.inv_por_aclarar a where a.conteo_id = c.id and a.estado = 'pendiente');
      r := piefirme.conteo_inicial_aprobar(c.id);
      select coalesce(sum(importe), 0) into v_valor from piefirme.prp_inventario_inicial pi
       where pi.conteo_id = c.id and not exists (select 1 from piefirme.inv_por_aclarar a where a.conteo_id = c.id and a.producto_id = pi.producto_id and a.estado = 'pendiente');
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'aplicada', 'folio', c.folio,
        'movimientos', r->'movimientos', 'puestos_en_cero', r->'puestos_en_cero', 'precios_aplicados', v_pa, 'precios_pendientes', v_pe, 'valor', v_valor, 'por_aclarar', v_aclarar));
    exception when others then
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'error', 'mensaje', sqlerrm));
    end;
  end loop;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'inventario_inicial', coalesce(p_sede::text, 'todas'), jsonb_build_object('resultado', v_sedes));
  return jsonb_build_object('sedes', v_sedes);
end $$;
revoke all on function piefirme.inventario_inicial_aplicar(uuid) from public, anon;
grant execute on function piefirme.inventario_inicial_aplicar(uuid) to authenticated;

-- ───────────────────────────── vista de consulta ─────────────────────────────
create or replace view piefirme.prp_inv_por_aclarar with (security_invoker = true) as
  select a.id, a.organizacion_id, a.sede_id, s.nombre as sede_nombre, a.conteo_id, c.folio, c.estado as conteo_estado,
         a.producto_id, p.sku, p.codigo_barras, p.nombre, p.categoria, p.estado as producto_estado,
         a.motivo, a.nota, a.piezas, a.estado,
         (select (array_agg(k.precio_observado order by k.actualizado_en desc) filter (where k.precio_observado is not null))[1]
            from piefirme.conteo_capturas k where k.conteo_id = a.conteo_id and k.producto_id = a.producto_id) as precio_capturado,
         pv.precio as precio_catalogo,
         exists (select 1 from piefirme.conteo_capturas k join piefirme.conteos_fisicos cf on cf.id = k.conteo_id
                  where k.organizacion_id = a.organizacion_id and cf.tipo = 'inicial' and cf.estado in ('borrador', 'capturado') and k.producto_id = a.producto_id and k.precio_observado is not null
                  group by k.producto_id having count(distinct k.precio_observado) > 1) as en_conflicto,
         (p.estado <> 'provisional' and coalesce(pv.precio, 0) > 0
           and not exists (select 1 from piefirme.conteo_capturas k join piefirme.conteos_fisicos cf on cf.id = k.conteo_id
                  where k.organizacion_id = a.organizacion_id and cf.tipo = 'inicial' and cf.estado in ('borrador', 'capturado') and k.producto_id = a.producto_id and k.precio_observado is not null
                  group by k.producto_id having count(distinct k.precio_observado) > 1)) as listo,
         (c.estado = 'autorizado') as sucursal_aplicada,
         a.marcado_en, (select nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), '') from piefirme.perfiles pf where pf.id = a.marcado_por) as marcado_por_nombre,
         a.resuelto_en, a.resuelto_nota, (select nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), '') from piefirme.perfiles pf where pf.id = a.resuelto_por) as resuelto_por_nombre
    from piefirme.inv_por_aclarar a
    join piefirme.sedes s on s.id = a.sede_id
    join piefirme.conteos_fisicos c on c.id = a.conteo_id
    join piefirme.productos p on p.id = a.producto_id
    left join lateral (
      select pr.precio from piefirme.precios pr
       where pr.producto_id = a.producto_id and pr.item_tipo = 'producto' and pr.sede_id is null
         and pr.vigente_desde <= piefirme_app.hoy_org(a.organizacion_id) and (pr.vigente_hasta is null or pr.vigente_hasta >= piefirme_app.hoy_org(a.organizacion_id))
       order by pr.vigente_desde desc limit 1) pv on true;
revoke all on piefirme.prp_inv_por_aclarar from anon;
grant select on piefirme.prp_inv_por_aclarar to authenticated;

notify pgrst, 'reload schema';
