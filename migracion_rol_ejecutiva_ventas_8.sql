-- =====================================================================
-- Paso 8 del rol Ejecutiva de Ventas (León): lleva su venta completa.
--
-- Igual que la Asesora de Ventas, pero solo en León:
--   Cotizar        ya se puede crear el contrato pre-aprobado (antes la base lo rechazaba
--                  y la cotización quedaba a medias).
--   Cotizaciones   ve, acepta y borra solo las que ella hizo.
--   Contratos      prepara, sube y aprueba los suyos.
--   Nuevo cliente  liga su contrato y marca ocupada la oficina.
--
-- Las políticas se AGREGAN; no se toca ninguna de los demás roles. Usa
-- public.centros_ejecutiva_ventas() de migracion_rol_ejecutiva_ventas_2.sql.
-- Es seguro volver a correrlo. Para revertir, ver el final.
-- =====================================================================

begin;

-- ------------------------------------------------------------- contratos
drop policy if exists "contratos_ejecutiva_ventas_insert" on public.contratos;
create policy "contratos_ejecutiva_ventas_insert" on public.contratos
  for insert to authenticated
  with check (public.mi_rol()::text = 'ejecutiva_ventas' and centro = any (public.centros_ejecutiva_ventas()));

drop policy if exists "contratos_ejecutiva_ventas_update" on public.contratos;
create policy "contratos_ejecutiva_ventas_update" on public.contratos
  for update to authenticated
  using (public.mi_rol()::text = 'ejecutiva_ventas' and centro = any (public.centros_ejecutiva_ventas()))
  with check (public.mi_rol()::text = 'ejecutiva_ventas' and centro = any (public.centros_ejecutiva_ventas()));

drop policy if exists "contrato_adicionales_ejecutiva_ventas" on public.contrato_adicionales;
create policy "contrato_adicionales_ejecutiva_ventas" on public.contrato_adicionales
  for all to authenticated
  using (
    public.mi_rol()::text = 'ejecutiva_ventas'
    and exists (select 1 from public.contratos c
                where c.id = contrato_adicionales.contrato_id
                  and c.centro = any (public.centros_ejecutiva_ventas()))
  )
  with check (
    public.mi_rol()::text = 'ejecutiva_ventas'
    and exists (select 1 from public.contratos c
                where c.id = contrato_adicionales.contrato_id
                  and c.centro = any (public.centros_ejecutiva_ventas()))
  );

-- -------------------------------------------------------------- oficinas
-- Al dar de alta al cliente se marca ocupada su oficina.
drop policy if exists "oficinas_ejecutiva_ventas_update" on public.oficinas;
create policy "oficinas_ejecutiva_ventas_update" on public.oficinas
  for update to authenticated
  using (public.mi_rol()::text = 'ejecutiva_ventas' and centro = any (public.centros_ejecutiva_ventas()))
  with check (public.mi_rol()::text = 'ejecutiva_ventas' and centro = any (public.centros_ejecutiva_ventas()));

-- ---------------------------------------------------------- cotizaciones
-- RESTRICTIVA: se suma como candado a las que ya tiene. A los demás roles no les cambia nada.
drop policy if exists "cotizaciones_ejecutiva_ventas_solo_las_suyas" on public.cotizaciones;
create policy "cotizaciones_ejecutiva_ventas_solo_las_suyas" on public.cotizaciones
  as restrictive
  for all to authenticated
  using (coalesce(public.mi_rol()::text, '') <> 'ejecutiva_ventas' or registrado_por = auth.uid())
  with check (coalesce(public.mi_rol()::text, '') <> 'ejecutiva_ventas' or registrado_por = auth.uid());

-- ------------------------------------------- archivos de sus contratos
drop policy if exists "contratos_storage_ejecutiva_ventas_select" on storage.objects;
create policy "contratos_storage_ejecutiva_ventas_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'contratos' and public.mi_rol()::text = 'ejecutiva_ventas');

drop policy if exists "contratos_storage_ejecutiva_ventas_insert" on storage.objects;
create policy "contratos_storage_ejecutiva_ventas_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'contratos' and public.mi_rol()::text = 'ejecutiva_ventas');

commit;

-- Revisión: deben salir 7 filas.
select tablename, policyname, cmd
  from pg_policies
 where policyname in (
   'contratos_ejecutiva_ventas_insert', 'contratos_ejecutiva_ventas_update',
   'contrato_adicionales_ejecutiva_ventas', 'oficinas_ejecutiva_ventas_update',
   'cotizaciones_ejecutiva_ventas_solo_las_suyas',
   'contratos_storage_ejecutiva_ventas_select', 'contratos_storage_ejecutiva_ventas_insert')
 order by tablename, policyname;

-- Revertir:
-- drop policy if exists "contratos_ejecutiva_ventas_insert" on public.contratos;
-- drop policy if exists "contratos_ejecutiva_ventas_update" on public.contratos;
-- drop policy if exists "contrato_adicionales_ejecutiva_ventas" on public.contrato_adicionales;
-- drop policy if exists "oficinas_ejecutiva_ventas_update" on public.oficinas;
-- drop policy if exists "cotizaciones_ejecutiva_ventas_solo_las_suyas" on public.cotizaciones;
-- drop policy if exists "contratos_storage_ejecutiva_ventas_select" on storage.objects;
-- drop policy if exists "contratos_storage_ejecutiva_ventas_insert" on storage.objects;
