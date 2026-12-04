import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { supabase, SUPABASE_URL } from '../config/supabase';
import {
  DEFAULT_OWNER_PROFILE,
  DEFAULT_WORKSPACE_SETTINGS,
} from '../constants/initialData';
import { createInitialCustomerData } from '../constants/customerInitialData';
import type {
  CustomerWorkspaceData,
  NotificationItem,
  RoomDepositOverride,
  RoomItem,
  StaffMember,
  TransactionItem,
  UserRole,
} from '../types/appData';
import type {
  AppLogEntry,
  AppRuntimeConfig,
  AppVersionConfig,
  AuditLogEntry,
  DevSession,
  ExportJob,
  FeatureFlag,
  ImpersonationSession,
  ImportEntityType,
  ImportFormat,
  ImportJob,
  Tenant,
  TenantMember,
  TenantUsage,
} from '../types/devPortal';
import { compareSemver } from '../utils/importExport';
import { OwnerWorkspaceRow, stripUndefined } from './supabaseService';

export const APP_VERSION = '1.0.0';
export const DEV_UNLOCK_KEY = '@luvora_dev_unlocked';
export const DEV_SESSION_KEY = '@luvora_dev_session';
export const DEV_LAST_ACTIVITY_KEY = '@luvora_dev_last_activity';
export const DEV_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const DEV_SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8 hours
const TENANT_CACHE_TTL_MS = 60 * 1000; // 60 seconds

const tenantConfigCache = new Map<string, { tenant: Tenant; expiresAt: number }>();

export function invalidateTenantCache(tenantId?: string): void {
  if (tenantId) {
    tenantConfigCache.delete(tenantId);
  } else {
    tenantConfigCache.clear();
  }
}

