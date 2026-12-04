-- Migration: yearly prepaid tenant subscription (on/off toggle + annual renewal).
-- Replaces usage-quota billing with a simple access gate surfaced to the app via
-- get_app_runtime_config. Idempotent and safe to re-run.

-- 1. Subscription columns on tenants
alter table public.tenants
  add column if not exists subscription_active boolean not null default true;

alter table public.tenants
  add column if not exists subscription_expires_at timestamptz;

comment on column public.tenants.subscription_active is
  'Whether the tenant''s prepaid subscription is switched on by the platform.';
comment on column public.tenants.subscription_expires_at is
  'Annual subscription expiry. Access is denied after this instant (null = no expiry).';

-- 2. Extend the public startup check RPC with subscription/access status.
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
  v_sub_active boolean := true;
  v_sub_expires timestamptz := null;
  v_access_allowed boolean := true;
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
    v_sub_active := coalesce(v_tenant.subscription_active, true);
    v_sub_expires := v_tenant.subscription_expires_at;
    if p_platform = 'ios' then
      v_min_ver := coalesce(v_tenant.min_app_version_ios, '1.0.0');
    elsif p_platform = 'android' then
      v_min_ver := coalesce(v_tenant.min_app_version_android, '1.0.0');
    else
      v_min_ver := coalesce(v_tenant.min_app_version_web, '1.0.0');
    end if;

    -- Whole-tenant gate: owner + residents lose access when switched off or expired.
    v_access_allowed := v_sub_active
      and (v_sub_expires is null or v_sub_expires > now());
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
    'updateUrl', v_update_url,
    'subscriptionActive', v_sub_active,
    'subscriptionExpiresAt', v_sub_expires,
    'accessAllowed', v_access_allowed
  );
end $$;

revoke all on function public.get_app_runtime_config(text, text) from public;
grant execute on function public.get_app_runtime_config(text, text) to anon, authenticated;
