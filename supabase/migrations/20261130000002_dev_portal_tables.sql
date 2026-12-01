-- Migration 2: Developer Portal operational tables, audit log, flags, imports, exports,
-- app versions, impersonation, usage, structured logs, storage buckets, and cron maintenance.
-- Idempotent: safe to re-run.

-- 1. Audit Log (append-only; UPDATE & DELETE revoked from authenticated and anon)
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

create index if not exists idx_audit_log_tenant_created on public.audit_log(tenant_id, created_at desc);
create index if not exists idx_audit_log_actor on public.audit_log(actor_user_id);

-- 2. Feature Flags (global when tenant_id is NULL, or per-tenant override)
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

create unique index if not exists idx_feature_flags_global_key
  on public.feature_flags(key) where tenant_id is null;
create unique index if not exists idx_feature_flags_tenant_key
  on public.feature_flags(key, tenant_id) where tenant_id is not null;

-- 3. Import Jobs & Rows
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

create index if not exists idx_import_jobs_tenant_created on public.import_jobs(tenant_id, created_at desc);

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

create index if not exists idx_import_rows_job_row on public.import_rows(job_id, row_number);

-- 4. Export Jobs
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

create index if not exists idx_export_jobs_tenant_created on public.export_jobs(tenant_id, created_at desc);

-- 5. App Versions (force update & soft update config per platform, global or tenant override)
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

create unique index if not exists idx_app_versions_global_platform
  on public.app_versions(platform) where tenant_id is null;
create unique index if not exists idx_app_versions_tenant_platform
  on public.app_versions(tenant_id, platform) where tenant_id is not null;

-- 6. Impersonation Sessions (short-lived, audited)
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

create index if not exists idx_impersonation_tenant on public.impersonation_sessions(tenant_id, created_at desc);

-- 7. Tenant Usage & Billing Metrics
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

-- 8. Structured Application Logs & Observability Metrics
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

create index if not exists idx_app_logs_tenant_created on public.app_logs(tenant_id, created_at desc);
create index if not exists idx_app_logs_level_created on public.app_logs(level, created_at desc);

-- 9. Enable RLS on every new table
alter table public.audit_log enable row level security;
alter table public.feature_flags enable row level security;
alter table public.import_jobs enable row level security;
alter table public.import_rows enable row level security;
alter table public.export_jobs enable row level security;
alter table public.app_versions enable row level security;
alter table public.impersonation_sessions enable row level security;
alter table public.tenant_usage enable row level security;
alter table public.app_logs enable row level security;

-- 10. Least-privilege table grants (audit_log UPDATE/DELETE strictly revoked!)
revoke all on table public.audit_log from public, anon, authenticated;
revoke all on table public.feature_flags from public, anon, authenticated;
revoke all on table public.import_jobs from public, anon, authenticated;
revoke all on table public.import_rows from public, anon, authenticated;
revoke all on table public.export_jobs from public, anon, authenticated;
revoke all on table public.app_versions from public, anon, authenticated;
revoke all on table public.impersonation_sessions from public, anon, authenticated;
revoke all on table public.tenant_usage from public, anon, authenticated;
revoke all on table public.app_logs from public, anon, authenticated;

grant select, insert on table public.audit_log to authenticated;
grant select, insert, update, delete on table public.feature_flags to authenticated;
grant select, insert, update on table public.import_jobs to authenticated;
grant select, insert on table public.import_rows to authenticated;
grant select, insert, update on table public.export_jobs to authenticated;
grant select, insert, update, delete on table public.app_versions to authenticated;
grant select, insert, update on table public.impersonation_sessions to authenticated;
grant select, insert, update on table public.tenant_usage to authenticated;
grant select, insert on table public.app_logs to authenticated;

grant all on table
  public.audit_log,
  public.feature_flags,
  public.import_jobs,
  public.import_rows,
  public.export_jobs,
  public.app_versions,
  public.impersonation_sessions,
  public.tenant_usage,
  public.app_logs
  to service_role;

-- 11. RLS Policies

-- audit_log
drop policy if exists "Platform admins read all audit logs" on public.audit_log;
drop policy if exists "Tenant admins read own tenant audit logs" on public.audit_log;
drop policy if exists "Portal users insert audit logs" on public.audit_log;

