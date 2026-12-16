-- Give the production property "Greenland Properties" (self-registered owner,
-- no property record yet) the same property record the dev portal creates, so it
-- shows in the dev portal and can have staff. Only adds rows and sets tenant_id:
-- no rooms, rent, residents, profile or password are touched. Safe to re-run.

do $$
declare
  v_tid uuid;
begin
  if exists (
    select 1 from public.tenants
    where owner_user_id = 'f4d1938a-9485-47d6-8098-f8f50b67b55e'
  ) then
    raise notice 'Greenland already has a property record; nothing to do.';
    return;
  end if;

  insert into public.tenants (name, slug, plan, status, owner_user_id, subscription_active, subscription_expires_at)
  values ('Greenland Properties', 'greenland-properties', 'starter', 'active',
          'f4d1938a-9485-47d6-8098-f8f50b67b55e', true, null)
  returning id into v_tid;

  update public.workspaces
     set tenant_id = v_tid
   where user_id = 'f4d1938a-9485-47d6-8098-f8f50b67b55e';

  insert into public.tenant_members (tenant_id, user_id, role, status)
  values (v_tid, 'f4d1938a-9485-47d6-8098-f8f50b67b55e', 'tenant_admin', 'active')
  on conflict do nothing;

  insert into public.user_roles (user_id, role)
  values ('f4d1938a-9485-47d6-8098-f8f50b67b55e', 'tenant_admin')
  on conflict do nothing;
end $$;
