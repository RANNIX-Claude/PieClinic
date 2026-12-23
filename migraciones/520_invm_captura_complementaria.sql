-- 520 · Inventario inicial: CAPTURA COMPLEMENTARIA (pedido del dueño, 2026-12-22).
--   Con el inventario inicial de una sucursal ya autorizado, la captura móvil quedaba cerrada y no había cómo agregar lo que faltó.
--   Ahora, al entrar a «Contar», se abre sola una captura complementaria de esa sucursal. Sus reglas:
--     · NO detiene ventas ni traspasos (sin corte) y NO pone en cero lo que no se cuente;
--     · al validar, aplicar o autorizar, lo contado SE SUMA a la existencia (nunca la reemplaza);
--     · aplicar dos veces no duplica: el ajuste es «contado − lo que esta captura ya sumó».
--   Se cuenta SOLO lo que faltó: recontar un producto ya cargado sumaría sus piezas otra vez.

alter table piefirme.conteos_fisicos add column if not exists complemento boolean not null default false;

-- Contra qué se calcula el ajuste: la existencia actual (conteo normal) o lo ya sumado por este conteo (complementaria).
create or replace function piefirme_app.conteo_base(p_conteo uuid, p_sede uuid, p_producto uuid) returns numeric
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select case when c.complemento
    then coalesce((select sum(m.cantidad) from piefirme.movimientos_inventario m where m.referencia_tipo = 'conteo' and m.referencia_id = p_conteo and m.producto_id = p_producto), 0)
    else coalesce((select sum(i.existencia) from piefirme.inventario_sede i where i.sede_id = p_sede and i.producto_id = p_producto), 0) end
    from piefirme.conteos_fisicos c where c.id = p_conteo
$$;
revoke all on function piefirme_app.conteo_base(uuid, uuid, uuid) from public, anon;
grant execute on function piefirme_app.conteo_base(uuid, uuid, uuid) to authenticated;

create or replace function piefirme.conteo_autorizar(p_conteo uuid) returns integer
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c piefirme.conteos_fisicos%rowtype; l record; v_n integer := 0;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración autoriza ajustes (P-086)' using errcode = '42501'; end if;
  perform set_config('app.c_rpc', 'on', true);
  select * into c from piefirme.conteos_fisicos where id = p_conteo for update;
  if not found then raise exception 'conteo inexistente' using errcode = 'PF404'; end if;
  if c.estado not in ('borrador', 'capturado') then raise exception 'el conteo ya está %', c.estado using errcode = 'PF409'; end if;
  for l in
    select cl.*, case when c.complemento then piefirme_app.conteo_base(c.id, c.sede_id, cl.producto_id)
                else coalesce(case when cl.lote_id is null then i.existencia else lp.existencia end, 0) end as actual
      from piefirme.conteo_lineas cl
      left join piefirme.inventario_sede i on i.sede_id = c.sede_id and i.producto_id = cl.producto_id
      left join piefirme.lotes_producto lp on lp.id = cl.lote_id
     where cl.conteo_id = c.id
  loop
    if l.contado - l.actual <> 0 then
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
      values (c.organizacion_id, c.sede_id, l.producto_id, l.lote_id, 'conteo', l.contado - l.actual, 'conteo', c.id, c.folio, coalesce(l.motivo, 'ajuste por conteo físico'));
      v_n := v_n + 1;
    end if;
  end loop;
  update piefirme.inventario_sede set ultimo_conteo = c.fecha where sede_id = c.sede_id and producto_id in (select producto_id from piefirme.conteo_lineas where conteo_id = c.id);
  update piefirme.conteos_fisicos set estado = 'autorizado', autorizado_por = auth.uid(), autorizado_en = now() where id = c.id;
  return v_n;
end $$;

