import type { DevPortalRole } from './appData';

export type TenantPlan = 'starter' | 'growth' | 'pro' | 'enterprise';
export type TenantStatus = 'active' | 'suspended' | 'archived';

export interface TenantConfigJson {
  emailTemplates?: {
    welcomeSubject?: string;
    welcomeBody?: string;
    rentReminderSubject?: string;
    rentReminderBody?: string;
  };
  scheduledMaintenance?: {
    startAt?: string;
    endAt?: string;
    message?: string;
    notified24h?: boolean;
    notified1h?: boolean;
  };
  importTemplates?: Record<string, Record<string, string>>;
  archivedTransactionIds?: string[];
  [key: string]: unknown;
}

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  plan: TenantPlan;
  status: TenantStatus;
  owner_user_id: string | null;
  logo_url: string | null;
  brand_color: string;
  timezone: string;
  currency: string;
  maintenance_mode: boolean;
  maintenance_message: string | null;
  maintenance_until: string | null;
  subscription_active: boolean;
  subscription_expires_at: string | null;
  min_app_version_ios: string;
  min_app_version_android: string;
  min_app_version_web: string;
  force_update: boolean;
  config: TenantConfigJson;
  created_at: string;
  updated_at: string;
}

export interface TenantMember {
  id: string;
  tenant_id: string;
  user_id: string;
  role: string;
  status: 'active' | 'inactive' | 'suspended';
  created_at: string;
  updated_at: string;
}

export interface AuditLogEntry {
  id: string;
  tenant_id: string | null;
  actor_user_id: string;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  request_id: string | null;
  created_at: string;
}

export interface FeatureFlag {
  id: string;
  key: string;
  tenant_id: string | null;
  description: string;
  enabled: boolean;
  rollout_pct: number;
  payload: Record<string, unknown>;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export type ImportEntityType = 'rooms' | 'members' | 'transactions' | 'staff' | 'deposits';
export type ImportFormat = 'csv' | 'xlsx' | 'json';

export interface ImportJob {
  id: string;
  tenant_id: string;
  created_by: string;
  entity_type: ImportEntityType;
  format: ImportFormat;
  storage_path: string;
  file_name: string | null;
  status: 'pending' | 'validating' | 'processing' | 'completed' | 'failed' | 'cancelled';
  total_rows: number;
  processed_rows: number;
  success_rows: number;
  error_rows: number;
  column_mapping: Record<string, string>;
  options: Record<string, unknown>;
  errors_csv_path: string | null;
  summary: Record<string, unknown>;
  idempotency_key: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExportJob {
  id: string;
  tenant_id: string;
  created_by: string;
  entity_type: 'rooms' | 'members' | 'transactions' | 'staff' | 'deposits' | 'audit_log' | 'workspaces';
  format: ImportFormat;
  filters: Record<string, unknown>;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  storage_path: string | null;
  download_url: string | null;
  row_count: number;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface AppVersionConfig {
  id: string;
  tenant_id: string | null;
  platform: 'ios' | 'android' | 'web';
  min_version: string;
  latest_version: string;
  force_update: boolean;
  update_url: string | null;
  release_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ImpersonationSession {
  id: string;
  tenant_id: string;
  actor_user_id: string;
  target_user_id: string;
  reason: string;
  status: 'active' | 'expired' | 'revoked';
  expires_at: string;
  ended_at: string | null;
  created_at: string;
}

export interface TenantUsage {
  id: string;
  tenant_id: string;
  period_month: string;
  users_count: number;
  rooms_count: number;
  transactions_count: number;
  storage_bytes: number;
  api_calls: number;
  import_rows_month: number;
  plan_limits: {
    maxRooms?: number;
    maxUsers?: number;
    maxStorageMb?: number;
    maxImportRows?: number;
  };
  updated_at: string;
}

export interface AppLogEntry {
  id: string;
  tenant_id: string | null;
  user_id: string | null;
  request_id: string | null;
  level: 'debug' | 'info' | 'warn' | 'error';
  source: string;
  message: string;
  latency_ms: number | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AppRuntimeConfig {
  tenantId: string | null;
  tenantSlug: string | null;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  maintenanceUntil: string | null;
  minVersion: string;
  latestVersion: string;
  forceUpdate: boolean;
  updateAvailable: boolean;
  updateUrl: string | null;
  subscriptionActive: boolean;
  subscriptionExpiresAt: string | null;
  accessAllowed: boolean;
}

export interface DevSession {
  uid: string;
  email: string;
  displayName?: string;
  role: DevPortalRole;
  tenantId: string | null;
  loginAt: number;
  lastActivityAt: number;
  mfaVerified?: boolean;
}

export type DevPortalPage =
  | 'Dashboard'
  | 'TenantList'
  | 'TenantDetail'
  | 'CreateTenant'
  | 'MemberList'
  | 'MemberForm'
  | 'StaffList'
  | 'StaffForm'
  | 'RoomList'
  | 'RoomForm'
  | 'TransactionList'
  | 'TransactionForm'
  | 'DepositList'
  | 'RequestList'
  | 'NotificationComposer'
  | 'PolicyEditor'
  | 'Reports'
  | 'DataBrowser'
  | 'ImportWizard'
  | 'ExportWizard'
  | 'ConfigEditor'
  | 'AuditLog'
  | 'UsageDashboard'
  | 'SqlConsole'
  | 'RlsTester'
  | 'FlagPlayground'
  | 'LogViewer';