create policy "Platform admins read all audit logs" on public.audit_log
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy "Tenant admins read own tenant audit logs" on public.audit_log
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'support', 'billing')
  );

create policy "Portal users insert audit logs" on public.audit_log
  for insert to authenticated
  with check (
    actor_user_id = (select auth.uid()::text)
    and (
      (select private.is_platform_admin())
      or (
        tenant_id = (select private.current_tenant_id())
        and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'support', 'owner')
      )
    )
  );

-- feature_flags
drop policy if exists "Platform admins manage all feature flags" on public.feature_flags;
drop policy if exists "Users read global or own tenant flags" on public.feature_flags;
drop policy if exists "Tenant admins manage own tenant flags" on public.feature_flags;

create policy "Platform admins manage all feature flags" on public.feature_flags
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Users read global or own tenant flags" on public.feature_flags
  for select to authenticated
  using (
    tenant_id is null
    or tenant_id = (select private.current_tenant_id())
  );

create policy "Tenant admins manage own tenant flags" on public.feature_flags
  for all to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  );

-- import_jobs
drop policy if exists "Platform admins manage all import jobs" on public.import_jobs;
drop policy if exists "Tenant portal users read own import jobs" on public.import_jobs;
drop policy if exists "Tenant admins and operators create import jobs" on public.import_jobs;
drop policy if exists "Tenant admins update own import jobs" on public.import_jobs;

create policy "Platform admins manage all import jobs" on public.import_jobs
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Tenant portal users read own import jobs" on public.import_jobs
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'support')
  );

create policy "Tenant admins and operators create import jobs" on public.import_jobs
  for insert to authenticated
  with check (
    tenant_id = (select private.current_tenant_id())
    and created_by = (select auth.uid()::text)
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator')
  );

create policy "Tenant admins update own import jobs" on public.import_jobs
  for update to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator')
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator')
  );

-- import_rows
drop policy if exists "Platform admins manage all import rows" on public.import_rows;
drop policy if exists "Tenant portal users read own import rows" on public.import_rows;
drop policy if exists "Tenant admins insert own import rows" on public.import_rows;

create policy "Platform admins manage all import rows" on public.import_rows
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Tenant portal users read own import rows" on public.import_rows
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'support')
  );

create policy "Tenant admins insert own import rows" on public.import_rows
  for insert to authenticated
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator')
  );

-- export_jobs
drop policy if exists "Platform admins manage all export jobs" on public.export_jobs;
drop policy if exists "Tenant portal users read own export jobs" on public.export_jobs;
drop policy if exists "Tenant portal users create own export jobs" on public.export_jobs;

create policy "Platform admins manage all export jobs" on public.export_jobs
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Tenant portal users read own export jobs" on public.export_jobs
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'support', 'billing')
  );

create policy "Tenant portal users create own export jobs" on public.export_jobs
  for insert to authenticated
  with check (
    tenant_id = (select private.current_tenant_id())
    and created_by = (select auth.uid()::text)
    and (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'billing')
  );

-- app_versions
drop policy if exists "Platform admins manage all app versions" on public.app_versions;
drop policy if exists "Authenticated read app versions" on public.app_versions;
drop policy if exists "Tenant admins manage own tenant app versions" on public.app_versions;

create policy "Platform admins manage all app versions" on public.app_versions
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Authenticated read app versions" on public.app_versions
  for select to authenticated
  using (
    tenant_id is null
    or tenant_id = (select private.current_tenant_id())
  );

create policy "Tenant admins manage own tenant app versions" on public.app_versions
  for all to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) = 'tenant_admin'
  );

-- impersonation_sessions
drop policy if exists "Platform admins manage all impersonation sessions" on public.impersonation_sessions;
drop policy if exists "Support and tenant admins read own tenant impersonation" on public.impersonation_sessions;
drop policy if exists "Support and tenant admins create own tenant impersonation" on public.impersonation_sessions;
drop policy if exists "Support and tenant admins revoke own impersonation" on public.impersonation_sessions;

create policy "Platform admins manage all impersonation sessions" on public.impersonation_sessions
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Support and tenant admins read own tenant impersonation" on public.impersonation_sessions
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'support')
  );

