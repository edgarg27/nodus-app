-- =====================================================================
-- Ventas (rol "ventas") puede subir al almacenamiento los archivos de sus
-- contratos: la versión modificada y la versión firmada.
--
-- Las políticas se AGREGAN (no se toca ninguna existente). No le da permiso de
-- borrar archivos. Es seguro volver a correrlo. Para revertir, ver el final.
-- =====================================================================

begin;

drop policy if exists "contratos_storage_ventas_select" on storage.objects;
create policy "contratos_storage_ventas_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'contratos' and public.mi_rol()::text = 'ventas');

drop policy if exists "contratos_storage_ventas_insert" on storage.objects;
create policy "contratos_storage_ventas_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'contratos' and public.mi_rol()::text = 'ventas');

commit;

-- Revisión (deben salir 2 filas):
select policyname, cmd from pg_policies
 where schemaname = 'storage' and policyname like 'contratos_storage_ventas%';

-- Revertir:
-- drop policy if exists "contratos_storage_ventas_select" on storage.objects;
-- drop policy if exists "contratos_storage_ventas_insert" on storage.objects;
