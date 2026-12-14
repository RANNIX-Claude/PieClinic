-- 370 · Vista de fotografías del inventario inicial: medida (ancho × alto), proveedor, estado de autorización y corrección de una captura.
-- Regla de corrección (decisión del dueño, 2026-12-12):
--   · mientras el conteo NO está autorizado (borrador / capturado), la corrige quien la capturó (o Administración / supervisión);
--   · una vez autorizado («palomeado») el registro ya forma parte del inventario: solo Administración o supervisión, como caso excepcional,
--     y solo los datos descriptivos (nombre, modelo, talla, color, medida); cantidad y precio ya no se mueven desde aquí (se ajustan con el flujo de ajustes).

alter table piefirme.productos add column if not exists medida_ancho numeric(8,2) check (medida_ancho is null or medida_ancho > 0);
alter table piefirme.productos add column if not exists medida_alto  numeric(8,2) check (medida_alto  is null or medida_alto  > 0);
comment on column piefirme.productos.medida_ancho is 'Medida ancho (cm) leída de la etiqueta; se muestra como ancho × alto';
comment on column piefirme.productos.medida_alto  is 'Medida alto (cm) leída de la etiqueta';

-- Alta de producto nuevo desde el celular, ahora con medida.
drop function if exists piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text);
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null, p_ancho numeric default null, p_alto numeric default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid;
begin
  v_org := (c->>'org')::uuid;
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'la cantidad debe ser cero o más' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  if p_ancho is not null and p_ancho <= 0 then raise exception 'el ancho debe ser mayor que cero' using errcode = '22023'; end if;
  if p_alto is not null and p_alto <= 0 then raise exception 'el alto debe ser mayor que cero' using errcode = '22023'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if p_foto_atras_path is not null and split_part(p_foto_atras_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or sku = 'PROV-' || v_cod)) then
    raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
  end if;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path, talla, color, provisional_foto_atras_path, modelo, descripcion_web, medida_ancho, medida_alto)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), nullif(btrim(coalesce(p_talla, '')), ''), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''), p_ancho, p_alto)
  returning id into v_id;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, p_precio);
  if p_precio is not null then
    insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
    values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  end if;
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional');
end $$;
revoke all on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric) from public, anon;
grant execute on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text, numeric, numeric) to authenticated;

-- Levantamiento con todo lo que pide la vista de fotografías (sin costos).
create or replace function piefirme.invm_levantamiento(p_sede uuid default null, p_limite int default 500) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text;
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'hora') desc) from (
    select jsonb_build_object('id', k.id, 'producto_id', k.producto_id, 'sede_id', k.sede_id, 'sede', s.nombre, 'persona', coalesce(pf.nombre, '—'), 'producto', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras,
        'cantidad', k.cantidad, 'precio_observado', k.precio_observado, 'importe', case when k.precio_observado is not null then round(k.cantidad * k.precio_observado, 2) end,
        'foto_path', k.foto_path, 'foto_atras_path', pr.provisional_foto_atras_path, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color, 'descripcion', pr.descripcion_web,
        'medida_ancho', pr.medida_ancho, 'medida_alto', pr.medida_alto,
        'proveedor', (select string_agg(v.nombre, ', ' order by v.nombre) from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = pr.id),
        'conteo_estado', c.estado, 'autorizado', c.estado not in ('borrador', 'capturado'),
        'hora', k.actualizado_en, 'nuevo', pr.estado = 'provisional',
        'existencia_sistema', (select coalesce(sum(i.existencia), 0) from piefirme.inventario_sede i where i.producto_id = k.producto_id and i.sede_id = k.sede_id)) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      join piefirme.conteos_fisicos c on c.id = k.conteo_id
      left join piefirme.perfiles pf on pf.id = k.actualizado_por
     where k.organizacion_id = v_org and (p_sede is null or k.sede_id = p_sede) and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.nombre like 'Móvil · %')
     order by k.actualizado_en desc limit least(coalesce(p_limite, 500), 2000)) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_levantamiento(uuid, int) from public, anon;
grant execute on function piefirme.invm_levantamiento(uuid, int) to authenticated;

