-- Ensure the tenant-scoped workspace policies exist on remote.
-- These policies were declared in 20261130000001_tenants_and_roles.sql but are
-- missing from the deployed database, so tenant_operator/support/billing users
-- could not read their tenant's owner workspace. Re-apply idempotently.

drop policy if exists "Platform admins read all workspaces" on public.workspaces;
drop policy if exists "Platform admins insert all workspaces" on public.workspaces;
drop policy if exists "Platform admins update all workspaces" on public.workspaces;
drop policy if exists "Tenant admins read tenant workspaces" on public.workspaces;
drop policy if exists "Tenant admins insert tenant workspaces" on public.workspaces;
drop policy if exists "Tenant admins update tenant workspaces" on public.workspaces;
drop policy if exists "Tenant operators and support read tenant workspaces" on public.workspaces;
drop policy if exists "Tenant operators update tenant workspaces" on public.workspaces;

create policy "Platform admins read all workspaces" on public.workspaces
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy "Platform admins insert all workspaces" on public.workspaces
  for insert to authenticated
  with check ((select private.is_platform_admin()));

create policy "Platform admins update all workspaces" on public.workspaces
  for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Tenant admins read tenant workspaces" on public.workspaces
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'billing')
  );

create policy "Tenant admins insert tenant workspaces" on public.workspaces
  for insert to authenticated
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  );

create policy "Tenant admins update tenant workspaces" on public.workspaces
  for update to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  );

create policy "Tenant operators and support read tenant workspaces" on public.workspaces
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_operator', 'support')
  );

create policy "Tenant operators update tenant workspaces" on public.workspaces
  for update to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_operator'
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_operator'
  );

drop policy if exists "Platform admins read all customer workspaces" on public.customer_workspaces;
drop policy if exists "Platform admins insert all customer workspaces" on public.customer_workspaces;
drop policy if exists "Platform admins update all customer workspaces" on public.customer_workspaces;
drop policy if exists "Tenant admins read tenant customer workspaces" on public.customer_workspaces;
drop policy if exists "Tenant admins insert tenant customer workspaces" on public.customer_workspaces;
drop policy if exists "Tenant admins update tenant customer workspaces" on public.customer_workspaces;
drop policy if exists "Tenant operators and support read tenant customer workspaces" on public.customer_workspaces;
drop policy if exists "Tenant operators update tenant customer workspaces" on public.customer_workspaces;

create policy "Platform admins read all customer workspaces" on public.customer_workspaces
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy "Platform admins insert all customer workspaces" on public.customer_workspaces
  for insert to authenticated
  with check ((select private.is_platform_admin()));

create policy "Platform admins update all customer workspaces" on public.customer_workspaces
  for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Tenant admins read tenant customer workspaces" on public.customer_workspaces
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'billing')
  );

create policy "Tenant admins insert tenant customer workspaces" on public.customer_workspaces
  for insert to authenticated
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  );

create policy "Tenant admins update tenant customer workspaces" on public.customer_workspaces
  for update to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  );

create policy "Tenant operators and support read tenant customer workspaces" on public.customer_workspaces
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_operator', 'support')
  );

create policy "Tenant operators update tenant customer workspaces" on public.customer_workspaces
  for update to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_operator'
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_operator'
  );
