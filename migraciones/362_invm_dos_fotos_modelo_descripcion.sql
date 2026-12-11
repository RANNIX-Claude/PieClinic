-- 362 · Producto nuevo desde el celular con DOS fotos (frente y atrás), modelo y descripción completa leídos de las etiquetas.
alter table piefirme.productos add column if not exists provisional_foto_atras_path text;

drop function if exists piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text);
create or replace function piefirme.invm_producto_nuevo(p_codigo text, p_nombre text, p_cantidad numeric, p_precio numeric default null, p_foto_path text default null, p_talla text default null, p_color text default null, p_foto_atras_path text default null, p_modelo text default null, p_descripcion text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v_org uuid; v_cod text := btrim(coalesce(p_codigo, '')); v_id uuid;
begin
  v_org := (c->>'org')::uuid;
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'la cantidad debe ser cero o más' using errcode = '22023'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  if p_foto_path is not null and split_part(p_foto_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if p_foto_atras_path is not null and split_part(p_foto_atras_path, '/', 1) <> v_org::text then raise exception 'ruta de foto inválida' using errcode = '22023'; end if;
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = v_cod or sku = 'PROV-' || v_cod)) then
    raise exception 'ese código ya existe en el catálogo; vuelve a escanearlo' using errcode = 'PF409';
  end if;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, origen, provisional_conteo_id, provisional_por, provisional_en, provisional_foto_path, talla, color, provisional_foto_atras_path, modelo, descripcion_web)
  values (v_org, 'PROV-' || v_cod, v_cod, btrim(p_nombre), 'Por clasificar', 'venta', 'exento', 'provisional', 'conteo', (c->>'conteo')::uuid, auth.uid(), now(), nullif(btrim(coalesce(p_foto_path, '')), ''), nullif(btrim(coalesce(p_talla, '')), ''), nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_foto_atras_path, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''), nullif(btrim(coalesce(p_descripcion, '')), ''))
  returning id into v_id;
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, precio_observado)
  values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, (c->>'zona')::uuid, v_id, p_cantidad, 'manual', p_foto_path, p_precio);
  if p_precio is not null then
    insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente)
    values (v_org, (c->>'sede')::uuid, (c->>'conteo')::uuid, v_id, p_precio, null);
  end if;
  return jsonb_build_object('id', v_id, 'nombre', btrim(p_nombre), 'estado', 'provisional');
end $$;
revoke all on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text) from public, anon;
grant execute on function piefirme.invm_producto_nuevo(text, text, numeric, numeric, text, text, text, text, text, text) to authenticated;
notify pgrst, 'reload schema';

-- 362: el levantamiento trae también foto de atrás, modelo, talla, color y descripción del producto capturado.
-- LEVANTAMIENTO: lo que capturaron en las sucursales (producto, piezas, precio visto, importe, foto, quién y a qué hora). Solo Administración y supervisión; sin costos.
create or replace function piefirme.invm_levantamiento(p_sede uuid default null, p_limite int default 500) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'hora') desc) from (
    select jsonb_build_object('id', k.id, 'producto_id', k.producto_id, 'sede_id', k.sede_id, 'sede', s.nombre, 'persona', coalesce(pf.nombre, '—'), 'producto', pr.nombre, 'sku', pr.sku, 'codigo', pr.codigo_barras,
        'cantidad', k.cantidad, 'precio_observado', k.precio_observado, 'importe', case when k.precio_observado is not null then round(k.cantidad * k.precio_observado, 2) end,
        'foto_path', k.foto_path, 'foto_atras_path', pr.provisional_foto_atras_path, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color, 'descripcion', pr.descripcion_web, 'hora', k.actualizado_en, 'nuevo', pr.estado = 'provisional',
        'existencia_sistema', (select coalesce(sum(i.existencia), 0) from piefirme.inventario_sede i where i.producto_id = k.producto_id and i.sede_id = k.sede_id)) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      left join piefirme.perfiles pf on pf.id = k.actualizado_por
     where k.organizacion_id = v_org and (p_sede is null or k.sede_id = p_sede) and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.nombre like 'Móvil · %')
     order by k.actualizado_en desc limit least(coalesce(p_limite, 500), 2000)) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_levantamiento(uuid, int) from public, anon;
grant execute on function piefirme.invm_levantamiento(uuid, int) to authenticated;
notify pgrst, 'reload schema';
