-- Move room agreements and rule images off the device and let residents read
-- their property's house rules from the owner's workspace.
-- Idempotent.

-- 1. Private bucket for lease agreements (never public: they hold personal data).
insert into storage.buckets (id, name, public)
values ('tenant-documents', 'tenant-documents', false)
on conflict (id) do nothing;

-- 2. Can the caller manage files stored under an owner's folder?
--    The owner themself, or a tenant_admin / tenant_operator of the property
--    that owner runs.
create or replace function private.can_manage_owner_files(p_owner_id text)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select
    p_owner_id = (select auth.uid()::text)
    or exists (
      select 1
      from public.tenants t
      where t.owner_user_id = p_owner_id
        and t.id = (select private.current_tenant_id())
        and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator')
    )
$$;
revoke all on function private.can_manage_owner_files(text) from public, anon, authenticated;
grant execute on function private.can_manage_owner_files(text) to authenticated;

-- 3. Agreements: <owner_id>/agreements/<file>.pdf in tenant-documents.
drop policy if exists "Owners read own documents" on storage.objects;
drop policy if exists "Owners upload own documents" on storage.objects;
drop policy if exists "Owners update own documents" on storage.objects;
drop policy if exists "Owners delete own documents" on storage.objects;

create policy "Owners read own documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'tenant-documents'
    and (
      (select private.is_platform_admin())
      or (select private.can_manage_owner_files((storage.foldername(name))[1]))
    )
  );

create policy "Owners upload own documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tenant-documents'
    and (select private.can_manage_owner_files((storage.foldername(name))[1]))
  );

create policy "Owners update own documents" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'tenant-documents'
    and (select private.can_manage_owner_files((storage.foldername(name))[1]))
  )
  with check (
    bucket_id = 'tenant-documents'
    and (select private.can_manage_owner_files((storage.foldername(name))[1]))
  );

create policy "Owners delete own documents" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'tenant-documents'
    and (select private.can_manage_owner_files((storage.foldername(name))[1]))
  );

-- 4. Rule images: <owner_id>/rules/<file> in the public tenant-assets bucket,
--    so residents can display them.
drop policy if exists "Owners upload own rule images" on storage.objects;
create policy "Owners upload own rule images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tenant-assets'
    and (storage.foldername(name))[2] = 'rules'
    and (select private.can_manage_owner_files((storage.foldername(name))[1]))
  );

-- 5. Residents read their property's house rules (owner workspace settings).
create or replace function public.get_resident_house_rules()
returns jsonb
language sql
security definer
set search_path = ''
stable
as $$
  select coalesce(
    (
      select w.settings -> 'houseRules'
      from public.customer_workspaces cw
      join public.tenants t on t.id = cw.tenant_id
      join public.workspaces w on w.user_id = t.owner_user_id
      where cw.user_id = (select auth.uid()::text)
      limit 1
    ),
    '[]'::jsonb
  )
$$;
revoke all on function public.get_resident_house_rules() from public, anon, authenticated;
grant execute on function public.get_resident_house_rules() to authenticated;
