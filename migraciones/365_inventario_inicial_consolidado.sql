-- 365 · Inventario inicial consolidado del grupo + alta de producto sin código de barras (código interno).
--  · prp_inventario_inicial: lo capturado por TODAS las sucursales (conteos iniciales), por sucursal y producto, con piezas, precio y monto en pesos
--    (y costo, solo administrador y supervisor). Sirve para revisar el 100 % antes de aplicar.
--  · inventario_inicial_aplicar(sede?): consolida. Por cada sucursal con conteo inicial abierto: aprueba los precios propuestos (catálogo), cierra las
--    zonas móviles y aprueba el conteo (la existencia entra a inventario_sede con movimientos). Si la sucursal tiene productos provisionales por completar,
--    NO se aplica (se informa cuáles) para no meter al inventario productos sin nombre, línea ni precio.
--  · producto_alta_interno(...): alta completa de un producto que el proveedor no manda con código: genera un EAN-13 interno (empieza con 2), lo deja
--    activo con precio de lista y disponible en traspasos, caja y etiquetas.

create sequence if not exists piefirme.seq_codigo_interno;

create or replace function piefirme_app.ean13_digito(p_d12 text) returns integer
language sql immutable as $$
  select (10 - (sum(substr(p_d12, i, 1)::int * case when i % 2 = 0 then 3 else 1 end) % 10)) % 10 from generate_series(1, 12) i
$$;

-- ───────────────────────────── vista consolidada ─────────────────────────────
create or replace view piefirme.prp_inventario_inicial with (security_invoker = true) as
  select c.organizacion_id, c.sede_id, s.nombre as sede_nombre, c.id as conteo_id, c.folio, c.estado as conteo_estado,
         k.producto_id, p.sku, p.codigo_barras, p.nombre, p.categoria, p.marca, p.estado as producto_estado,
         k.piezas, k.ultima_captura,
         pv.precio as precio_vigente, k.precio_propuesto,
         coalesce(k.precio_propuesto, pv.precio) as precio_aplicar,
         round(k.piezas * coalesce(k.precio_propuesto, pv.precio, 0), 2) as importe,
         coalesce((select sum(i.existencia) from piefirme.inventario_sede i where i.sede_id = c.sede_id and i.producto_id = k.producto_id), 0) as existencia_sistema,
         p.costo_promedio as costo_unitario,
         round(k.piezas * p.costo_promedio, 2) as importe_costo
    from piefirme.conteos_fisicos c
    join piefirme.sedes s on s.id = c.sede_id
    join lateral (
      select x.producto_id, sum(x.cantidad) as piezas, max(x.actualizado_en) as ultima_captura,
             (array_agg(x.precio_observado order by x.actualizado_en desc) filter (where x.precio_observado is not null))[1] as precio_propuesto
        from piefirme.conteo_capturas x where x.conteo_id = c.id group by x.producto_id) k on true
    join piefirme.productos p on p.id = k.producto_id
    left join lateral (
      select pr.precio from piefirme.precios pr
       where pr.producto_id = k.producto_id and pr.item_tipo = 'producto' and pr.sede_id is null
         and pr.vigente_desde <= piefirme_app.hoy_org(c.organizacion_id) and (pr.vigente_hasta is null or pr.vigente_hasta >= piefirme_app.hoy_org(c.organizacion_id))
       order by pr.vigente_desde desc limit 1) pv on true
   where c.tipo = 'inicial' and c.estado in ('borrador', 'capturado', 'autorizado')
     and piefirme_app.ve_costos();
grant select on piefirme.prp_inventario_inicial to authenticated;

