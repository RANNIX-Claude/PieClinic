-- 495 · Revisión de inventario por sucursal (pedido del dueño 2026-12-17): la misma hoja de «Diferencia de capturas» (foto · datos de hoy · datos
--  corregidos), pero sobre el INVENTARIO VIVO, cuando el conteo inicial ya se aprobó.
--  · invm_inventario_conflictos(sede): renglón por producto-sucursal con al menos un conflicto. La foto y lo capturado del conteo inicial van solo de
--    REFERENCIA (última captura de ese producto en esa sucursal). Conflictos: sin precio de lista · precio visto en el conteo ≠ precio de hoy · existencia
--    negativa · sin código o código repetido · talla/color con basura de la foto · sin proveedor, tipo o fabricante · diferencias que quedaron en la captura.
--  · invm_inventario_revisar(producto, cambios, sede): SOLO Administración corrige el producto (sin exigir conteo abierto): nombre, modelo, talla, color,
--    ancho, alto, codigo, marca, categoria, tipo_producto_id, proveedor_id y precio (catálogo con histórico). Deja el renglón «revisado»: lo quitado
--    queda en la bitácora y los conflictos de datos no reaparecen hasta que el producto vuelva a cambiar (precio y existencia negativa sí se recalculan).
--  La existencia NO se cambia aquí: se ajusta con Conteo / merma (flujo de ajustes autorizados).

create table if not exists piefirme.inv_revisiones (
  organizacion_id uuid not null references piefirme.organizaciones(id) on delete cascade,
  producto_id     uuid not null references piefirme.productos(id) on delete cascade,
  sede_id         uuid not null references piefirme.sedes(id) on delete cascade,
  revisado_en     timestamptz not null default clock_timestamp(),
  revisado_por    uuid,
  primary key (producto_id, sede_id)
);
alter table piefirme.inv_revisiones enable row level security;
drop policy if exists inv_revisiones_sel on piefirme.inv_revisiones;
create policy inv_revisiones_sel on piefirme.inv_revisiones for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin());

