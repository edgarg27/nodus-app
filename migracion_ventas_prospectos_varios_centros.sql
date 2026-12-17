-- =====================================================================
-- Asesora de Ventas (rol "ventas") que vende para varios centros.
--
-- Hasta ahora "ventas" solo podía trabajar prospectos (registrar, cambiar de
-- estatus, borrar, dar seguimiento) y cotizar en su propio centro
-- (migracion_rol_ventas_prospectos_cotizar.sql). Con esto, si la cuenta tiene
-- centros en centros_permitidos, puede hacer lo mismo en esos centros. Las cuentas de ventas sin centros_permitidos se
-- quedan igual que antes.
--
-- Las políticas se AGREGAN (no se toca ninguna existente). Usa
-- public.mi_rol() y public.mis_centros_permitidos(), que son SECURITY DEFINER.
-- Es seguro volver a correrlo. Para revertir, ver el bloque al final.
-- =====================================================================

begin;

-- ------------------------------------------------------------ prospectos
drop policy if exists "prospectos_ventas_varios_insert" on public.prospectos;
create policy "prospectos_ventas_varios_insert" on public.prospectos
  for insert to authenticated
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "prospectos_ventas_varios_update" on public.prospectos;
create policy "prospectos_ventas_varios_update" on public.prospectos
  for update to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()))
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "prospectos_ventas_varios_delete" on public.prospectos;
create policy "prospectos_ventas_varios_delete" on public.prospectos
  for delete to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

-- ------------------------------------------------ prospecto_actividades
drop policy if exists "prospecto_actividades_ventas_varios" on public.prospecto_actividades;
create policy "prospecto_actividades_ventas_varios" on public.prospecto_actividades
  for all to authenticated
  using (
    public.mi_rol()::text = 'ventas'
    and exists (select 1 from public.prospectos pr
                where pr.id = prospecto_actividades.prospecto_id
                  and pr.centro = any (public.mis_centros_permitidos()))
  )
  with check (
    public.mi_rol()::text = 'ventas'
    and exists (select 1 from public.prospectos pr
                where pr.id = prospecto_actividades.prospecto_id
                  and pr.centro = any (public.mis_centros_permitidos()))
  );

-- ------------------------------------------------------------------ tours
-- El seguimiento de tipo "Tour" crea, cambia o borra el tour ligado.
drop policy if exists "tours_ventas_varios" on public.tours;
create policy "tours_ventas_varios" on public.tours
  for all to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()))
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

-- ======================================================== Cotizar
-- cotizaciones_comerciales: ver, crear y actualizar las de sus centros.
drop policy if exists "cotizaciones_comerciales_ventas_varios" on public.cotizaciones_comerciales;
create policy "cotizaciones_comerciales_ventas_varios" on public.cotizaciones_comerciales
  for all to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()))
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

-- cotizaciones (sala de juntas / pantalla Cotizaciones).
drop policy if exists "cotizaciones_ventas_varios" on public.cotizaciones;
create policy "cotizaciones_ventas_varios" on public.cotizaciones
  for all to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()))
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

-- contratos: Cotizar crea el contrato pre-aprobado y renueva los de su centro.
drop policy if exists "contratos_ventas_varios_select" on public.contratos;
create policy "contratos_ventas_varios_select" on public.contratos
  for select to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "contratos_ventas_varios_insert" on public.contratos;
create policy "contratos_ventas_varios_insert" on public.contratos
  for insert to authenticated
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "contratos_ventas_varios_update" on public.contratos;
create policy "contratos_ventas_varios_update" on public.contratos
  for update to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()))
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

-- Adicionales que se guardan junto al contrato.
drop policy if exists "contrato_adicionales_ventas_varios" on public.contrato_adicionales;
create policy "contrato_adicionales_ventas_varios" on public.contrato_adicionales
  for all to authenticated
  using (
    public.mi_rol()::text = 'ventas'
    and exists (select 1 from public.contratos c
                where c.id = contrato_adicionales.contrato_id
                  and c.centro = any (public.mis_centros_permitidos()))
  )
  with check (
    public.mi_rol()::text = 'ventas'
    and exists (select 1 from public.contratos c
                where c.id = contrato_adicionales.contrato_id
                  and c.centro = any (public.mis_centros_permitidos()))
  );

-- Oficinas: al registrar desde Cotizar se marca la oficina como ocupada.
drop policy if exists "oficinas_ventas_varios_update" on public.oficinas;
create policy "oficinas_ventas_varios_update" on public.oficinas
  for update to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()))
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

-- Catálogos y precios que lee Cotizar.
drop policy if exists "paquetes_ventas_varios_select" on public.paquetes;
create policy "paquetes_ventas_varios_select" on public.paquetes
  for select to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "adicionales_catalogo_ventas_varios_select" on public.adicionales_catalogo;
create policy "adicionales_catalogo_ventas_varios_select" on public.adicionales_catalogo
  for select to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "precios_cotizacion_sala_ventas_varios_select" on public.precios_cotizacion_sala_juntas;
create policy "precios_cotizacion_sala_ventas_varios_select" on public.precios_cotizacion_sala_juntas
  for select to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

-- Clientes de sus centros (para cotizarle a un cliente que ya existe). Solo cuentas
-- de cliente; el personal de otros centros sigue sin verse por esta política.
drop policy if exists "profiles_ventas_varios_select_clientes" on public.profiles;
create policy "profiles_ventas_varios_select_clientes" on public.profiles
  for select to authenticated
  using (
    rol = 'cliente'::rol_nodus
    and public.mi_rol()::text = 'ventas'
    and centro = any (public.mis_centros_permitidos())
  );

commit;

-- Revisión:
-- select tablename, policyname, cmd from pg_policies where policyname like '%ventas_varios%';

-- Revertir:
-- drop policy if exists "prospectos_ventas_varios_insert" on public.prospectos;
-- drop policy if exists "prospectos_ventas_varios_update" on public.prospectos;
-- drop policy if exists "prospectos_ventas_varios_delete" on public.prospectos;
-- drop policy if exists "prospecto_actividades_ventas_varios" on public.prospecto_actividades;
-- drop policy if exists "tours_ventas_varios" on public.tours;
-- drop policy if exists "cotizaciones_comerciales_ventas_varios" on public.cotizaciones_comerciales;
-- drop policy if exists "cotizaciones_ventas_varios" on public.cotizaciones;
-- drop policy if exists "contratos_ventas_varios_select" on public.contratos;
-- drop policy if exists "contratos_ventas_varios_insert" on public.contratos;
-- drop policy if exists "contratos_ventas_varios_update" on public.contratos;
-- drop policy if exists "contrato_adicionales_ventas_varios" on public.contrato_adicionales;
-- drop policy if exists "oficinas_ventas_varios_update" on public.oficinas;
-- drop policy if exists "paquetes_ventas_varios_select" on public.paquetes;
-- drop policy if exists "adicionales_catalogo_ventas_varios_select" on public.adicionales_catalogo;
-- drop policy if exists "precios_cotizacion_sala_ventas_varios_select" on public.precios_cotizacion_sala_juntas;
-- drop policy if exists "profiles_ventas_varios_select_clientes" on public.profiles;