create or replace function piefirme.conteo_inicial_aprobar(p_conteo uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c piefirme.conteos_fisicos%rowtype; v_movs integer; v_ceros integer := 0; r record;
begin
  c := piefirme_app.conteo_acceso(p_conteo, array['administrador']);
  if exists (select 1 from piefirme.conteo_zonas where conteo_id = p_conteo and estado = 'abierta') then raise exception 'hay zonas sin cerrar: ciérralas antes de aprobar' using errcode = 'PF409'; end if;
  if not exists (select 1 from piefirme.conteo_zonas where conteo_id = p_conteo) then raise exception 'no hay zonas contadas' using errcode = 'PF409'; end if;
  -- lo que no se contó y tiene existencia queda en cero
  for r in select i.producto_id from piefirme.inventario_sede i
            where not c.complemento and i.sede_id = c.sede_id and i.existencia <> 0
              and not exists (select 1 from piefirme.conteo_lineas cl where cl.conteo_id = p_conteo and cl.producto_id = i.producto_id and cl.lote_id is null) loop
    insert into piefirme.conteo_lineas (organizacion_id, sede_id, conteo_id, producto_id, esperado, contado, motivo)
    values (c.organizacion_id, c.sede_id, p_conteo, r.producto_id, (select existencia from piefirme.inventario_sede where sede_id = c.sede_id and producto_id = r.producto_id), 0, 'no se contó: queda en 0');
    v_ceros := v_ceros + 1;
  end loop;
  -- el esperado de lo contado se refresca con la existencia de este momento
  update piefirme.conteo_lineas cl set esperado = coalesce((select existencia from piefirme.inventario_sede i where i.sede_id = c.sede_id and i.producto_id = cl.producto_id), 0)
   where cl.conteo_id = p_conteo and cl.lote_id is null and cl.motivo is null and not c.complemento;
  update piefirme.conteos_fisicos set estado = 'capturado', corte_en = null where id = p_conteo and estado in ('borrador', 'capturado');   -- el corte termina: la sucursal vuelve a vender
  v_movs := piefirme.conteo_autorizar(p_conteo);
  return jsonb_build_object('movimientos', v_movs, 'puestos_en_cero', v_ceros, 'folio', c.folio);
end $$;

create or replace function piefirme.inventario_inicial_aplicar_producto(p_conteo uuid, p_producto uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); c piefirme.conteos_fisicos%rowtype; p piefirme.productos%rowtype; v_contado numeric; v_actual numeric; v_delta numeric;
        o record; v_precio numeric; v_mov boolean := false;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración aplica el inventario inicial' using errcode = '42501'; end if;
  select * into c from piefirme.conteos_fisicos where id = p_conteo and organizacion_id = v_org for update;
  if not found or c.tipo <> 'inicial' then raise exception 'conteo inexistente' using errcode = 'PF404'; end if;
  if c.estado not in ('borrador', 'capturado') then raise exception 'el inventario inicial de esta sucursal ya está %', c.estado using errcode = 'PF409'; end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p.estado = 'provisional' then raise exception 'el producto es provisional: complétalo primero en «Productos provisionales»' using errcode = 'PF409'; end if;
  if p_producto in (select piefirme.inv_precios_en_conflicto(v_org)) then
    raise exception 'las sucursales propusieron precios distintos para este producto: decídelo en «Diferencias de precios»' using errcode = 'PF409';
  end if;
  select coalesce(sum(cantidad), 0) into v_contado from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto;
  if not exists (select 1 from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto) then
    raise exception 'este producto no se contó en esta sucursal' using errcode = 'PF404';
  end if;

  -- 1. precio propuesto → precio de venta
  for o in select * from piefirme.inv_precios_observados where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente' order by propuesto_en desc limit 1 loop
    perform piefirme.conteo_precio_fijar(p_conteo, p_producto, o.precio, true);
    update piefirme.inv_precios_observados set estado = 'aprobado', resuelto_por = auth.uid(), resuelto_en = now()
     where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente';
    v_precio := o.precio;
  end loop;

  -- 2. existencia: lo contado entra a la sucursal (ajuste contra la existencia de este momento)
  perform set_config('app.c_rpc', 'on', true);
  v_actual := piefirme_app.conteo_base(c.id, c.sede_id, p_producto);
  v_delta := v_contado - v_actual;
  if v_delta <> 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (v_org, c.sede_id, p_producto, 'conteo', v_delta, 'conteo', c.id, c.folio, 'inventario inicial aplicado por producto');
    v_mov := true;
  end if;
  update piefirme.inventario_sede set ultimo_conteo = c.fecha where sede_id = c.sede_id and producto_id = p_producto;

  -- 3. marca de aplicado (la línea la mantiene el trigger de capturas)
  perform piefirme_app.conteo_sync_linea(p_conteo, p_producto);
  update piefirme.conteo_lineas set esperado = v_contado, aplicado_en = now(), aplicado_por = auth.uid(), aplicado_cantidad = v_contado
   where conteo_id = p_conteo and producto_id = p_producto and lote_id is null;

  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'inventario_inicial', p_producto::text,
          jsonb_build_object('conteo', c.folio, 'sede_id', c.sede_id, 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta, 'precio', v_precio));
  return jsonb_build_object('producto', p.nombre, 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta, 'movimiento', v_mov, 'precio', v_precio);
