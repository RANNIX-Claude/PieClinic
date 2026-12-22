-- 530 · COMUNICACIÓN: chat entre usuarios, mensajes internos y pantallas con falla (pedido del dueño, 2026-12-22). Completa las tablas de la 070, que nunca tuvieron pantalla.
--   · TODO se opera por funciones com_* / correo_* (security definer): validan sesión, pertenencia y clínica activa. Se QUITA la escritura directa a las tablas:
--     con las políticas de la 070 quien creaba un chat directo podía meter a un tercero, y el autor podía mover su mensaje a otra conversación.
--   · Participan todos los roles activos de la clínica, incluidos supervisor e inventarista (este sin políticas sobre tablas, como en invm_*).
--   · Canales (toda la clínica, sucursal, puesto): los crea Administración y sus miembros se actualizan solos al cambiar rol, sucursales o estado del usuario.
--   · Lectura por marca de agua (com_hilo_miembros.leido_hasta) en lugar de una fila por mensaje y persona.
--   · Adjuntos en el bucket privado pf-mensajes: solo los abre quien participa en la conversación o recibió el mensaje.
-- Un chat DIRECTO solo lo leen sus dos participantes, tampoco Administración. Depende de: 070, 071, 336, 350–352.
set search_path = piefirme, piefirme_app, extensions;

-- ───────────────────────────── esquema ─────────────────────────────
alter table piefirme.com_hilos drop constraint if exists com_hilos_tipo_check;
alter table piefirme.com_hilos add constraint com_hilos_tipo_check check (tipo in ('directo', 'grupo', 'sucursal', 'rol', 'todos'));
alter table piefirme.com_hilos add column if not exists rol_destino text;
alter table piefirme.com_hilos add column if not exists solo_avisos boolean not null default false;   -- solo escriben los administradores del hilo
alter table piefirme.com_hilos add column if not exists archivado boolean not null default false;
alter table piefirme.com_hilos add column if not exists clave_directo text;                            -- «menor:mayor» de los dos perfiles: un solo chat por pareja
alter table piefirme.com_hilo_miembros add column if not exists fijado boolean not null default false;
alter table piefirme.com_hilo_miembros add column if not exists leido_hasta timestamptz not null default now();
alter table piefirme.com_mensajes add column if not exists responde_a_id uuid references piefirme.com_mensajes(id) on delete set null;
alter table piefirme.com_mensajes add column if not exists eliminado_en timestamptz;
alter table piefirme.com_mensajes drop constraint if exists com_mensajes_texto_check;
alter table piefirme.com_mensajes add constraint com_mensajes_texto_check
  check (length(texto) <= 5000 and (length(texto) > 0 or eliminado_en is not null or adjuntos <> '[]'::jsonb));
alter table piefirme.correos_internos add column if not exists conversacion_id uuid;
alter table piefirme.correos_internos add column if not exists borrador_para jsonb;                    -- {para:[…], cc:[…]} mientras es borrador
create index if not exists correos_internos_conversacion on piefirme.correos_internos (conversacion_id);

-- lo que ya existía
update piefirme.com_hilos set rol_destino = case cargo when 'podologo' then 'podologo' when 'recepcion' then 'operario' end where tipo = 'rol' and rol_destino is null;
update piefirme.com_hilo_miembros m
   set leido_hasta = coalesce((select max(x.created_at) from piefirme.com_mensajes x
                                 join piefirme.com_mensaje_lecturas l on l.mensaje_id = x.id and l.perfil_id = m.perfil_id where x.hilo_id = m.hilo_id), 'epoch');
with d as (
  select h.id, h.organizacion_id, min(m.perfil_id::text) || ':' || max(m.perfil_id::text) as clave,
         row_number() over (partition by h.organizacion_id, min(m.perfil_id::text), max(m.perfil_id::text) order by h.created_at, h.id) as n
    from piefirme.com_hilos h join piefirme.com_hilo_miembros m on m.hilo_id = h.id
   where h.tipo = 'directo' group by h.id, h.organizacion_id having count(*) = 2)
update piefirme.com_hilos h set clave_directo = d.clave from d where d.id = h.id and d.n = 1;
with recursive r as (
  select id, id as raiz from piefirme.correos_internos where respuesta_a_id is null
  union all select c.id, r.raiz from piefirme.correos_internos c join r on c.respuesta_a_id = r.id)
update piefirme.correos_internos c set conversacion_id = r.raiz from r where r.id = c.id and c.conversacion_id is null;

create unique index if not exists com_hilos_directo_uk on piefirme.com_hilos (organizacion_id, clave_directo) where clave_directo is not null;
create unique index if not exists com_hilos_sucursal_uk on piefirme.com_hilos (organizacion_id, sede_id) where tipo = 'sucursal' and not archivado and sede_id is not null;
create unique index if not exists com_hilos_rol_uk on piefirme.com_hilos (organizacion_id, rol_destino) where tipo = 'rol' and not archivado and rol_destino is not null;
create unique index if not exists com_hilos_todos_uk on piefirme.com_hilos (organizacion_id) where tipo = 'todos' and not archivado;

-- ───────────────────────────── cierre de la escritura directa ─────────────────────────────
create or replace function piefirme_app.puede_ver_hilo(p_hilo uuid) returns boolean
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select exists (select 1 from piefirme.com_hilos h
                  where h.id = p_hilo and h.organizacion_id = piefirme_app.org_id()
                    and (exists (select 1 from piefirme.com_hilo_miembros m where m.hilo_id = h.id and m.perfil_id = auth.uid())
                         or (h.tipo <> 'directo' and piefirme_app.es_admin())))
