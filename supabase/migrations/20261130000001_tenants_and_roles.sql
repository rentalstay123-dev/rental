-- Migration 1: Multi-tenant foundation, extended roles, and helper RLS functions.
-- Idempotent: safe to re-run against existing Luvora Supabase project.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- 1. Tenants table (1 tenant = 1 property)
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  plan text not null default 'starter' check (plan in ('starter', 'growth', 'pro', 'enterprise')),
  status text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  owner_user_id text,
  logo_url text,
  brand_color text default '#4B0082',
  timezone text default 'Asia/Kolkata',
  currency text default 'INR',
  maintenance_mode boolean not null default false,
  maintenance_message text,
  maintenance_until timestamptz,
  min_app_version_ios text default '1.0.0',
  min_app_version_android text default '1.0.0',
  min_app_version_web text default '1.0.0',
  force_update boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Tenant memberships
create table if not exists public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id text not null,
  role text not null check (
    role in (
      'owner',
      'customer',
      'admin',
      'platform_admin',
      'tenant_admin',
      'tenant_operator',
      'support',
      'billing'
    )
  ),
  status text not null default 'active' check (status in ('active', 'inactive', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

create index if not exists idx_tenant_members_user_id on public.tenant_members(user_id);
create index if not exists idx_tenant_members_tenant_id on public.tenant_members(tenant_id);
create index if not exists idx_tenants_slug on public.tenants(slug);
create index if not exists idx_tenants_status on public.tenants(status);

-- 3. Extend user_roles.role CHECK constraint (preserve existing values)
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.user_roles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.user_roles drop constraint if exists %I', c.conname);
  end loop;
end $$;

alter table public.user_roles
  drop constraint if exists user_roles_role_check;

alter table public.user_roles
  add constraint user_roles_role_check
  check (
    role in (
      'owner',
      'customer',
      'admin',
      'platform_admin',
      'tenant_admin',
      'tenant_operator',
      'support',
      'billing'
    )
  );

-- 4. Link workspaces and customer_workspaces to tenants (nullable FK for backward compat)
alter table public.workspaces
  add column if not exists tenant_id uuid references public.tenants(id);

alter table public.customer_workspaces
  add column if not exists tenant_id uuid references public.tenants(id);

create index if not exists idx_workspaces_tenant_id on public.workspaces(tenant_id);
create index if not exists idx_customer_workspaces_tenant_id on public.customer_workspaces(tenant_id);

-- 5. Private RLS helper functions
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.current_user_role()
returns text
language sql
security definer
set search_path = ''
stable
as $$
  select role from public.user_roles where user_id = (select auth.uid()::text)
$$;
revoke all on function private.current_user_role() from public, anon, authenticated;
grant execute on function private.current_user_role() to authenticated;

create or replace function private.current_tenant_id()
returns uuid
language sql
security definer
set search_path = ''
stable
as $$
  select tenant_id
  from public.tenant_members
  where user_id = (select auth.uid()::text)
    and status = 'active'
  order by created_at asc
  limit 1
$$;
revoke all on function private.current_tenant_id() from public, anon, authenticated;
grant execute on function private.current_tenant_id() to authenticated;

create or replace function private.is_platform_admin()
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid()::text)
      and role = 'platform_admin'
  )
$$;
revoke all on function private.is_platform_admin() from public, anon, authenticated;
grant execute on function private.is_platform_admin() to authenticated;

create or replace function private.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1
    from public.tenant_members
    where user_id = (select auth.uid()::text)
      and tenant_id = p_tenant_id
      and status = 'active'
  )
$$;
revoke all on function private.is_tenant_member(uuid) from public, anon, authenticated;
grant execute on function private.is_tenant_member(uuid) to authenticated;

-- 6. Enable RLS and configure privileges for tenants & tenant_members
alter table public.tenants enable row level security;
alter table public.tenant_members enable row level security;

revoke all on table public.tenants from public, anon, authenticated;
revoke all on table public.tenant_members from public, anon, authenticated;

grant select, insert, update on table public.tenants to authenticated;
grant select, insert, update, delete on table public.tenant_members to authenticated;
grant all on table public.tenants, public.tenant_members to service_role;

-- Clean up only our new policies if re-running (leave legacy owner/customer policies intact or recreate idempotently)
drop policy if exists "Platform admins read all roles" on public.user_roles;
drop policy if exists "Tenant admins read tenant member roles" on public.user_roles;

create policy "Platform admins read all roles" on public.user_roles
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy "Tenant admins read tenant member roles" on public.user_roles
  for select to authenticated
  using (
    (select private.current_user_role()) in ('tenant_admin', 'support', 'billing')
    and exists (
      select 1
      from public.tenant_members tm
      where tm.user_id = public.user_roles.user_id
        and tm.tenant_id = (select private.current_tenant_id())
    )
  );

-- Tenants policies
drop policy if exists "Platform admins full access tenants" on public.tenants;
drop policy if exists "Tenant members read own tenant" on public.tenants;
drop policy if exists "Tenant admins update own tenant" on public.tenants;

create policy "Platform admins full access tenants" on public.tenants
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Tenant members read own tenant" on public.tenants
  for select to authenticated
  using (
    (select private.is_tenant_member(id))
    or owner_user_id = (select auth.uid()::text)
  );

create policy "Tenant admins update own tenant" on public.tenants
  for update to authenticated
  using (
    id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  )
  with check (
    id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  );

-- Tenant members policies
drop policy if exists "Platform admins manage all tenant members" on public.tenant_members;
drop policy if exists "Users read own tenant membership" on public.tenant_members;
drop policy if exists "Tenant admins read own tenant members" on public.tenant_members;
drop policy if exists "Tenant admins manage own tenant members" on public.tenant_members;

create policy "Platform admins manage all tenant members" on public.tenant_members
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Users read own tenant membership" on public.tenant_members
  for select to authenticated
  using (user_id = (select auth.uid()::text));

create policy "Tenant members read same tenant" on public.tenant_members
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'support', 'billing')
  );

create policy "Tenant admins insert own tenant members" on public.tenant_members
  for insert to authenticated
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
    and role in ('owner', 'customer', 'tenant_operator', 'support', 'billing')
  );

create policy "Tenant admins update own tenant members" on public.tenant_members
  for update to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
    and role <> 'platform_admin'
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
    and role in ('owner', 'customer', 'tenant_operator', 'support', 'billing', 'tenant_admin')
  );

create policy "Tenant admins delete own tenant non-admin members" on public.tenant_members
  for delete to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
    and role in ('owner', 'customer', 'tenant_operator', 'support', 'billing')
  );

-- 7. Extended RLS policies on workspaces & customer_workspaces (additive; existing owner/customer policies remain untouched!)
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

-- 8. Realtime publication on tenants
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tenants'
  ) then
    alter publication supabase_realtime add table public.tenants;
  end if;
end $$;
