-- 570 · Logo del proveedor en el catálogo (pedido del dueño, 2026-12-24): se ve en Proveedores, en su expediente y en Compras realizadas.
-- El archivo va al bucket privado de logos (pf-logos, 2 MB, PNG/JPG/WebP): <organizacion_id>/proveedores/<archivo>. Lo lee toda la clínica y lo escribe
-- solo administración: las políticas de la migración 058 ya lo cubren. La vista agrega la columna AL FINAL (mismas columnas de la 322).
alter table piefirme.proveedores add column if not exists logo_path text;
comment on column piefirme.proveedores.logo_path is 'Logo del proveedor: ruta en el bucket de logos (<organizacion_id>/proveedores/<archivo>)';

create or replace view piefirme.prp_proveedores with (security_invoker = true) as
 select p.id, p.organizacion_id, p.clave, p.nombre, p.razon_social, p.rfc, p.categoria, p.es_laboratorio, p.activo,
        case when p.activo then 'Activo'::text else 'Inactivo'::text end as estatus,
        p.telefono, p.email, p.contacto, p.condiciones_pago, p.dias_credito, p.dias_entrega, p.notas, p.alias, p.created_at,
        case when b.clabe is null then null::text else repeat('•'::text, 14) || right(b.clabe, 4) end as clabe_enmascarada,
        p.whatsapp_grupo, p.whatsapp_contacto, p.anticipo_pct, p.pedidos_tipos, p.logo_path
   from piefirme.proveedores p left join piefirme.proveedores_bancarios b on b.proveedor_id = p.id;
notify pgrst, 'reload schema';