$$;
do $$
declare r text[] := array['administrador', 'podologo', 'operario', 'encargado', 'supervisor']; n text[] := array[]::text[];
begin
  perform piefirme_app.c_politicas('com_hilos', p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no', p_cond_ver => 'piefirme_app.puede_ver_hilo(id)');
  perform piefirme_app.c_politicas('com_hilo_miembros', p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no', p_cond_ver => 'piefirme_app.puede_ver_hilo(hilo_id)');
  perform piefirme_app.c_politicas('com_mensajes', p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no', p_cond_ver => 'piefirme_app.puede_ver_hilo(hilo_id)');
  perform piefirme_app.c_politicas('com_mensaje_lecturas', p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no',
    p_cond_ver => 'exists (select 1 from piefirme.com_mensajes m where m.id = mensaje_id)');
  perform piefirme_app.c_politicas('correos_internos', p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no',
    p_cond_ver => 'de_perfil_id = auth.uid() or piefirme_app.es_destinatario(id)');
  perform piefirme_app.c_politicas('correo_destinatarios', p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no',
    p_cond_ver => '(perfil_id = auth.uid() and piefirme_app.es_destinatario(correo_id)) or piefirme_app.es_remitente(correo_id)');
end $$;
revoke insert, update, delete on piefirme.com_hilos, piefirme.com_hilo_miembros, piefirme.com_mensajes, piefirme.com_mensaje_lecturas,
  piefirme.correos_internos, piefirme.correo_destinatarios from authenticated, anon;

-- las vistas de la 071 cuentan ahora con la marca de agua
create or replace view piefirme.prp_com_hilos with (security_invoker = true) as
select h.id, h.organizacion_id, h.tipo, h.sede_id, h.cargo, h.creado_por, h.ultimo_mensaje_en,
       coalesce(h.nombre, otros.nombres) as titulo,
       (select count(*) from piefirme.com_hilo_miembros m where m.hilo_id = h.id)::int as miembros,
       um.texto as ultimo_texto, um.autor_id as ultimo_autor_id,
       (select count(*) from piefirme.com_mensajes m join piefirme.com_hilo_miembros yo on yo.hilo_id = m.hilo_id and yo.perfil_id = auth.uid()
         where m.hilo_id = h.id and m.autor_id <> auth.uid() and m.eliminado_en is null and m.created_at > yo.leido_hasta)::int as no_leidos
  from piefirme.com_hilos h
  left join lateral (
    select string_agg(trim(concat_ws(' ', p.nombre, p.apellidos)), ', ' order by p.nombre) as nombres
      from piefirme.com_hilo_miembros m join piefirme.perfiles p on p.id = m.perfil_id
     where m.hilo_id = h.id and m.perfil_id <> auth.uid()) otros on true
  left join lateral (
    select m.texto, m.autor_id from piefirme.com_mensajes m where m.hilo_id = h.id order by m.created_at desc limit 1) um on true;
create or replace view piefirme.prp_com_mensajes with (security_invoker = true) as
select m.id, m.organizacion_id, m.hilo_id, m.autor_id, trim(concat_ws(' ', p.nombre, p.apellidos)) as autor_nombre, p.cargo as autor_cargo,
       m.texto, m.adjuntos, m.editado_en, m.created_at,
       (m.autor_id = auth.uid()) as es_mio,
       exists (select 1 from piefirme.com_hilo_miembros x where x.hilo_id = m.hilo_id and x.perfil_id = auth.uid() and x.leido_hasta >= m.created_at) as leido_por_mi,
       (select count(*) from piefirme.com_hilo_miembros x where x.hilo_id = m.hilo_id and x.perfil_id <> m.autor_id and x.leido_hasta >= m.created_at)::int as lecturas
  from piefirme.com_mensajes m
  join piefirme.perfiles p on p.id = m.autor_id;

-- ───────────────────────────── ayudas internas ─────────────────────────────
create or replace function piefirme_app.com_sesion(p_escribir boolean default false) returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  if auth.uid() is null or piefirme_app.org_id() is null then raise exception 'inicia sesión para continuar' using errcode = '42501'; end if;
  if p_escribir and not piefirme_app.org_activa() then raise exception 'la clínica está en solo lectura' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create or replace function piefirme_app.com_nombre(p piefirme.perfiles) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$ select coalesce(nullif(btrim(concat_ws(' ', p.nombre, p.apellidos)), ''), 'Usuario') $$;

create or replace function piefirme_app.com_norm(p text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$ select translate(lower(coalesce(p, '')), 'áéíóúüñ', 'aeiouun') $$;

-- ¿a este perfil le toca este canal?
create or replace function piefirme_app.com_en_sede(p piefirme.perfiles, p_sede uuid) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case when p.rol::text = 'inventarista' and p.inv_sede_id is not null then p.inv_sede_id = p_sede
              else cardinality(p.sedes) = 0 or p_sede = any (p.sedes) end
$$;
create or replace function piefirme_app.com_corresponde(h piefirme.com_hilos, p piefirme.perfiles) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select p.activo and p.organizacion_id = h.organizacion_id and case h.tipo
    when 'todos' then true
    when 'sucursal' then piefirme_app.com_en_sede(p, h.sede_id)
    when 'rol' then p.rol::text = h.rol_destino or p.rol::text = 'administrador'
    else false end
$$;
-- pone al día los miembros automáticos: de un canal, de un perfil, o de ambos
create or replace function piefirme_app.com_sincronizar(p_hilo uuid default null, p_perfil uuid default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  delete from piefirme.com_hilo_miembros m using piefirme.com_hilos h, piefirme.perfiles p
   where h.id = m.hilo_id and p.id = m.perfil_id and (p_hilo is null or h.id = p_hilo) and (p_perfil is null or p.id = p_perfil)
     and (h.tipo = 'todos' or (h.tipo = 'sucursal' and h.sede_id is not null) or (h.tipo = 'rol' and h.rol_destino is not null))
     and not piefirme_app.com_corresponde(h, p);
  insert into piefirme.com_hilo_miembros (organizacion_id, hilo_id, perfil_id, rol_en_hilo)
  select h.organizacion_id, h.id, p.id, case when p.rol::text = 'administrador' then 'admin' else 'miembro' end
    from piefirme.com_hilos h join piefirme.perfiles p on p.organizacion_id = h.organizacion_id
   where (p_hilo is null or h.id = p_hilo) and (p_perfil is null or p.id = p_perfil) and not h.archivado
     and (h.tipo = 'todos' or (h.tipo = 'sucursal' and h.sede_id is not null) or (h.tipo = 'rol' and h.rol_destino is not null))
     and piefirme_app.com_corresponde(h, p)
  on conflict (hilo_id, perfil_id) do update set rol_en_hilo = excluded.rol_en_hilo where com_hilo_miembros.rol_en_hilo <> excluded.rol_en_hilo;
end $$;
create or replace function piefirme_app.com_perfil_aiu() returns trigger
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  perform piefirme_app.com_sincronizar(null, new.id);
  return null;
end $$;
drop trigger if exists t_com_canales on piefirme.perfiles;
create trigger t_com_canales after insert or update of rol, sedes, activo, inv_sede_id on piefirme.perfiles for each row execute function piefirme_app.com_perfil_aiu();

-- miembro de la conversación (o error)
create or replace function piefirme_app.com_exigir_miembro(p_hilo uuid) returns piefirme.com_hilos
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare h piefirme.com_hilos;
begin
  select x.* into h from piefirme.com_hilos x join piefirme.com_hilo_miembros m on m.hilo_id = x.id and m.perfil_id = auth.uid()
   where x.id = p_hilo and x.organizacion_id = piefirme_app.org_id() and not x.archivado;
  if not found then raise exception 'no perteneces a esta conversación' using errcode = '42501'; end if;
  return h;
end $$;
create or replace function piefirme_app.com_administra(p_hilo uuid) returns boolean
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select piefirme_app.es_admin() or exists (select 1 from piefirme.com_hilo_miembros m where m.hilo_id = p_hilo and m.perfil_id = auth.uid() and m.rol_en_hilo = 'admin')
$$;
-- ¿puede escribir aquí? null = sí; si no, el motivo
create or replace function piefirme_app.com_bloqueo(h piefirme.com_hilos) returns text
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select case
    when not piefirme_app.org_activa() then 'La clínica está en solo lectura.'
    when h.solo_avisos and not piefirme_app.com_administra(h.id) then 'Canal de avisos: solo escribe Administración.'
    when h.tipo = 'directo' and not exists (select 1 from piefirme.com_hilo_miembros m join piefirme.perfiles p on p.id = m.perfil_id
                                             where m.hilo_id = h.id and m.perfil_id <> auth.uid() and p.activo) then 'Esta persona ya no está activa.'
  end
$$;
-- adjuntos: hasta 5, con ruta dentro de la carpeta que toca; solo se guardan los campos conocidos
create or replace function piefirme_app.com_adjuntos(p jsonb, p_carpetas text[]) returns jsonb
language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare a jsonb; v jsonb := '[]'::jsonb;
begin
  if p is null or p = 'null'::jsonb then return v; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 5 then raise exception 'se admiten hasta 5 archivos por mensaje' using errcode = '22023'; end if;
  for a in select * from jsonb_array_elements(p) loop
    if a ->> 'path' is null or a ->> 'path' ~ '\.\.' or not exists (select 1 from unnest(p_carpetas) c where starts_with(a ->> 'path', c)) then
      raise exception 'archivo adjunto no válido' using errcode = '22023';
    end if;
    v := v || jsonb_build_array(jsonb_build_object('path', a ->> 'path', 'nombre', left(coalesce(nullif(btrim(a ->> 'nombre'), ''), 'archivo'), 200),
                                                   'mime', left(coalesce(a ->> 'mime', ''), 100), 'bytes', coalesce((a -> 'bytes'), '0'::jsonb)));
  end loop;
  return v;
end $$;

-- ───────────────────────────── directorio ─────────────────────────────
create or replace function piefirme.com_directorio() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  perform piefirme_app.com_sesion();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', piefirme_app.com_nombre(p), 'rol', p.rol::text,
             'sedes', case when p.rol::text = 'inventarista' and p.inv_sede_id is not null then array[p.inv_sede_id] else p.sedes end) order by piefirme_app.com_nombre(p), p.id)
    from piefirme.perfiles p where p.organizacion_id = piefirme_app.org_id() and p.activo and p.id <> auth.uid()), '[]'::jsonb);
end $$;

-- ───────────────────────────── chat: lectura ─────────────────────────────
create or replace function piefirme.com_conversaciones() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion();
begin
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.fijado desc, x.actividad desc) from (
    select h.id, h.tipo, h.sede_id, h.rol_destino, h.solo_avisos, m.fijado, m.silenciado, m.leido_hasta,
           coalesce(case when h.tipo = 'directo' then otro.nombre else h.nombre end, 'Conversación') as titulo, otro.id as otro_id, otro.rol as otro_rol,
           (select count(*) from piefirme.com_hilo_miembros z where z.hilo_id = h.id)::int as miembros,
           (h.tipo <> 'directo' and piefirme_app.com_administra(h.id)) as administro, piefirme_app.com_bloqueo(h) as bloqueo,
           coalesce(h.ultimo_mensaje_en, h.created_at) as actividad, u.ultimo,
           (select count(*) from piefirme.com_mensajes n where n.hilo_id = h.id and n.autor_id <> yo and n.eliminado_en is null and n.created_at > m.leido_hasta)::int as no_leidos
      from piefirme.com_hilo_miembros m
      join piefirme.com_hilos h on h.id = m.hilo_id and h.organizacion_id = piefirme_app.org_id() and not h.archivado
      left join lateral (select p.id, piefirme_app.com_nombre(p) as nombre, p.rol::text as rol from piefirme.com_hilo_miembros o join piefirme.perfiles p on p.id = o.perfil_id
                          where h.tipo = 'directo' and o.hilo_id = h.id and o.perfil_id <> yo limit 1) otro on true
      left join lateral (select jsonb_build_object('texto', left(c.texto, 140), 'autor_id', c.autor_id, 'autor', p.nombre, 'en', c.created_at,
                                  'adjuntos', jsonb_array_length(c.adjuntos), 'eliminado', c.eliminado_en is not null) as ultimo
                           from piefirme.com_mensajes c join piefirme.perfiles p on p.id = c.autor_id where c.hilo_id = h.id order by c.created_at desc, c.id desc limit 1) u on true
     where m.perfil_id = yo and (h.tipo <> 'directo' or h.ultimo_mensaje_en is not null or h.creado_por = yo)) x), '[]'::jsonb);
