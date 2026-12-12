-- 410 · Inventario móvil: al leer un producto también se ven sus FOTOGRAFÍAS DEL CATÁLOGO (las de «Fotografías de productos»,
-- tabla producto_imagenes, bucket del catálogo), no solo las tomadas al contar. Igual en el detalle de «Mi ritmo». Pedido del dueño, 2026-12-12.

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
      -- fotografías del catálogo (Fotografías de productos): la principal primero; bucket del catálogo, no el del inventario móvil
      'catalogo', (select jsonb_agg(i.path order by i.principal desc, i.orden, i.created_at) from (select * from piefirme.producto_imagenes pi
                    where pi.producto_id = v_prod order by pi.principal desc, pi.orden, pi.created_at limit 6) i),
      'catalogo_principal', pr.imagen_path,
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

create or replace function piefirme.invm_productividad_detalle(p_dia date default null, p_sede uuid default null, p_alcance text default 'yo',
                                                                p_hora int default null, p_perfil uuid default null, p_solo_inconsistencia boolean default false,
                                                                p_solo_nuevos boolean default false) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid; v_tz text; v_dia date; v_yo uuid := auth.uid(); v_admin boolean; v_sede uuid := p_sede; v_rol text; v_hoy date;
begin
  select organizacion_id, rol::text into v_org, v_rol from piefirme.perfiles where id = v_yo and activo;
  if v_org is null then raise exception 'sin perfil activo' using errcode = '42501'; end if;
  v_admin := v_rol in ('administrador', 'supervisor');
  if not v_admin then
    select inv_sede_id into v_sede from piefirme.perfiles where id = v_yo;
    if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  end if;
  v_tz := piefirme_app.zona_org(v_org);
  v_dia := coalesce(p_dia, piefirme_app.hoy_org(v_org));
  v_hoy := piefirme_app.hoy_org(v_org);
  return coalesce((select jsonb_agg(x order by x->>'hora_exacta' desc) from (
    select jsonb_build_object(
             'id', k.id, 'producto_id', k.producto_id, 'producto', pr.nombre, 'codigo', coalesce(pr.codigo_barras, pr.sku), 'sku', pr.sku,
             'talla', pr.talla, 'color', pr.color, 'marca', pr.marca, 'nuevo', pr.estado = 'provisional',
             'cantidad', k.cantidad, 'precio_capturado', k.precio_observado,
             'precio_lista', (select pc.precio from piefirme.precios pc where pc.producto_id = pr.id and pc.item_tipo = 'producto' and pc.sede_id is null
                               and pc.vigente_desde <= v_hoy and (pc.vigente_hasta is null or pc.vigente_hasta >= v_hoy) order by pc.vigente_desde desc limit 1),
             'hora_exacta', k.creado_en, 'actualizado_en', k.actualizado_en,
             'persona', coalesce(pf.nombre, '—'), 'sede', s.nombre,
             'foto_catalogo', pr.imagen_path, 'foto_path', coalesce(k.foto_path, pr.provisional_foto_path), 'foto_atras_path', coalesce(k.foto_atras_path, pr.provisional_foto_atras_path),
             'con_inconsistencia', k.con_inconsistencia, 'inconsistencias', k.inconsistencias) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      left join piefirme.perfiles pf on pf.id = k.creado_por
     where k.organizacion_id = v_org and (k.creado_en at time zone v_tz)::date = v_dia
       and (v_sede is null or k.sede_id = v_sede)
       and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.organizacion_id = v_org and z.nombre like 'Móvil · %')
       and (case when p_alcance = 'yo' or (not v_admin and p_alcance <> 'sucursal') then k.creado_por = v_yo else true end)
       and (p_perfil is null or k.creado_por = p_perfil)
       and (p_hora is null or extract(hour from k.creado_en at time zone v_tz)::int = p_hora)
       and (not p_solo_inconsistencia or k.con_inconsistencia)
       and (not p_solo_nuevos or pr.estado = 'provisional')
     order by k.creado_en desc
     limit 1000) t), '[]'::jsonb);
end $$;

notify pgrst, 'reload schema';