end $$;

create or replace function piefirme.inventario_inicial_validar(p_conteo uuid, p_producto uuid, p_precio numeric default null, p_datos jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_sedes uuid[];
        c piefirme.conteos_fisicos%rowtype; p piefirme.productos%rowtype; d jsonb := coalesce(p_datos, '{}'::jsonb);
        v_hoy date; v_vig piefirme.precios%rowtype; v_hay_vig boolean; v_prop numeric; v_precio numeric; v_precio_cambio boolean := false;
        v_contado numeric; v_actual numeric; v_delta numeric; v_cat text;
begin
  if v_rol not in ('administrador', 'supervisor') or not piefirme_app.org_activa() then raise exception 'solo Administración o supervisión validan el inventario inicial' using errcode = '42501'; end if;
  select * into c from piefirme.conteos_fisicos where id = p_conteo and organizacion_id = v_org for update;
  if not found or c.tipo <> 'inicial' then raise exception 'conteo inexistente' using errcode = 'PF404'; end if;
  if c.estado not in ('borrador', 'capturado') then raise exception 'el inventario inicial de esta sucursal ya está %', c.estado using errcode = 'PF409'; end if;
  if v_rol = 'supervisor' then
    select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid();
    if not (c.sede_id = any (v_sedes)) then raise exception 'esta sucursal no está a tu cargo' using errcode = '42501'; end if;
  end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org for update;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if not exists (select 1 from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto) then
    raise exception 'este producto no se contó en esta sucursal' using errcode = 'PF404';
  end if;
  v_hoy := piefirme_app.hoy_org(v_org);

  -- 1. datos del producto (lo que se corrigió al validar); un provisional queda activo
  v_cat := nullif(btrim(coalesce(d->>'categoria', '')), '');
  if p.estado = 'provisional' and coalesce(v_cat, nullif(p.categoria, 'Por clasificar')) is null then
    raise exception 'elige la línea del producto para darlo de alta' using errcode = '22023';
  end if;
  if d ? 'nombre' and length(btrim(coalesce(d->>'nombre', ''))) = 0 then raise exception 'el nombre no puede quedar vacío' using errcode = '22023'; end if;
  update piefirme.productos set
      nombre    = coalesce(nullif(btrim(d->>'nombre'), ''), nombre),
      categoria = coalesce(v_cat, categoria),
      marca     = case when d ? 'marca'  then nullif(btrim(d->>'marca'), '')  else marca end,
      modelo    = case when d ? 'modelo' then nullif(btrim(d->>'modelo'), '') else modelo end,
      talla     = case when d ? 'talla'  then nullif(btrim(d->>'talla'), '')  else talla end,
      color     = case when d ? 'color'  then nullif(btrim(d->>'color'), '')  else color end,
      estado    = case when estado = 'provisional' then 'activo' else estado end
   where id = p_producto;

  -- 2. precio de venta (lista, IVA incluido)
  select * into v_vig from piefirme.precios
   where producto_id = p_producto and item_tipo = 'producto' and sede_id is null and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy)
   order by vigente_desde desc limit 1;
  v_hay_vig := found;
  select precio into v_prop from piefirme.inv_precios_observados where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente' order by propuesto_en desc limit 1;
  if p_precio is not null and v_rol <> 'administrador' and (not v_hay_vig or p_precio <> v_vig.precio) and p_precio is distinct from v_prop then
    raise exception 'solo Administración cambia el precio de venta' using errcode = '42501';
  end if;
  v_precio := coalesce(p_precio, v_prop, case when v_hay_vig then v_vig.precio end);
  if v_precio is null or v_precio <= 0 then raise exception 'falta el precio de venta' using errcode = '22023'; end if;
  if not v_hay_vig or v_vig.precio <> v_precio then
    if v_hay_vig and v_vig.vigente_desde >= v_hoy then
      update piefirme.precios set precio = v_precio, motivo = 'Ajuste (validación del inventario inicial)' where id = v_vig.id;
    else
      insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo)
      values (v_org, 'producto', p_producto, v_hoy, v_precio, 'fijo', case when v_hay_vig then 'Ajuste (validación del inventario inicial)' else 'Alta inicial (validación del inventario inicial)' end);
    end if;
    v_precio_cambio := true;
  end if;
  update piefirme.inv_precios_observados set estado = case when precio = v_precio then 'aprobado' else 'rechazado' end, resuelto_por = auth.uid(), resuelto_en = now()
   where conteo_id = p_conteo and producto_id = p_producto and estado = 'pendiente';

  -- 3. existencia: lo contado entra a la sucursal (ajuste contra la existencia de este momento)
  select coalesce(sum(cantidad), 0) into v_contado from piefirme.conteo_capturas where conteo_id = p_conteo and producto_id = p_producto;
  perform set_config('app.c_rpc', 'on', true);
  v_actual := piefirme_app.conteo_base(c.id, c.sede_id, p_producto);
  v_delta := v_contado - v_actual;
  if v_delta <> 0 then
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, referencia_folio, nota)
    values (v_org, c.sede_id, p_producto, 'conteo', v_delta, 'conteo', c.id, c.folio, 'inventario inicial validado por producto');
  end if;
  update piefirme.inventario_sede set ultimo_conteo = c.fecha where sede_id = c.sede_id and producto_id = p_producto;
  perform piefirme_app.conteo_sync_linea(p_conteo, p_producto);
  update piefirme.conteo_lineas set esperado = v_contado, aplicado_en = now(), aplicado_por = auth.uid(), aplicado_cantidad = v_contado
   where conteo_id = p_conteo and producto_id = p_producto and lote_id is null;

  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'validar', 'inventario_inicial', p_producto::text,
          jsonb_build_object('conteo', c.folio, 'sede_id', c.sede_id, 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta,
                             'precio', v_precio, 'precio_cambio', v_precio_cambio, 'era_provisional', p.estado = 'provisional', 'datos', d));
  return jsonb_build_object('producto', coalesce(nullif(btrim(d->>'nombre'), ''), p.nombre), 'contado', v_contado, 'antes', v_actual, 'ajuste', v_delta,
                            'precio', v_precio, 'precio_cambio', v_precio_cambio, 'activado', p.estado = 'provisional');
