-- 560 · Fotos del inventario inicial en el catálogo de productos y matriz de existencias (pedidos del dueño, 2026-12-23).
--  1) productos.foto_inventario_path / foto_inventario_atras_path / foto_inventario_sede_id: foto de REFERENCIA tomada al contar, aparte de la
--     oficial (imagen_path). Hubo una por sucursal: se toma la de la sucursal base (organizaciones.parametros.foto_inventario_sede) y, si ahí
--     no hay, la más reciente de otra. El reverso solo cuando el producto no tiene un código de fábrica válido y hay que verlo en la foto.
--  2) Se mantiene sola: al guardar o cambiar una captura con foto se vuelve a elegir. Borrar la captura no quita la referencia.
--  3) inv_matriz_existencias(): producto × sucursal de todo el grupo, sin costos (misma regla que inventario_red).

alter table piefirme.productos add column if not exists foto_inventario_path text;
alter table piefirme.productos add column if not exists foto_inventario_atras_path text;
alter table piefirme.productos add column if not exists foto_inventario_sede_id uuid references piefirme.sedes(id) on delete set null;
comment on column piefirme.productos.foto_inventario_path is 'Foto de frente tomada en el inventario inicial (bucket inventario-movil); la oficial es imagen_path';
comment on column piefirme.productos.foto_inventario_atras_path is 'Foto del reverso; solo si el producto no tiene código de fábrica válido';

-- Sucursal base de cada clínica (dato, no código): por ahora la que se llama Centenario, si existe.
update piefirme.organizaciones o
   set parametros = coalesce(o.parametros, '{}'::jsonb) || jsonb_build_object('foto_inventario_sede', s.id)
  from (select distinct on (organizacion_id) organizacion_id, id from piefirme.sedes where nombre ilike 'centenario%' order by organizacion_id, created_at) s
 where s.organizacion_id = o.id and not coalesce(o.parametros, '{}'::jsonb) ? 'foto_inventario_sede';

create or replace function piefirme_app.producto_foto_inventario(p_producto uuid) returns void
language sql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  update piefirme.productos p
     set foto_inventario_path = f.foto_path, foto_inventario_atras_path = f.atras, foto_inventario_sede_id = f.sede_id
    from (select k.foto_path, k.sede_id, case when x.codigo_estado is distinct from 'valido' then k.foto_atras_path end as atras
            from piefirme.conteo_capturas k
            join piefirme.productos x on x.id = k.producto_id
            join piefirme.organizaciones o on o.id = k.organizacion_id
           where k.producto_id = p_producto and nullif(k.foto_path, '') is not null
           order by (k.sede_id::text = o.parametros ->> 'foto_inventario_sede') desc nulls last, k.actualizado_en desc, k.id
           limit 1) f
   where p.id = p_producto
     and (p.foto_inventario_path, p.foto_inventario_atras_path, p.foto_inventario_sede_id) is distinct from (f.foto_path, f.atras, f.sede_id);
$$;
revoke all on function piefirme_app.producto_foto_inventario(uuid) from public, anon, authenticated;

create or replace function piefirme_app.captura_foto_a_producto() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if nullif(new.foto_path, '') is not null then perform piefirme_app.producto_foto_inventario(new.producto_id); end if;
  return null;
end $$;
revoke all on function piefirme_app.captura_foto_a_producto() from public, anon, authenticated;
drop trigger if exists t_foto_producto on piefirme.conteo_capturas;
create trigger t_foto_producto after insert or update of foto_path, foto_atras_path, producto_id on piefirme.conteo_capturas
  for each row execute function piefirme_app.captura_foto_a_producto();

-- Lo ya capturado
select count(piefirme_app.producto_foto_inventario(producto_id)) from (select distinct producto_id from piefirme.conteo_capturas where nullif(foto_path, '') is not null) t;

create or replace function piefirme.inv_matriz_existencias() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if v_org is null or coalesce(piefirme_app.rol()::text, '') not in ('administrador', 'supervisor', 'operario', 'encargado', 'podologo') then
    raise exception 'sin permiso' using errcode = '42501'; end if;
  return jsonb_build_object(
    'sedes', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre) order by s.nombre) from piefirme.sedes s where s.organizacion_id = v_org and s.activa), '[]'::jsonb),
    'filas', coalesce((select jsonb_agg(jsonb_build_object('producto_id', i.producto_id, 'sede_id', i.sede_id, 'existencia', i.existencia))
                         from piefirme.inventario_sede i join piefirme.sedes s on s.id = i.sede_id
                        where s.organizacion_id = v_org and s.activa and i.existencia <> 0), '[]'::jsonb));
end $$;
revoke all on function piefirme.inv_matriz_existencias() from public, anon;
grant execute on function piefirme.inv_matriz_existencias() to authenticated;

notify pgrst, 'reload schema';