end $$;

-- mensajes de una conversación: los p_limite más recientes (o anteriores a p_antes), en orden cronológico, con sus miembros
create or replace function piefirme.com_leer(p_hilo uuid, p_antes timestamptz default null, p_limite int default 60) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); h piefirme.com_hilos := piefirme_app.com_exigir_miembro(p_hilo); v_lim int := least(greatest(coalesce(p_limite, 60), 1), 200); v jsonb; n int;
begin
  select coalesce(jsonb_agg(to_jsonb(x) order by x.en, x.id) filter (where x.pos <= v_lim), '[]'::jsonb), count(*) into v, n from (
    select c.id, c.autor_id, piefirme_app.com_nombre(p) as autor, p.rol::text as autor_rol, c.texto, c.adjuntos, c.created_at as en, c.editado_en,
           c.eliminado_en is not null as eliminado, c.autor_id = yo as mio,
           case when r.id is not null then jsonb_build_object('id', r.id, 'autor', piefirme_app.com_nombre(rp), 'texto', left(r.texto, 160),
                                                              'eliminado', r.eliminado_en is not null, 'adjuntos', jsonb_array_length(r.adjuntos)) end as responde_a,
           row_number() over (order by c.created_at desc, c.id desc) as pos
      from piefirme.com_mensajes c
      join piefirme.perfiles p on p.id = c.autor_id
      left join piefirme.com_mensajes r on r.id = c.responde_a_id
      left join piefirme.perfiles rp on rp.id = r.autor_id
     where c.hilo_id = p_hilo and (p_antes is null or c.created_at < p_antes)
     order by c.created_at desc, c.id desc limit v_lim + 1) x;
  return jsonb_build_object('mensajes', v, 'hay_mas', n > v_lim, 'bloqueo', piefirme_app.com_bloqueo(h),
    'miembros', (select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', piefirme_app.com_nombre(p), 'rol', p.rol::text, 'activo', p.activo, 'admin', m.rol_en_hilo = 'admin',
                                                     'leido_hasta', m.leido_hasta) order by piefirme_app.com_nombre(p), p.id)
                   from piefirme.com_hilo_miembros m join piefirme.perfiles p on p.id = m.perfil_id where m.hilo_id = p_hilo));
end $$;

create or replace function piefirme.com_marcar_leido(p_hilo uuid, p_hasta timestamptz) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  perform piefirme_app.com_sesion();
  update piefirme.com_hilo_miembros set leido_hasta = least(p_hasta, clock_timestamp())
   where hilo_id = p_hilo and perfil_id = auth.uid() and organizacion_id = piefirme_app.org_id() and leido_hasta < least(p_hasta, clock_timestamp());
end $$;

create or replace function piefirme.com_buscar(p_texto text) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); q text := piefirme_app.com_norm(btrim(p_texto));
begin
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.en desc) from (
    select c.id, c.hilo_id, c.texto, c.created_at as en, piefirme_app.com_nombre(p) as autor
      from piefirme.com_mensajes c join piefirme.com_hilo_miembros m on m.hilo_id = c.hilo_id and m.perfil_id = yo
      join piefirme.com_hilos h on h.id = c.hilo_id and not h.archivado and h.organizacion_id = piefirme_app.org_id()
      join piefirme.perfiles p on p.id = c.autor_id
     where c.eliminado_en is null and strpos(piefirme_app.com_norm(c.texto), q) > 0
     order by c.created_at desc limit 40) x), '[]'::jsonb);
end $$;

-- contadores del encabezado (los chats silenciados no cuentan) y el último mensaje sin leer para el aviso
create or replace function piefirme.com_pendientes() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); v_chat int; v_ultimo jsonb; v_correo int; v_uc jsonb; v_fallas int; v_uf jsonb;
begin
  select count(*)::int, (array_agg(jsonb_build_object('id', c.id, 'hilo_id', c.hilo_id, 'autor', piefirme_app.com_nombre(p), 'canal', case when h.tipo <> 'directo' then h.nombre end,
                                                      'texto', left(c.texto, 120)) order by c.created_at desc))[1]
    into v_chat, v_ultimo
    from piefirme.com_hilo_miembros m join piefirme.com_hilos h on h.id = m.hilo_id and not h.archivado
    join piefirme.com_mensajes c on c.hilo_id = m.hilo_id and c.created_at > m.leido_hasta and c.autor_id <> yo and c.eliminado_en is null
    join piefirme.perfiles p on p.id = c.autor_id
   where m.perfil_id = yo and not m.silenciado and m.organizacion_id = piefirme_app.org_id();
  select count(*)::int, (array_agg(jsonb_build_object('id', c.id, 'autor', piefirme_app.com_nombre(p), 'texto', c.asunto) order by c.enviado_en desc))[1]
    into v_correo, v_uc
    from piefirme.correo_destinatarios d join piefirme.correos_internos c on c.id = d.correo_id and not c.borrador join piefirme.perfiles p on p.id = c.de_perfil_id
   where d.perfil_id = yo and d.organizacion_id = piefirme_app.org_id() and d.leido_en is null and not d.archivado and d.eliminado_en is null;
  -- fallas sin resolver que esta persona no ha visto (reportadas por alguien más)
  select count(*)::int, (array_agg(jsonb_build_object('id', f.id, 'autor', piefirme_app.com_nombre(p), 'texto', f.pantalla) order by f.created_at desc))[1]
    into v_fallas, v_uf
    from piefirme.fallas_pantalla f join piefirme.perfiles p on p.id = f.reportada_por
   where f.organizacion_id = piefirme_app.org_id() and f.estado <> 'resuelta' and f.reportada_por <> yo
     and f.created_at > coalesce((select visto_hasta from piefirme.falla_vistas where perfil_id = yo), 'epoch');
  return jsonb_build_object('chat', v_chat, 'mensajes', v_correo, 'fallas', v_fallas, 'ultimo_chat', v_ultimo, 'ultimo_mensaje', v_uc, 'ultima_falla', v_uf);
