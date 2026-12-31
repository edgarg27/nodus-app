-- =====================================================================
-- Rendimiento de RLS en public.contratos.
--
-- Problema: leer contratos vigentes con sesión de staff tardaba ~8s (189
-- filas), mientras que sin RLS tarda 0.06s. Las politicas de contratos
-- llamaban auth.uid() DIRECTO dentro de un EXISTS correlacionado sobre
-- profiles, y ademas habia varias politicas apiladas que llamaban mi_rol()
-- directo. Sin envolver en (select ...), Postgres reevalua todo eso FILA POR
-- FILA. Con ~186 filas se acumulan los segundos (anti-patron de RLS de
-- Supabase: https://supabase.com/docs/guides/database/postgres/row-level-security#call-functions-with-select ).
--
-- Arreglo: reescribir las MISMAS politicas usando las funciones SECURITY
-- DEFINER que ya existen (mi_rol(), mi_centro(), es_staff(),
-- centros_ejecutiva_ventas(), mis_centros_permitidos()) envueltas en
-- (select ...), para que se evaluen UNA sola vez por consulta (InitPlan) en
-- vez de por fila. La logica de permisos es IDENTICA a la anterior; solo
-- cambia el costo.
--
-- Equivalencia de contratos_select_rol / contratos_escribe_rol: el EXISTS
-- original fija exactamente la fila del usuario (profiles.id = auth.uid()),
-- asi que "existe mi perfil con rol=X y centro=Y" equivale a
-- "mi_rol()=X and mi_centro()=Y". mi_rol()/mi_centro() son SECURITY DEFINER
-- (leen el mismo renglon sin pasar por la RLS de profiles).
--
-- No cambia datos. Es seguro volver a correrlo.
-- Reversa: migracion_rls_contratos_rapido_REVERSA.sql
-- =====================================================================

begin;

-- 1) Cliente ve sus propios contratos.
drop policy if exists "contratos_select_cliente" on public.contratos;
create policy "contratos_select_cliente" on public.contratos
  for select to authenticated
  using (user_id = (select auth.uid()));

-- 2) Staff por rol y centro (superadmin ve todo).
drop policy if exists "contratos_select_rol" on public.contratos;
create policy "contratos_select_rol" on public.contratos
  for select to authenticated
  using (
    (select public.mi_rol())::text = 'superadmin'
    or (
      (select public.mi_rol())::text = any (array['admin','gerente','ventas','operaciones','sistemas','cobranza'])
      and contratos.centro = (select public.mi_centro())
    )
  );

-- 3) Escritura por rol y centro (FOR ALL; sin 'cobranza', igual que antes).
drop policy if exists "contratos_escribe_rol" on public.contratos;
create policy "contratos_escribe_rol" on public.contratos
  for all to authenticated
  using (
    (select public.mi_rol())::text = 'superadmin'
    or (
      (select public.mi_rol())::text = any (array['admin','gerente','ventas','operaciones','sistemas'])
      and contratos.centro = (select public.mi_centro())
    )
  )
  with check (
    (select public.mi_rol())::text = 'superadmin'
    or (
      (select public.mi_rol())::text = any (array['admin','gerente','ventas','operaciones','sistemas'])
      and contratos.centro = (select public.mi_centro())
    )
  );

-- 4) Cobranza ve contratos de todos los centros.
drop policy if exists "contratos_cobranza_select_todos" on public.contratos;
create policy "contratos_cobranza_select_todos" on public.contratos
  for select to authenticated
  using ((select public.mi_rol())::text = 'cobranza');

-- 5) Ejecutiva de Ventas (León): ve los de sus centros.
drop policy if exists "contratos_ejecutiva_ventas_select" on public.contratos;
create policy "contratos_ejecutiva_ventas_select" on public.contratos
  for select to authenticated
  using (
    (select public.mi_rol())::text = 'ejecutiva_ventas'
    and centro = any (public.centros_ejecutiva_ventas())
  );

-- 6) Ventas en varios centros (centros_permitidos).
drop policy if exists "contratos_ventas_varios_select" on public.contratos;
create policy "contratos_ventas_varios_select" on public.contratos
  for select to authenticated
  using (
    (select public.mi_rol())::text = 'ventas'
    and centro = any (public.mis_centros_permitidos())
  );

-- 7) Staff: contrato de un cliente que reservo en mi centro.
--    (La funcion recibe contratos.id, asi que es por-fila por naturaleza; pero
--     al plegarse las demas politicas a constante para staff, ya no domina.)
drop policy if exists "contratos_staff_reservo_en_mi_centro" on public.contratos;
create policy "contratos_staff_reservo_en_mi_centro" on public.contratos
  for select to authenticated
  using ((select public.es_staff()) and public.contrato_reservado_en_mi_centro(contratos.id));

commit;

-- Comprobacion rapida (correr aparte si se quiere):
--   select policyname, cmd from pg_policies
--   where schemaname='public' and tablename='contratos' order by policyname;
