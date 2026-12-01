-- Integration tests for Developer Portal multi-tenant & role-based RLS contracts.
-- Preserves all contracts verified in workspace_rls_test.sql.
BEGIN;
SELECT plan(18);

-- Create test users
INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'platform@luvora.test', '{"role":"owner"}'::jsonb),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'tadmin1@luvora.test', '{"role":"owner"}'::jsonb),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'authenticated', 'authenticated', 'support1@luvora.test', '{"role":"owner"}'::jsonb),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'authenticated', 'authenticated', 'billing1@luvora.test', '{"role":"owner"}'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'authenticated', 'authenticated', 'tadmin2@luvora.test', '{"role":"owner"}'::jsonb);

-- Promote elevated roles (as service/superuser)
UPDATE public.user_roles SET role = 'platform_admin' WHERE user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
UPDATE public.user_roles SET role = 'tenant_admin' WHERE user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
UPDATE public.user_roles SET role = 'support' WHERE user_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
UPDATE public.user_roles SET role = 'billing' WHERE user_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
UPDATE public.user_roles SET role = 'tenant_admin' WHERE user_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

-- Create two tenants
INSERT INTO public.tenants (id, slug, name, plan, status, owner_user_id)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'tenant-alpha', 'Alpha Residency', 'pro', 'active', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  ('20000000-0000-0000-0000-000000000002', 'tenant-beta', 'Beta Residency', 'starter', 'active', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee');

INSERT INTO public.tenant_members (tenant_id, user_id, role)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'tenant_admin'),
  ('10000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'support'),
  ('10000000-0000-0000-0000-000000000001', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'billing'),
  ('20000000-0000-0000-0000-000000000002', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'tenant_admin');

INSERT INTO public.workspaces (user_id, tenant_id, profile)
VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '10000000-0000-0000-0000-000000000001', '{"propertyName":"Alpha Residency"}'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '20000000-0000-0000-0000-000000000002', '{"propertyName":"Beta Residency"}'::jsonb);

INSERT INTO public.tenant_usage (tenant_id, period_month, rooms_count)
VALUES
  ('10000000-0000-0000-0000-000000000001', '2026-11', 24),
  ('20000000-0000-0000-0000-000000000002', '2026-11', 8);

INSERT INTO public.audit_log (tenant_id, actor_user_id, actor_role, action, entity_type)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'tenant_admin', 'create', 'tenant');

-- 1. Platform admin sees both tenants and both workspaces
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
SELECT is((SELECT count(*)::int FROM public.tenants WHERE slug IN ('tenant-alpha', 'tenant-beta')), 2, 'platform_admin sees all tenants');
SELECT is((SELECT count(*)::int FROM public.workspaces WHERE tenant_id IN ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002')), 2, 'platform_admin sees all tenant workspaces');

-- 2. Tenant admin (Alpha) sees only Alpha, cannot see Beta, cannot update Beta
SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
SELECT is((SELECT count(*)::int FROM public.tenants WHERE slug IN ('tenant-alpha', 'tenant-beta')), 1, 'tenant_admin sees only own tenant');
SELECT is_empty($$SELECT * FROM public.workspaces WHERE tenant_id = '20000000-0000-0000-0000-000000000002'$$, 'tenant_admin cannot read other tenant workspace');
SELECT is_empty($$UPDATE public.tenants SET name = 'Hacked' WHERE id = '20000000-0000-0000-0000-000000000002' RETURNING id$$, 'tenant_admin cannot update other tenant');
SELECT results_eq($$UPDATE public.tenants SET timezone = 'UTC' WHERE id = '10000000-0000-0000-0000-000000000001' RETURNING slug$$, ARRAY['tenant-alpha'::text], 'tenant_admin can update own tenant');
SELECT throws_ok($$UPDATE public.audit_log SET action = 'tampered' WHERE tenant_id = '10000000-0000-0000-0000-000000000001'$$, '42501', NULL, 'audit_log cannot be updated');
SELECT throws_ok($$DELETE FROM public.audit_log WHERE tenant_id = '10000000-0000-0000-0000-000000000001'$$, '42501', NULL, 'audit_log cannot be deleted');

-- 3. Support (Alpha) can read Alpha workspace & create impersonation, cannot update workspace or tenant
SET LOCAL request.jwt.claim.sub = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
SELECT is((SELECT count(*)::int FROM public.workspaces WHERE tenant_id = '10000000-0000-0000-0000-000000000001'), 1, 'support can read own tenant workspace');
SELECT is_empty($$UPDATE public.workspaces SET initialized = false WHERE tenant_id = '10000000-0000-0000-0000-000000000001' RETURNING user_id$$, 'support cannot mutate workspace');
SELECT is_empty($$UPDATE public.tenants SET name = 'Changed' WHERE id = '10000000-0000-0000-0000-000000000001' RETURNING id$$, 'support cannot mutate tenant');
SELECT results_eq(
  $$INSERT INTO public.impersonation_sessions (tenant_id, actor_user_id, target_user_id, reason, expires_at) VALUES ('10000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Debug ticket #12', now() + interval '15 minutes') RETURNING status$$,
  ARRAY['active'::text],
  'support can create scoped impersonation session'
);

-- 4. Billing (Alpha) can read tenant_usage for Alpha, cannot read Beta, cannot insert import jobs
SET LOCAL request.jwt.claim.sub = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
SELECT is((SELECT rooms_count FROM public.tenant_usage WHERE tenant_id = '10000000-0000-0000-0000-000000000001'), 24, 'billing reads own tenant usage');
SELECT is_empty($$SELECT * FROM public.tenant_usage WHERE tenant_id = '20000000-0000-0000-0000-000000000002'$$, 'billing cannot read other tenant usage');
SELECT throws_ok(
  $$INSERT INTO public.import_jobs (tenant_id, created_by, entity_type, format, storage_path) VALUES ('10000000-0000-0000-0000-000000000001', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'rooms', 'csv', 'test.csv')$$,
  '42501',
  NULL,
  'billing cannot create import jobs'
);

-- 5. Anon can call public.get_app_runtime_config safely without reading private tables
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.tenants$$, '42501', NULL, 'anon cannot read tenants table');
SELECT throws_ok($$SELECT * FROM public.audit_log$$, '42501', NULL, 'anon cannot read audit_log');
SELECT is((public.get_app_runtime_config('ios', 'tenant-alpha') ->> 'tenantSlug'), 'tenant-alpha', 'anon can fetch safe runtime status via RPC');

SELECT * FROM finish();
ROLLBACK;
