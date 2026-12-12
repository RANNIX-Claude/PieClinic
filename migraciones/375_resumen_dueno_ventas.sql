-- 375 · Resumen del dueño: ventas de un periodo (todas las sucursales) en una sola consulta.
-- Total vendido, piezas, productos vs servicios, por sucursal (con su meta de ingreso), por línea de producto o servicio y por forma de pago.
-- Solo administrador y supervisor (RLS por sede vía piefirme_app.sede_visible si existe; aquí se filtra por organización y se limita a las sedes del perfil).
-- Ventas = líneas de tickets cobrados (no «por cobrar» ni canceladas); monto = importe de la línea (con IVA, ya con descuento).

create or replace function piefirme.dueno_ventas_resumen(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_sedes uuid[];
        v_res jsonb;
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then raise exception 'periodo inválido' using errcode = '22023'; end if;
  -- el supervisor solo ve sus sucursales; el administrador, todas
  if v_rol = 'supervisor' then select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid(); end if;

  with l as (
    select v.id venta_id, v.sede_id, l.tipo, l.cantidad, l.importe, coalesce(sv.categoria, pr.categoria, 'Sin línea') linea,
           coalesce(sv.nombre, pr.nombre, l.descripcion, 'Sin nombre') concepto
      from piefirme.venta_lineas l
      join piefirme.ventas v on v.id = l.venta_id
      left join piefirme.servicios sv on sv.id = l.servicio_id
      left join piefirme.productos pr on pr.id = l.producto_id
     where v.organizacion_id = v_org and v.estado not in ('por_cobrar', 'cancelada')
       and (coalesce(v.cobrada_en, v.created_at) at time zone 'America/Mexico_City')::date between p_desde and p_hasta
       and (v_sedes is null or v.sede_id = any (v_sedes))),
  pg as (
    select v.sede_id, p.metodo, p.monto
      from piefirme.pagos p join piefirme.ventas v on v.id = p.venta_id
     where v.organizacion_id = v_org and v.estado not in ('por_cobrar', 'cancelada')
       and (coalesce(v.cobrada_en, p.created_at) at time zone 'America/Mexico_City')::date between p_desde and p_hasta
       and (v_sedes is null or v.sede_id = any (v_sedes)))
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'total', coalesce((select sum(importe) from l), 0),
    'piezas', coalesce((select sum(cantidad) from l), 0),
    'tickets', (select count(distinct venta_id) from l),
    'productos', jsonb_build_object('piezas', coalesce((select sum(cantidad) from l where tipo = 'producto'), 0), 'monto', coalesce((select sum(importe) from l where tipo = 'producto'), 0)),
    'servicios', jsonb_build_object('piezas', coalesce((select sum(cantidad) from l where tipo <> 'producto'), 0), 'monto', coalesce((select sum(importe) from l where tipo <> 'producto'), 0)),
    'por_sede', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('sede_id', s.id, 'sede', s.nombre,
               'monto', coalesce(sum(l.importe), 0), 'piezas', coalesce(sum(l.cantidad), 0), 'tickets', count(distinct l.venta_id),
               'productos_monto', coalesce(sum(l.importe) filter (where l.tipo = 'producto'), 0), 'servicios_monto', coalesce(sum(l.importe) filter (where l.tipo <> 'producto'), 0),
               'meta', (select sum(m.meta_ingreso) from piefirme.metas m where m.organizacion_id = v_org and m.ambito = 'sede' and m.sede_id = s.id and m.desde <= p_hasta and m.hasta >= p_desde)) x
          from piefirme.sedes s left join l on l.sede_id = s.id
         where s.organizacion_id = v_org and (v_sedes is null or s.id = any (v_sedes)) and coalesce(s.activa, true)
         group by s.id, s.nombre) t), '[]'::jsonb),
    'por_linea', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('linea', linea, 'tipo', case when bool_or(tipo = 'producto') then 'producto' else 'servicio' end, 'monto', sum(importe), 'piezas', sum(cantidad)) x
          from l group by linea) t), '[]'::jsonb),
    'por_pago', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('metodo', metodo, 'monto', sum(monto)) x from pg group by metodo) t), '[]'::jsonb))
  into v_res;
  return v_res;
end $$;
revoke all on function piefirme.dueno_ventas_resumen(date, date) from public, anon;
grant execute on function piefirme.dueno_ventas_resumen(date, date) to authenticated;
notify pgrst, 'reload schema';
