-- 475 · Diferencia de capturas: también corrige el CÓDIGO DE BARRAS (pedido del dueño 2026-12-17: «el código lo saco de la segunda imagen»).
--  Reemplaza invm_captura_revisar (473) agregando la clave 'codigo' (se lee de la foto 2 en el navegador o se escribe a mano).
--  Si el código ya pertenece a otro producto de la organización, se rechaza y se dice cuál (no se duplican códigos).

create or replace function piefirme.invm_captura_revisar(p_captura uuid, p_cambios jsonb) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); k piefirme.conteo_capturas%rowtype; v_desc jsonb; v_prov uuid; v_tipo uuid; v_precio numeric; r jsonb := '{}'::jsonb; v_cod text; v_otro text;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración corrige la captura' using errcode = '42501'; end if;
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' then raise exception 'cambios inválidos' using errcode = '22023'; end if;
  select * into k from piefirme.conteo_capturas where id = p_captura and organizacion_id = v_org;
  if not found then raise exception 'captura inexistente' using errcode = 'PF404'; end if;
  if not exists (select 1 from piefirme.conteos_fisicos c where c.id = k.conteo_id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado')) then
    raise exception 'el conteo de esa captura ya está cerrado' using errcode = 'PF409';
  end if;

  -- 1) descriptivos que ya sabe corregir la 370
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_desc from jsonb_each(p_cambios) where key in ('nombre', 'modelo', 'talla', 'color', 'ancho', 'alto');
  if v_desc <> '{}'::jsonb then perform piefirme.invm_captura_corregir(p_captura, v_desc); end if;

  -- 1b) código de barras (475): solo letras y números; si ya lo tiene OTRO producto se avisa cuál, no se duplica
  if p_cambios ? 'codigo' then
    v_cod := nullif(regexp_replace(coalesce(p_cambios->>'codigo', ''), '[^0-9A-Za-z]', '', 'g'), '');
    if v_cod is null then raise exception 'el código no puede quedar vacío' using errcode = '22023'; end if;
    select nombre into v_otro from piefirme.productos where organizacion_id = v_org and codigo_barras = v_cod and id <> k.producto_id limit 1;
    if v_otro is not null then raise exception 'el código % ya es de otro producto: %', v_cod, v_otro using errcode = 'PF409'; end if;
    update piefirme.productos set codigo_barras = v_cod where id = k.producto_id and organizacion_id = v_org;
  end if;

  -- 2) fabricante, línea y tipo
  if p_cambios ? 'tipo_producto_id' and nullif(p_cambios->>'tipo_producto_id', '') is not null then
    v_tipo := (p_cambios->>'tipo_producto_id')::uuid;
    if not exists (select 1 from piefirme.tipos_producto where id = v_tipo and organizacion_id = v_org) then raise exception 'tipo de producto inexistente' using errcode = 'PF404'; end if;
  end if;
  if p_cambios ?| array['marca', 'categoria', 'tipo_producto_id'] then
    update piefirme.productos set
      marca     = case when p_cambios ? 'marca'     then nullif(btrim(coalesce(p_cambios->>'marca', '')), '')     else marca end,
      categoria = case when p_cambios ? 'categoria' then nullif(btrim(coalesce(p_cambios->>'categoria', '')), '') else categoria end,
      tipo_producto_id = case when p_cambios ? 'tipo_producto_id' then v_tipo else tipo_producto_id end
     where id = k.producto_id and organizacion_id = v_org;
  end if;

  -- 3) proveedor
  if nullif(p_cambios->>'proveedor_id', '') is not null then
    v_prov := (p_cambios->>'proveedor_id')::uuid;
    if not exists (select 1 from piefirme.proveedores where id = v_prov and organizacion_id = v_org) then raise exception 'proveedor inexistente' using errcode = 'PF404'; end if;
    insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values (v_org, v_prov, k.producto_id) on conflict (proveedor_id, producto_id) do nothing;
  end if;

  -- 4) precio: catálogo + hoja de todas las sucursales (472)
  if nullif(p_cambios->>'precio', '') is not null then
    v_precio := (p_cambios->>'precio')::numeric;
    r := piefirme.invm_captura_precio_corregir(p_captura, v_precio);
  end if;

  -- 5) palomeada: la captura queda sin diferencias
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'captura_revisada', p_captura::text,
          jsonb_build_object('producto', k.producto_id, 'cambios', p_cambios, 'diferencias_que_tenia', (select inconsistencias from piefirme.conteo_capturas where id = p_captura)));
  update piefirme.conteo_capturas set inconsistencias = '[]'::jsonb where id = p_captura;
  return jsonb_build_object('ok', true, 'precio', r);
end $$;

revoke all on function piefirme.invm_captura_revisar(uuid, jsonb) from public, anon;
grant execute on function piefirme.invm_captura_revisar(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
