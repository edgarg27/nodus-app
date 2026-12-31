-- =====================================================================
-- REVERSA de migracion_rls_facturas_pagos_rapido.sql: restaura las politicas
-- de public.facturas y public.pagos tal como estaban (definiciones vivas al
-- momento del cambio). Solo usar si el arreglo causara algun problema de
-- permisos. No toca las 4 politicas {public} viejas de pagos (no se cambiaron).
-- =====================================================================

begin;

-- ============================== FACTURAS ==============================

drop policy if exists "facturas_admin_consulta_todos" on public.facturas;
create policy "facturas_admin_consulta_todos" on public.facturas
  for select to authenticated using (mi_rol() = 'admin'::text);

drop policy if exists "facturas_captive_select" on public.facturas;
create policy "facturas_captive_select" on public.facturas
  for select to authenticated using (mi_rol() = 'captive'::text);

drop policy if exists "facturas_ceo_select" on public.facturas;
create policy "facturas_ceo_select" on public.facturas
  for select to authenticated using (mi_rol() = 'ceo'::text);

drop policy if exists "facturas_cobranza_select_todos" on public.facturas;
create policy "facturas_cobranza_select_todos" on public.facturas
  for select to authenticated using (mi_rol() = 'cobranza'::text);

drop policy if exists "facturas_cobranza_insert_todos" on public.facturas;
create policy "facturas_cobranza_insert_todos" on public.facturas
  for insert to authenticated with check (mi_rol() = 'cobranza'::text);

drop policy if exists "facturas_cobranza_update_todos" on public.facturas;
create policy "facturas_cobranza_update_todos" on public.facturas
  for update to authenticated using (mi_rol() = 'cobranza'::text) with check (mi_rol() = 'cobranza'::text);

drop policy if exists "facturas_gerente_ventas_select" on public.facturas;
create policy "facturas_gerente_ventas_select" on public.facturas
  for select to authenticated using (mi_rol() = 'gerente_ventas'::text);

drop policy if exists "facturas_gerente_ventas_insert" on public.facturas;
create policy "facturas_gerente_ventas_insert" on public.facturas
  for insert to authenticated with check (mi_rol() = 'gerente_ventas'::text);

drop policy if exists "facturas_gerente_ventas_update" on public.facturas;
create policy "facturas_gerente_ventas_update" on public.facturas
  for update to authenticated using (mi_rol() = 'gerente_ventas'::text) with check (mi_rol() = 'gerente_ventas'::text);

drop policy if exists "facturas_select_propio_o_rol" on public.facturas;
create policy "facturas_select_propio_o_rol" on public.facturas
  for select to authenticated
  using ((user_id = auth.uid()) OR (EXISTS ( SELECT 1
     FROM profiles p
    WHERE ((p.id = auth.uid()) AND ((p.rol = ANY (ARRAY['superadmin'::rol_nodus, 'gerente'::rol_nodus])) OR ((p.rol = ANY (ARRAY['admin'::rol_nodus, 'gerente'::rol_nodus, 'cobranza'::rol_nodus])) AND (p.centro = facturas.centro)))))));

drop policy if exists "facturas_insert_rol" on public.facturas;
create policy "facturas_insert_rol" on public.facturas
  for insert to authenticated
  with check ((EXISTS ( SELECT 1
     FROM profiles p
    WHERE ((p.id = auth.uid()) AND ((p.rol = ANY (ARRAY['superadmin'::rol_nodus, 'gerente'::rol_nodus])) OR ((p.rol = ANY (ARRAY['admin'::rol_nodus, 'gerente'::rol_nodus, 'cobranza'::rol_nodus])) AND (p.centro = facturas.centro)))))));

