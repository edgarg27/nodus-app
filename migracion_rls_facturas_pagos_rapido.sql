-- =====================================================================
-- Rendimiento de RLS en public.facturas y public.pagos.
--
-- Mismo anti-patron que ya se arreglo en contratos
-- (migracion_rls_contratos_rapido.sql): las politicas llaman auth.uid() y
-- mi_rol() DIRECTO. Las de rol/centro hacen ademas un EXISTS correlacionado
-- sobre profiles, y hay varias politicas apiladas (admin, captive, ceo,
-- cobranza, gerente_ventas) que llaman mi_rol() por cada fila. Sin envolver
-- en (select ...), Postgres reevalua todo eso fila por fila.
--
-- Arreglo: reescribir las MISMAS politicas envolviendo auth.uid() y mi_rol()
-- en (select ...), y reemplazando el EXISTS sobre profiles por las funciones
-- SECURITY DEFINER equivalentes (mi_rol()/mi_centro()). Logica de permisos
-- IDENTICA; solo cambia el costo. mi_rol() devuelve text.
--
-- El EXISTS original fija la fila del usuario (profiles.id = auth.uid()), asi
-- que "existe mi perfil con rol in (...) [y centro=Y]" equivale a
-- "mi_rol() in (...) [and mi_centro()=Y]".
--
-- NO se tocan las 4 politicas {public} viejas de pagos ("Users can view/insert
-- own pagos", "cliente ve/crea sus pagos"): son comparaciones baratas.
--
-- No cambia datos. Seguro volver a correrlo.
-- Reversa: migracion_rls_facturas_pagos_rapido_REVERSA.sql
-- =====================================================================

begin;

-- ============================== FACTURAS ==============================

drop policy if exists "facturas_admin_consulta_todos" on public.facturas;
create policy "facturas_admin_consulta_todos" on public.facturas
  for select to authenticated
  using ((select public.mi_rol()) = 'admin'::text);

drop policy if exists "facturas_captive_select" on public.facturas;
create policy "facturas_captive_select" on public.facturas
  for select to authenticated
  using ((select public.mi_rol()) = 'captive'::text);

drop policy if exists "facturas_ceo_select" on public.facturas;
create policy "facturas_ceo_select" on public.facturas
  for select to authenticated
  using ((select public.mi_rol()) = 'ceo'::text);

drop policy if exists "facturas_cobranza_select_todos" on public.facturas;
create policy "facturas_cobranza_select_todos" on public.facturas
  for select to authenticated
  using ((select public.mi_rol()) = 'cobranza'::text);

drop policy if exists "facturas_cobranza_insert_todos" on public.facturas;
create policy "facturas_cobranza_insert_todos" on public.facturas
  for insert to authenticated
  with check ((select public.mi_rol()) = 'cobranza'::text);

drop policy if exists "facturas_cobranza_update_todos" on public.facturas;
create policy "facturas_cobranza_update_todos" on public.facturas
  for update to authenticated
  using ((select public.mi_rol()) = 'cobranza'::text)
  with check ((select public.mi_rol()) = 'cobranza'::text);

drop policy if exists "facturas_gerente_ventas_select" on public.facturas;
create policy "facturas_gerente_ventas_select" on public.facturas
  for select to authenticated
  using ((select public.mi_rol()) = 'gerente_ventas'::text);

drop policy if exists "facturas_gerente_ventas_insert" on public.facturas;
create policy "facturas_gerente_ventas_insert" on public.facturas
  for insert to authenticated
  with check ((select public.mi_rol()) = 'gerente_ventas'::text);

drop policy if exists "facturas_gerente_ventas_update" on public.facturas;
create policy "facturas_gerente_ventas_update" on public.facturas
  for update to authenticated
  using ((select public.mi_rol()) = 'gerente_ventas'::text)
  with check ((select public.mi_rol()) = 'gerente_ventas'::text);

drop policy if exists "facturas_select_propio_o_rol" on public.facturas;
create policy "facturas_select_propio_o_rol" on public.facturas
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.mi_rol()) = any (array['superadmin','gerente'])
    or (
      (select public.mi_rol()) = any (array['admin','gerente','cobranza'])
      and facturas.centro = (select public.mi_centro())
    )
  );