export function createRequestId(): string {
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// --- Dev Unlock & Session Persistence ---

export async function unlockDevPortal(): Promise<void> {
  const now = String(Date.now());
  await AsyncStorage.multiSet([
    [DEV_UNLOCK_KEY, 'true'],
    [DEV_LAST_ACTIVITY_KEY, now],
  ]);
}

export async function isDevPortalUnlocked(): Promise<boolean> {
  try {
    const [[, unlocked], [, lastActivityRaw]] = await AsyncStorage.multiGet([
      DEV_UNLOCK_KEY,
      DEV_LAST_ACTIVITY_KEY,
    ]);
    if (unlocked !== 'true') return false;
    const last = Number(lastActivityRaw || '0');
    if (last > 0 && Date.now() - last > DEV_INACTIVITY_TIMEOUT_MS) {
      await lockDevPortal();
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function lockDevPortal(): Promise<void> {
  await AsyncStorage.multiRemove([DEV_UNLOCK_KEY, DEV_SESSION_KEY, DEV_LAST_ACTIVITY_KEY]);
}

export async function touchDevActivity(): Promise<void> {
  try {
    await AsyncStorage.setItem(DEV_LAST_ACTIVITY_KEY, String(Date.now()));
  } catch {
    // Ignore storage error
  }
}

export async function saveDevSession(session: DevSession): Promise<void> {
  await AsyncStorage.multiSet([
    [DEV_SESSION_KEY, JSON.stringify(session)],
    [DEV_LAST_ACTIVITY_KEY, String(session.lastActivityAt)],
  ]);
}

export async function loadDevSession(): Promise<DevSession | null> {
  try {
    const raw = await AsyncStorage.getItem(DEV_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DevSession;
    const now = Date.now();
    if (now - parsed.loginAt > DEV_SESSION_MAX_AGE_MS) {
      await clearDevSession();
      return null;
    }
    const lastRaw = await AsyncStorage.getItem(DEV_LAST_ACTIVITY_KEY);
    const lastActivity = Number(lastRaw || parsed.lastActivityAt || 0);
    if (lastActivity > 0 && now - lastActivity > DEV_INACTIVITY_TIMEOUT_MS) {
      await clearDevSession();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function clearDevSession(): Promise<void> {
  await AsyncStorage.removeItem(DEV_SESSION_KEY);
}

// --- Runtime Startup Config (Maintenance + Force Update) ---

const DEFAULT_RUNTIME_CONFIG: AppRuntimeConfig = {
  tenantId: null,
  tenantSlug: null,
  maintenanceMode: false,
  maintenanceMessage: null,
  maintenanceUntil: null,
  minVersion: APP_VERSION,
  latestVersion: APP_VERSION,
  forceUpdate: false,
  updateAvailable: false,
  updateUrl: null,
  subscriptionActive: true,
  subscriptionExpiresAt: null,
  accessAllowed: true,
};

export async function fetchAppRuntimeConfig(tenantSlug?: string | null): Promise<AppRuntimeConfig> {
  const platform: 'ios' | 'android' | 'web' =
    Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';

  try {
    const rpcPromise = supabase.rpc('get_app_runtime_config', {
      p_platform: platform,
      p_tenant_slug: tenantSlug ?? null,
    });
    const timeoutPromise = new Promise<{ data: null; error: Error }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: new Error('timeout') }), 2500)
    );

    const result = await Promise.race([rpcPromise, timeoutPromise]);
    if (result.error || !result.data) {
      return DEFAULT_RUNTIME_CONFIG;
    }

    const cfg = result.data as Partial<AppRuntimeConfig>;
    const minVer = cfg.minVersion || APP_VERSION;
    const latestVer = cfg.latestVersion || minVer;
    const belowMin = compareSemver(APP_VERSION, minVer) < 0;
    const belowLatest = compareSemver(APP_VERSION, latestVer) < 0;

    return {
      tenantId: cfg.tenantId ?? null,
      tenantSlug: cfg.tenantSlug ?? null,
      maintenanceMode: Boolean(cfg.maintenanceMode),
      maintenanceMessage: cfg.maintenanceMessage ?? null,
      maintenanceUntil: cfg.maintenanceUntil ?? null,
      minVersion: minVer,
      latestVersion: latestVer,
      forceUpdate: Boolean(cfg.forceUpdate && belowMin) || belowMin,
      updateAvailable: belowLatest,
      updateUrl: cfg.updateUrl ?? null,
      subscriptionActive: cfg.subscriptionActive ?? true,
      subscriptionExpiresAt: cfg.subscriptionExpiresAt ?? null,
      accessAllowed: cfg.accessAllowed ?? true,
    };
  } catch {
    return DEFAULT_RUNTIME_CONFIG;
  }
}

// --- Structured Logging & Audit ---

export async function logAppEvent(params: {
  tenantId?: string | null;
  userId?: string | null;
  level?: 'debug' | 'info' | 'warn' | 'error';
  source?: string;
  message: string;
  latencyMs?: number;
  metadata?: Record<string, unknown>;
  requestId?: string;
}): Promise<void> {
  try {
    await supabase.from('app_logs').insert({
      tenant_id: params.tenantId ?? null,
      user_id: params.userId ?? null,
      request_id: params.requestId ?? createRequestId(),
      level: params.level ?? 'info',
      source: params.source ?? 'dev-portal',
      message: params.message,
      latency_ms: params.latencyMs ?? null,
      metadata: stripUndefined(params.metadata ?? {}),
    });
  } catch {
    // Logging must never crash caller
  }
}

export async function recordAuditLog(params: {
  tenantId: string | null;
  actorUserId: string;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await supabase.from('audit_log').insert({
      tenant_id: params.tenantId,
      actor_user_id: params.actorUserId,
      actor_role: params.actorRole ?? null,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      reason: params.reason ?? null,
      before_data: params.beforeData ? stripUndefined(params.beforeData) : null,
      after_data: params.afterData ? stripUndefined(params.afterData) : null,
      metadata: stripUndefined(params.metadata ?? {}),
      request_id: createRequestId(),
    });
  } catch {
    // Non-blocking audit fallback
  }
}

// --- Edge Function Caller ---

export async function invokeDevAdmin<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('No active authenticated session for Edge Function call');
  }

  const requestId = createRequestId();
  const started = Date.now();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/dev-admin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action, requestId, ...payload }),
  });

  const json = await response.json().catch(() => ({}));
  const latencyMs = Date.now() - started;
  if (!response.ok) {
    void logAppEvent({
      level: 'error',
      source: 'dev-admin-client',
      message: `Action ${action} failed: ${json?.error || response.status}`,
      latencyMs,
      requestId,
    });
    throw new Error(json?.error || `Request failed (${response.status})`);
  }
  return json as T;
}

