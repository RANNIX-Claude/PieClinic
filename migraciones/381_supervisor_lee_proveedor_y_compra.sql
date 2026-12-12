-- 381 · Consulta completa de productos (dic-2026): la supervisora ve el PROVEEDOR (mayorista que lo vende) y el PRECIO DE COMPRA, igual que los propietarios.
-- Decisión del dueño: «precio de compra y precio de venta… estamos hablando de administrador y supervisor»; podólogo, operario y encargada no.
-- Solo LECTURA (la supervisora no da de alta proveedores ni cambia costos). Ajusta lo dejado en la 271, que excluía a la supervisora de proveedor_productos.
drop policy if exists proveedor_productos_sel_supervisor on piefirme.proveedor_productos;
create policy proveedor_productos_sel_supervisor on piefirme.proveedor_productos for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor());
drop policy if exists proveedores_sel_supervisor on piefirme.proveedores;
create policy proveedores_sel_supervisor on piefirme.proveedores for select to authenticated
  using (organizacion_id = piefirme_app.org_id() and piefirme_app.es_supervisor());
notify pgrst, 'reload schema';