-- Corrección de una captura. p_cambios: {nombre, modelo, talla, color, ancho, alto, cantidad, precio} (solo las claves presentes se cambian).
create or replace function piefirme.invm_captura_corregir(p_captura uuid, p_cambios jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; k piefirme.conteo_capturas; c piefirme.conteos_fisicos; pr piefirme.productos;
        v_admin boolean; v_abierto boolean; v_propia boolean; v_desc boolean; v_val boolean; v_n numeric;
begin
  select * into k from piefirme.conteo_capturas where id = p_captura and organizacion_id = v_org;
  if not found then raise exception 'la captura no existe' using errcode = 'P0002'; end if;
  select * into c from piefirme.conteos_fisicos where id = k.conteo_id;
  select * into pr from piefirme.productos where id = k.producto_id;
  v_admin := v_rol in ('administrador', 'supervisor');
  v_abierto := c.estado in ('borrador', 'capturado');
  v_propia := auth.uid() in (k.creado_por, k.actualizado_por);
  if not v_admin and not (v_rol in ('inventarista', 'recepcion') and v_propia and v_abierto) then
    raise exception 'ya fue autorizada: solo Administración o supervisión pueden corregirla' using errcode = '42501';
  end if;
  v_desc := p_cambios ?| array['nombre', 'modelo', 'talla', 'color', 'ancho', 'alto'];
  v_val  := p_cambios ?| array['cantidad', 'precio'];
  if v_val and not v_abierto then raise exception 'el conteo ya fue autorizado: la cantidad y el precio se ajustan con el flujo de ajustes, no desde aquí' using errcode = 'PF409'; end if;
  -- los datos descriptivos son del producto: quien capturó solo los toca si el producto es suyo (nuevo y provisional)
  if v_desc and not v_admin and not (pr.estado = 'provisional' and pr.provisional_por = auth.uid()) then
    raise exception 'ese producto ya está en el catálogo: pide a Administración que corrija sus datos' using errcode = '42501';
  end if;
  if v_desc then
    if p_cambios ? 'nombre' and length(btrim(coalesce(p_cambios->>'nombre', ''))) = 0 then raise exception 'el nombre no puede quedar vacío' using errcode = '22023'; end if;
    update piefirme.productos set
      nombre = case when p_cambios ? 'nombre' then btrim(p_cambios->>'nombre') else nombre end,
      modelo = case when p_cambios ? 'modelo' then nullif(btrim(coalesce(p_cambios->>'modelo', '')), '') else modelo end,
      talla  = case when p_cambios ? 'talla'  then nullif(btrim(coalesce(p_cambios->>'talla', '')), '')  else talla end,
      color  = case when p_cambios ? 'color'  then nullif(btrim(coalesce(p_cambios->>'color', '')), '')  else color end,
      medida_ancho = case when p_cambios ? 'ancho' then nullif(p_cambios->>'ancho', '')::numeric else medida_ancho end,
      medida_alto  = case when p_cambios ? 'alto'  then nullif(p_cambios->>'alto', '')::numeric  else medida_alto end
     where id = pr.id;
  end if;
  if p_cambios ? 'cantidad' then
    v_n := (p_cambios->>'cantidad')::numeric;
    if v_n is null or v_n < 0 then raise exception 'la cantidad debe ser cero o más' using errcode = '22023'; end if;
    update piefirme.conteo_capturas set cantidad = v_n, actualizado_por = auth.uid(), actualizado_en = now() where id = k.id;
  end if;
  if p_cambios ? 'precio' then
    v_n := nullif(p_cambios->>'precio', '')::numeric;
    if v_n is not null and v_n <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
    update piefirme.conteo_capturas set precio_observado = v_n, actualizado_por = auth.uid(), actualizado_en = now() where id = k.id;
    update piefirme.inv_precios_observados set precio = v_n, propuesto_en = now()
     where conteo_id = k.conteo_id and producto_id = k.producto_id and sede_id = k.sede_id and estado = 'pendiente' and v_n is not null;
  end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'conteo_capturas', k.id::text, jsonb_build_object('correccion', p_cambios, 'conteo_autorizado', not v_abierto, 'producto', pr.id));
  return jsonb_build_object('ok', true, 'autorizado', not v_abierto);
end $$;
revoke all on function piefirme.invm_captura_corregir(uuid, jsonb) from public, anon;
grant execute on function piefirme.invm_captura_corregir(uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';