end $$;

-- ───────────────────────────── chat: escritura ─────────────────────────────
-- p_id lo genera el celular o la computadora: si se reintenta por mala señal, el mensaje no se duplica.
create or replace function piefirme.com_enviar(p_hilo uuid, p_id uuid, p_texto text, p_adjuntos jsonb default '[]', p_responde_a uuid default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); h piefirme.com_hilos := piefirme_app.com_exigir_miembro(p_hilo); v_txt text := btrim(coalesce(p_texto, ''), E' \n\r\t');
        v_adj jsonb; v_b text := piefirme_app.com_bloqueo(h); m piefirme.com_mensajes;
begin
  if v_b is not null then raise exception '%', v_b using errcode = '42501'; end if;
  v_adj := piefirme_app.com_adjuntos(p_adjuntos, array[h.organizacion_id || '/chat/' || p_hilo || '/']);
  if v_txt = '' and v_adj = '[]'::jsonb then raise exception 'escribe un mensaje o adjunta un archivo' using errcode = '22023'; end if;
  if length(v_txt) > 5000 then raise exception 'el mensaje es demasiado largo (máximo 5,000 caracteres)' using errcode = '22023'; end if;
  if p_responde_a is not null and not exists (select 1 from piefirme.com_mensajes where id = p_responde_a and hilo_id = p_hilo) then
    raise exception 'el mensaje al que respondes no es de esta conversación' using errcode = '22023';
  end if;
  insert into piefirme.com_mensajes (id, organizacion_id, hilo_id, autor_id, texto, adjuntos, responde_a_id, created_at)
  values (coalesce(p_id, gen_random_uuid()), h.organizacion_id, p_hilo, yo, v_txt, v_adj, p_responde_a, clock_timestamp())
  on conflict (id) do nothing returning * into m;
  if not found then
    select * into m from piefirme.com_mensajes where id = p_id and autor_id = yo and hilo_id = p_hilo;
    if not found then raise exception 'no se pudo enviar el mensaje; intenta de nuevo' using errcode = 'PF409'; end if;
  end if;
  return jsonb_build_object('id', m.id, 'en', m.created_at);
end $$;

create or replace function piefirme.com_editar(p_mensaje uuid, p_texto text) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); m piefirme.com_mensajes; v_txt text := btrim(coalesce(p_texto, ''), E' \n\r\t');
begin
  select * into m from piefirme.com_mensajes where id = p_mensaje and autor_id = yo and eliminado_en is null;
  if not found then raise exception 'solo puedes editar tus propios mensajes' using errcode = '42501'; end if;
  perform piefirme_app.com_exigir_miembro(m.hilo_id);
  if m.created_at < clock_timestamp() - interval '15 minutes' then raise exception 'ya pasaron 15 minutos: el mensaje no se puede editar' using errcode = 'PF409'; end if;
  if length(v_txt) > 5000 or (v_txt = '' and m.adjuntos = '[]'::jsonb) then raise exception 'el mensaje no puede quedar vacío ni pasar de 5,000 caracteres' using errcode = '22023'; end if;
  update piefirme.com_mensajes set texto = v_txt, editado_en = clock_timestamp() where id = p_mensaje and texto <> v_txt;
end $$;

-- borra el contenido y deja la marca «mensaje eliminado». El autor, o quien administra un grupo o canal (queda en bitácora). Devuelve las rutas de sus archivos.
create or replace function piefirme.com_eliminar(p_mensaje uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); m piefirme.com_mensajes; h piefirme.com_hilos;
begin
  select * into m from piefirme.com_mensajes where id = p_mensaje and organizacion_id = piefirme_app.org_id();
  if not found then raise exception 'el mensaje no existe' using errcode = 'PF404'; end if;
  h := piefirme_app.com_exigir_miembro(m.hilo_id);
  if m.autor_id <> yo and (h.tipo = 'directo' or not piefirme_app.com_administra(h.id)) then raise exception 'solo puedes eliminar tus propios mensajes' using errcode = '42501'; end if;
  if m.eliminado_en is not null then return '[]'::jsonb; end if;
  update piefirme.com_mensajes set texto = '', adjuntos = '[]'::jsonb, eliminado_en = clock_timestamp() where id = p_mensaje;
  if m.autor_id <> yo then
    insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
    values (h.organizacion_id, yo, 'eliminar', 'com_mensajes', p_mensaje::text, jsonb_build_object('conversacion', h.nombre, 'autor_id', m.autor_id));
  end if;
  return m.adjuntos;
end $$;

create or replace function piefirme.com_directo(p_perfil uuid) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); o uuid := piefirme_app.org_id(); v_clave text; v uuid;
begin
  if p_perfil is null or p_perfil = yo or not exists (select 1 from piefirme.perfiles where id = p_perfil and organizacion_id = o and activo) then
    raise exception 'elige con quién quieres hablar' using errcode = '22023';
  end if;
  v_clave := least(yo::text, p_perfil::text) || ':' || greatest(yo::text, p_perfil::text);
  insert into piefirme.com_hilos (organizacion_id, tipo, creado_por, clave_directo) values (o, 'directo', yo, v_clave)
  on conflict (organizacion_id, clave_directo) where clave_directo is not null do nothing returning id into v;
  if v is null then return (select id from piefirme.com_hilos where organizacion_id = o and clave_directo = v_clave); end if;
  insert into piefirme.com_hilo_miembros (organizacion_id, hilo_id, perfil_id) values (o, v, yo), (o, v, p_perfil);
  return v;
end $$;

create or replace function piefirme.com_grupo_crear(p_nombre text, p_miembros uuid[], p_solo_avisos boolean default false) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); o uuid := piefirme_app.org_id(); v uuid; v_nom text := btrim(coalesce(p_nombre, '')); v_m uuid[];
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor', 'encargado') then raise exception 'los grupos los crean Administración, supervisión o la encargada de sucursal' using errcode = '42501'; end if;
  if length(v_nom) not between 2 and 80 then raise exception 'ponle nombre al grupo (2 a 80 letras)' using errcode = '22023'; end if;
  select coalesce(array_agg(id), '{}') into v_m from piefirme.perfiles where organizacion_id = o and activo and id = any (coalesce(p_miembros, '{}')) and id <> yo;
  if cardinality(v_m) < 2 then raise exception 'un grupo necesita al menos dos personas además de ti' using errcode = '22023'; end if;
  insert into piefirme.com_hilos (organizacion_id, tipo, nombre, creado_por, solo_avisos) values (o, 'grupo', v_nom, yo, coalesce(p_solo_avisos, false)) returning id into v;
  insert into piefirme.com_hilo_miembros (organizacion_id, hilo_id, perfil_id, rol_en_hilo) select o, v, x, case when x = yo then 'admin' else 'miembro' end from unnest(v_m || yo) x;
  return v;
end $$;

create or replace function piefirme.com_canal_crear(p_tipo text, p_sede uuid default null, p_rol text default null, p_solo_avisos boolean default false) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); o uuid := piefirme_app.org_id(); v uuid; v_nom text;
begin
  if not piefirme_app.es_admin() then raise exception 'los canales los crea Administración' using errcode = '42501'; end if;
  if p_tipo = 'todos' then v_nom := 'Toda la clínica';
  elsif p_tipo = 'sucursal' then select 'Sucursal ' || nombre into v_nom from piefirme.sedes where id = p_sede and organizacion_id = o and activa;
  elsif p_tipo = 'rol' then v_nom := case p_rol when 'podologo' then 'Podólogos' when 'operario' then 'Operarios' when 'encargado' then 'Encargados de sucursal'
                                                when 'supervisor' then 'Supervisores' when 'inventarista' then 'Inventaristas' when 'administrador' then 'Administración' end;
  end if;
  if v_nom is null then raise exception 'elige una sucursal o un puesto válido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('com_canal' || o::text, 530));
  select id into v from piefirme.com_hilos where organizacion_id = o and tipo = p_tipo and not archivado
     and (p_tipo = 'todos' or (p_tipo = 'sucursal' and sede_id = p_sede) or (p_tipo = 'rol' and rol_destino = p_rol));
  if v is null then
    insert into piefirme.com_hilos (organizacion_id, tipo, nombre, sede_id, rol_destino, creado_por, solo_avisos)
    values (o, p_tipo, v_nom, case when p_tipo = 'sucursal' then p_sede end, case when p_tipo = 'rol' then p_rol end, yo, coalesce(p_solo_avisos, false)) returning id into v;
    insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle) values (o, yo, 'crear', 'com_hilos', v::text, jsonb_build_object('canal', v_nom));
  end if;
  perform piefirme_app.com_sincronizar(v, null);
  return v;
