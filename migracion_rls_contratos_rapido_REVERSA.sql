-- =====================================================================
-- REVERSA de migracion_rls_contratos_rapido.sql: restaura las politicas de
-- public.contratos tal como estaban (definiciones originales de
-- migracion_rls_por_rol.sql, migracion_cobranza_contratos_todos.sql,
-- migracion_rol_ejecutiva_ventas_4.sql, migracion_ventas_prospectos_varios_centros.sql
-- y migracion_cowork_otros_centros.sql). Solo usar si el arreglo causara algun
-- problema de permisos.
-- =====================================================================

begin;

drop policy if exists "contratos_select_cliente" on public.contratos;
create policy "contratos_select_cliente" on public.contratos
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "contratos_select_rol" on public.contratos;
create policy "contratos_select_rol" on public.contratos
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.rol = 'superadmin'::rol_nodus
          or (
            p.rol = any (array['admin'::rol_nodus, 'gerente'::rol_nodus, 'ventas'::rol_nodus, 'operaciones'::rol_nodus, 'sistemas'::rol_nodus, 'cobranza'::rol_nodus])
            and p.centro = contratos.centro
          )
        )
    )
  );

drop policy if exists "contratos_escribe_rol" on public.contratos;
create policy "contratos_escribe_rol" on public.contratos
  for all to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.rol = 'superadmin'::rol_nodus
          or (
            p.rol = any (array['admin'::rol_nodus, 'gerente'::rol_nodus, 'ventas'::rol_nodus, 'operaciones'::rol_nodus, 'sistemas'::rol_nodus])
            and p.centro = contratos.centro
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.rol = 'superadmin'::rol_nodus
          or (
            p.rol = any (array['admin'::rol_nodus, 'gerente'::rol_nodus, 'ventas'::rol_nodus, 'operaciones'::rol_nodus, 'sistemas'::rol_nodus])
            and p.centro = contratos.centro
          )
        )
    )
  );

drop policy if exists "contratos_cobranza_select_todos" on public.contratos;
create policy "contratos_cobranza_select_todos" on public.contratos
  for select to authenticated
  using (public.mi_rol()::text = 'cobranza');

drop policy if exists "contratos_ejecutiva_ventas_select" on public.contratos;
create policy "contratos_ejecutiva_ventas_select" on public.contratos
  for select to authenticated
  using (public.mi_rol()::text = 'ejecutiva_ventas' and centro = any (public.centros_ejecutiva_ventas()));

drop policy if exists "contratos_ventas_varios_select" on public.contratos;
create policy "contratos_ventas_varios_select" on public.contratos
  for select to authenticated
  using (public.mi_rol()::text = 'ventas' and centro = any (public.mis_centros_permitidos()));

drop policy if exists "contratos_staff_reservo_en_mi_centro" on public.contratos;
create policy "contratos_staff_reservo_en_mi_centro" on public.contratos
  for select to authenticated
  using (public.es_staff() and public.contrato_reservado_en_mi_centro(contratos.id));

commit;