// --- Tenants & Members ---

export async function listTenants(options?: {
  status?: string;
  search?: string;
}): Promise<Tenant[]> {
  let query = supabase.from('tenants').select('*').order('created_at', { ascending: false });
  if (options?.status && options.status !== 'all') {
    query = query.eq('status', options.status);
  }
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []) as Tenant[];
  rows.forEach((t) => {
    tenantConfigCache.set(t.id, { tenant: t, expiresAt: Date.now() + TENANT_CACHE_TTL_MS });
  });
  if (options?.search?.trim()) {
    const q = options.search.trim().toLowerCase();
    return rows.filter(
      (t) => t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q)
    );
  }
  return rows;
}

export async function getTenantById(tenantId: string): Promise<Tenant | null> {
  const cached = tenantConfigCache.get(tenantId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tenant;
  }
  const { data, error } = await supabase
    .from('tenants')
    .select('*')
    .eq('id', tenantId)
    .maybeSingle();
  if (error) throw error;
  if (data) {
    const t = data as Tenant;
    tenantConfigCache.set(t.id, { tenant: t, expiresAt: Date.now() + TENANT_CACHE_TTL_MS });
    return t;
  }
  return null;
}

export async function resolveCallerTenantId(userId: string): Promise<string | null> {
  const { data } = await supabase
    .from('tenant_members')
    .select('tenant_id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.tenant_id ?? null;
}

export async function updateTenantConfig(
  tenantId: string,
  patch: Partial<Tenant>,
  actor: { uid: string; role: string },
  reason = 'Config updated'
): Promise<Tenant> {
  const before = await getTenantById(tenantId);
  const { data, error } = await supabase
    .from('tenants')
    .update(
      stripUndefined({
        ...patch,
        updated_at: new Date().toISOString(),
      })
    )
    .eq('id', tenantId)
    .select('*')
    .single();
  if (error) throw error;
  invalidateTenantCache(tenantId);
  await recordAuditLog({
    tenantId,
    actorUserId: actor.uid,
    actorRole: actor.role,
    action: 'update_tenant_config',
    entityType: 'tenants',
    entityId: tenantId,
    reason,
    beforeData: before as unknown as Record<string, unknown>,
    afterData: data as unknown as Record<string, unknown>,
  });
  return data as Tenant;
}

export async function setTenantSubscription(params: {
  tenantId: string;
  active?: boolean;
  expiresAt?: string | null;
  renewYears?: number;
  reason?: string;
}): Promise<Tenant> {
  const payload: Record<string, unknown> = {
    tenantId: params.tenantId,
    reason: params.reason ?? 'Subscription updated via Developer Portal',
  };
  if (params.active !== undefined) payload.active = params.active;
  if (params.expiresAt !== undefined) payload.expiresAt = params.expiresAt;
  if (params.renewYears !== undefined) payload.renewYears = params.renewYears;
  const result = await invokeDevAdmin<{ ok: boolean; tenant: Tenant }>('set_subscription', payload);
  invalidateTenantCache(params.tenantId);
  return result.tenant;
}

export interface CredentialsResult {
  ok: boolean;
  userId: string;
  email: string;
  role: string;
  created: boolean;
  tempPassword: string | null;
}

export interface OwnerCredentials {
  email: string;
  userId: string;
  role: string;
  created: boolean;
  tempPassword: string | null;
}

export async function createCredentials(params: {
  tenantId: string;
  email: string;
  password: string;
  role: string;
  fullName?: string;
  reason?: string;
}): Promise<CredentialsResult> {
  return invokeDevAdmin<CredentialsResult>('create_credentials', {
    tenantId: params.tenantId,
    email: params.email,
    password: params.password,
    role: params.role,
    fullName: params.fullName ?? '',
    reason: params.reason ?? 'Credentials created via Developer Portal',
  });
}

export async function listTenantMembers(tenantId: string): Promise<TenantMember[]> {
  const { data, error } = await supabase
    .from('tenant_members')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as TenantMember[];
}

export interface TenantSummaryMember {
  id: string;
  user_id: string;
  role: string;
  status: string;
  email: string | null;
  full_name: string | null;
  created_at: string;
}

export interface TenantSummaryCounts {
  members: number;
  residents: number;
  ownerWorkspaces: number;
  customerWorkspaces: number;
}

export interface TenantSummary {
  ok: boolean;
  members: TenantSummaryMember[];
  counts: TenantSummaryCounts;
}

export async function fetchTenantSummary(tenantId: string): Promise<TenantSummary> {
  return invokeDevAdmin<TenantSummary>('tenant_summary', { tenantId });
}

// --- Workspaces & Residents scoped to a Tenant ---

export async function fetchTenantOwnerWorkspaces(tenantId?: string | null): Promise<OwnerWorkspaceRow[]> {
  const res = await invokeDevAdmin<{ ok: boolean; workspaces: OwnerWorkspaceRow[] }>(
    'list_owner_workspaces',
    { tenantId: tenantId ?? null }
  );
  return res.workspaces ?? [];
}

export interface CustomerWorkspaceRecord {
  user_id: string;
  tenant_id: string | null;
  workspace_data: CustomerWorkspaceData;
  initialized: boolean;
  updated_at: string;
}

export async function fetchTenantCustomerWorkspaces(
  tenantId?: string | null
): Promise<CustomerWorkspaceRecord[]> {
  const res = await invokeDevAdmin<{ ok: boolean; workspaces: CustomerWorkspaceRecord[] }>(
    'list_customer_workspaces',
    { tenantId: tenantId ?? null }
  );
  return res.workspaces ?? [];
}

export async function updateOwnerWorkspaceColumn(params: {
  ownerUserId: string;
  tenantId: string | null;
  column: 'rooms' | 'staff' | 'transactions' | 'deposits' | 'notifications' | 'settings' | 'profile' | 'rent_records';
  value: unknown;
  actor: { uid: string; role: string };
  action: string;
  reason?: string;
}): Promise<void> {
  await invokeDevAdmin('update_owner_workspace', {
    tenantId: params.tenantId,
    ownerUserId: params.ownerUserId,
    column: params.column,
    value: params.value,
    actionName: params.action,
    reason: params.reason ?? null,
  });
}

export async function upsertCustomerWorkspaceRecord(params: {
  userId: string;
  tenantId: string | null;
  workspaceData: CustomerWorkspaceData;
  actor: { uid: string; role: string };
  action: string;
  reason?: string;
}): Promise<void> {
  await invokeDevAdmin('upsert_customer_workspace', {
    tenantId: params.tenantId,
    userId: params.userId,
    workspaceData: stripUndefined(params.workspaceData),
    actionName: params.action,
    reason: params.reason ?? null,
  });
}

export function buildCustomerDataTemplate(params: {
  email?: string;
  fullName: string;
  phone?: string;
  roomNumber: string;
  propertyName?: string;
  monthlyRent?: string;
  startDate?: string;
  endDate?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
}): CustomerWorkspaceData {
  const base = createInitialCustomerData({
    email: params.email,
    fullName: params.fullName,
    roomNumber: params.roomNumber,
    propertyName: params.propertyName,
  });
  return {
    ...base,
    profile: {
      ...base.profile,
      fullName: params.fullName,
      email: params.email ?? '',
      phone: params.phone ?? '',
      emergencyContactName: params.emergencyContactName ?? '',
      emergencyContactPhone: params.emergencyContactPhone ?? '',
      propertyName: params.propertyName ?? base.profile.propertyName,
      roomNumber: params.roomNumber,
    },
    room: {
      ...base.room,
      roomNumber: params.roomNumber,
      monthlyRent: params.monthlyRent ?? base.room.monthlyRent,
      members: [
        {
          id: `mem-${Date.now()}`,
          name: params.fullName,
          role: 'Primary Resident',
          phone: params.phone ?? '',
        },
      ],
    },
    leaseInfo: {
      ...base.leaseInfo,
      startDate: params.startDate || base.leaseInfo.startDate,
      endDate: params.endDate || base.leaseInfo.endDate,
    },
  };
}

// --- Feature Flags ---

export async function listFeatureFlags(tenantId?: string | null): Promise<FeatureFlag[]> {
  let query = supabase.from('feature_flags').select('*').order('key', { ascending: true });
  if (tenantId) {
    query = query.or(`tenant_id.is.null,tenant_id.eq.${tenantId}`);
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as FeatureFlag[];
}

export async function upsertFeatureFlag(
  flag: Partial<FeatureFlag> & { key: string },
  actor: { uid: string; role: string }
): Promise<FeatureFlag> {
  const payload = stripUndefined({
    ...flag,
    updated_by: actor.uid,
    updated_at: new Date().toISOString(),
  });
  const { data, error } = flag.id
    ? await supabase.from('feature_flags').update(payload).eq('id', flag.id).select('*').single()
    : await supabase.from('feature_flags').insert(payload).select('*').single();
  if (error) throw error;
  await recordAuditLog({
    tenantId: flag.tenant_id ?? null,
    actorUserId: actor.uid,
    actorRole: actor.role,
    action: 'upsert_feature_flag',
    entityType: 'feature_flags',
    entityId: (data as FeatureFlag).id,
    afterData: data as Record<string, unknown>,
  });
  return data as FeatureFlag;
}

// --- App Versions ---

export async function listAppVersions(tenantId?: string | null): Promise<AppVersionConfig[]> {
  let query = supabase.from('app_versions').select('*').order('platform', { ascending: true });
  if (tenantId) {
    query = query.or(`tenant_id.is.null,tenant_id.eq.${tenantId}`);
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AppVersionConfig[];
}

export async function upsertAppVersion(
  version: Partial<AppVersionConfig> & { platform: 'ios' | 'android' | 'web' },
  actor: { uid: string; role: string }
): Promise<AppVersionConfig> {
  const payload = stripUndefined({
    ...version,
    updated_at: new Date().toISOString(),
  });
  const { data, error } = version.id
    ? await supabase.from('app_versions').update(payload).eq('id', version.id).select('*').single()
    : await supabase.from('app_versions').insert(payload).select('*').single();
  if (error) throw error;
  await recordAuditLog({
    tenantId: version.tenant_id ?? null,
    actorUserId: actor.uid,
    actorRole: actor.role,
    action: 'upsert_app_version',
    entityType: 'app_versions',
    entityId: (data as AppVersionConfig).id,
    afterData: data as Record<string, unknown>,
  });
  return data as AppVersionConfig;
}

// --- Imports & Exports ---

export async function listImportJobs(tenantId?: string | null): Promise<ImportJob[]> {
  let query = supabase
    .from('import_jobs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ImportJob[];
}

export async function listExportJobs(tenantId?: string | null): Promise<ExportJob[]> {
  let query = supabase
    .from('export_jobs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ExportJob[];
}

export async function createAndRunImportJob(params: {
  tenantId: string;
  createdBy: string;
  entityType: ImportEntityType;
  format: ImportFormat;
  fileName: string;
  fileContent: string | Blob;
  columnMapping: Record<string, string>;
  totalRows: number;
  options?: Record<string, unknown>;
}): Promise<ImportJob> {
  const storagePath = `${params.tenantId}/${Date.now()}_${params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const blob =
    typeof params.fileContent === 'string'
      ? new Blob([params.fileContent], {
          type: params.format === 'json' ? 'application/json' : 'text/csv',
        })
      : params.fileContent;

  const { error: uploadErr } = await supabase.storage
    .from('dev-imports')
    .upload(storagePath, blob, { upsert: true });
  if (uploadErr) throw uploadErr;

  const idempotencyKey = `imp-${params.tenantId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { data: job, error: insertErr } = await supabase
    .from('import_jobs')
    .insert({
      tenant_id: params.tenantId,
      created_by: params.createdBy,
      entity_type: params.entityType,
      format: params.format,
      storage_path: storagePath,
      file_name: params.fileName,
      status: 'pending',
      total_rows: params.totalRows,
      column_mapping: params.columnMapping,
      options: params.options ?? {},
      idempotency_key: idempotencyKey,
    })
    .select('*')
    .single();
  if (insertErr) throw insertErr;

  // Trigger Edge Function worker
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (token) {
    void fetch(`${SUPABASE_URL}/functions/v1/import-worker`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jobId: (job as ImportJob).id }),
    }).catch(() => {});
  }

  return job as ImportJob;
}

export function subscribeImportJob(
  jobId: string,
  onUpdate: (job: ImportJob) => void
): () => void {
  const channel = supabase
    .channel(`import_job:${jobId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'import_jobs',
        filter: `id=eq.${jobId}`,
      },
      (payload) => {
        if (payload.new) onUpdate(payload.new as ImportJob);
      }
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

// --- Audit, Usage, Logs, Impersonation ---

export async function fetchAuditLogs(options?: {
  tenantId?: string | null;
  action?: string;
  limit?: number;
}): Promise<AuditLogEntry[]> {
  let query = supabase
    .from('audit_log')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 200);
  if (options?.tenantId) query = query.eq('tenant_id', options.tenantId);
  if (options?.action && options.action !== 'all') query = query.eq('action', options.action);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AuditLogEntry[];
}

export async function fetchUsageMetrics(tenantId?: string | null): Promise<TenantUsage[]> {
  let query = supabase.from('tenant_usage').select('*').order('period_month', { ascending: false });
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as TenantUsage[];
}

export async function fetchAppLogs(options?: {
  tenantId?: string | null;
  level?: string;
  limit?: number;
}): Promise<AppLogEntry[]> {
  let query = supabase
    .from('app_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 200);
  if (options?.tenantId) query = query.eq('tenant_id', options.tenantId);
  if (options?.level && options.level !== 'all') query = query.eq('level', options.level);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AppLogEntry[];
}

export async function listImpersonationSessions(
  tenantId?: string | null
): Promise<ImpersonationSession[]> {
  let query = supabase
    .from('impersonation_sessions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as ImpersonationSession[];
}

export async function revokeImpersonationSession(sessionId: string): Promise<void> {
  const { error } = await supabase
    .from('impersonation_sessions')
    .update({ status: 'revoked', ended_at: new Date().toISOString() })
    .eq('id', sessionId);
  if (error) throw error;
}

export async function listUserRoles(tenantId?: string | null): Promise<{ user_id: string; role: UserRole; created_at?: string }[]> {
  if (tenantId) {
    const members = await listTenantMembers(tenantId);
    return members.map((m) => ({
      user_id: m.user_id,
      role: m.role as UserRole,
      created_at: m.created_at,
    }));
  }
  const { data, error } = await supabase
    .from('user_roles')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as { user_id: string; role: UserRole; created_at?: string }[];
}

// --- Health Check & MFA ---

export interface HealthCheckResult {
  dbOk: boolean;
  dbLatencyMs: number;
  versionEndpointOk: boolean;
  versionLatencyMs: number;
  authOk: boolean;
  checkedAt: string;
}

export async function runHealthCheck(): Promise<HealthCheckResult> {
  const dbStart = Date.now();
  const { error: dbErr } = await supabase.from('user_roles').select('user_id').limit(1);
  const dbLatencyMs = Date.now() - dbStart;

  const verStart = Date.now();
  let versionEndpointOk = false;
  try {
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/version?platform=web&version=${APP_VERSION}`);
    versionEndpointOk = resp.ok;
  } catch {
    versionEndpointOk = false;
  }
  const versionLatencyMs = Date.now() - verStart;

  const { data: sessionData } = await supabase.auth.getSession();

  return {
    dbOk: !dbErr,
    dbLatencyMs,
    versionEndpointOk,
    versionLatencyMs,
    authOk: Boolean(sessionData.session),
    checkedAt: new Date().toISOString(),
  };
}

export async function enrollMfaTotp(): Promise<{
  factorId: string;
  qrCode: string;
  secret: string;
}> {
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
  if (error || !data) throw error ?? new Error('MFA enroll failed');
  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
  };
}

export async function verifyMfaTotp(factorId: string, code: string): Promise<void> {
  const { data: challenge, error: chalErr } = await supabase.auth.mfa.challenge({ factorId });
  if (chalErr || !challenge) throw chalErr ?? new Error('MFA challenge failed');
  const { error: verifyErr } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: code.trim(),
  });
  if (verifyErr) throw verifyErr;
}

export type { NotificationItem, RoomDepositOverride, RoomItem, StaffMember, TransactionItem };
export { DEFAULT_OWNER_PROFILE, DEFAULT_WORKSPACE_SETTINGS };
