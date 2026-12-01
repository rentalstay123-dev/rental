-- Luvora database schema: tables, row level security, multi-tenancy, and developer portal tables.
-- Idempotent: safe to run against an existing project.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- 1. Core tables
create table if not exists public.user_roles (
  user_id text primary key,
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
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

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

create table if not exists public.workspaces (
  user_id text primary key,
  tenant_id uuid references public.tenants(id),
  role text default 'owner',
  profile jsonb default '{}'::jsonb,
  settings jsonb default '{}'::jsonb,
  rooms jsonb default '[]'::jsonb,
  rent_records jsonb default '{}'::jsonb,
  deposits jsonb default '{}'::jsonb,
  transactions jsonb default '[]'::jsonb,
  notifications jsonb default '[]'::jsonb,
  staff jsonb default '[]'::jsonb,
  initialized boolean default true,
  updated_at timestamptz default now()
);

alter table public.workspaces
  add column if not exists tenant_id uuid references public.tenants(id);

create table if not exists public.customer_workspaces (
  user_id text primary key,
  tenant_id uuid references public.tenants(id),
  workspace_data jsonb default '{}'::jsonb,
  initialized boolean default true,
  updated_at timestamptz default now()
);

alter table public.customer_workspaces
  add column if not exists tenant_id uuid references public.tenants(id);

-- 2. Developer Portal tables
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id),
  actor_user_id text not null,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id text,
  reason text,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb not null default '{}'::jsonb,
  request_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  tenant_id uuid references public.tenants(id) on delete cascade,
  description text default '',
  enabled boolean not null default false,
  rollout_pct integer not null default 100 check (rollout_pct >= 0 and rollout_pct <= 100),
  payload jsonb not null default '{}'::jsonb,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_by text not null,
  entity_type text not null check (entity_type in ('rooms', 'members', 'transactions', 'staff', 'deposits')),
  format text not null check (format in ('csv', 'xlsx', 'json')),
  storage_path text not null,
  file_name text,
  status text not null default 'pending' check (status in ('pending', 'validating', 'processing', 'completed', 'failed', 'cancelled')),
  total_rows integer not null default 0,
  processed_rows integer not null default 0,
  success_rows integer not null default 0,
  error_rows integer not null default 0,
  column_mapping jsonb not null default '{}'::jsonb,
  errors_csv_path text,
  summary jsonb not null default '{}'::jsonb,
  idempotency_key text unique,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.import_rows (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.import_jobs(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  row_number integer not null,
  raw_data jsonb not null,
  mapped_data jsonb,
  status text not null default 'pending' check (status in ('pending', 'valid', 'error', 'imported')),
  error_message text,
  created_at timestamptz not null default now()
);

create table if not exists public.export_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_by text not null,
  entity_type text not null check (entity_type in ('rooms', 'members', 'transactions', 'staff', 'deposits', 'audit_log', 'workspaces')),
  format text not null check (format in ('csv', 'xlsx', 'json')),
  filters jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  storage_path text,
  download_url text,
  row_count integer not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.app_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'web')),
  min_version text not null default '1.0.0',
  latest_version text not null default '1.0.0',
  force_update boolean not null default false,
  update_url text,
  release_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.impersonation_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  actor_user_id text not null,
  target_user_id text not null,
  reason text not null,
  status text not null default 'active' check (status in ('active', 'expired', 'revoked')),
  expires_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.tenant_usage (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period_month text not null,
  users_count integer not null default 0,
  rooms_count integer not null default 0,
  transactions_count integer not null default 0,
  storage_bytes bigint not null default 0,
  api_calls integer not null default 0,
  import_rows_month integer not null default 0,
  plan_limits jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (tenant_id, period_month)
);

create table if not exists public.app_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete set null,
  user_id text,
  request_id text,
  level text not null default 'info' check (level in ('debug', 'info', 'warn', 'error')),
  source text not null default 'app',
  message text not null,
  latency_ms integer,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 3. Row level security