create or replace function piefirme.invm_inventario_conflictos(p_sede uuid default null) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_hoy date;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  return coalesce((select jsonb_agg(x.fila order by x.orden desc, x.fila->>'producto') from (
    select y.fila, jsonb_array_length(y.fila->'conflictos') as orden from (
      select jsonb_build_object(
          'id', i.producto_id || ':' || i.sede_id, 'producto_id', pr.id, 'sede_id', s.id, 'sede', s.nombre,
          'producto', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras, 'existencia', i.existencia,
          'precio_catalogo', pc.precio,
          'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color, 'medida_ancho', pr.medida_ancho, 'medida_alto', pr.medida_alto,
          'marca', pr.marca, 'categoria', pr.categoria, 'tipo_producto_id', pr.tipo_producto_id, 'tipo', t.nombre,
          'proveedor_id', (select pp.proveedor_id from piefirme.proveedor_productos pp where pp.producto_id = pr.id order by pp.created_at desc limit 1),
          'proveedor', (select string_agg(v.nombre, ', ' order by v.nombre) from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = pr.id),
          'ref_hora', k.actualizado_en, 'ref_persona', pf.nombre, 'ref_cantidad', k.cantidad, 'ref_precio', k.precio_observado,
          'foto_path', k.foto_path, 'foto_atras_path', pr.provisional_foto_atras_path,
          'revisado', rv.revisado_en is not null and rv.revisado_en >= pr.updated_at,
          'conflictos', (
            select coalesce(jsonb_agg(c), '[]'::jsonb) from (
              select jsonb_build_object('campo', 'precio', 'fijo', true, 'mensaje', 'Sin precio de lista vigente') c where pc.precio is null or pc.precio <= 0
              union all
              select jsonb_build_object('campo', 'precio', 'fijo', true, 'mensaje', format('En el conteo inicial se vio $%s y el catálogo dice $%s', k.precio_observado, pc.precio))
                where k.precio_observado is not null and pc.precio is not null and k.precio_observado <> pc.precio
              union all
              select jsonb_build_object('campo', 'existencia', 'fijo', true, 'mensaje', format('Existencia negativa (%s): hubo ventas sin existencia o el conteo quedó corto', i.existencia)) where i.existencia < 0
              union all
              select jsonb_build_object('campo', 'codigo', 'mensaje', 'Sin código de barras') where nullif(btrim(coalesce(pr.codigo_barras, '')), '') is null
              union all
              select jsonb_build_object('campo', 'codigo', 'mensaje', format('El código %s también lo tiene: %s', pr.codigo_barras, d.nombre))
                from (select o.nombre from piefirme.productos o where o.organizacion_id = v_org and o.codigo_barras = pr.codigo_barras and o.id <> pr.id limit 1) d
                where nullif(btrim(coalesce(pr.codigo_barras, '')), '') is not null
              union all
              select jsonb_build_object('campo', 'talla', 'mensaje', format('Talla sospechosa: «%s»', pr.talla)) where pr.talla ~* '[()·*]|precio|pieza|\ypz\y'
              union all
              select jsonb_build_object('campo', 'color', 'mensaje', format('Color sospechoso: «%s»', pr.color)) where pr.color ~* '[()·*]|precio|pieza|\ypz\y'
              union all
              select jsonb_build_object('campo', 'proveedor', 'mensaje', 'Sin proveedor') where not exists (select 1 from piefirme.proveedor_productos pp where pp.producto_id = pr.id)
              union all
              select jsonb_build_object('campo', 'tipo', 'mensaje', 'Sin tipo de producto') where pr.tipo_producto_id is null
              union all
              select jsonb_build_object('campo', 'marca', 'mensaje', 'Sin fabricante') where nullif(btrim(coalesce(pr.marca, '')), '') is null
              union all
              select jsonb_build_object('campo', 'captura', 'mensaje', coalesce(e->>'mensaje', e->>'etiqueta', 'Diferencia del conteo inicial'))
                from jsonb_array_elements(coalesce(k.inconsistencias, '[]'::jsonb)) e
            ) z)
        ) as fila
      from piefirme.inventario_sede i
      join piefirme.productos pr on pr.id = i.producto_id
      join piefirme.sedes s on s.id = i.sede_id
      left join piefirme.tipos_producto t on t.id = pr.tipo_producto_id
      left join lateral (select p2.precio from piefirme.precios p2 where p2.producto_id = pr.id and p2.item_tipo = 'producto' and p2.sede_id is null
                          and p2.vigente_desde <= v_hoy and (p2.vigente_hasta is null or p2.vigente_hasta >= v_hoy) order by p2.vigente_desde desc limit 1) pc on true
      left join lateral (select kk.* from piefirme.conteo_capturas kk join piefirme.conteos_fisicos c on c.id = kk.conteo_id
                          where kk.producto_id = pr.id and kk.sede_id = i.sede_id and c.tipo = 'inicial' order by kk.actualizado_en desc limit 1) k on true
      left join piefirme.perfiles pf on pf.id = k.actualizado_por
      left join piefirme.inv_revisiones rv on rv.producto_id = pr.id and rv.sede_id = i.sede_id
      where i.organizacion_id = v_org and pr.organizacion_id = v_org and pr.estado <> 'pausado' and (p_sede is null or i.sede_id = p_sede)
    ) y
    where jsonb_array_length(y.fila->'conflictos') > 0
    limit 3000) x
   -- un renglón revisado solo conserva sus conflictos fijos (precio, existencia negativa)
   ), '[]'::jsonb);
end $$;

