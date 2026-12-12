-- 373 · Tipos de producto PORTABLE: lo mismo que 371 + 372 (tabla, permisos, lista de arranque v2 y vista de conteos) SIN recrear
-- prp_productos. La 371 recrea esa vista a partir de la 331 (modelos y variantes); en las instancias que aún no tienen la 331 (desarrollo
-- de Pie Clinic, dic-2026) la 371 no entra, y el frontend ya no depende de esa vista: lee el tipo directo de productos.tipo_producto_id.
-- Idempotente: en una instancia que ya tiene 371–372 no cambia nada; cuando llegue la 331 a una instancia, 371 y 372 entran después sin conflicto.

create table if not exists piefirme.tipos_producto (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  nombre           text not null check (length(btrim(nombre)) > 0),
  palabras_clave   text[] not null default '{}',
  orden            integer not null default 0,
  activo           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists tipos_producto_nombre_uq on piefirme.tipos_producto (organizacion_id, lower(btrim(nombre)));
create index if not exists tipos_producto_org_idx on piefirme.tipos_producto (organizacion_id, activo, orden);
drop trigger if exists t_upd on piefirme.tipos_producto;
create trigger t_upd before update on piefirme.tipos_producto for each row execute function piefirme_app.tocar_updated_at();
drop trigger if exists t_aud on piefirme.tipos_producto;
create trigger t_aud after insert or update or delete on piefirme.tipos_producto for each row execute function piefirme_app.auditar();

alter table piefirme.productos add column if not exists tipo_producto_id uuid references piefirme.tipos_producto(id) on delete set null;
create index if not exists productos_tipo_producto_idx on piefirme.productos (organizacion_id, tipo_producto_id);

-- Todos los roles de clínica lo leen (es un filtro del catálogo); solo Administración lo edita. Borrar solo si ningún producto lo usa (si no, se desactiva).
select piefirme_app.c_politicas('tipos_producto',
  p_ver => array['administrador', 'podologo', 'operario', 'encargado', 'supervisor'],
  p_ins => array['administrador'], p_upd => array['administrador'], p_del => array['administrador'], p_sede => 'no',
  p_cond_del => 'not exists (select 1 from piefirme.productos p where p.tipo_producto_id = id)');
revoke all on piefirme.tipos_producto from public, anon;
grant select, insert, update, delete on piefirme.tipos_producto to authenticated;
grant all on piefirme.tipos_producto to service_role;

create or replace function piefirme.tipos_producto_sugeridos() returns integer
language plpgsql security invoker set search_path = piefirme, piefirme_app, public as $$
declare v_org uuid := piefirme_app.org_id(); n integer;
begin
  if v_org is null or piefirme_app.rol()::text <> 'administrador' then raise exception 'Solo Administración puede cargar los tipos de producto'; end if;
  insert into piefirme.tipos_producto (organizacion_id, nombre, palabras_clave, orden)
  select v_org, t.nombre, t.palabras, t.orden
    from (values
      ('Silla de ruedas', array['silla de ruedas', 'silla ruedas'], 1),
      ('Andadera', array['andadera', 'andador'], 2),
      ('Bastón', array['baston'], 3),
      ('Muleta', array['muleta'], 4),
      ('Faja', array['faja', 'cinturon lumbar', 'lumbar', 'sacrolumbar', 'abdominal'], 5),
      ('Collarín', array['collarin', 'cervical'], 6),
      ('Rodillera', array['rodillera'], 7),
      ('Tobillera', array['tobillera'], 8),
      ('Muñequera', array['muñequera', 'munequera'], 9),
      ('Codera', array['codera', 'epicondil'], 10),
      ('Hombrera / cabestrillo', array['hombrera', 'cabestrillo', 'inmovilizador de hombro'], 11),
      ('Férula', array['ferula'], 12),
      ('Media de compresión', array['media', 'pantimedia', 'calceta', 'calcetin', 'compresion', 'mmhg'], 13),
      ('Plantilla', array['plantilla'], 14),
      ('Calzado', array['zapato', 'calzado', 'sandalia', 'tenis', 'bota'], 15),
      ('Separador / corrector de dedos', array['separador', 'corrector de dedo', 'corrector de juanete', 'juanete', 'hallux', 'dedo'], 16),
      ('Talonera / almohadilla', array['talonera', 'almohadilla', 'metatarsal', 'taloneta'], 17),
      ('Auxiliar de baño', array['baño', 'bano', 'regadera', 'excusado', 'elevador', 'asiento para'], 18),
      ('Cojín', array['cojin', 'almohada'], 19),
      ('Cuidado del pie (cremas y lociones)', array['crema', 'locion', 'gel', 'spray', 'talco', 'antimicotico'], 20),
      ('Instrumental e insumo', array['gasa', 'venda', 'guante', 'alcohol', 'bisturi', 'fresa', 'pinza'], 21),
      ('Corrector de postura', array['corrector de postura', 'postura'], 22),
      ('Compresa frío / calor', array['compresa', 'terapia fria', 'frio caliente'], 23),
      ('Bota inmovilizadora (walker)', array['bota walker', 'walker', 'bota neumatica'], 24)
    ) as t(nombre, palabras, orden)
   where not exists (select 1 from piefirme.tipos_producto x where x.organizacion_id = v_org and lower(btrim(x.nombre)) = lower(t.nombre));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function piefirme.tipos_producto_sugeridos() from public, anon;
grant execute on function piefirme.tipos_producto_sugeridos() to authenticated;

update piefirme.tipos_producto set palabras_clave = array['media', 'pantimedia', 'calceta', 'calcetin', 'compresion', 'mmhg']
 where nombre = 'Media de compresión' and palabras_clave = array['media', 'pantimedia', 'calceta', 'compresion', 'mmhg'];
update piefirme.tipos_producto set palabras_clave = array['separador', 'corrector de dedo', 'corrector de juanete', 'juanete', 'hallux', 'dedo']
 where nombre = 'Separador / corrector de dedos' and palabras_clave = array['separador', 'corrector', 'juanete', 'hallux', 'dedo'];

-- Tipos con cuántos productos (activos y totales) para la pantalla de administración.
create or replace view piefirme.prp_tipos_producto with (security_invoker = true) as
select t.id, t.organizacion_id, t.nombre, t.palabras_clave, t.orden, t.activo, t.created_at, t.updated_at,
       (select count(*) from piefirme.productos p where p.tipo_producto_id = t.id) as productos,
       (select count(*) from piefirme.productos p where p.tipo_producto_id = t.id and p.estado <> 'pausado') as productos_activos
  from piefirme.tipos_producto t;
revoke all on piefirme.prp_tipos_producto from public, anon;
grant select on piefirme.prp_tipos_producto to authenticated;

notify pgrst, 'reload schema';