end $$;

-- nombre, modo avisos y miembros (los de un canal son automáticos). Quien administra el grupo o Administración de la clínica si participa.
create or replace function piefirme.com_grupo_editar(p_hilo uuid, p_nombre text default null, p_solo_avisos boolean default null, p_agregar uuid[] default '{}', p_quitar uuid[] default '{}') returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); h piefirme.com_hilos := piefirme_app.com_exigir_miembro(p_hilo); v_nom text := btrim(coalesce(p_nombre, h.nombre));
begin
  if h.tipo = 'directo' or not piefirme_app.com_administra(p_hilo) then raise exception 'no administras esta conversación' using errcode = '42501'; end if;
  if length(v_nom) not between 2 and 80 then raise exception 'ponle nombre al grupo (2 a 80 letras)' using errcode = '22023'; end if;
  if h.tipo <> 'grupo' and cardinality(coalesce(p_agregar, '{}') || coalesce(p_quitar, '{}')) > 0 then
    raise exception 'los miembros de un canal se actualizan solos según sucursal y puesto' using errcode = '22023';
  end if;
  if yo = any (coalesce(p_quitar, '{}')) then raise exception 'para dejar el grupo usa «Salir del grupo»' using errcode = '22023'; end if;
  update piefirme.com_hilos set nombre = v_nom, solo_avisos = coalesce(p_solo_avisos, solo_avisos) where id = p_hilo;
  delete from piefirme.com_hilo_miembros where hilo_id = p_hilo and perfil_id = any (coalesce(p_quitar, '{}'));
  insert into piefirme.com_hilo_miembros (organizacion_id, hilo_id, perfil_id)
  select h.organizacion_id, p_hilo, p.id from piefirme.perfiles p where p.organizacion_id = h.organizacion_id and p.activo and p.id = any (coalesce(p_agregar, '{}'))
  on conflict (hilo_id, perfil_id) do nothing;
end $$;

create or replace function piefirme.com_preferencias(p_hilo uuid, p_fijado boolean default null, p_silenciado boolean default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  perform piefirme_app.com_sesion(); perform piefirme_app.com_exigir_miembro(p_hilo);
  update piefirme.com_hilo_miembros set fijado = coalesce(p_fijado, fijado), silenciado = coalesce(p_silenciado, silenciado) where hilo_id = p_hilo and perfil_id = auth.uid();
end $$;

create or replace function piefirme.com_salir(p_hilo uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); h piefirme.com_hilos := piefirme_app.com_exigir_miembro(p_hilo);
begin
  if h.tipo <> 'grupo' then raise exception 'solo se puede salir de un grupo; un canal o un chat se puede silenciar' using errcode = '22023'; end if;
  delete from piefirme.com_hilo_miembros where hilo_id = p_hilo and perfil_id = yo;
  if not exists (select 1 from piefirme.com_hilo_miembros where hilo_id = p_hilo) then
    update piefirme.com_hilos set archivado = true where id = p_hilo;
  elsif not exists (select 1 from piefirme.com_hilo_miembros where hilo_id = p_hilo and rol_en_hilo = 'admin') then
    update piefirme.com_hilo_miembros set rol_en_hilo = 'admin' where id = (select id from piefirme.com_hilo_miembros where hilo_id = p_hilo order by unido_en, id limit 1);
  end if;
end $$;

-- cierra un grupo o canal: deja de verse; los mensajes se conservan en la base
create or replace function piefirme.com_archivar(p_hilo uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); h piefirme.com_hilos := piefirme_app.com_exigir_miembro(p_hilo);
begin
  if h.tipo = 'directo' or not piefirme_app.com_administra(p_hilo) then raise exception 'no administras esta conversación' using errcode = '42501'; end if;
  update piefirme.com_hilos set archivado = true where id = p_hilo;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (h.organizacion_id, yo, 'actualizar', 'com_hilos', p_hilo::text, jsonb_build_object('cambio', 'archivado', 'conversacion', h.nombre));
end $$;

-- ───────────────────────────── mensajes internos (con asunto) ─────────────────────────────
-- destinatarios: ids de perfil o grupos «todos», «sede:<id>», «rol:<rol>». Administración: todos; supervisor y encargada: sus sucursales.
create or replace function piefirme_app.correo_expandir(p_tokens text[]) returns uuid[]
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare o uuid := piefirme_app.org_id(); r text := piefirme_app.rol()::text; t text; v uuid[] := '{}'; v_sede uuid;
begin
  foreach t in array coalesce(p_tokens, '{}') loop
    if t = 'todos' or t like 'rol:%' then
      if r <> 'administrador' then raise exception 'solo Administración escribe a toda la clínica o a un puesto completo' using errcode = '42501'; end if;
      v := v || array(select id from piefirme.perfiles where organizacion_id = o and activo and id <> auth.uid() and (t = 'todos' or rol::text = substr(t, 5)));
    elsif t ~ '^sede:[0-9a-f-]{36}$' then
      v_sede := substr(t, 6)::uuid;
      if r not in ('administrador', 'supervisor', 'encargado') or not piefirme_app.puede_sede(v_sede) then raise exception 'solo puedes escribir a grupos de tu sucursal' using errcode = '42501'; end if;
      v := v || array(select p.id from piefirme.perfiles p where p.organizacion_id = o and p.activo and p.id <> auth.uid() and piefirme_app.com_en_sede(p, v_sede));
    elsif t ~ '^[0-9a-f-]{36}$' then
      if not exists (select 1 from piefirme.perfiles where id = t::uuid and organizacion_id = o and activo) then raise exception 'uno de los destinatarios ya no está activo' using errcode = '22023'; end if;
      v := v || t::uuid;
    else raise exception 'destinatario no válido' using errcode = '22023';
    end if;
  end loop;
  return array(select distinct x from unnest(v) x);
end $$;

create or replace function piefirme_app.correo_visible(p_correo uuid) returns boolean
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select piefirme_app.es_remitente(p_correo) or piefirme_app.es_destinatario(p_correo)
$$;

create or replace function piefirme.correo_guardar(p_id uuid, p_para text[], p_cc text[], p_asunto text, p_cuerpo text, p_adjuntos jsonb default '[]',
  p_respuesta_a uuid default null, p_borrador boolean default false) returns uuid
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); o uuid := piefirme_app.org_id(); v uuid := coalesce(p_id, gen_random_uuid()); c piefirme.correos_internos;
        v_para uuid[]; v_cc uuid[]; v_adj jsonb; v_as text := btrim(coalesce(p_asunto, '')); v_conv uuid; v_b boolean := coalesce(p_borrador, false); v_dirs text[];
