-- Property owners are provisioned with the tenant_admin role (which also grants
-- developer-portal access). The original workspaces policies only accepted
-- 'owner'/'admin', so owners could authenticate but could not read or write
-- their own workspace through RLS. Allow tenant_admin on the owner policies.

drop policy if exists "Owners read own workspace" on public.workspaces;
create policy "Owners read own workspace"
  on public.workspaces
  for select
  using (
    user_id = (select auth.uid()::text)
    and (select private.current_user_role()) = any (array['owner', 'admin', 'tenant_admin'])
  );

drop policy if exists "Owners insert own workspace" on public.workspaces;
create policy "Owners insert own workspace"
  on public.workspaces
  for insert
  with check (
    user_id = (select auth.uid()::text)
    and (select private.current_user_role()) = any (array['owner', 'admin', 'tenant_admin'])
  );

drop policy if exists "Owners update own workspace" on public.workspaces;
create policy "Owners update own workspace"
  on public.workspaces
  for update
  using (
    user_id = (select auth.uid()::text)
    and (select private.current_user_role()) = any (array['owner', 'admin', 'tenant_admin'])
  )
  with check (
    user_id = (select auth.uid()::text)
    and (select private.current_user_role()) = any (array['owner', 'admin', 'tenant_admin'])
  );
