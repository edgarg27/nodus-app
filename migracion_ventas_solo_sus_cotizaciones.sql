-- =====================================================================
-- Ventas (rol "ventas") solo ve, cambia o borra en Cotizaciones las que ella
-- misma hizo, de cualquiera de sus centros.
--
-- Es una política RESTRICTIVA: se suma como candado a las que ya existen (no se
-- toca ninguna). A los demás roles no les cambia nada.
--
-- Es seguro volver a correrlo. Para revertir, ver la última línea.
-- =====================================================================

begin;

drop policy if exists "cotizaciones_ventas_solo_las_suyas" on public.cotizaciones;
create policy "cotizaciones_ventas_solo_las_suyas" on public.cotizaciones
  as restrictive
  for all to authenticated
  using (coalesce(public.mi_rol()::text, '') <> 'ventas' or registrado_por = auth.uid())
  with check (coalesce(public.mi_rol()::text, '') <> 'ventas' or registrado_por = auth.uid());

commit;

-- Revisión (debe salir 1 fila, con RESTRICTIVE):
select policyname, permissive, cmd
  from pg_policies
 where tablename = 'cotizaciones' and policyname = 'cotizaciones_ventas_solo_las_suyas';

-- Revertir:
-- drop policy if exists "cotizaciones_ventas_solo_las_suyas" on public.cotizaciones;