begin
  select * into c from piefirme.correos_internos where id = v;
  if found then
    if c.de_perfil_id <> yo then raise exception 'este mensaje no es tuyo' using errcode = '42501'; end if;
    if not c.borrador then return v; end if;   -- reintento de un envío que ya entró
  end if;
  if p_respuesta_a is not null then
    if not piefirme_app.correo_visible(p_respuesta_a) then raise exception 'no tienes acceso al mensaje que respondes' using errcode = '42501'; end if;
    select coalesce(conversacion_id, id) into v_conv from piefirme.correos_internos where id = p_respuesta_a;
  end if;
  v_adj := piefirme_app.com_adjuntos(p_adjuntos, array[o || '/correo/' || yo || '/']);
  if length(v_as) > 300 or length(coalesce(p_cuerpo, '')) > 50000 then raise exception 'el asunto o el mensaje es demasiado largo' using errcode = '22023'; end if;
  if not v_b then
    if v_as = '' then raise exception 'escribe el asunto' using errcode = '22023'; end if;
    if btrim(coalesce(p_cuerpo, '')) = '' and v_adj = '[]'::jsonb then raise exception 'escribe el mensaje' using errcode = '22023'; end if;
    v_para := piefirme_app.correo_expandir(p_para);
    v_cc := array(select x from unnest(piefirme_app.correo_expandir(p_cc)) x where x <> all (v_para));
    if cardinality(v_para) = 0 then raise exception 'elige al menos un destinatario' using errcode = '22023'; end if;
  end if;
  insert into piefirme.correos_internos as t (id, organizacion_id, de_perfil_id, asunto, cuerpo, adjuntos, respuesta_a_id, conversacion_id, borrador, borrador_para, enviado_en)
  values (v, o, yo, coalesce(nullif(v_as, ''), '(sin asunto)'), coalesce(p_cuerpo, ''), v_adj, p_respuesta_a, coalesce(v_conv, v), v_b,
          case when v_b then jsonb_build_object('para', to_jsonb(coalesce(p_para, '{}')), 'cc', to_jsonb(coalesce(p_cc, '{}'))) end, case when not v_b then clock_timestamp() end)
  on conflict (id) do update set asunto = excluded.asunto, cuerpo = excluded.cuerpo, adjuntos = excluded.adjuntos, respuesta_a_id = excluded.respuesta_a_id,
     conversacion_id = excluded.conversacion_id, borrador = excluded.borrador, borrador_para = excluded.borrador_para, enviado_en = excluded.enviado_en
   where t.de_perfil_id = yo and t.borrador;
  if not v_b then
    insert into piefirme.correo_destinatarios (organizacion_id, correo_id, perfil_id, tipo)
    select o, v, x, 'para' from unnest(v_para) x union all select o, v, x, 'cc' from unnest(v_cc) x
    on conflict (correo_id, perfil_id) do nothing;
  end if;
  return v;
end $$;

create or replace function piefirme.correo_lista(p_carpeta text default 'entrada', p_buscar text default null, p_limite int default 50, p_desde int default 0) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); o uuid := piefirme_app.org_id(); q text := piefirme_app.com_norm(btrim(coalesce(p_buscar, ''))); v_lim int := least(greatest(coalesce(p_limite, 50), 1), 100); v jsonb; n int;
begin
  if p_carpeta not in ('entrada', 'destacados', 'archivados', 'papelera', 'enviados', 'borradores') then raise exception 'carpeta no válida' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) - 'pos' order by x.pos) filter (where x.pos <= v_lim), '[]'::jsonb), count(*) into v, n from (
    select z.*, row_number() over (order by z.en desc, z.id) as pos from (
      select c.id, c.conversacion_id, c.asunto, left(regexp_replace(c.cuerpo, '\s+', ' ', 'g'), 160) as extracto, piefirme_app.com_nombre(p) as persona, c.enviado_en as en,
             d.leido_en is null as no_leido, d.destacado, jsonb_array_length(c.adjuntos) as adjuntos, null::int as destinatarios, null::int as leidos
        from piefirme.correo_destinatarios d join piefirme.correos_internos c on c.id = d.correo_id and not c.borrador join piefirme.perfiles p on p.id = c.de_perfil_id
       where d.perfil_id = yo and d.organizacion_id = o
         and case p_carpeta when 'entrada' then not d.archivado and d.eliminado_en is null when 'destacados' then d.destacado and d.eliminado_en is null
                            when 'archivados' then d.archivado and d.eliminado_en is null when 'papelera' then d.eliminado_en is not null else false end
         and (q = '' or strpos(piefirme_app.com_norm(c.asunto || ' ' || c.cuerpo || ' ' || piefirme_app.com_nombre(p)), q) > 0)
      union all
      select c.id, c.conversacion_id, c.asunto, left(regexp_replace(c.cuerpo, '\s+', ' ', 'g'), 160), coalesce(t.nombres, '(sin destinatarios)'), coalesce(c.enviado_en, c.updated_at),
             false, false, jsonb_array_length(c.adjuntos), t.n, t.leidos
        from piefirme.correos_internos c
        left join lateral (select string_agg(piefirme_app.com_nombre(p), ', ' order by d.tipo desc, p.nombre) as nombres, count(*)::int as n, count(d.leido_en)::int as leidos
                             from piefirme.correo_destinatarios d join piefirme.perfiles p on p.id = d.perfil_id where d.correo_id = c.id) t on true
       where c.de_perfil_id = yo and c.organizacion_id = o and ((p_carpeta = 'enviados' and not c.borrador) or (p_carpeta = 'borradores' and c.borrador))
         and (q = '' or strpos(piefirme_app.com_norm(c.asunto || ' ' || c.cuerpo || ' ' || coalesce(t.nombres, '')), q) > 0)) z
     order by z.en desc, z.id limit v_lim + 1 offset greatest(coalesce(p_desde, 0), 0)) x;
  return jsonb_build_object('filas', v, 'hay_mas', n > v_lim);
end $$;

-- abre un mensaje con toda la conversación que la persona puede ver y lo marca leído. El acuse (quién leyó) solo lo ve quien envió.
create or replace function piefirme.correo_abrir(p_id uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); v_conv uuid; v_b boolean;
begin
  if not piefirme_app.correo_visible(p_id) then raise exception 'no tienes acceso a este mensaje' using errcode = '42501'; end if;
  select coalesce(conversacion_id, id), borrador into v_conv, v_b from piefirme.correos_internos where id = p_id;
  update piefirme.correo_destinatarios d set leido_en = clock_timestamp() from piefirme.correos_internos c
   where c.id = d.correo_id and coalesce(c.conversacion_id, c.id) = v_conv and not c.borrador and d.perfil_id = yo and d.leido_en is null;
  return (select jsonb_agg(jsonb_build_object('id', c.id, 'asunto', c.asunto, 'cuerpo', c.cuerpo, 'adjuntos', c.adjuntos, 'en', coalesce(c.enviado_en, c.updated_at), 'borrador', c.borrador,
             'borrador_para', c.borrador_para, 'respuesta_a_id', c.respuesta_a_id, 'de_id', c.de_perfil_id, 'de', piefirme_app.com_nombre(p), 'mio', c.de_perfil_id = yo,
             'mi_estado', (select jsonb_build_object('destacado', d.destacado, 'archivado', d.archivado, 'eliminado', d.eliminado_en is not null) from piefirme.correo_destinatarios d where d.correo_id = c.id and d.perfil_id = yo),
             'destinatarios', (select coalesce(jsonb_agg(jsonb_build_object('id', dp.id, 'nombre', piefirme_app.com_nombre(dp), 'tipo', d.tipo, 'activo', dp.activo,
                                        'leido_en', case when c.de_perfil_id = yo then d.leido_en end) order by d.tipo desc, dp.nombre, dp.id), '[]'::jsonb)
                                 from piefirme.correo_destinatarios d join piefirme.perfiles dp on dp.id = d.perfil_id where d.correo_id = c.id)) order by coalesce(c.enviado_en, c.updated_at), c.id)
    from piefirme.correos_internos c join piefirme.perfiles p on p.id = c.de_perfil_id
   where (case when v_b then c.id = p_id else coalesce(c.conversacion_id, c.id) = v_conv and not c.borrador end) and piefirme_app.correo_visible(c.id));
end $$;

