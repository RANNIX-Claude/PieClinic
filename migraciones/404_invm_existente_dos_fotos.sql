-- 404 · Inventario móvil: el producto EXISTENTE también lleva DOS fotos al contarlo (frente y vuelta/etiqueta), como el nuevo.
-- Antes solo se pedía una («Foto del producto»). La vuelta se guarda en la captura (conteo_capturas.foto_atras_path),
-- se muestra al volver a leer el producto (invm_buscar → fotos.atras) y en Vista de fotografías / levantamiento. Pedido del dueño, 2026-12-12.

alter table piefirme.conteo_capturas add column if not exists foto_atras_path text;

-- invm_guardar gana p_foto_atras_path (al final y opcional: las capturas viejas guardadas sin señal siguen entrando)
drop function if exists piefirme.invm_guardar(uuid, numeric, numeric, text, jsonb);
create or replace function piefirme.invm_guardar(p_producto uuid, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_inconsistencias jsonb default '[]'::jsonb, p_foto_atras_path text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_vig numeric; v_org uuid; v_hoy date; v_inc jsonb := piefirme_app.invm_limpiar_inconsistencias(p_inconsistencias);
begin
  v_org := (c->>'org')::uuid; v_hoy := piefirme_app.hoy_org(v_org);
  if p_cantidad is null or p_cantidad < 0 then raise exception 'escribe cuántas piezas hay (cero o más)' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  if not exists (select 1 from piefirme.productos where id = p_producto and organizacion_id = v_org) then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if p_foto_atras_path is not null and split_part(p_foto_atras_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, foto_atras_path, precio_observado, inconsistencias)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, p_producto, p_cantidad, 'camara', p_foto_path, p_foto_atras_path, p_precio, v_inc)
  on conflict (zona_id, producto_id) do update set cantidad = excluded.cantidad, foto_path = coalesce(excluded.foto_path, piefirme.conteo_capturas.foto_path),
     foto_atras_path = coalesce(excluded.foto_atras_path, piefirme.conteo_capturas.foto_atras_path),
     precio_observado = excluded.precio_observado, inconsistencias = excluded.inconsistencias, actualizado_por = auth.uid(), actualizado_en = now();
  if p_precio is not null then
    select precio into v_vig from piefirme.precios where producto_id = p_producto and item_tipo = 'producto' and sede_id is null
       and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
    if v_vig is distinct from p_precio then
      insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
      values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, p_producto, p_precio, v_vig)
      on conflict (conteo_id, producto_id, propuesto_por) do update set precio = excluded.precio, precio_vigente = excluded.precio_vigente, estado = 'pendiente', propuesto_en = now();
    end if;
  end if;
  return jsonb_build_object('ok', true, 'cantidad', p_cantidad, 'precio_en_revision', p_precio is not null and v_vig is distinct from p_precio,
    'con_inconsistencia', jsonb_array_length(v_inc) > 0);
end $$;
revoke all on function piefirme.invm_guardar(uuid, numeric, numeric, text, jsonb, text) from public, anon;
grant execute on function piefirme.invm_guardar(uuid, numeric, numeric, text, jsonb, text) to authenticated;