-- ───────────────────────────── aplicar ─────────────────────────────
create or replace function piefirme.inventario_inicial_aplicar(p_sede uuid default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); c record; o record; z record; r jsonb; v_sedes jsonb := '[]'::jsonb; v_prov int; v_pa int; v_pe int; v_valor numeric;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración de una clínica activa' using errcode = '42501'; end if;
  for c in
    select cf.id, cf.sede_id, cf.folio, s.nombre as sede from piefirme.conteos_fisicos cf join piefirme.sedes s on s.id = cf.sede_id
     where cf.organizacion_id = v_org and cf.tipo = 'inicial' and cf.estado in ('borrador', 'capturado') and (p_sede is null or cf.sede_id = p_sede)
       and exists (select 1 from piefirme.conteo_capturas k where k.conteo_id = cf.id)
     order by s.nombre
  loop
    select count(distinct k.producto_id) into v_prov from piefirme.conteo_capturas k join piefirme.productos p on p.id = k.producto_id where k.conteo_id = c.id and p.estado = 'provisional';
    if v_prov > 0 then
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'bloqueada', 'provisionales', v_prov));
      continue;
    end if;
    begin
      v_pa := 0; v_pe := 0;
      for o in select * from piefirme.inv_precios_observados where conteo_id = c.id and estado = 'pendiente' order by propuesto_en desc loop
        begin
          perform piefirme.conteo_precio_fijar(o.conteo_id, o.producto_id, o.precio, true);
          update piefirme.inv_precios_observados set estado = 'aprobado', resuelto_por = auth.uid(), resuelto_en = now() where id = o.id;
          v_pa := v_pa + 1;
        exception when others then v_pe := v_pe + 1;   -- otra sucursal ya fijó hoy el precio de ese producto: queda pendiente
        end;
      end loop;
      for z in select id from piefirme.conteo_zonas where conteo_id = c.id and estado = 'abierta' loop perform piefirme.conteo_zona_cerrar(z.id); end loop;
      r := piefirme.conteo_inicial_aprobar(c.id);
      select coalesce(sum(importe), 0) into v_valor from piefirme.prp_inventario_inicial where conteo_id = c.id;
      v_sedes := v_sedes || jsonb_build_array(jsonb_build_object('sede', c.sede, 'sede_id', c.sede_id, 'estado', 'aplicada', 'folio', c.folio,
        'movimientos', r->'movimientos', 'puestos_en_cero', r->'puestos_en_cero', 'precios_aplicados', v_pa, 'precios_pendientes', v_pe, 'valor', v_valor));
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

-- ───────────────────────────── alta de producto sin código de barras ─────────────────────────────
create or replace function piefirme.producto_alta_interno(p_nombre text, p_categoria text, p_precio numeric, p_marca text default null, p_modelo text default null,
  p_color text default null, p_talla text default null, p_costo numeric default 0, p_iva_tipo text default '16', p_descripcion text default null, p_tipo text default 'venta') returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_id uuid; v_cod text; v_cuerpo text; v_hoy date;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'solo Administración da de alta productos' using errcode = '42501'; end if;
  if p_nombre is null or length(btrim(p_nombre)) = 0 then raise exception 'escribe el nombre del producto' using errcode = '22023'; end if;
  if p_categoria is null or length(btrim(p_categoria)) = 0 or btrim(p_categoria) = 'Por clasificar' then raise exception 'elige la línea o categoría' using errcode = '22023'; end if;
  if p_precio is null or p_precio <= 0 then raise exception 'falta el precio de venta' using errcode = '22023'; end if;
  if coalesce(p_costo, 0) < 0 then raise exception 'el costo no puede ser negativo' using errcode = '22023'; end if;
  if coalesce(p_iva_tipo, '16') not in ('exento', '16', 'tasa0') then raise exception 'IVA inválido' using errcode = '22023'; end if;
  if coalesce(p_tipo, 'venta') not in ('venta', 'insumo_clinico', 'por_encargo') then raise exception 'tipo inválido' using errcode = '22023'; end if;
  loop
    v_cuerpo := '2' || lpad(nextval('piefirme.seq_codigo_interno')::text, 11, '0');
    v_cod := v_cuerpo || piefirme_app.ean13_digito(v_cuerpo)::text;
    exit when not exists (select 1 from piefirme.productos where organizacion_id = v_org and (codigo_barras = v_cod or sku = 'INT-' || v_cod));
  end loop;
  insert into piefirme.productos (organizacion_id, sku, codigo_barras, nombre, categoria, marca, modelo, color, talla, tipo, costo_promedio, iva_tipo, estado, origen, descripcion_web)
  values (v_org, 'INT-' || v_cod, v_cod, btrim(p_nombre), btrim(p_categoria), nullif(btrim(coalesce(p_marca, '')), ''), nullif(btrim(coalesce(p_modelo, '')), ''),
          nullif(btrim(coalesce(p_color, '')), ''), nullif(btrim(coalesce(p_talla, '')), ''), coalesce(p_tipo, 'venta'), coalesce(p_costo, 0), coalesce(p_iva_tipo, '16'), 'activo', 'interno',
          nullif(btrim(coalesce(p_descripcion, '')), ''))
  returning id into v_id;
  v_hoy := piefirme_app.hoy_org(v_org);
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo)
  values (v_org, 'producto', v_id, v_hoy, p_precio, 'fijo', 'Alta de producto sin código de barras (código interno)');
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'crear', 'productos', v_id::text, jsonb_build_object('codigo_interno', v_cod, 'nombre', btrim(p_nombre)));
  return jsonb_build_object('id', v_id, 'sku', 'INT-' || v_cod, 'codigo_barras', v_cod, 'nombre', btrim(p_nombre));
end $$;
revoke all on function piefirme.producto_alta_interno(text, text, numeric, text, text, text, text, numeric, text, text, text) from public, anon;
grant execute on function piefirme.producto_alta_interno(text, text, numeric, text, text, text, text, numeric, text, text, text) to authenticated;

notify pgrst, 'reload schema';