drop policy if exists "facturas_insert_rol" on public.facturas;
create policy "facturas_insert_rol" on public.facturas
  for insert to authenticated
  with check (
    (select public.mi_rol()) = any (array['superadmin','gerente'])
    or (
      (select public.mi_rol()) = any (array['admin','gerente','cobranza'])
      and facturas.centro = (select public.mi_centro())
    )
  );

drop policy if exists "facturas_update_rol" on public.facturas;
create policy "facturas_update_rol" on public.facturas
  for update to authenticated
  using (
    (select public.mi_rol()) = any (array['superadmin','gerente'])
    or (
      (select public.mi_rol()) = any (array['admin','gerente','cobranza'])
      and facturas.centro = (select public.mi_centro())
    )
  )
  with check (
    (select public.mi_rol()) = any (array['superadmin','gerente'])
    or (
      (select public.mi_rol()) = any (array['admin','gerente','cobranza'])
      and facturas.centro = (select public.mi_centro())
    )
  );

-- =============================== PAGOS ===============================

drop policy if exists "pagos_admin_consulta_todos" on public.pagos;
create policy "pagos_admin_consulta_todos" on public.pagos
  for select to authenticated
  using ((select public.mi_rol()) = 'admin'::text);

drop policy if exists "pagos_captive_select" on public.pagos;
create policy "pagos_captive_select" on public.pagos
  for select to authenticated
  using ((select public.mi_rol()) = 'captive'::text);

drop policy if exists "pagos_ceo_select" on public.pagos;
create policy "pagos_ceo_select" on public.pagos
  for select to authenticated
  using ((select public.mi_rol()) = 'ceo'::text);

drop policy if exists "pagos_cobranza_select_todos" on public.pagos;
create policy "pagos_cobranza_select_todos" on public.pagos
  for select to authenticated
  using ((select public.mi_rol()) = 'cobranza'::text);

drop policy if exists "pagos_cobranza_update_todos" on public.pagos;
create policy "pagos_cobranza_update_todos" on public.pagos
  for update to authenticated
  using ((select public.mi_rol()) = 'cobranza'::text)
  with check ((select public.mi_rol()) = 'cobranza'::text);

drop policy if exists "pagos_gerente_ventas_select" on public.pagos;
create policy "pagos_gerente_ventas_select" on public.pagos
  for select to authenticated
  using ((select public.mi_rol()) = 'gerente_ventas'::text);

drop policy if exists "pagos_gerente_ventas_insert" on public.pagos;
create policy "pagos_gerente_ventas_insert" on public.pagos
  for insert to authenticated
  with check ((select public.mi_rol()) = 'gerente_ventas'::text);

drop policy if exists "pagos_gerente_ventas_update" on public.pagos;
create policy "pagos_gerente_ventas_update" on public.pagos
  for update to authenticated
  using ((select public.mi_rol()) = 'gerente_ventas'::text)
  with check ((select public.mi_rol()) = 'gerente_ventas'::text);

drop policy if exists "pagos_select_propio_o_rol" on public.pagos;
create policy "pagos_select_propio_o_rol" on public.pagos
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.mi_rol()) = any (array['superadmin','gerente'])
    or (
      (select public.mi_rol()) = any (array['admin','gerente','cobranza'])
      and pagos.centro = (select public.mi_centro())
    )
  );

drop policy if exists "pagos_update_rol" on public.pagos;
create policy "pagos_update_rol" on public.pagos
  for update to authenticated
  using (
    (select public.mi_rol()) = any (array['superadmin','gerente'])
    or (
      (select public.mi_rol()) = any (array['admin','gerente','cobranza'])
      and pagos.centro = (select public.mi_centro())
    )
  )
  with check (
    (select public.mi_rol()) = any (array['superadmin','gerente'])
    or (
      (select public.mi_rol()) = any (array['admin','gerente','cobranza'])
      and pagos.centro = (select public.mi_centro())
    )
  );

commit;