create or replace function piefirme.invm_inventario_revisar(p_producto uuid, p_cambios jsonb, p_sede uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); pr piefirme.productos%rowtype; v_tipo uuid; v_prov uuid; v_cod text; v_otro text; v_n numeric; r jsonb := '{}'::jsonb;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración corrige el inventario' using errcode = '42501'; end if;
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' then raise exception 'cambios inválidos' using errcode = '22023'; end if;
  select * into pr from piefirme.productos where id = p_producto and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p_sede is null or not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;

  if p_cambios ? 'nombre' and length(btrim(coalesce(p_cambios->>'nombre', ''))) = 0 then raise exception 'el nombre no puede quedar vacío' using errcode = '22023'; end if;
  if p_cambios ? 'codigo' then
    v_cod := nullif(regexp_replace(coalesce(p_cambios->>'codigo', ''), '[^0-9A-Za-z]', '', 'g'), '');
    if v_cod is null then raise exception 'el código no puede quedar vacío' using errcode = '22023'; end if;
    select nombre into v_otro from piefirme.productos where organizacion_id = v_org and codigo_barras = v_cod and id <> p_producto limit 1;
    if v_otro is not null then raise exception 'el código % ya es de otro producto: %', v_cod, v_otro using errcode = 'PF409'; end if;
  end if;
  if nullif(p_cambios->>'tipo_producto_id', '') is not null then
    v_tipo := (p_cambios->>'tipo_producto_id')::uuid;
    if not exists (select 1 from piefirme.tipos_producto where id = v_tipo and organizacion_id = v_org) then raise exception 'tipo de producto inexistente' using errcode = 'PF404'; end if;
  end if;
  if nullif(p_cambios->>'proveedor_id', '') is not null then
    v_prov := (p_cambios->>'proveedor_id')::uuid;
    if not exists (select 1 from piefirme.proveedores where id = v_prov and organizacion_id = v_org) then raise exception 'proveedor inexistente' using errcode = 'PF404'; end if;
  end if;

  update piefirme.productos set
    nombre = case when p_cambios ? 'nombre' then btrim(p_cambios->>'nombre') else nombre end,
    modelo = case when p_cambios ? 'modelo' then nullif(btrim(coalesce(p_cambios->>'modelo', '')), '') else modelo end,
    talla  = case when p_cambios ? 'talla'  then nullif(btrim(coalesce(p_cambios->>'talla', '')), '')  else talla end,
    color  = case when p_cambios ? 'color'  then nullif(btrim(coalesce(p_cambios->>'color', '')), '')  else color end,
    medida_ancho = case when p_cambios ? 'ancho' then nullif(p_cambios->>'ancho', '')::numeric else medida_ancho end,
    medida_alto  = case when p_cambios ? 'alto'  then nullif(p_cambios->>'alto', '')::numeric  else medida_alto end,
    codigo_barras = case when p_cambios ? 'codigo' then v_cod else codigo_barras end,
    marca     = case when p_cambios ? 'marca'     then nullif(btrim(coalesce(p_cambios->>'marca', '')), '')     else marca end,
    categoria = case when p_cambios ? 'categoria' then coalesce(nullif(btrim(coalesce(p_cambios->>'categoria', '')), ''), categoria) else categoria end,
    tipo_producto_id = case when v_tipo is not null then v_tipo else tipo_producto_id end
   where id = p_producto;
  if v_prov is not null then
    insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values (v_org, v_prov, p_producto) on conflict (proveedor_id, producto_id) do nothing;
  end if;
  if nullif(p_cambios->>'precio', '') is not null then
    v_n := (p_cambios->>'precio')::numeric;
    r := piefirme.invm_precio_decidir(p_producto, v_n, null);
  end if;

  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'inventario_revisado', p_producto::text, jsonb_build_object('sede', p_sede, 'cambios', p_cambios, 'antes',
          jsonb_build_object('nombre', pr.nombre, 'codigo', pr.codigo_barras, 'marca', pr.marca, 'categoria', pr.categoria, 'talla', pr.talla, 'color', pr.color, 'modelo', pr.modelo, 'tipo_producto_id', pr.tipo_producto_id)));
  -- las diferencias que quedaron en la captura del conteo inicial de esa sucursal se dan por revisadas
  update piefirme.conteo_capturas k set inconsistencias = '[]'::jsonb
   where k.organizacion_id = v_org and k.producto_id = p_producto and k.sede_id = p_sede and k.inconsistencias <> '[]'::jsonb;
  insert into piefirme.inv_revisiones (organizacion_id, producto_id, sede_id, revisado_por) values (v_org, p_producto, p_sede, auth.uid())
  on conflict (producto_id, sede_id) do update set revisado_en = clock_timestamp(), revisado_por = auth.uid();
  return jsonb_build_object('ok', true, 'precio', r);
end $$;

revoke all on function piefirme.invm_inventario_conflictos(uuid), piefirme.invm_inventario_revisar(uuid, jsonb, uuid) from public, anon;
grant execute on function piefirme.invm_inventario_conflictos(uuid), piefirme.invm_inventario_revisar(uuid, jsonb, uuid) to authenticated;

notify pgrst, 'reload schema';