create or replace function piefirme.correo_marcar(p_ids uuid[], p_accion text) returns int
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); n int;
begin
  if p_accion = 'descartar' then   -- un borrador se borra de verdad; un mensaje enviado no se puede retirar
    delete from piefirme.correos_internos where id = any (p_ids) and de_perfil_id = yo and borrador;
  elsif p_accion in ('leido', 'no_leido', 'destacar', 'no_destacar', 'archivar', 'desarchivar', 'eliminar', 'restaurar') then
    update piefirme.correo_destinatarios set
      leido_en = case p_accion when 'leido' then coalesce(leido_en, clock_timestamp()) when 'no_leido' then null else leido_en end,
      destacado = case p_accion when 'destacar' then true when 'no_destacar' then false else destacado end,
      archivado = case p_accion when 'archivar' then true when 'desarchivar' then false else archivado end,
      eliminado_en = case p_accion when 'eliminar' then clock_timestamp() when 'restaurar' then null else eliminado_en end
     where correo_id = any (p_ids) and perfil_id = yo and organizacion_id = piefirme_app.org_id();
  else raise exception 'acción no válida' using errcode = '22023';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────────────────────────── pantallas con falla ─────────────────────────────
-- Pedido del dueño (2026-12-22): cualquier usuario reporta la pantalla que le está fallando, con su captura; le aparece a TODOS y todos pueden comentar.
create table piefirme.fallas_pantalla (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  folio            int not null,
  pantalla         text not null check (length(pantalla) between 1 and 160),
  ruta             text check (length(ruta) <= 300),
  descripcion      text not null check (length(descripcion) between 1 and 3000),
  adjuntos         jsonb not null default '[]'::jsonb,
  sede_id          uuid references piefirme.sedes(id),
  dispositivo      text,
  version_app      text,
  detalle_tecnico  text,
  estado           text not null default 'abierta' check (estado in ('abierta', 'en_revision', 'resuelta')),
  solucion         text,
  reportada_por    uuid not null references piefirme.perfiles(id),
  resuelta_por     uuid references piefirme.perfiles(id),
  resuelta_en      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organizacion_id, folio)
);
create index on piefirme.fallas_pantalla (organizacion_id, estado, created_at desc);
create table piefirme.falla_comentarios (
  id               uuid primary key default gen_random_uuid(),
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  falla_id         uuid not null references piefirme.fallas_pantalla(id) on delete cascade,
  autor_id         uuid not null references piefirme.perfiles(id),
  texto            text not null default '',
  adjuntos         jsonb not null default '[]'::jsonb,
  cambio_estado    text,                                                -- el comentario que acompaña un cambio de estado
  created_at       timestamptz not null default now()
);
create index on piefirme.falla_comentarios (falla_id, created_at);
create table piefirme.falla_afectados (                                  -- «a mí también me pasa»
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  falla_id         uuid not null references piefirme.fallas_pantalla(id) on delete cascade,
  perfil_id        uuid not null references piefirme.perfiles(id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (falla_id, perfil_id)
);
create table piefirme.falla_vistas (                                     -- hasta dónde vio cada quien la lista
  perfil_id        uuid primary key references piefirme.perfiles(id) on delete cascade,
  organizacion_id  uuid not null references piefirme.organizaciones(id) on delete cascade,
  visto_hasta      timestamptz not null default now()
);
do $$
declare r text[] := array['administrador', 'podologo', 'operario', 'encargado', 'supervisor']; n text[] := array[]::text[]; t text;
begin
  foreach t in array array['fallas_pantalla', 'falla_comentarios', 'falla_afectados'] loop
    perform piefirme_app.c_politicas(t, p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no');
  end loop;
  perform piefirme_app.c_politicas('falla_vistas', p_ver => r, p_ins => n, p_upd => n, p_del => n, p_sede => 'no', p_cond_ver => 'perfil_id = auth.uid()');
end $$;
select piefirme_app.c_triggers('fallas_pantalla', false);
revoke insert, update, delete on piefirme.fallas_pantalla, piefirme.falla_comentarios, piefirme.falla_afectados, piefirme.falla_vistas from authenticated, anon;

create or replace function piefirme.falla_reportar(p_id uuid, p_pantalla text, p_ruta text, p_descripcion text, p_adjuntos jsonb default '[]', p_sede uuid default null,
  p_dispositivo text default null, p_version text default null, p_detalle text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); o uuid := piefirme_app.org_id(); f piefirme.fallas_pantalla;
begin
  if btrim(coalesce(p_pantalla, '')) = '' then raise exception 'indica qué pantalla está fallando' using errcode = '22023'; end if;
  if btrim(coalesce(p_descripcion, '')) = '' then raise exception 'describe qué está pasando' using errcode = '22023'; end if;
  if p_sede is not null and not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = o) then raise exception 'sucursal no válida' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('falla' || o::text, 530));   -- folio consecutivo; y un reintento no duplica
  select * into f from piefirme.fallas_pantalla where id = p_id and reportada_por = yo;
  if not found then
    insert into piefirme.fallas_pantalla (id, organizacion_id, folio, pantalla, ruta, descripcion, adjuntos, sede_id, dispositivo, version_app, detalle_tecnico, reportada_por, created_at)
    values (coalesce(p_id, gen_random_uuid()), o, (select coalesce(max(folio), 0) + 1 from piefirme.fallas_pantalla where organizacion_id = o), left(btrim(p_pantalla), 160), left(p_ruta, 300),
            left(btrim(p_descripcion), 3000), piefirme_app.com_adjuntos(p_adjuntos, array[o || '/falla/' || yo || '/']), p_sede, left(p_dispositivo, 200), left(p_version, 40), left(p_detalle, 4000), yo, clock_timestamp())
    returning * into f;
    insert into piefirme.falla_afectados (organizacion_id, falla_id, perfil_id) values (o, f.id, yo);
  end if;
  return jsonb_build_object('id', f.id, 'folio', f.folio);
end $$;

create or replace function piefirme.falla_lista(p_estado text default 'pendientes', p_limite int default 100) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); o uuid := piefirme_app.org_id(); v_visto timestamptz;
begin
  select visto_hasta into v_visto from piefirme.falla_vistas where perfil_id = yo;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.actividad desc) from (
    select f.id, f.folio, f.pantalla, f.ruta, f.descripcion, f.adjuntos, f.estado, f.created_at as en, s.nombre as sucursal, piefirme_app.com_nombre(p) as autor,
           (select count(*) from piefirme.falla_comentarios c where c.falla_id = f.id)::int as comentarios,
           (select count(*) from piefirme.falla_afectados a where a.falla_id = f.id)::int as afectados,
           greatest(f.created_at, (select max(c.created_at) from piefirme.falla_comentarios c where c.falla_id = f.id)) as actividad,
           (f.reportada_por <> yo and f.created_at > coalesce(v_visto, 'epoch')) as nueva
      from piefirme.fallas_pantalla f join piefirme.perfiles p on p.id = f.reportada_por left join piefirme.sedes s on s.id = f.sede_id
     where f.organizacion_id = o and (p_estado = 'todas' or (p_estado = 'pendientes' and f.estado <> 'resuelta') or f.estado = p_estado)
     order by actividad desc limit least(greatest(coalesce(p_limite, 100), 1), 300)) x), '[]'::jsonb);
end $$;

create or replace function piefirme.falla_abrir(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(); v jsonb;
begin
  select jsonb_build_object('id', f.id, 'folio', f.folio, 'pantalla', f.pantalla, 'ruta', f.ruta, 'descripcion', f.descripcion, 'adjuntos', f.adjuntos, 'estado', f.estado, 'solucion', f.solucion,
           'en', f.created_at, 'sucursal', s.nombre, 'dispositivo', f.dispositivo, 'version', f.version_app, 'detalle', case when piefirme_app.es_admin() then f.detalle_tecnico end,
           'autor', piefirme_app.com_nombre(p), 'mia', f.reportada_por = yo, 'resuelta_en', f.resuelta_en, 'resuelta_por', (select piefirme_app.com_nombre(r) from piefirme.perfiles r where r.id = f.resuelta_por),
           'puede_cambiar', piefirme_app.org_activa() and (piefirme_app.es_admin() or f.reportada_por = yo),
           'me_afecta', exists (select 1 from piefirme.falla_afectados a where a.falla_id = f.id and a.perfil_id = yo),
           'afectados', (select coalesce(jsonb_agg(piefirme_app.com_nombre(ap) order by a.created_at), '[]'::jsonb) from piefirme.falla_afectados a join piefirme.perfiles ap on ap.id = a.perfil_id where a.falla_id = f.id),
           'comentarios', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'autor', piefirme_app.com_nombre(cp), 'mio', c.autor_id = yo, 'texto', c.texto, 'adjuntos', c.adjuntos,
                                    'cambio_estado', c.cambio_estado, 'en', c.created_at) order by c.created_at, c.id), '[]'::jsonb)
                             from piefirme.falla_comentarios c join piefirme.perfiles cp on cp.id = c.autor_id where c.falla_id = f.id))
    into v from piefirme.fallas_pantalla f join piefirme.perfiles p on p.id = f.reportada_por left join piefirme.sedes s on s.id = f.sede_id
   where f.id = p_id and f.organizacion_id = piefirme_app.org_id();
  if v is null then raise exception 'esa falla no existe' using errcode = 'PF404'; end if;
  return v;
