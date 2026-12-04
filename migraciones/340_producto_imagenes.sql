-- 340 · Galería de imágenes del producto (como en una tienda en línea): una PRINCIPAL y las ADICIONALES, en orden, con texto alternativo.
-- Archivos en el bucket del catálogo (pf-catalogo / pc-catalogo), ruta <organizacion_id>/productos/<producto_id>/<archivo>; las políticas
-- de storage ya existen (072): todos los de la clínica leen, solo administración sube y borra.
-- productos.imagen_path se conserva y SIEMPRE apunta a la principal (lo mantiene un disparador), así Caja, Conteo, Etiquetas y el
-- portal siguen funcionando sin cambios. Las fotos que ya tenía el catálogo (MEDIPAR) entran como principal.

create table if not exists piefirme.producto_imagenes (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  producto_id      uuid not null references piefirme.productos(id) on delete cascade,
  path             text not null,
  orden            integer not null default 0,
  principal        boolean not null default false,
  texto_alt        text,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid()
);
create unique index if not exists producto_imagenes_principal_uq on piefirme.producto_imagenes (producto_id) where principal;
create unique index if not exists producto_imagenes_path_uq on piefirme.producto_imagenes (producto_id, path);
create index if not exists producto_imagenes_prod_idx on piefirme.producto_imagenes (organizacion_id, producto_id, orden);

alter table piefirme.producto_imagenes enable row level security;
drop policy if exists producto_imagenes_sel on piefirme.producto_imagenes;
drop policy if exists producto_imagenes_ins on piefirme.producto_imagenes;
drop policy if exists producto_imagenes_upd on piefirme.producto_imagenes;
drop policy if exists producto_imagenes_del on piefirme.producto_imagenes;
create policy producto_imagenes_sel on piefirme.producto_imagenes for select to authenticated
  using (organizacion_id = piefirme_app.org_id());
create policy producto_imagenes_ins on piefirme.producto_imagenes for insert to authenticated
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.es_admin()
              and exists (select 1 from piefirme.productos p where p.id = producto_id and p.organizacion_id = piefirme_app.org_id()));
create policy producto_imagenes_upd on piefirme.producto_imagenes for update to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_admin())
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.es_admin());
create policy producto_imagenes_del on piefirme.producto_imagenes for delete to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.es_admin());
grant select, insert, update, delete on piefirme.producto_imagenes to authenticated;

-- productos.imagen_path = la principal (o la primera en orden si no hay principal; null si ya no hay imágenes)
create or replace function piefirme_app.producto_imagen_sync() returns trigger
language plpgsql security definer set search_path = piefirme, pg_temp as $$
declare v_prod uuid := coalesce(new.producto_id, old.producto_id);
begin
  update piefirme.productos p set imagen_path = (
    select i.path from piefirme.producto_imagenes i where i.producto_id = v_prod order by i.principal desc, i.orden, i.created_at limit 1)
  where p.id = v_prod and p.imagen_path is distinct from (
    select i.path from piefirme.producto_imagenes i where i.producto_id = v_prod order by i.principal desc, i.orden, i.created_at limit 1);
  return null;
end $$;
revoke all on function piefirme_app.producto_imagen_sync() from public, anon;
drop trigger if exists t_producto_imagen_sync on piefirme.producto_imagenes;
create trigger t_producto_imagen_sync after insert or update or delete on piefirme.producto_imagenes
  for each row execute function piefirme_app.producto_imagen_sync();

-- Marcar una imagen como principal (quita la marca a la anterior en la misma operación; respeta RLS: solo administración)
create or replace function piefirme.producto_imagen_principal(p_imagen uuid) returns void
language plpgsql security invoker set search_path = piefirme, pg_temp as $$
declare v_prod uuid;
begin
  select producto_id into v_prod from piefirme.producto_imagenes where id = p_imagen;
  if v_prod is null then raise exception 'Imagen no encontrada' using errcode = 'PF404'; end if;
  update piefirme.producto_imagenes set principal = false where producto_id = v_prod and principal and id <> p_imagen;
  update piefirme.producto_imagenes set principal = true where id = p_imagen;
  if not found then raise exception 'Sin permiso para cambiar la imagen principal' using errcode = 'PF403'; end if;
end $$;
revoke all on function piefirme.producto_imagen_principal(uuid) from public, anon;
grant execute on function piefirme.producto_imagen_principal(uuid) to authenticated;

-- Las fotos que ya tiene el catálogo entran como principal
insert into piefirme.producto_imagenes (organizacion_id, producto_id, path, orden, principal)
select p.organizacion_id, p.id, p.imagen_path, 0, true
from piefirme.productos p
where p.imagen_path is not null and p.imagen_path <> ''
  and not exists (select 1 from piefirme.producto_imagenes i where i.producto_id = p.id)
on conflict do nothing;