drop policy if exists "facturas_update_rol" on public.facturas;
create policy "facturas_update_rol" on public.facturas
  for update to authenticated
  using ((EXISTS ( SELECT 1
     FROM profiles p
    WHERE ((p.id = auth.uid()) AND ((p.rol = ANY (ARRAY['superadmin'::rol_nodus, 'gerente'::rol_nodus])) OR ((p.rol = ANY (ARRAY['admin'::rol_nodus, 'gerente'::rol_nodus, 'cobranza'::rol_nodus])) AND (p.centro = facturas.centro)))))))
  with check ((EXISTS ( SELECT 1
     FROM profiles p
    WHERE ((p.id = auth.uid()) AND ((p.rol = ANY (ARRAY['superadmin'::rol_nodus, 'gerente'::rol_nodus])) OR ((p.rol = ANY (ARRAY['admin'::rol_nodus, 'gerente'::rol_nodus, 'cobranza'::rol_nodus])) AND (p.centro = facturas.centro)))))));

-- =============================== PAGOS ===============================

drop policy if exists "pagos_admin_consulta_todos" on public.pagos;
create policy "pagos_admin_consulta_todos" on public.pagos
  for select to authenticated using (mi_rol() = 'admin'::text);

drop policy if exists "pagos_captive_select" on public.pagos;
create policy "pagos_captive_select" on public.pagos
  for select to authenticated using (mi_rol() = 'captive'::text);

drop policy if exists "pagos_ceo_select" on public.pagos;
create policy "pagos_ceo_select" on public.pagos
  for select to authenticated using (mi_rol() = 'ceo'::text);

drop policy if exists "pagos_cobranza_select_todos" on public.pagos;
create policy "pagos_cobranza_select_todos" on public.pagos
  for select to authenticated using (mi_rol() = 'cobranza'::text);

drop policy if exists "pagos_cobranza_update_todos" on public.pagos;
create policy "pagos_cobranza_update_todos" on public.pagos
  for update to authenticated using (mi_rol() = 'cobranza'::text) with check (mi_rol() = 'cobranza'::text);

drop policy if exists "pagos_gerente_ventas_select" on public.pagos;
create policy "pagos_gerente_ventas_select" on public.pagos
  for select to authenticated using (mi_rol() = 'gerente_ventas'::text);

drop policy if exists "pagos_gerente_ventas_insert" on public.pagos;
create policy "pagos_gerente_ventas_insert" on public.pagos
  for insert to authenticated with check (mi_rol() = 'gerente_ventas'::text);

drop policy if exists "pagos_gerente_ventas_update" on public.pagos;
create policy "pagos_gerente_ventas_update" on public.pagos
  for update to authenticated using (mi_rol() = 'gerente_ventas'::text) with check (mi_rol() = 'gerente_ventas'::text);

drop policy if exists "pagos_select_propio_o_rol" on public.pagos;
create policy "pagos_select_propio_o_rol" on public.pagos
  for select to authenticated
  using ((user_id = auth.uid()) OR (EXISTS ( SELECT 1
     FROM profiles p
    WHERE ((p.id = auth.uid()) AND ((p.rol = ANY (ARRAY['superadmin'::rol_nodus, 'gerente'::rol_nodus])) OR ((p.rol = ANY (ARRAY['admin'::rol_nodus, 'gerente'::rol_nodus, 'cobranza'::rol_nodus])) AND (p.centro = pagos.centro)))))));

drop policy if exists "pagos_update_rol" on public.pagos;
create policy "pagos_update_rol" on public.pagos
  for update to authenticated
  using ((EXISTS ( SELECT 1
     FROM profiles p
    WHERE ((p.id = auth.uid()) AND ((p.rol = ANY (ARRAY['superadmin'::rol_nodus, 'gerente'::rol_nodus])) OR ((p.rol = ANY (ARRAY['admin'::rol_nodus, 'gerente'::rol_nodus, 'cobranza'::rol_nodus])) AND (p.centro = pagos.centro)))))))
  with check ((EXISTS ( SELECT 1
     FROM profiles p
    WHERE ((p.id = auth.uid()) AND ((p.rol = ANY (ARRAY['superadmin'::rol_nodus, 'gerente'::rol_nodus])) OR ((p.rol = ANY (ARRAY['admin'::rol_nodus, 'gerente'::rol_nodus, 'cobranza'::rol_nodus])) AND (p.centro = pagos.centro)))))));

commit;