end $$;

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
  v_actual := piefirme_app.conteo_base(c.id, a.sede_id, a.producto_id);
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

create or replace function piefirme_app.invm_ctx(p_crear_zona boolean default true) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles; v_sede uuid; v_conteo uuid; v_cerrada timestamptz; v_zona uuid; v_nom text;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('inventarista', 'administrador', 'supervisor', 'operario', 'encargado') then raise exception 'tu cuenta no puede capturar inventario' using errcode = '42501'; end if;
  v_sede := p.inv_sede_id;
  if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  select id, captura_cerrada_en into v_conteo, v_cerrada from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado in ('borrador', 'capturado') order by created_at limit 1;
  -- Sucursal ya autorizada: se abre sola la captura complementaria (sin corte: la sucursal sigue vendiendo).
  if v_conteo is null and exists (select 1 from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado = 'autorizado') then
    if not p_crear_zona then raise exception 'Abre primero «Contar» para seguir capturando' using errcode = 'PF409'; end if;
    perform pg_advisory_xact_lock(hashtext('invm_complemento'), hashtext(v_sede::text));
    select id, captura_cerrada_en into v_conteo, v_cerrada from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado in ('borrador', 'capturado') order by created_at limit 1;
    if v_conteo is null then
      insert into piefirme.conteos_fisicos (organizacion_id, sede_id, tipo, estado, nota, complemento)
      values (p.organizacion_id, v_sede, 'inicial', 'borrador', 'Captura complementaria del inventario inicial', true) returning id into v_conteo;
    end if;
  end if;
  if v_conteo is null then raise exception 'Administración todavía no abre el conteo de tu sucursal' using errcode = 'PF409'; end if;
  if v_cerrada is not null then raise exception 'La captura del inventario inicial de tu sucursal ya está cerrada. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  if p.inv_captura_cerrada then raise exception 'Administración cerró tu captura del inventario inicial. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  v_nom := 'Móvil · ' || p.nombre;
  select id into v_zona from piefirme.conteo_zonas where conteo_id = v_conteo and lower(btrim(nombre)) = lower(btrim(v_nom));
  if v_zona is null and p_crear_zona then
    insert into piefirme.conteo_zonas (organizacion_id, sede_id, conteo_id, nombre) values (p.organizacion_id, v_sede, v_conteo, v_nom) returning id into v_zona;
  end if;
  return jsonb_build_object('org', p.organizacion_id, 'sede', v_sede, 'conteo', v_conteo, 'zona', v_zona, 'persona', p.nombre,
    'complemento', (select complemento from piefirme.conteos_fisicos where id = v_conteo),
    'ciego', p.rol::text not in ('administrador', 'supervisor') and coalesce((select (parametros->>'invm_ciego')::boolean from piefirme.organizaciones where id = p.organizacion_id), false));
end $$;

notify pgrst, 'reload schema';
