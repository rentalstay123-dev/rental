# Luvora In-App Developer Portal

The Luvora Developer Portal is built directly inside the Expo / React Native mobile and web app (`src/screens/dev/`). Regular users never see any developer UI unless explicitly unlocked and authenticated with an elevated role.

## 1. Access & Security Model

1. **Hidden Unlock Gesture**: Long-press `LuvoraLogo` (`src/components/LuvoraLogo.tsx`) on `LoadingScreen` or `LoginScreen` for **10 seconds** (`delayLongPress={10000}`).
   - Sets `@luvora_dev_unlocked = 'true'` and records activity in `@luvora_dev_last_activity`.
   - Reveals a subtle **Developer Login** link at the bottom of `LoginScreen`.
   - Automatically locks after **30 minutes** of inactivity.
2. **Developer Authentication (`DevLoginScreen`)**:
   - Authenticates via Supabase Auth (`signInWithPassword`) + optional TOTP MFA challenge (`supabase.auth.mfa`).
   - Checks `public.user_roles.role`: only `platform_admin`, `tenant_admin`, `tenant_operator`, `support`, and `billing` are allowed. `owner`, `customer`, and `admin` are rejected with **Access denied**.
   - Stores dev session separately in `@luvora_dev_session` (8-hour max age, 30-min inactivity timeout).
3. **Portal Navigation (`DevPortalNavigator`)**:
   - Renders when `devSession` is active in `App.tsx`, with a persistent **Exit Dev Mode** button in the top bar.

## 2. Multi-Tenancy & Roles

Migrations in `supabase/migrations/`:
- `20261130000001_tenants_and_roles.sql`: Adds `tenants`, `tenant_members`, extends `user_roles.role` CHECK constraint, links `workspaces.tenant_id` and `customer_workspaces.tenant_id` (nullable FKs for full backward compatibility), and defines `private.current_tenant_id()`, `private.is_platform_admin()`, and `private.is_tenant_member(uuid)`.
- `20261130000002_dev_portal_tables.sql`: Adds `audit_log` (append-only; `UPDATE`/`DELETE` revoked), `feature_flags`, `import_jobs` (Realtime enabled), `import_rows`, `export_jobs`, `app_versions`, `impersonation_sessions`, `tenant_usage`, `app_logs`, `public.get_app_runtime_config()`, `private.process_scheduled_maintenance()` (`pg_cron`), and Storage buckets (`dev-imports`, `dev-exports`, `tenant-assets`).
- `20261130000003_dev_sql_rpc.sql`: Adds `service_role`-only `dev_exec_readonly_sql` (30s timeout, 1000 row cap, read-only transaction, DDL/DML blocklist) and `dev_test_rls_as_user`.

| Role | Scope | Capabilities |
|---|---|---|
| `platform_admin` | All tenants | Full CRUD, tenant provisioning, SQL Console, RLS Tester |
| `tenant_admin` | Own tenant | Full tenant management, config, flags, imports, exports, members |
| `tenant_operator` | Own tenant | Operational CRUD (rooms, members, staff, requests), imports |
| `support` | Own tenant | Read-only + time-boxed (15 min) audited impersonation |
| `billing` | Own tenant | Usage, billing quotas, reports, exports |

## 3. Edge Functions (`supabase/functions/`)

- `version/index.ts`: Public `GET /functions/v1/version?platform=ios&version=1.0.0&tenant=slug` returning force-update and maintenance status.
- `import-worker/index.ts`: Parses CSV (`papaparse`), XLSX (`xlsx`), and JSON from Storage bucket `dev-imports`, validates rows, merges into target JSONB columns (`workspaces.rooms`, `workspaces.staff`, `workspaces.transactions`, `workspaces.deposits`, `customer_workspaces.workspace_data`) in batches of 500 while preserving unrelated columns and `stripUndefined`, updates `import_jobs` progress via Realtime, writes error CSVs, and logs to `audit_log`.
- `dev-admin/index.ts`: Verifies caller JWT + role server-side (never trusting client `tenant_id` for non-platform admins) for `create_tenant`, `bulk_tenant_status`, `assign_role`, `reset_workspace`, `start_impersonation`, `exec_sql`, `test_rls`, `generate_export`, and `notify_scheduled_maintenance`.

## 4. Maintenance Mode & Force Update (App Side)

- On boot, `App.tsx` fetches `get_app_runtime_config` (non-blocking 2.5s timeout fallback).
- If `forceUpdate` is true (`APP_VERSION < minVersion`), `ForceUpdateScreen` blocks normal app entry with the store link.
- If `maintenanceMode` is true, `MaintenanceScreen` is shown and `isMaintenanceMode` blocks all mutations in `AppDataProvider` and `CustomerDataProvider` while keeping reads functional.
- If `updateAvailable` is true (between `minVersion` and `latestVersion`), a dismissible `UpdateAvailableBanner` appears.

## 5. Seed Templates & Verification

- Sample import CSVs live in `scripts/seed/` (`rooms.csv`, `members.csv`, `staff.csv`, `transactions.csv`, `deposits.csv`).
- Run checks:
  ```bash
  npx tsc --noEmit
  npx expo lint
  npm test
  ```
- RLS pgTAP integration tests live in `supabase/tests/workspace_rls_test.sql` and `supabase/tests/dev_portal_rls_test.sql`.
