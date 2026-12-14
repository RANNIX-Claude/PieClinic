-- 374 · FOTOGRAFÍAS DEL CATÁLOGO por encargo (decisión del dueño, dic-2026).
-- Administración encarga a ALGUNOS operarios (no a todo el rol) enriquecer el catálogo con fotografías:
--   · función de usuario «fotos_catalogo» (perfiles.funciones, se marca en Usuarios y roles): quien la tiene sube, ordena y borra imágenes
--     de producto, igual que Administración (antes solo es_admin()).
--   · cola de URLs por producto (producto_foto_urls): se recopilan ligas de imagen o de la página del producto (Mercado Libre, fabricante…)
--     y un proceso las descarga (función de servidor imagen-desde-url), las reduce y las incorpora a la galería; cada liga queda con su
--     estado (pendiente / cargada / error) y quién la capturó.

-- 1) La función nueva en la lista permitida de perfiles.funciones
alter table piefirme.perfiles drop constraint if exists perfiles_funciones_chk;
alter table piefirme.perfiles add constraint perfiles_funciones_chk
  check (funciones <@ array['caja', 'recepcion_mercancia', 'podologia', 'encargado', 'fotos_catalogo']::text[]);

-- 2) ¿Puede la persona actual trabajar las fotos del catálogo?
create or replace function piefirme_app.puede_fotos_catalogo() returns boolean
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select piefirme_app.es_admin() or piefirme_app.tiene_funcion('fotos_catalogo')
$$;
revoke all on function piefirme_app.puede_fotos_catalogo() from public, anon;
grant execute on function piefirme_app.puede_fotos_catalogo() to authenticated;

-- 3) producto_imagenes (340): mismas reglas, con el permiso de fotos en lugar de solo Administración
drop policy if exists producto_imagenes_ins on piefirme.producto_imagenes;
drop policy if exists producto_imagenes_upd on piefirme.producto_imagenes;
drop policy if exists producto_imagenes_del on piefirme.producto_imagenes;
create policy producto_imagenes_ins on piefirme.producto_imagenes for insert to authenticated
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo()
              and exists (select 1 from piefirme.productos p where p.id = producto_id and p.organizacion_id = piefirme_app.org_id()));
create policy producto_imagenes_upd on piefirme.producto_imagenes for update to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.puede_fotos_catalogo())
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo());
create policy producto_imagenes_del on piefirme.producto_imagenes for delete to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo());

-- 4) Bucket del catálogo (072): subir, reemplazar y borrar con el mismo permiso (leer: toda la clínica, sin cambio)
drop policy if exists pf_stg_cat_ins on storage.objects;
drop policy if exists pf_stg_cat_upd on storage.objects;
drop policy if exists pf_stg_cat_del on storage.objects;
create policy pf_stg_cat_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'pf-catalogo' and (storage.foldername(name))[1] = piefirme_app.org_id()::text and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo());
create policy pf_stg_cat_upd on storage.objects for update to authenticated
  using (bucket_id = 'pf-catalogo' and (storage.foldername(name))[1] = piefirme_app.org_id()::text and piefirme_app.puede_fotos_catalogo())
  with check (bucket_id = 'pf-catalogo' and (storage.foldername(name))[1] = piefirme_app.org_id()::text and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo());
create policy pf_stg_cat_del on storage.objects for delete to authenticated
  using (bucket_id = 'pf-catalogo' and (storage.foldername(name))[1] = piefirme_app.org_id()::text and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo());

-- 5) Cola de URLs de fotografía por producto
create table if not exists piefirme.producto_foto_urls (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  producto_id      uuid not null references piefirme.productos(id) on delete cascade,
  url              text not null check (url ~* '^https?://' and length(url) <= 2000),
  estado           text not null default 'pendiente' check (estado in ('pendiente', 'cargada', 'error')),
  error            text,
  imagen_id        uuid references piefirme.producto_imagenes(id) on delete set null,
  capturado_por    uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  procesado_en     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists producto_foto_urls_uq on piefirme.producto_foto_urls (producto_id, url);
create index if not exists producto_foto_urls_org_idx on piefirme.producto_foto_urls (organizacion_id, estado, created_at);
drop trigger if exists t_upd on piefirme.producto_foto_urls;
create trigger t_upd before update on piefirme.producto_foto_urls for each row execute function piefirme_app.tocar_updated_at();
drop trigger if exists t_aud on piefirme.producto_foto_urls;
create trigger t_aud after insert or update or delete on piefirme.producto_foto_urls for each row execute function piefirme_app.auditar();

alter table piefirme.producto_foto_urls enable row level security;
drop policy if exists producto_foto_urls_sel on piefirme.producto_foto_urls;
drop policy if exists producto_foto_urls_ins on piefirme.producto_foto_urls;
drop policy if exists producto_foto_urls_upd on piefirme.producto_foto_urls;
drop policy if exists producto_foto_urls_del on piefirme.producto_foto_urls;
create policy producto_foto_urls_sel on piefirme.producto_foto_urls for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.puede_fotos_catalogo());
create policy producto_foto_urls_ins on piefirme.producto_foto_urls for insert to authenticated
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo()
              and exists (select 1 from piefirme.productos p where p.id = producto_id and p.organizacion_id = piefirme_app.org_id()));
create policy producto_foto_urls_upd on piefirme.producto_foto_urls for update to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.puede_fotos_catalogo())
  with check (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo());
create policy producto_foto_urls_del on piefirme.producto_foto_urls for delete to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.org_activa() and piefirme_app.puede_fotos_catalogo());
revoke all on piefirme.producto_foto_urls from public, anon;
grant select, insert, update, delete on piefirme.producto_foto_urls to authenticated;
grant all on piefirme.producto_foto_urls to service_role;

notify pgrst, 'reload schema';
