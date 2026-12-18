-- 486 · Motivo de descuento «Adulto mayor (INAPAM)» en el catálogo de motivos de todas las organizaciones (y en las nuevas).
create or replace function piefirme_app.ctl_sembrar_motivos(p_org uuid) returns void
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
begin
  insert into piefirme.ctl_motivo (organizacion_id, tipo, nombre, requiere_nota, orden) values
    (p_org, 'descuento', 'Cortesía de la casa', false, 10),
    (p_org, 'descuento', 'Promoción vigente', false, 20),
    (p_org, 'descuento', 'Cliente frecuente', false, 30),
    (p_org, 'descuento', 'Convenio o empresa', false, 40),
    (p_org, 'descuento', 'Adulto mayor (INAPAM)', false, 45),
    (p_org, 'descuento', 'Corrección de un error de precio', false, 50),
    (p_org, 'descuento', 'Otro (con nota)', true, 90),
    (p_org, 'cancelacion', 'Error de captura del cajero', false, 10),
    (p_org, 'cancelacion', 'El cliente se arrepintió', false, 20),
    (p_org, 'cancelacion', 'Producto equivocado', false, 30),
    (p_org, 'cancelacion', 'Producto con defecto', false, 40),
    (p_org, 'cancelacion', 'Cambio por otro producto', false, 50),
    (p_org, 'cancelacion', 'Otro (con nota)', true, 90)
  on conflict (organizacion_id, tipo, nombre) do nothing;
end $$;
select piefirme_app.ctl_sembrar_motivos(id) from piefirme.organizaciones;
