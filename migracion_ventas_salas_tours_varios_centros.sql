-- =====================================================================
-- Asesora de Ventas (rol "ventas") que vende para varios centros: Sala de
-- Juntas y Tours en los centros de su lista (centros_permitidos), no solo en
-- el de su perfil.
--
--   registros_sala_juntas  ver y guardar cartas responsivas de sus centros.
--   reservaciones          solicitar un horario (queda pendiente de confirmar).
--   notificaciones         avisar al centro de la solicitud o del tour.
--
-- Las tablas tours, oficinas y mapa_oficinas ya lo permitían. Las políticas se
-- AGREGAN; no se toca ninguna. Es seguro volver a correrlo.
-- =====================================================================

begin;

drop policy if exists "registros_sala_juntas_ventas_varios" on public.registros_sala_juntas;
create policy "registros_sala_juntas_ventas_varios" on public.registros_sala_juntas
  for all to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()))
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "reservaciones_ventas_varios_insert" on public.reservaciones;
create policy "reservaciones_ventas_varios_insert" on public.reservaciones
  for insert to authenticated
  with check (
    public.mi_rol()::text = 'ventas'
    and user_id = auth.uid()
    and centro = any (public.mis_centros_permitidos())
  );

drop policy if exists "notificaciones_ventas_varios_insert" on public.notificaciones;
create policy "notificaciones_ventas_varios_insert" on public.notificaciones
  for insert to authenticated
  with check (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

commit;

-- Revisión: deben salir 3 filas.
select tablename, policyname, cmd
  from pg_policies
 where policyname in ('registros_sala_juntas_ventas_varios', 'reservaciones_ventas_varios_insert', 'notificaciones_ventas_varios_insert')
 order by tablename;

-- Revertir:
-- drop policy if exists "registros_sala_juntas_ventas_varios" on public.registros_sala_juntas;
-- drop policy if exists "reservaciones_ventas_varios_insert" on public.reservaciones;
-- drop policy if exists "notificaciones_ventas_varios_insert" on public.notificaciones;