create policy "Support and tenant admins create own tenant impersonation" on public.impersonation_sessions
  for insert to authenticated
  with check (
    tenant_id = (select private.current_tenant_id())
    and actor_user_id = (select auth.uid()::text)
    and (select private.current_user_role()) in ('tenant_admin', 'support')
  );

create policy "Support and tenant admins revoke own impersonation" on public.impersonation_sessions
  for update to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'support')
  )
  with check (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'support')
  );

-- tenant_usage
drop policy if exists "Platform admins manage all tenant usage" on public.tenant_usage;
drop policy if exists "Tenant portal users read own tenant usage" on public.tenant_usage;

create policy "Platform admins manage all tenant usage" on public.tenant_usage
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy "Tenant portal users read own tenant usage" on public.tenant_usage
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'billing', 'support')
  );

-- app_logs
drop policy if exists "Platform admins read all app logs" on public.app_logs;
drop policy if exists "Tenant portal users read own app logs" on public.app_logs;
drop policy if exists "Authenticated insert own app logs" on public.app_logs;

create policy "Platform admins read all app logs" on public.app_logs
  for select to authenticated
  using ((select private.is_platform_admin()));

create policy "Tenant portal users read own app logs" on public.app_logs
  for select to authenticated
  using (
    tenant_id = (select private.current_tenant_id())
    and (select private.current_user_role()) in ('tenant_admin', 'support', 'tenant_operator')
  );

create policy "Authenticated insert own app logs" on public.app_logs
  for insert to authenticated
  with check (
    user_id is null or user_id = (select auth.uid()::text)
  );

-- 12. Public safe startup check RPC (works for anon + authenticated before login)
create or replace function public.get_app_runtime_config(
  p_platform text default 'web',
  p_tenant_slug text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  v_tenant record;
  v_version record;
  v_min_ver text := '1.0.0';
  v_latest_ver text := '1.0.0';
  v_force_update boolean := false;
  v_update_url text := null;
  v_maint_mode boolean := false;
  v_maint_msg text := null;
  v_maint_until timestamptz := null;
begin
  if p_tenant_slug is not null and length(trim(p_tenant_slug)) > 0 then
    select * into v_tenant
    from public.tenants
    where slug = trim(p_tenant_slug)
    limit 1;
  elsif (select auth.uid()) is not null then
    select t.* into v_tenant
    from public.tenants t
    join public.tenant_members tm on tm.tenant_id = t.id
    where tm.user_id = (select auth.uid()::text)
      and tm.status = 'active'
    order by tm.created_at asc
    limit 1;
  end if;

  if v_tenant.id is not null then
    v_maint_mode := coalesce(v_tenant.maintenance_mode, false);
    v_maint_msg := v_tenant.maintenance_message;
    v_maint_until := v_tenant.maintenance_until;
    v_force_update := coalesce(v_tenant.force_update, false);
    if p_platform = 'ios' then
      v_min_ver := coalesce(v_tenant.min_app_version_ios, '1.0.0');
    elsif p_platform = 'android' then
      v_min_ver := coalesce(v_tenant.min_app_version_android, '1.0.0');
    else
      v_min_ver := coalesce(v_tenant.min_app_version_web, '1.0.0');
    end if;
  end if;

  -- Check app_versions override (tenant first, then global)
  if v_tenant.id is not null then
    select * into v_version
    from public.app_versions
    where tenant_id = v_tenant.id and platform = p_platform
    limit 1;
  end if;

  if v_version.id is null then
    select * into v_version
    from public.app_versions
    where tenant_id is null and platform = p_platform
    limit 1;
  end if;

  if v_version.id is not null then
    v_min_ver := v_version.min_version;
    v_latest_ver := v_version.latest_version;
    v_force_update := v_force_update or coalesce(v_version.force_update, false);
    v_update_url := v_version.update_url;
  end if;

  return jsonb_build_object(
    'tenantId', v_tenant.id,
    'tenantSlug', v_tenant.slug,
    'maintenanceMode', v_maint_mode,
    'maintenanceMessage', v_maint_msg,
    'maintenanceUntil', v_maint_until,
    'minVersion', v_min_ver,
    'latestVersion', v_latest_ver,
    'forceUpdate', v_force_update,
    'updateUrl', v_update_url
  );
end $$;

revoke all on function public.get_app_runtime_config(text, text) from public;
grant execute on function public.get_app_runtime_config(text, text) to anon, authenticated;

-- 13. Scheduled maintenance tick function (invoked by pg_cron when available)
create or replace function private.process_scheduled_maintenance()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant record;
  v_sched jsonb;
  v_start timestamptz;
  v_end timestamptz;
  v_now timestamptz := now();
begin
  for v_tenant in
    select id, owner_user_id, maintenance_mode, maintenance_until, config
    from public.tenants
    where status = 'active'
  loop
    -- Auto-disable expired maintenance windows
    if v_tenant.maintenance_mode and v_tenant.maintenance_until is not null and v_tenant.maintenance_until <= v_now then
      update public.tenants
      set maintenance_mode = false,
          updated_at = v_now
      where id = v_tenant.id;
    end if;

    -- Auto-enable scheduled maintenance windows from config.scheduledMaintenance
    v_sched := v_tenant.config -> 'scheduledMaintenance';
    if v_sched is not null and (v_sched ->> 'startAt') is not null then
      v_start := (v_sched ->> 'startAt')::timestamptz;
      v_end := nullif(v_sched ->> 'endAt', '')::timestamptz;
      if not v_tenant.maintenance_mode and v_start <= v_now and (v_end is null or v_end > v_now) then
        update public.tenants
        set maintenance_mode = true,
            maintenance_message = coalesce(v_sched ->> 'message', maintenance_message),
            maintenance_until = v_end,
            updated_at = v_now
        where id = v_tenant.id;
      end if;
    end if;
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'luvora-maintenance-window-tick',
      '* * * * *',
      'select private.process_scheduled_maintenance();'
    );
  end if;