end $$;

create or replace function piefirme.falla_comentar(p_falla uuid, p_id uuid, p_texto text, p_adjuntos jsonb default '[]') returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); o uuid := piefirme_app.org_id(); v_adj jsonb; v_txt text := btrim(coalesce(p_texto, ''), E' \n\r\t');
begin
  if not exists (select 1 from piefirme.fallas_pantalla where id = p_falla and organizacion_id = o) then raise exception 'esa falla no existe' using errcode = 'PF404'; end if;
  v_adj := piefirme_app.com_adjuntos(p_adjuntos, array[o || '/falla/' || yo || '/']);
  if (v_txt = '' and v_adj = '[]'::jsonb) or length(v_txt) > 3000 then raise exception 'escribe un comentario (máximo 3,000 caracteres)' using errcode = '22023'; end if;
  insert into piefirme.falla_comentarios (id, organizacion_id, falla_id, autor_id, texto, adjuntos, created_at)
  values (coalesce(p_id, gen_random_uuid()), o, p_falla, yo, v_txt, v_adj, clock_timestamp()) on conflict (id) do nothing;
end $$;

create or replace function piefirme.falla_me_afecta(p_falla uuid, p_si boolean) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); o uuid := piefirme_app.org_id();
begin
  if not exists (select 1 from piefirme.fallas_pantalla where id = p_falla and organizacion_id = o) then raise exception 'esa falla no existe' using errcode = 'PF404'; end if;
  if p_si then insert into piefirme.falla_afectados (organizacion_id, falla_id, perfil_id) values (o, p_falla, yo) on conflict do nothing;
  else delete from piefirme.falla_afectados where falla_id = p_falla and perfil_id = yo; end if;
end $$;

-- Administración o quien la reportó. Resolver exige decir qué se hizo; queda como comentario a la vista de todos.
create or replace function piefirme.falla_estado(p_falla uuid, p_estado text, p_nota text default null) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion(true); f piefirme.fallas_pantalla; v_nota text := left(btrim(coalesce(p_nota, '')), 3000);
begin
  select * into f from piefirme.fallas_pantalla where id = p_falla and organizacion_id = piefirme_app.org_id() for update;
  if not found then raise exception 'esa falla no existe' using errcode = 'PF404'; end if;
  if not (piefirme_app.es_admin() or f.reportada_por = yo) then raise exception 'el estado lo cambia Administración o quien reportó la falla' using errcode = '42501'; end if;
  if p_estado is null or p_estado not in ('abierta', 'en_revision', 'resuelta') then raise exception 'estado no válido' using errcode = '22023'; end if;
  if p_estado = f.estado then return; end if;
  if p_estado = 'resuelta' and v_nota = '' then raise exception 'escribe cómo quedó resuelta' using errcode = '22023'; end if;
  update piefirme.fallas_pantalla set estado = p_estado, solucion = case when p_estado = 'resuelta' then v_nota end,
         resuelta_por = case when p_estado = 'resuelta' then yo end, resuelta_en = case when p_estado = 'resuelta' then clock_timestamp() end where id = p_falla;
  insert into piefirme.falla_comentarios (organizacion_id, falla_id, autor_id, texto, cambio_estado, created_at) values (f.organizacion_id, p_falla, yo, v_nota, p_estado, clock_timestamp());
end $$;

create or replace function piefirme.falla_vista() returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare yo uuid := piefirme_app.com_sesion();
begin
  insert into piefirme.falla_vistas (perfil_id, organizacion_id, visto_hasta) values (yo, piefirme_app.org_id(), clock_timestamp())
  on conflict (perfil_id) do update set visto_hasta = excluded.visto_hasta;
end $$;

-- ───────────────────────────── archivos adjuntos ─────────────────────────────
insert into storage.buckets (id, name, public) values ('pf-mensajes', 'pf-mensajes', false) on conflict (id) do update set public = false;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/csv'] where id = 'pf-mensajes';
  end if;
end $$;
-- <org>/chat/<conversación>/… (miembros) · <org>/correo/<autor>/… (autor y quienes recibieron un mensaje con ese archivo) · <org>/falla/<autor>/… (toda la clínica)
create or replace function piefirme_app.com_archivo(p_nombre text, p_subir boolean) returns boolean
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p text[] := string_to_array(p_nombre, '/'); o uuid := piefirme_app.org_id();
begin
  if auth.uid() is null or o is null or cardinality(p) <> 4 or p[1] <> o::text or p[3] !~ '^[0-9a-f-]{36}$' or (p_subir and not piefirme_app.org_activa()) then return false; end if;
  if p[2] = 'chat' then return piefirme_app.es_miembro_hilo(p[3]::uuid); end if;
  if p[2] = 'falla' then return not p_subir or p[3] = auth.uid()::text; end if;   -- las capturas de una falla las ve toda la clínica
  if p[2] <> 'correo' then return false; end if;
  return p[3] = auth.uid()::text or (not p_subir and exists (
    select 1 from piefirme.correo_destinatarios d join piefirme.correos_internos c on c.id = d.correo_id
     where d.perfil_id = auth.uid() and not c.borrador and c.de_perfil_id = p[3]::uuid and c.adjuntos @> jsonb_build_array(jsonb_build_object('path', p_nombre))));
end $$;
drop policy if exists pf_stg_msj_sel on storage.objects;
drop policy if exists pf_stg_msj_ins on storage.objects;
drop policy if exists pf_stg_msj_del on storage.objects;
create policy pf_stg_msj_sel on storage.objects for select to authenticated using (bucket_id = 'pf-mensajes' and piefirme_app.com_archivo(name, false));
create policy pf_stg_msj_ins on storage.objects for insert to authenticated with check (bucket_id = 'pf-mensajes' and piefirme_app.com_archivo(name, true));
create policy pf_stg_msj_del on storage.objects for delete to authenticated using (bucket_id = 'pf-mensajes' and owner = auth.uid() and piefirme_app.com_archivo(name, true));

-- ───────────────────────────── permisos ─────────────────────────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'piefirme' and p.proname in ('com_directorio', 'com_conversaciones', 'com_leer', 'com_marcar_leido', 'com_buscar', 'com_pendientes', 'com_enviar', 'com_editar', 'com_eliminar',
                     'com_directo', 'com_grupo_crear', 'com_canal_crear', 'com_grupo_editar', 'com_preferencias', 'com_salir', 'com_archivar', 'correo_guardar', 'correo_lista', 'correo_abrir', 'correo_marcar',
                     'falla_reportar', 'falla_lista', 'falla_abrir', 'falla_comentar', 'falla_me_afecta', 'falla_estado', 'falla_vista'))
               or (n.nspname = 'piefirme_app' and p.proname in ('com_sesion', 'com_nombre', 'com_norm', 'com_en_sede', 'com_corresponde', 'com_sincronizar', 'com_perfil_aiu', 'com_exigir_miembro', 'com_administra',
                     'com_bloqueo', 'com_adjuntos', 'com_archivo', 'correo_expandir', 'correo_visible', 'puede_ver_hilo')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.firma);
    if f.nspname = 'piefirme' or f.proname in ('com_archivo', 'puede_ver_hilo') then execute format('grant execute on function %s to authenticated', f.firma); end if;
  end loop;
end $$;

select piefirme_app.com_sincronizar();
notify pgrst, 'reload schema';
