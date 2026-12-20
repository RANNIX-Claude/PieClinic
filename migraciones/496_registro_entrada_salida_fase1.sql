-- 496 · Registro de entrada y salida, FASE 1 (decisión del dueño, 2026-12-20; solo QA hasta confirmar).
-- Para qué: cada sucursal tiene ubicación y radio; el personal marca desde su celular con cuatro pasos
-- (entrada, salida a comer, regreso de comida, salida); el servidor pone la hora, valida la secuencia y decide
-- si la checada está dentro del radio; cada checada de celular queda sellada (bitácora de solo añadir).
-- ADITIVA: las checadas existentes (reloj, importación, alta manual, app de la 345) no cambian de comportamiento.
-- Depende de: 051 (checadas, sedes), 065 (checar), 345 (mi_jornada), 310 (sede de cobertura).
--
-- Decisiones por defecto (revisables, ver REGLAS_NEGOCIO.md):
--   · Fuera de zona: la checada SE GUARDA con fuera_de_zona = true (la alerta sale en fase 2), según el PDF.
--   · Sin ubicación, precisión GPS mala o sucursal sin coordenadas: se guarda con sin_ubicacion = true y sin distancia.
--   · Sin señal: la app guarda y envía después con diferida = true; la hora oficial sigue siendo la del servidor
--     al recibirla y la hora del teléfono queda en capturada_en.
--   · Radio por omisión 80 m; precisión máxima aceptada 100 m (ajustables por sucursal).

-- ── 1. Ubicación y radio por sucursal ──
alter table piefirme.sedes
  add column if not exists latitud            numeric(9,6)  check (latitud between -90 and 90),
  add column if not exists longitud           numeric(9,6)  check (longitud between -180 and 180),
  add column if not exists radio_geocerca_m   integer not null default 80  check (radio_geocerca_m between 20 and 1000),
  add column if not exists precision_gps_max_m integer not null default 100 check (precision_gps_max_m between 10 and 500);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sedes_ubicacion_completa') then
    alter table piefirme.sedes add constraint sedes_ubicacion_completa check ((latitud is null) = (longitud is null));
  end if;
end $$;

-- ── 2. Checadas: cuatro operaciones, orígenes nuevos y campos de ubicación / bitácora ──
alter table piefirme.checadas drop constraint if exists checadas_operacion_check;
alter table piefirme.checadas add constraint checadas_operacion_check
  check (operacion in ('entrada', 'salida', 'salida_comida', 'regreso_comida'));

alter table piefirme.checadas drop constraint if exists checadas_origen_check;
alter table piefirme.checadas add constraint checadas_origen_check
  check (origen in ('checador', 'app', 'importacion', 'manual', 'celular', 'kiosco'));

alter table piefirme.checadas
  add column if not exists latitud          numeric(9,6),
  add column if not exists longitud         numeric(9,6),
  add column if not exists precision_gps_m  numeric(8,1),
  add column if not exists distancia_m      numeric(10,1),
  add column if not exists sin_ubicacion    boolean not null default false,
  add column if not exists fuera_de_zona    boolean not null default false,
  add column if not exists diferida         boolean not null default false,
  add column if not exists capturada_en     timestamptz,
  add column if not exists sellada          boolean not null default false;

-- ── 3. Bitácora de solo añadir: una checada sellada no se edita ni se borra ──
-- Las checadas anteriores (sellada = false) siguen como estaban: las pruebas y la purga de semillas las borran.
create or replace function piefirme_app.checada_sellada() returns trigger
language plpgsql set search_path = piefirme, piefirme_app, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if old.sellada then raise exception 'la checada está sellada: la bitácora solo se añade (corrige con un registro nuevo)' using errcode = '42501'; end if;
    return old;
  end if;
  if old.sellada then raise exception 'la checada está sellada: la bitácora solo se añade (corrige con un registro nuevo)' using errcode = '42501'; end if;
  return new;
end $$;

drop trigger if exists t_checada_sellada on piefirme.checadas;
create trigger t_checada_sellada before update or delete on piefirme.checadas
  for each row execute function piefirme_app.checada_sellada();

-- ── 4. Distancia entre dos puntos (fórmula de Haversine, metros) ──
create or replace function piefirme_app.distancia_m(lat1 numeric, lon1 numeric, lat2 numeric, lon2 numeric) returns numeric
language sql immutable as $$
  select (2 * 6371000 * asin(sqrt(
           power(sin(radians((lat2 - lat1)::float8) / 2), 2)
         + cos(radians(lat1::float8)) * cos(radians(lat2::float8)) * power(sin(radians((lon2 - lon1)::float8) / 2), 2)
         )))::numeric
$$;

-- ── 5. Secuencia de marcajes del día ──
-- Entrada → (salida a comer → regreso de comida)? → salida. También se admite salida directa (sin comida).
create or replace function piefirme_app.checada_secuencia_valida(p_previas text[], p_operacion text) returns boolean
language sql immutable as $$
  select case
    when cardinality(p_previas) = 0 then p_operacion = 'entrada'
    when p_previas = array['entrada'] then p_operacion in ('salida_comida', 'salida')
    when p_previas = array['entrada', 'salida_comida'] then p_operacion = 'regreso_comida'
    when p_previas = array['entrada', 'salida_comida', 'regreso_comida'] then p_operacion = 'salida'
    else false
  end
$$;

-- ── 6. Registrar mi checada desde el celular (los cuatro pasos) ──
create or replace function piefirme.checada_celular_registrar(
  p_operacion text, p_latitud numeric default null, p_longitud numeric default null,
  p_precision_m numeric default null, p_capturada_en timestamptz default null, p_diferida boolean default false)
returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_emp piefirme.empleados%rowtype; v_est jsonb; v_sede uuid; v_sd piefirme.sedes%rowtype;
  v_hoy date; v_tz text; v_previas text[]; v_ahora timestamptz := date_trunc('second', now());
  v_dist numeric; v_sin boolean := false; v_fuera boolean := false; v_loc_ok boolean;
begin
  if auth.uid() is null then raise exception 'sin sesión' using errcode = '42501'; end if;
  if p_operacion not in ('entrada', 'salida', 'salida_comida', 'regreso_comida') then
    raise exception 'operación inválida' using errcode = 'PF400';
  end if;
  if not piefirme_app.org_activa() then raise exception 'la clínica está suspendida: no se puede registrar' using errcode = '42501'; end if;

  select * into v_emp from piefirme.empleados
   where perfil_id = auth.uid() and organizacion_id = piefirme_app.org_id() and estado = 'activo' limit 1;
  if not found then raise exception 'tu usuario no está ligado a un empleado activo: pide a Administración que lo ligue en RH' using errcode = 'PF404'; end if;

  v_est := piefirme.mi_jornada();
  v_sede := (v_est->>'sede_id')::uuid;
  if v_sede is null then raise exception 'no tienes sucursal asignada hoy: pide a Administración que la fije en RH' using errcode = 'PF404'; end if;
  v_hoy := (v_est->>'fecha')::date;

  select array_agg(operacion order by fecha_hora) into v_previas
    from piefirme.checadas where empleado_id = v_emp.id and fecha = v_hoy;
  v_previas := coalesce(v_previas, '{}');
  if not piefirme_app.checada_secuencia_valida(v_previas, p_operacion) then
    raise exception 'no puedes registrar «%» ahora (hoy llevas: %)', p_operacion,
      case when cardinality(v_previas) = 0 then 'ninguna' else array_to_string(v_previas, ', ') end
      using errcode = 'PF409';
  end if;

  select * into v_sd from piefirme.sedes where id = v_sede;

  -- Ubicación: solo cuenta si llegó, la precisión alcanza y la sucursal tiene coordenadas.
  v_loc_ok := p_latitud is not null and p_longitud is not null
              and (p_precision_m is null or p_precision_m <= v_sd.precision_gps_max_m)
              and v_sd.latitud is not null and v_sd.longitud is not null;
  if v_loc_ok then
    v_dist := round(piefirme_app.distancia_m(v_sd.latitud, v_sd.longitud, p_latitud, p_longitud), 1);
    v_fuera := v_dist > v_sd.radio_geocerca_m;
  else
    v_sin := true;
  end if;

  insert into piefirme.checadas (organizacion_id, sede_id, empleado_id, operacion, fecha_hora, origen, registrado_por,
                                 latitud, longitud, precision_gps_m, distancia_m, sin_ubicacion, fuera_de_zona,
                                 diferida, capturada_en, sellada)
  values (v_emp.organizacion_id, v_sede, v_emp.id, p_operacion, v_ahora, 'celular', auth.uid(),
          case when v_loc_ok then p_latitud end, case when v_loc_ok then p_longitud end,
          p_precision_m, case when v_loc_ok then v_dist end, v_sin, v_fuera,
          coalesce(p_diferida, false), p_capturada_en, true);

  perform piefirme.registrar_bitacora(p_operacion, 'checadas', v_emp.id::text,
    jsonb_build_object('origen', 'celular', 'fuera_de_zona', v_fuera, 'sin_ubicacion', v_sin, 'diferida', coalesce(p_diferida, false)), v_sede);

  return piefirme.mi_jornada();
end $$;

-- ── 7. Fijar la ubicación y el radio de una sucursal (solo administración) ──
create or replace function piefirme.sede_ubicacion_fijar(p_sede uuid, p_latitud numeric, p_longitud numeric,
  p_radio_m integer default 80, p_precision_max_m integer default 100)
returns piefirme.sedes
language plpgsql security definer set search_path = piefirme, piefirme_app, pg_temp as $$
declare v_sd piefirme.sedes%rowtype;
begin
  if auth.uid() is null or not piefirme_app.es_admin() then
    raise exception 'solo administración fija la ubicación de una sucursal' using errcode = '42501';
  end if;
  update piefirme.sedes set latitud = p_latitud, longitud = p_longitud,
         radio_geocerca_m = coalesce(p_radio_m, 80), precision_gps_max_m = coalesce(p_precision_max_m, 100), updated_at = now()
   where id = p_sede and organizacion_id = piefirme_app.org_id()
   returning * into v_sd;
  if not found then raise exception 'sucursal no encontrada' using errcode = 'PF404'; end if;
  perform piefirme.registrar_bitacora('sede_ubicacion', 'sedes', p_sede::text,
    jsonb_build_object('radio_m', v_sd.radio_geocerca_m, 'precision_max_m', v_sd.precision_gps_max_m), p_sede);
  return v_sd;
end $$;

revoke all on function piefirme.checada_celular_registrar(text, numeric, numeric, numeric, timestamptz, boolean),
                       piefirme.sede_ubicacion_fijar(uuid, numeric, numeric, integer, integer) from public, anon;
grant execute on function piefirme.checada_celular_registrar(text, numeric, numeric, numeric, timestamptz, boolean),
                         piefirme.sede_ubicacion_fijar(uuid, numeric, numeric, integer, integer) to authenticated;
revoke all on function piefirme_app.distancia_m(numeric, numeric, numeric, numeric), piefirme_app.checada_secuencia_valida(text[], text) from public, anon;

notify pgrst, 'reload schema';