exception when others then
  -- pg_cron not enabled on local/free instance; Edge Function/admin can trigger manually
  null;
end $$;

-- 14. Realtime replication for import_jobs & feature_flags
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'import_jobs'
  ) then
    alter publication supabase_realtime add table public.import_jobs;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'feature_flags'
  ) then
    alter publication supabase_realtime add table public.feature_flags;
  end if;
end $$;

-- 15. Storage buckets for dev imports, exports, and tenant branding/policy assets
insert into storage.buckets (id, name, public)
values
  ('dev-imports', 'dev-imports', false),
  ('dev-exports', 'dev-exports', false),
  ('tenant-assets', 'tenant-assets', true)
on conflict (id) do nothing;

drop policy if exists "Authenticated upload dev imports" on storage.objects;
drop policy if exists "Authenticated read dev imports" on storage.objects;
drop policy if exists "Authenticated read dev exports" on storage.objects;
drop policy if exists "Public read tenant assets" on storage.objects;
drop policy if exists "Authenticated upload tenant assets" on storage.objects;

create policy "Authenticated upload dev imports" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'dev-imports'
    and (
      (select private.is_platform_admin())
      or (select private.current_user_role()) in ('tenant_admin', 'tenant_operator')
    )
  );

create policy "Authenticated read dev imports" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'dev-imports'
    and (
      (select private.is_platform_admin())
      or (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'support')
    )
  );

create policy "Authenticated read dev exports" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'dev-exports'
    and (
      (select private.is_platform_admin())
      or (select private.current_user_role()) in ('tenant_admin', 'tenant_operator', 'support', 'billing')
    )
  );

create policy "Public read tenant assets" on storage.objects
  for select to public
  using (bucket_id = 'tenant-assets');

create policy "Authenticated upload tenant assets" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tenant-assets'
    and (
      (select private.is_platform_admin())
      or (select private.current_user_role()) in ('tenant_admin', 'owner')
    )
  );

-- 16. Default global app_versions row (1.0.0)
insert into public.app_versions (tenant_id, platform, min_version, latest_version, force_update, release_notes)
values
  (null, 'ios', '1.0.0', '1.0.0', false, 'Initial Luvora release'),
  (null, 'android', '1.0.0', '1.0.0', false, 'Initial Luvora release'),
  (null, 'web', '1.0.0', '1.0.0', false, 'Initial Luvora release')
on conflict do nothing;