create or replace function piefirme.invm_buscar(p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v text := btrim(coalesce(p_codigo, '')); pr piefirme.productos%rowtype; v_prod uuid; v_precio numeric; v_cap record; v_exist numeric; v_hoy date;
begin
  if v = '' then return null; end if;
  select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and (p.codigo_barras = v or p.sku = v or p.clave_alterna = v)
   order by (p.codigo_barras = v) desc, (p.estado = 'activo') desc, p.created_at limit 1;
  if not found then
    select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and p.codigo_barras is not null
       and ltrim(p.codigo_barras, '0') = ltrim(v, '0') and ltrim(v, '0') <> '' order by (p.estado = 'activo') desc, p.created_at limit 1;
    if not found then
      select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado'
         and ((v ~ '^[0-9]{10,}$' and p.codigo_barras ~ '^[0-9]{10,}$' and (v like '%' || p.codigo_barras or p.codigo_barras like '%' || v or v like p.codigo_barras || '%' or p.codigo_barras like v || '%'))
              or p.sku = 'PROV-' || v)
       order by (p.estado = 'activo') desc, p.created_at limit 1;
      if not found then return null; end if;
    end if;
  end if;
  v_prod := pr.id; v_hoy := piefirme_app.hoy_org((c->>'org')::uuid);
  select precio into v_precio from piefirme.precios where producto_id = v_prod and item_tipo = 'producto' and sede_id is null
     and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
  select cantidad, foto_path, foto_atras_path, precio_observado, inconsistencias into v_cap from piefirme.conteo_capturas where zona_id = (c->>'zona')::uuid and producto_id = v_prod;
  if not (c->>'ciego')::boolean then
    select coalesce(sum(existencia), 0) into v_exist from piefirme.inventario_sede where producto_id = v_prod and sede_id = (c->>'sede')::uuid;
  end if;
  return jsonb_build_object('id', v_prod, 'nombre', pr.nombre, 'precio_lista', v_precio,
    'existencia_sistema', case when (c->>'ciego')::boolean then null else v_exist end,
    'ya_contado', v_cap.cantidad, 'foto_path', v_cap.foto_path, 'foto_atras_path', v_cap.foto_atras_path, 'precio_observado', v_cap.precio_observado, 'ciego', (c->>'ciego')::boolean,
    'inconsistencias', coalesce(v_cap.inconsistencias, '[]'::jsonb),
    -- las dos fotos con que se dio de alta (frente y vuelta); si no hay, la última foto que alguien tomó al contarlo
    'fotos', jsonb_strip_nulls(jsonb_build_object(
      'frente', coalesce(pr.provisional_foto_path, (select k.foto_path from piefirme.conteo_capturas k where k.producto_id = v_prod and k.foto_path is not null order by k.actualizado_en desc limit 1)),
      'atras', coalesce(pr.provisional_foto_atras_path, (select k.foto_atras_path from piefirme.conteo_capturas k where k.producto_id = v_prod and k.foto_atras_path is not null order by k.actualizado_en desc limit 1)))),
    'atributos', jsonb_strip_nulls(jsonb_build_object(
      'sku', pr.sku, 'codigo_barras', pr.codigo_barras, 'linea', pr.categoria,
      'tipo', (select t.nombre from piefirme.tipos_producto t where t.id = pr.tipo_producto_id),
      'fabricante', pr.marca, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color,
      'medida', case when pr.medida_ancho is not null or pr.medida_alto is not null then concat_ws(' × ', pr.medida_ancho::text, pr.medida_alto::text) || ' cm' end,
      'proveedor', coalesce((select v2.nombre from piefirme.proveedor_productos pp join piefirme.proveedores v2 on v2.id = pp.proveedor_id
                              where pp.producto_id = pr.id order by pp.ultima_compra desc nulls last, pp.updated_at desc nulls last limit 1), pr.provisional_proveedor),
      'estado', pr.estado,
      'descripcion', nullif(btrim(coalesce(pr.descripcion_web, '')), ''),
      'precio_propuesto', (select '$' || to_char(o.precio, 'FM999,999,990.00') || ' (por aprobar)' from piefirme.inv_precios_observados o
                            where o.producto_id = v_prod and o.estado = 'pendiente' order by o.propuesto_en desc limit 1),
      'contado_sucursal', case when (c->>'ciego')::boolean then null else
                            (select sum(k.cantidad)::numeric(14,0)::text || ' pzas · ' || string_agg(distinct coalesce(pf.nombre, '¿?'), ', ')
                               from piefirme.conteo_capturas k left join piefirme.perfiles pf on pf.id = k.actualizado_por
                              where k.conteo_id = (c->>'conteo')::uuid and k.producto_id = v_prod) end,
      'alta', case when pr.provisional_en is not null then
                coalesce((select pf.nombre from piefirme.perfiles pf where pf.id = pr.provisional_por), '¿?') || ' · ' || to_char(pr.provisional_en at time zone 'America/Mexico_City', 'DD/MM/YYYY HH24:MI') end)));
end $$;
revoke all on function piefirme.invm_buscar(text) from public, anon;
grant execute on function piefirme.invm_buscar(text) to authenticated;

create or replace function piefirme.invm_levantamiento(p_sede uuid default null, p_limite int default 500) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text;
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'hora') desc) from (
    select jsonb_build_object('id', k.id, 'producto_id', k.producto_id, 'sede_id', k.sede_id, 'sede', s.nombre, 'persona', coalesce(pf.nombre, '—'), 'producto', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras,
        'cantidad', k.cantidad, 'precio_observado', k.precio_observado, 'importe', case when k.precio_observado is not null then round(k.cantidad * k.precio_observado, 2) end,
        'foto_path', k.foto_path, 'foto_atras_path', coalesce(k.foto_atras_path, pr.provisional_foto_atras_path), 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color, 'descripcion', pr.descripcion_web,
        'medida_ancho', pr.medida_ancho, 'medida_alto', pr.medida_alto,
        'proveedor', coalesce((select string_agg(v.nombre, ', ' order by v.nombre) from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = pr.id), pr.provisional_proveedor),
        'conteo_estado', c.estado, 'autorizado', c.estado not in ('borrador', 'capturado'),
        'hora', k.actualizado_en, 'nuevo', pr.estado = 'provisional',
        'con_inconsistencia', k.con_inconsistencia, 'inconsistencias', k.inconsistencias,
        'existencia_sistema', (select coalesce(sum(i.existencia), 0) from piefirme.inventario_sede i where i.producto_id = k.producto_id and i.sede_id = k.sede_id)) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      join piefirme.conteos_fisicos c on c.id = k.conteo_id
      left join piefirme.perfiles pf on pf.id = k.actualizado_por
     where k.organizacion_id = v_org and (p_sede is null or k.sede_id = p_sede) and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.nombre like 'Móvil · %')
     order by k.actualizado_en desc limit least(coalesce(p_limite, 500), 2000)) t), '[]'::jsonb);
end $$;

notify pgrst, 'reload schema';