alter table public.user_roles enable row level security;
alter table public.workspaces enable row level security;
alter table public.customer_workspaces enable row level security;
alter table public.tenants enable row level security;
alter table public.tenant_members enable row level security;
alter table public.audit_log enable row level security;
alter table public.feature_flags enable row level security;
alter table public.import_jobs enable row level security;
alter table public.import_rows enable row level security;
alter table public.export_jobs enable row level security;
alter table public.app_versions enable row level security;
alter table public.impersonation_sessions enable row level security;
alter table public.tenant_usage enable row level security;
alter table public.app_logs enable row level security;

-- 4. Privileges (least privilege; workspaces/customer_workspaces/audit_log have NO client delete)
revoke all on table public.user_roles, public.workspaces, public.customer_workspaces from public, anon, authenticated;
grant usage on schema public to authenticated, service_role;
grant select on table public.user_roles to authenticated;
grant select, insert, update on table public.workspaces to authenticated;
grant select, insert, update on table public.customer_workspaces to authenticated;
grant all on table public.user_roles, public.workspaces, public.customer_workspaces to service_role;

-- 5. Private helpers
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

-- 6. Core per-user policies (preserve existing mobile app contracts)
drop policy if exists "Users read own role" on public.user_roles;
create policy "Users read own role" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()::text));

drop policy if exists "Owners read own workspace" on public.workspaces;
drop policy if exists "Owners insert own workspace" on public.workspaces;
drop policy if exists "Owners update own workspace" on public.workspaces;
create policy "Owners read own workspace" on public.workspaces
  for select to authenticated
  using (user_id = (select auth.uid()::text) and (select private.current_user_role()) in ('owner', 'admin'));
create policy "Owners insert own workspace" on public.workspaces
  for insert to authenticated
  with check (user_id = (select auth.uid()::text) and (select private.current_user_role()) in ('owner', 'admin'));
create policy "Owners update own workspace" on public.workspaces
  for update to authenticated
  using (user_id = (select auth.uid()::text) and (select private.current_user_role()) in ('owner', 'admin'))
  with check (user_id = (select auth.uid()::text) and (select private.current_user_role()) in ('owner', 'admin'));

drop policy if exists "Customers read own workspace" on public.customer_workspaces;
drop policy if exists "Customers insert own workspace" on public.customer_workspaces;
drop policy if exists "Customers update own workspace" on public.customer_workspaces;
create policy "Customers read own workspace" on public.customer_workspaces
  for select to authenticated
  using (user_id = (select auth.uid()::text) and (select private.current_user_role()) = 'customer');
create policy "Customers insert own workspace" on public.customer_workspaces
  for insert to authenticated
  with check (user_id = (select auth.uid()::text) and (select private.current_user_role()) = 'customer');
create policy "Customers update own workspace" on public.customer_workspaces
  for update to authenticated
  using (user_id = (select auth.uid()::text) and (select private.current_user_role()) = 'customer')
  with check (user_id = (select auth.uid()::text) and (select private.current_user_role()) = 'customer');

-- 7. Database-owned role assignment on signup (unchanged)
create or replace function private.assign_user_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned_role text;
begin
  assigned_role := case when new.raw_user_meta_data ->> 'role' = 'customer' then 'customer' else 'owner' end;
  insert into public.user_roles (user_id, role)
  values (new.id::text, assigned_role)
  on conflict (user_id) do nothing;
  return new;
end $$;
revoke all on function private.assign_user_role() from public, anon, authenticated;

drop trigger if exists assign_user_role_after_signup on auth.users;
create trigger assign_user_role_after_signup
  after insert on auth.users
  for each row execute function private.assign_user_role();

-- 8. Realtime replication
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workspaces'
  ) then
    alter publication supabase_realtime add table public.workspaces;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'customer_workspaces'
  ) then
    alter publication supabase_realtime add table public.customer_workspaces;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tenants'
  ) then
    alter publication supabase_realtime add table public.tenants;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'import_jobs'
  ) then
    alter publication supabase_realtime add table public.import_jobs;
  end if;
end $$;
