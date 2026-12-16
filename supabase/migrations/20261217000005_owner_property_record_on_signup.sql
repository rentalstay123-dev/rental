-- Owners who sign up in the app (not through the dev portal) never got a property
-- record (tenants row), so they were missing from the dev portal's Properties list,
-- had no subscription, and residents could not be linked to them.
--
-- ensure_owner_property() gives the signed-in owner that record, the same one the
-- dev portal creates. The app calls it when an owner signs up or signs in. It only
-- acts for a plain owner: someone with their own owner workspace, no property
-- record, not a member of any property (staff), not a resident and not a
-- developer. Calling it again does nothing. Safe to re-run this file.

create or replace function public.ensure_owner_property()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid text := auth.uid()::text;
  v_tid uuid;
  v_name text;
  v_slug text;
  v_meta_role text;
begin
  if v_uid is null then
    return null;
  end if;

  -- Already has a property record: nothing to do.
  select id into v_tid from public.tenants where owner_user_id = v_uid limit 1;
  if v_tid is not null then
    return v_tid;
  end if;

  -- Must have their own owner workspace.
  if not exists (select 1 from public.workspaces where user_id::text = v_uid) then
    return null;
  end if;

  -- Staff or anyone already in a property, residents and developers are left alone.
  if exists (select 1 from public.tenant_members where user_id = v_uid)
     or exists (select 1 from public.customer_workspaces where user_id = v_uid)
     or exists (
       select 1 from public.user_roles
       where user_id::text = v_uid and role in ('platform_admin', 'customer', 'tenant_operator', 'support', 'billing')
     ) then
    return null;
  end if;

  select coalesce(raw_user_meta_data ->> 'role', '') into v_meta_role
    from auth.users where id::text = v_uid;
  if v_meta_role in ('customer', 'platform_admin', 'tenant_operator', 'support', 'billing') then
    return null;
  end if;

  select coalesce(
           nullif(trim(w.profile ->> 'propertyName'), ''),
           nullif(trim(w.profile ->> 'fullName'), ''),
           'My Property'
         )
    into v_name
    from public.workspaces w
   where w.user_id::text = v_uid
   limit 1;

  v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then v_slug := 'property'; end if;
  v_slug := v_slug || '-' || left(replace(v_uid, '-', ''), 8);

  insert into public.tenants (name, slug, plan, status, owner_user_id, subscription_active, subscription_expires_at)
  values (v_name, v_slug, 'starter', 'active', v_uid, true, null)
  returning id into v_tid;

  update public.workspaces set tenant_id = v_tid where user_id::text = v_uid;

  insert into public.tenant_members (tenant_id, user_id, role, status)
  values (v_tid, v_uid, 'tenant_admin', 'active')
  on conflict do nothing;

  insert into public.user_roles (user_id, role)
  values (v_uid, 'tenant_admin')
  on conflict do nothing;

  return v_tid;
end;
$$;

revoke all on function public.ensure_owner_property() from public, anon;
grant execute on function public.ensure_owner_property() to authenticated;

-- One-off: give the existing self-registered "Flat" owner (devp12@gmail.com) its
-- record now. Only adds rows and sets tenant_id; rooms, money and profile untouched.
do $$
declare
  v_uid text;
  v_tid uuid;
  v_name text;
begin
  select id::text into v_uid from auth.users where lower(email) = 'devp12@gmail.com' limit 1;
  if v_uid is null then
    raise notice 'Flat owner not found; nothing to do.';
    return;
  end if;
  if exists (select 1 from public.tenants where owner_user_id = v_uid) then
    raise notice 'Flat owner already has a property record; nothing to do.';
    return;
  end if;
  if not exists (select 1 from public.workspaces where user_id::text = v_uid) then
    raise notice 'Flat owner has no workspace; nothing to do.';
    return;
  end if;

  select coalesce(nullif(trim(profile ->> 'propertyName'), ''), 'Flat') into v_name
    from public.workspaces where user_id::text = v_uid limit 1;

  insert into public.tenants (name, slug, plan, status, owner_user_id, subscription_active, subscription_expires_at)
  values (v_name, 'flat-' || left(replace(v_uid, '-', ''), 8), 'starter', 'active', v_uid, true, null)
  returning id into v_tid;

  update public.workspaces set tenant_id = v_tid where user_id::text = v_uid;

  insert into public.tenant_members (tenant_id, user_id, role, status)
  values (v_tid, v_uid, 'tenant_admin', 'active')
  on conflict do nothing;

  insert into public.user_roles (user_id, role)
  values (v_uid, 'tenant_admin')
  on conflict do nothing;
end $$;
