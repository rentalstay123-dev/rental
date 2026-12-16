import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../config/supabase';
import {
  DEFAULT_OWNER_PROFILE,
  DEFAULT_WORKSPACE_SETTINGS,
} from '../constants/initialData';
import { createInitialCustomerData } from '../constants/customerInitialData';
import type {
  CustomerWorkspaceData,
  NotificationItem,
  OwnerProfile,
  CustomerServiceRequest,
  PropertyRule,
  ResidentRoomFromOwner,
  ServiceRequestPriority,
  ServiceRequestStatus,
  RoomDepositOverride,
  RoomItem,
  RoomRentMeta,
  StaffMember,
  TransactionItem,
  UserRole,
  WorkspaceSettings,
} from '../types/appData';

export interface WorkspaceSnapshot {
  profile: OwnerProfile;
  settings: WorkspaceSettings;
  rooms: RoomItem[];
  rentMetaByRoomId: Record<string, RoomRentMeta>;
  depositOverrides: Record<string, RoomDepositOverride>;
  transactions: TransactionItem[];
  notifications: NotificationItem[];
}

export interface WorkspaceCallbacks {
  onWorkspaceDoc: (profile: OwnerProfile, settings: WorkspaceSettings) => void;
  onRooms: (rooms: RoomItem[]) => void;
  onRentMeta: (rentMetaByRoomId: Record<string, RoomRentMeta>) => void;
  onDeposits: (depositOverrides: Record<string, RoomDepositOverride>) => void;
  onTransactions: (transactions: TransactionItem[]) => void;
  onNotifications: (notifications: NotificationItem[]) => void;
  onStaff: (staff: StaffMember[]) => void;
  onError?: (error: unknown) => void;
}

export interface OwnerWorkspaceRow {
  user_id: string;
  role?: string;
  profile: OwnerProfile;
  settings: WorkspaceSettings;
  rooms: RoomItem[];
  rent_records: Record<string, RoomRentMeta>;
  deposits: Record<string, RoomDepositOverride>;
  transactions: TransactionItem[];
  notifications: NotificationItem[];
  staff: StaffMember[];
  initialized: boolean;
  updated_at: string;
}

export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

export function sanitizeDocId(raw: string): string {
  return raw.replace(/\//g, '_');
}

const ownerMemoryCache = new Map<string, OwnerWorkspaceRow>();
const customerMemoryCache = new Map<string, CustomerWorkspaceData>();
const ownerMutationQueues = new Map<string, Promise<void>>();
const ownerPendingMutationCounts = new Map<string, number>();
/** Bumped on every local write, so a download that started before it is not applied. */
const ownerMutationSeq = new Map<string, number>();

function enqueueOwnerMutation(uid: string, task: () => Promise<void>): Promise<void> {
  ownerPendingMutationCounts.set(uid, (ownerPendingMutationCounts.get(uid) ?? 0) + 1);
  ownerMutationSeq.set(uid, (ownerMutationSeq.get(uid) ?? 0) + 1);
  const previous = ownerMutationQueues.get(uid) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  const settled = next.finally(() => {
    const remaining = (ownerPendingMutationCounts.get(uid) ?? 1) - 1;
    if (remaining <= 0) {
      ownerPendingMutationCounts.delete(uid);
    } else {
      ownerPendingMutationCounts.set(uid, remaining);
    }
    if (ownerMutationQueues.get(uid) === settled) {
      ownerMutationQueues.delete(uid);
    }
  });
  ownerMutationQueues.set(uid, settled);
  return next;
}

const CURRENT_CACHE_VERSION = 'v7_clean';

function getOwnerStorageKey(uid: string): string {
  return `@luvora_ws_${CURRENT_CACHE_VERSION}_${uid}`;
}

function getCustomerStorageKey(uid: string): string {
  return `@luvora_cws_${CURRENT_CACHE_VERSION}_${uid}`;
}

function normalizeOwnerRow(
  row: OwnerWorkspaceRow,
  hints?: { email?: string; fullName?: string; propertyName?: string }
): OwnerWorkspaceRow {
  return {
    ...row,
    profile: {
      ...DEFAULT_OWNER_PROFILE,
      ...(hints?.email ? { email: hints.email } : {}),
      ...(hints?.fullName ? { fullName: hints.fullName, accountHolder: hints.fullName } : {}),
      ...(hints?.propertyName ? { propertyName: hints.propertyName } : {}),
      ...(row.profile || {}),
    },
    settings: {
      ...DEFAULT_WORKSPACE_SETTINGS,
      ...(row.settings || {}),
      places: Array.isArray(row.settings?.places) ? row.settings.places : [],
      floors: Array.isArray(row.settings?.floors) ? row.settings.floors : DEFAULT_WORKSPACE_SETTINGS.floors,
      roomTypes: Array.isArray(row.settings?.roomTypes)
        ? row.settings.roomTypes
        : DEFAULT_WORKSPACE_SETTINGS.roomTypes,
    },
    rooms: Array.isArray(row.rooms) ? row.rooms : [],
    rent_records: row.rent_records || {},
    deposits: row.deposits || {},
    transactions: Array.isArray(row.transactions) ? row.transactions : [],
    notifications: Array.isArray(row.notifications) ? row.notifications : [],
    staff: Array.isArray(row.staff) ? row.staff : [],
    initialized: true,
    updated_at: row.updated_at || new Date().toISOString(),
  };
}

export function isDirtyMockOwnerRow(row: OwnerWorkspaceRow | null | undefined): boolean {
  if (!row) return false;
  const email = (row.profile?.email || '').toLowerCase();
  return email === 'owner@luvora.com';
}

export function isDirtyMockCustomerData(data: CustomerWorkspaceData | null | undefined): boolean {
  if (!data) return false;
  const email = (data.profile?.email || '').toLowerCase();
  return email === 'customer@luvora.com';
}

export async function purgeLegacyMockStorage(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const toRemove: string[] = [];

    for (const key of keys) {
      const isLuvoraKey =
        key.startsWith('@luvora_') ||
        key.startsWith('@app_data_') ||
        key.startsWith('@firebase_');

      if (!isLuvoraKey) continue;

      const isCurrentVersion =
        key.startsWith(`@luvora_ws_${CURRENT_CACHE_VERSION}_`) ||
        key.startsWith(`@luvora_cws_${CURRENT_CACHE_VERSION}_`) ||
        key.startsWith('@luvora_role_') ||
        key === '@luvora_dev_unlocked' ||
        key === '@luvora_dev_session' ||
        key === '@luvora_dev_last_activity' ||
        key === '@luvora_tenant_slug' ||
        key === '@luvora_impersonation';

      if (!isCurrentVersion) {
        toRemove.push(key);
      }
    }

    if (toRemove.length > 0) {
      await AsyncStorage.multiRemove(toRemove);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Removes every cached workspace, role and policy entry from the device and the
 * in-memory caches. Call on sign-out so the next person using the phone cannot
 * read the previous user's data (profile, bank details, rooms, payments).
 */
export async function clearLocalUserData(): Promise<void> {
  ownerMemoryCache.clear();
  customerMemoryCache.clear();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const userKeyPrefixes = [
      '@luvora_ws_',
      '@luvora_cws_',
      '@luvora_customer_workspace_',
      '@luvora_role_',
      '@luvora_deposit_unpaid_test_',
      '@luvora_admin_rules',
      '@luvora_room_agreements',
    ];
    const toRemove = keys.filter((key) => userKeyPrefixes.some((prefix) => key.startsWith(prefix)));
    if (toRemove.length > 0) {
      await AsyncStorage.multiRemove(toRemove);
    }
  } catch {
    // Ignore storage errors
  }
}

export type OwnerFileBucket = 'tenant-documents' | 'tenant-assets';

/**
 * Uploads a picked file (local URI) to Supabase Storage under the owner's folder.
 * tenant-documents is private (agreements); tenant-assets is public (rule images).
 */
export async function uploadOwnerFile(params: {
  bucket: OwnerFileBucket;
  ownerId: string;
  folder: 'agreements' | 'rules';
  uri: string;
  fileName: string;
  contentType: string;
}): Promise<{ path: string; publicUrl: string | null }> {
  const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const path = `${params.ownerId}/${params.folder}/${Date.now()}-${safeName}`;
  const body = await fetch(params.uri).then((res) => res.arrayBuffer());
  const { error } = await supabase.storage.from(params.bucket).upload(path, body, {
    contentType: params.contentType,
    upsert: false,
  });
  if (error) throw error;
  const publicUrl =
    params.bucket === 'tenant-assets'
      ? supabase.storage.from(params.bucket).getPublicUrl(path).data.publicUrl
      : null;
  return { path, publicUrl };
}

/** Short-lived download link for a private document (e.g. a room agreement). */
export async function getSignedDocumentUrl(path: string, expiresInSeconds = 300): Promise<string> {
  const { data, error } = await supabase.storage
    .from('tenant-documents')
    .createSignedUrl(path, expiresInSeconds);
  if (error || !data?.signedUrl) throw error ?? new Error('Could not create download link');
  return data.signedUrl;
}

/** House rules the resident's property owner has published. */
export async function fetchResidentHouseRules(): Promise<PropertyRule[]> {
  const { data, error } = await supabase.rpc('get_resident_house_rules');
  if (error) throw error;
  return Array.isArray(data) ? (data as PropertyRule[]) : [];
}

// ---------------------------------------------------------------------------
// Shared service requests (one row seen by owner, staff and the room's resident)
// ---------------------------------------------------------------------------

/** Same rule as private.normalize_room_number: "Room A101" = "A101" = "a-101". */
export function normalizeRoomNumber(value?: string | null): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/^\s*room\s*/, '')
    .replace(/[^a-z0-9]/g, '');
}

/** Payment reports a resident files until the owner records the payment. */
export const RENT_PAYMENT_CATEGORY = 'Rent payment';
export const DEPOSIT_PAYMENT_CATEGORY = 'Deposit payment';

export interface ServiceRequestRow {
  id: string;
  owner_user_id: string;
  room_number: string;
  direction: 'to_owner' | 'to_resident';
  created_by: string;
  sender_name: string | null;
  phone: string | null;
  category: string;
  title: string | null;
  message: string;
  priority: ServiceRequestPriority;
  status: ServiceRequestStatus;
  assigned_staff: string | null;
  owner_note: string | null;
  amount: number | null;
  payment_mode: string | null;
  owner_read: boolean;
  owner_dismissed: boolean;
  resident_read: boolean;
  created_at: number;
  updated_at?: string;
}

export type ServiceRequestPatch = Partial<
  Pick<
    ServiceRequestRow,
    'status' | 'assigned_staff' | 'owner_note' | 'owner_read' | 'owner_dismissed' | 'resident_read' | 'priority'
  >
>;

export function formatRequestTimeLabel(createdAt: number, now = Date.now()): string {
  const diffMin = Math.max(0, Math.round((now - createdAt) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
  return formatShortDateLabel(new Date(createdAt));
}

function formatShortDateLabel(date: Date): string {
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Owner / staff view of a shared request. */
export function serviceRequestToNotification(row: ServiceRequestRow): NotificationItem {
  const sender =
    row.sender_name || (row.direction === 'to_owner' ? 'Resident' : 'Property Management');
  return {
    id: row.id,
    type: 'customer',
    title: `${sender} · ${row.room_number}`,
    senderName: sender,
    roomNumber: row.room_number,
    phone: row.phone ?? undefined,
    tag: row.category,
    message: row.title && row.title !== row.message ? `${row.title}: ${row.message}` : row.message,
    time: formatRequestTimeLabel(row.created_at),
    createdAt: row.created_at,
    isRead: row.owner_read,
    priority: row.priority,
    status: row.status,
    assignedStaff: row.assigned_staff ?? undefined,
  };
}

/** Resident view of a shared request. */
export function serviceRequestToCustomerRequest(row: ServiceRequestRow): CustomerServiceRequest {
  const fromOwner = row.direction === 'to_resident';
  return {
    id: row.id,
    category: row.category,
    // The owner's request form stores the room's resident as sender_name,
    // so label owner requests by who actually sent them.
    title: row.title || (fromOwner ? 'From property management' : row.category),
    description: row.message,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
    timeLabel: formatRequestTimeLabel(row.created_at),
    roomNumber: row.room_number,
    assignedTo: row.assigned_staff ?? undefined,
    ownerNote: row.owner_note ?? (fromOwner ? 'Sent by property management.' : undefined),
    fromOwner,
  };
}

/** All shared requests for an owner's property (RLS limits to owner/staff). */
export async function fetchOwnerServiceRequests(ownerUserId: string): Promise<ServiceRequestRow[]> {
  const { data, error } = await supabase
    .from('service_requests')
    .select('*')
    .eq('owner_user_id', ownerUserId)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  return (data ?? []) as ServiceRequestRow[];
}

/** Requests for the signed-in resident's room (RLS limits to their room). */
export async function fetchResidentServiceRequests(): Promise<ServiceRequestRow[]> {
  const { data, error } = await supabase
    .from('service_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as ServiceRequestRow[];
}

export async function insertServiceRequest(input: {
  ownerUserId?: string;
  roomNumber: string;
  direction: 'to_owner' | 'to_resident';
  senderName?: string;
  phone?: string;
  category: string;
  title?: string;
  message: string;
  priority?: ServiceRequestPriority;
  status?: ServiceRequestStatus;
  assignedStaff?: string;
  amount?: number;
  paymentMode?: string;
}): Promise<ServiceRequestRow> {
  const { data, error } = await supabase
    .from('service_requests')
    .insert(
      stripUndefined({
        // For resident requests the server fills in the owner and room.
        owner_user_id: input.ownerUserId ?? '',
        room_number: input.roomNumber,
        direction: input.direction,
        sender_name: input.senderName,
        phone: input.phone,
        category: input.category,
        title: input.title,
        message: input.message,
        priority: input.priority ?? 'Normal',
        status: input.status ?? 'Open',
        assigned_staff: input.assignedStaff,
        amount: input.amount,
        payment_mode: input.paymentMode,
        // The author has obviously read their own request.
        owner_read: input.direction === 'to_resident',
        resident_read: input.direction === 'to_owner',
      })
    )
    .select('*')
    .single();
  if (error) throw error;
  return data as ServiceRequestRow;
}

/**
 * Calls onChange whenever a request the signed-in user can see changes
 * (Supabase Realtime respects the table's RLS). Returns an unsubscribe function.
 */
export function subscribeServiceRequests(channelName: string, onChange: () => void): () => void {
  try {
    const channel = supabase
      .channel(`service-requests-${channelName}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'service_requests' }, () => {
        onChange();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  } catch {
    return () => {};
  }
}

export async function updateServiceRequest(id: string, patch: ServiceRequestPatch): Promise<void> {
  const { error } = await supabase.from('service_requests').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteServiceRequestRow(id: string): Promise<void> {
  const { error } = await supabase.from('service_requests').delete().eq('id', id);
  if (error) throw error;
}

/** The owner's furnishings and uploaded agreement for the resident's own room. */
export async function fetchResidentRoomFromOwner(): Promise<ResidentRoomFromOwner> {
  const { data, error } = await supabase.rpc('get_resident_room_from_owner');
  if (error) throw error;
  const value = (data ?? {}) as Partial<ResidentRoomFromOwner>;
  return {
    furnishings: Array.isArray(value.furnishings) ? value.furnishings : null,
    agreement: value.agreement && value.agreement.storagePath ? value.agreement : null,
    deposit: value.deposit && typeof value.deposit === 'object' ? value.deposit : null,
    depositAmount: typeof value.depositAmount === 'string' ? value.depositAmount : null,
    ownerRoom: value.ownerRoom && typeof value.ownerRoom === 'object' ? value.ownerRoom : null,
    rentMeta: value.rentMeta && typeof value.rentMeta === 'object' ? value.rentMeta : null,
    rentCycleDay: typeof value.rentCycleDay === 'string' ? value.rentCycleDay : null,
    gracePeriod: typeof value.gracePeriod === 'string' ? value.gracePeriod : null,
    maintenanceReasons: Array.isArray(value.maintenanceReasons)
      ? value.maintenanceReasons.filter((r): r is string => typeof r === 'string' && r.trim() !== '')
      : null,
    ownerContact: (() => {
      const base =
        value.ownerContact && typeof value.ownerContact === 'object'
          ? (value.ownerContact as Record<string, string>)
          : null;
      // The property's caretaker (from the owner's staff list) shown on the resident's Room screen.
      const caretaker =
        value.caretaker && typeof value.caretaker === 'object'
          ? (value.caretaker as { name?: string; phone?: string })
          : null;
      if (!base && !caretaker) return null;
      return {
        ...(base ?? {}),
        ...(caretaker?.name ? { caretakerName: caretaker.name } : {}),
        ...(caretaker?.phone ? { caretakerPhone: caretaker.phone } : {}),
      };
    })(),
  };
}

async function loadOwnerLocalCache(uid: string): Promise<OwnerWorkspaceRow | null> {
  if (ownerMemoryCache.has(uid)) {
    const cached = ownerMemoryCache.get(uid)!;
    if (isDirtyMockOwnerRow(cached)) {
      ownerMemoryCache.delete(uid);
    } else {
      return cached;
    }
  }
  try {
    const raw = await AsyncStorage.getItem(getOwnerStorageKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw) as OwnerWorkspaceRow;
      if (isDirtyMockOwnerRow(parsed)) {
        await AsyncStorage.removeItem(getOwnerStorageKey(uid));
        return null;
      }
      ownerMemoryCache.set(uid, parsed);
      return parsed;
    }
  } catch {
    // Ignore cache read errors
  }
  return null;
}

async function persistOwnerLocalCache(uid: string, row: OwnerWorkspaceRow): Promise<void> {
  if (isDirtyMockOwnerRow(row)) {
    return;
  }
  ownerMemoryCache.set(uid, row);
  try {
    await AsyncStorage.setItem(getOwnerStorageKey(uid), JSON.stringify(row));
  } catch {
    // Ignore cache write errors
  }
}

async function loadCustomerLocalCache(uid: string): Promise<CustomerWorkspaceData | null> {
  if (customerMemoryCache.has(uid)) {
    const cached = customerMemoryCache.get(uid)!;
    if (isDirtyMockCustomerData(cached)) {
      customerMemoryCache.delete(uid);
    } else {
      return cached;
    }
  }
  try {
    const raw = await AsyncStorage.getItem(getCustomerStorageKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw) as CustomerWorkspaceData;
      if (isDirtyMockCustomerData(parsed)) {
        await AsyncStorage.removeItem(getCustomerStorageKey(uid));
        return null;
      }
      customerMemoryCache.set(uid, parsed);
      return parsed;
    }
  } catch {
    // Ignore cache read errors
  }
  return null;
}

async function persistCustomerLocalCache(uid: string, data: CustomerWorkspaceData): Promise<void> {
  if (isDirtyMockCustomerData(data)) {
    return;
  }
  customerMemoryCache.set(uid, data);
  try {
    await AsyncStorage.setItem(getCustomerStorageKey(uid), JSON.stringify(data));
  } catch {
    // Ignore cache write errors
  }
}

function createDefaultOwnerRow(
  uid: string,
  hints?: { email?: string; fullName?: string; propertyName?: string }
): OwnerWorkspaceRow {
  const profile: OwnerProfile = {
    ...DEFAULT_OWNER_PROFILE,
    email: hints?.email || DEFAULT_OWNER_PROFILE.email,
    fullName: hints?.fullName || DEFAULT_OWNER_PROFILE.fullName,
    propertyName: hints?.propertyName || DEFAULT_OWNER_PROFILE.propertyName,
    accountHolder: hints?.fullName || DEFAULT_OWNER_PROFILE.accountHolder,
  };
  return {
    user_id: uid,
    role: 'owner',
    profile,
    settings: DEFAULT_WORKSPACE_SETTINGS,
    rooms: [],
    rent_records: {},
    deposits: {},
    transactions: [],
    notifications: [],
    staff: [],
    initialized: true,
    updated_at: new Date().toISOString(),
  };
}

/** Saves registration details for an owner workspace. */
export async function initializeRegisteredUserProfile(
  uid: string,
  info: { email: string; fullName?: string; propertyName?: string }
): Promise<void> {
  const existing = (await loadOwnerLocalCache(uid)) || createDefaultOwnerRow(uid, info);
  const updatedProfile: OwnerProfile = {
    ...existing.profile,
    email: info.email || existing.profile.email,
    fullName: info.fullName?.trim() || existing.profile.fullName,
    accountHolder: info.fullName?.trim() || existing.profile.accountHolder,
    propertyName: info.propertyName?.trim() || existing.profile.propertyName,
  };
  const updatedRow: OwnerWorkspaceRow = {
    ...existing,
    profile: updatedProfile,
    updated_at: new Date().toISOString(),
  };

  await persistOwnerLocalCache(uid, updatedRow);

  const { error } = await supabase.from('workspaces').upsert(stripUndefined(updatedRow));
  if (error) throw error;
}

/** Fetches the latest owner workspace directly from Supabase and updates local cache. */
export async function fetchRemoteOwnerWorkspace(
  uid: string,
  hints?: { email?: string; fullName?: string }
): Promise<OwnerWorkspaceRow | null> {
  if (uid.startsWith('local-')) return loadOwnerLocalCache(uid);
  const { data, error } = await supabase
    .from('workspaces')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) {
    return null;
  }

  const normalized = normalizeOwnerRow(data as OwnerWorkspaceRow, hints);
  await persistOwnerLocalCache(uid, normalized);
  return normalized;
}

/** Seeds initial owner workspace data into Supabase / local cache. */
export async function ensureUserWorkspaceInitialized(
  uid: string,
  hints: { email?: string; fullName?: string }
): Promise<void> {
  // Always check Supabase remote first so other devices' edits are pulled cleanly
  try {
    const remote = await fetchRemoteOwnerWorkspace(uid, hints);
    if (remote) {
      return;
    }
  } catch {
    const cached = await loadOwnerLocalCache(uid);
    if (cached) return;
    return;
  }

  const cached = await loadOwnerLocalCache(uid);
  if (cached) {
    return;
  }

  const newRow = createDefaultOwnerRow(uid, hints);
  await persistOwnerLocalCache(uid, newRow);

  try {
    const { error: insertErr } = await supabase.from('workspaces').upsert(stripUndefined(newRow));
    if (insertErr) {
      console.warn('[Supabase] Initial workspace upsert error:', insertErr.message);
    }
  } catch {
    // Ignore if offline
  }
}

/** Subscribes to an owner's workspace with local caching + Supabase realtime sync. */
export function subscribeUserWorkspace(
  uid: string,
  hints: { email?: string; fullName?: string },
  callbacks: WorkspaceCallbacks
): () => void {
  let isCancelled = false;
  let lastRow: OwnerWorkspaceRow | null = null;
  let hasRemoteSnapshot = false;

  const emitRow = (incoming: OwnerWorkspaceRow) => {
    const mergedRaw: OwnerWorkspaceRow = lastRow
      ? ({ ...lastRow, ...stripUndefined(incoming) } as OwnerWorkspaceRow)
      : incoming;
    const row = normalizeOwnerRow(mergedRaw, hints);
    lastRow = row;
    callbacks.onWorkspaceDoc(row.profile, row.settings);
    callbacks.onRooms(row.rooms);
    callbacks.onRentMeta(row.rent_records);
    callbacks.onDeposits(row.deposits);
    callbacks.onTransactions(
      row.transactions.slice().sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    );
    callbacks.onNotifications(
      row.notifications.slice().sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    );
    callbacks.onStaff(row.staff.slice().sort((a, b) => a.name.localeCompare(b.name)));
  };

  // 1. Deliver existing local cache immediately for instant render (without overwriting remote)
  void loadOwnerLocalCache(uid).then((cached) => {
    if (isCancelled || hasRemoteSnapshot) return;
    if (cached) {
      emitRow(cached);
    } else {
      emitRow(createDefaultOwnerRow(uid, hints));
    }
  });

  // 2. Fetch authoritative remote Supabase workspace
  void (async () => {
    try {
      // If this client saves something while the download is in flight, the download
      // is older than what we have: wait for the saves and download again.
      let data: unknown = null;
      let error: { message: string } | null = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await (ownerMutationQueues.get(uid) ?? Promise.resolve()).catch(() => {});
        const seqBefore = ownerMutationSeq.get(uid) ?? 0;
        const res = await supabase.from('workspaces').select('*').eq('user_id', uid).maybeSingle();
        data = res.data;
        error = res.error;
        if (error || (ownerMutationSeq.get(uid) ?? 0) === seqBefore) break;
      }

      if (isCancelled) return;
      if (error) {
        callbacks.onError?.(error);
        return;
      }
      hasRemoteSnapshot = true;
      if (data) {
        const merged = normalizeOwnerRow(data as OwnerWorkspaceRow, hints);
        await persistOwnerLocalCache(uid, merged);
        if (!isCancelled) {
          emitRow(merged);
        }
      } else {
        const existingCache = await loadOwnerLocalCache(uid);
        const seedRow = existingCache
          ? normalizeOwnerRow(existingCache, hints)
          : createDefaultOwnerRow(uid, hints);
        await persistOwnerLocalCache(uid, seedRow);
        if (!isCancelled) {
          emitRow(seedRow);
        }
        try {
          const { error: upsertErr } = await supabase.from('workspaces').upsert(stripUndefined(seedRow));
          if (upsertErr) {
            callbacks.onError?.(upsertErr);
          }
        } catch (err) {
          callbacks.onError?.(err);
        }
      }
    } catch (err: unknown) {
      if (!isCancelled) callbacks.onError?.(err);
    }
  })();

  // 3. Supabase Realtime channel
  const channel = supabase
    .channel(`public:workspaces:${uid}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'workspaces',
        filter: `user_id=eq.${uid}`,
      },
      (payload) => {
        if (isCancelled) return;
        // Skip Realtime echoes while this client still has in-flight mutations so stale server events
        // (e.g., an earlier Add Room echo arriving right after Save Place) never overwrite local edits.
        if ((ownerPendingMutationCounts.get(uid) ?? 0) > 0) return;

        const newRow = payload.new as OwnerWorkspaceRow;
        if (newRow && newRow.user_id === uid) {
          const cached = ownerMemoryCache.get(uid);
          const incomingMs = newRow.updated_at ? Date.parse(newRow.updated_at) : NaN;
          const cachedMs = cached?.updated_at ? Date.parse(cached.updated_at) : NaN;
          if (!Number.isNaN(incomingMs) && !Number.isNaN(cachedMs) && incomingMs < cachedMs) {
            return;
          }
          // Realtime leaves out columns that did not change (large jsonb is sent as
          // "unchanged"). Fill them from what we already have before normalizing, or
          // normalizeOwnerRow would replace them with defaults and wipe settings.
          const base = cached ?? lastRow;
          const merged = base
            ? ({ ...base, ...stripUndefined(newRow) } as OwnerWorkspaceRow)
            : newRow;
          const normalized = normalizeOwnerRow(merged, hints);
          ownerMemoryCache.set(uid, normalized);
          void persistOwnerLocalCache(uid, normalized);
          emitRow(normalized);
        }
      }
    )
    .subscribe();

  return () => {
    isCancelled = true;
    void supabase.removeChannel(channel);
  };
}

async function mutateOwnerWorkspace(
  uid: string,
  updater: (prev: OwnerWorkspaceRow) => OwnerWorkspaceRow,
  columnPatch?: Record<string, unknown> | ((updated: OwnerWorkspaceRow) => Record<string, unknown>)
): Promise<void> {
  await enqueueOwnerMutation(uid, async () => {
    let current = ownerMemoryCache.get(uid);
    if (!current) {
      current = (await loadOwnerLocalCache(uid)) ?? undefined;
    }
    if (!current && !uid.startsWith('local-')) {
      try {
        const { data } = await supabase
          .from('workspaces')
          .select('*')
          .eq('user_id', uid)
          .maybeSingle();
        if (data) {
          current = normalizeOwnerRow(data as OwnerWorkspaceRow);
        }
      } catch {
        // offline
      }
    }
    if (!current) {
      current = createDefaultOwnerRow(uid);
    }

    const updated = normalizeOwnerRow(updater(current));
    updated.updated_at = new Date().toISOString();

    if (uid.startsWith('local-')) {
      await persistOwnerLocalCache(uid, updated);
      return;
    }

    ownerMemoryCache.set(uid, updated);

    const patch = typeof columnPatch === 'function' ? columnPatch(updated) : columnPatch;
    const payloadToUpdate = patch
      ? { ...patch, updated_at: updated.updated_at }
      : stripUndefined(updated);

    try {
      const { error: updateErr, count } = await supabase
        .from('workspaces')
        .update(stripUndefined(payloadToUpdate), { count: 'exact' })
        .eq('user_id', uid);

      if (updateErr || count === 0) {
        const { error: upsertErr } = await supabase
          .from('workspaces')
          .upsert(stripUndefined(updated));
        if (upsertErr) {
          console.warn('[Supabase] Mutation error:', upsertErr.message);
          throw upsertErr;
        }
      }
      await persistOwnerLocalCache(uid, updated);
    } catch (err) {
      ownerMemoryCache.set(uid, current);
      throw err;
    }
  });
}

export async function saveOwnerProfile(uid: string, profile: OwnerProfile): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({ ...prev, profile }),
    { profile }
  );
}

export async function saveWorkspaceSettings(uid: string, settings: WorkspaceSettings): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({ ...prev, settings }),
    { settings }
  );
}

export async function saveWorkspaceSettingsAndRooms(
  uid: string,
  settings: WorkspaceSettings,
  rooms: RoomItem[]
): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({ ...prev, settings, rooms }),
    { settings, rooms }
  );
}

export async function upsertRoom(uid: string, room: RoomItem): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => {
      const existingIdx = prev.rooms.findIndex((r) => r.id === room.id);
      const nextRooms = [...prev.rooms];
      if (existingIdx >= 0) {
        nextRooms[existingIdx] = room;
      } else {
        nextRooms.push(room);
      }
      return { ...prev, rooms: nextRooms };
    },
    (updated) => ({ rooms: updated.rooms })
  );
}

export async function upsertRoomsBatch(uid: string, rooms: RoomItem[]): Promise<void> {
  if (rooms.length === 0) return;
  await mutateOwnerWorkspace(
    uid,
    (prev) => {
      const map = new Map<string, RoomItem>(prev.rooms.map((r) => [r.id, r]));
      rooms.forEach((r) => map.set(r.id, r));
      return { ...prev, rooms: Array.from(map.values()) };
    },
    (updated) => ({ rooms: updated.rooms })
  );
}

export async function saveRoomsFullList(uid: string, rooms: RoomItem[]): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({ ...prev, rooms }),
    { rooms }
  );
}

export async function deleteRoomsAndRelated(
  uid: string,
  roomIds: string[],
  roomNumbers: string[],
  updatedSettings?: WorkspaceSettings
): Promise<void> {
  if (roomIds.length === 0 && !updatedSettings) return;
  const idSet = new Set(roomIds);
  const numSet = new Set(roomNumbers);
  await mutateOwnerWorkspace(
    uid,
    (prev) => {
      const nextRooms = prev.rooms.filter((r) => !idSet.has(r.id));
      const nextRent = { ...prev.rent_records };
      const nextDeposits = { ...prev.deposits };
      roomIds.forEach((id) => {
        delete nextRent[id];
        delete nextDeposits[id];
      });
      numSet.forEach((num) => {
        delete nextDeposits[num];
      });
      return {
        ...prev,
        ...(updatedSettings ? { settings: updatedSettings } : {}),
        rooms: nextRooms,
        rent_records: nextRent,
        deposits: nextDeposits,
      };
    },
    (updated) => ({
      ...(updatedSettings ? { settings: updated.settings } : {}),
      rooms: updated.rooms,
      rent_records: updated.rent_records,
      deposits: updated.deposits,
    })
  );
}

export async function deleteRoomAndRelated(
  uid: string,
  roomId: string,
  roomNumber: string
): Promise<void> {
  await deleteRoomsAndRelated(uid, [roomId], [roomNumber]);
}

export async function upsertRentMeta(uid: string, meta: RoomRentMeta): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({
      ...prev,
      rent_records: {
        ...prev.rent_records,
        [meta.roomId]: meta,
      },
    }),
    (updated) => ({ rent_records: updated.rent_records })
  );
}

export async function upsertDepositOverride(
  uid: string,
  roomNumber: string,
  override: RoomDepositOverride
): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({
      ...prev,
      deposits: {
        ...prev.deposits,
        [roomNumber]: { ...override, roomNumber },
      },
    }),
    (updated) => ({ deposits: updated.deposits })
  );
}

export async function upsertTransaction(uid: string, tx: TransactionItem): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => {
      const nextList = [tx, ...prev.transactions.filter((t) => t.id !== tx.id)];
      return { ...prev, transactions: nextList };
    },
    (updated) => ({ transactions: updated.transactions })
  );
}

export async function deleteTransaction(uid: string, txId: string): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== txId),
    }),
    (updated) => ({ transactions: updated.transactions })
  );
}

export async function upsertNotification(uid: string, notice: NotificationItem): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => {
      const nextList = [notice, ...prev.notifications.filter((n) => n.id !== notice.id)];
      return { ...prev, notifications: nextList };
    },
    (updated) => ({ notifications: updated.notifications })
  );
}

export async function clearAllNotificationsInDb(uid: string, noticeIds: string[]): Promise<void> {
  if (noticeIds.length === 0) return;
  const set = new Set(noticeIds);
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({
      ...prev,
      notifications: prev.notifications.filter((n) => !set.has(n.id)),
    }),
    (updated) => ({ notifications: updated.notifications })
  );
}

export async function upsertStaffMember(uid: string, member: StaffMember): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => {
      const idx = prev.staff.findIndex((s) => s.id === member.id);
      const next = [...prev.staff];
      if (idx >= 0) {
        next[idx] = member;
      } else {
        next.push(member);
      }
      return { ...prev, staff: next };
    },
    (updated) => ({ staff: updated.staff })
  );
}

export async function deleteStaffMember(uid: string, staffId: string): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({
      ...prev,
      staff: prev.staff.filter((s) => s.id !== staffId),
    }),
    (updated) => ({ staff: updated.staff })
  );
}

export async function recordPaymentBatch(
  uid: string,
  meta: RoomRentMeta,
  updatedRoom: RoomItem | null,
  tx: TransactionItem,
  notice: NotificationItem
): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => {
      const nextRooms = updatedRoom
        ? prev.rooms.map((r) => (r.id === updatedRoom.id ? updatedRoom : r))
        : prev.rooms;
      return {
        ...prev,
        rooms: nextRooms,
        rent_records: { ...prev.rent_records, [meta.roomId]: meta },
        transactions: [tx, ...prev.transactions.filter((t) => t.id !== tx.id)],
        notifications: [notice, ...prev.notifications.filter((n) => n.id !== notice.id)],
      };
    },
    (updated) => ({
      rooms: updated.rooms,
      rent_records: updated.rent_records,
      transactions: updated.transactions,
      notifications: updated.notifications,
    })
  );
}

export async function clearWorkspaceRecords(uid: string): Promise<void> {
  await mutateOwnerWorkspace(
    uid,
    (prev) => ({
      ...prev,
      rooms: [],
      rent_records: {},
      deposits: {},
      transactions: [],
      notifications: [],
      staff: [],
    }),
    {
      rooms: [],
      rent_records: {},
      deposits: {},
      transactions: [],
      notifications: [],
      staff: [],
    }
  );
}

const ALL_KNOWN_ROLES: readonly string[] = [
  'owner',
  'customer',
  'admin',
  'platform_admin',
  'tenant_admin',
  'tenant_operator',
  'support',
  'billing',
];

export async function saveUserRole(uid: string, role: UserRole): Promise<void> {
  const normalizedRole: UserRole = role === 'admin' ? 'owner' : role;
  await AsyncStorage.setItem(`@luvora_role_${uid}`, normalizedRole);
}

export async function fetchUserRole(uid: string): Promise<UserRole | null> {
  try {
    const { data, error } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', uid)
      .maybeSingle();

    if (!error && data?.role && ALL_KNOWN_ROLES.includes(data.role)) {
      const parsedRole: UserRole = data.role === 'admin' ? 'owner' : (data.role as UserRole);
      await saveUserRole(uid, parsedRole);
      return parsedRole;
    }
  } catch {
    // Use the local role cache only when the role lookup is unavailable.
  }

  try {
    const cached = await AsyncStorage.getItem(`@luvora_role_${uid}`);
    if (cached && ALL_KNOWN_ROLES.includes(cached)) {
      return cached === 'admin' ? 'owner' : (cached as UserRole);
    }
  } catch {
    // Ignore storage read errors
  }

  return null;
}

/**
 * Resolves the workspace owner (property) that a tenant-scoped staff user should
 * view. Staff (tenant_operator/support/billing) do not own a workspace row, so we
 * map their active tenant membership to the tenant's owner workspace.
 */
/**
 * Gives an owner who signed up in the app the same property record the dev portal
 * creates (listed in the dev portal, has a subscription, residents can link to it).
 * The server only acts for a plain owner without one; otherwise it does nothing.
 */
export async function ensureOwnerProperty(uid: string): Promise<void> {
  if (uid.startsWith('local-')) return;
  try {
    await supabase.rpc('ensure_owner_property');
  } catch {
    // Not critical for using the app; it is tried again at the next sign-in.
  }
}

export async function resolveWorkspaceOwnerId(uid: string): Promise<string | null> {
  try {
    const { data: memberships } = await supabase
      .from('tenant_members')
      .select('tenant_id')
      .eq('user_id', uid)
      .eq('status', 'active')
      .order('created_at', { ascending: true })
      .limit(1);
    const tenantId = memberships?.[0]?.tenant_id;
    if (!tenantId) return null;

    const { data: tenants } = await supabase
      .from('tenants')
      .select('owner_user_id')
      .eq('id', tenantId)
      .limit(1);
    const ownerUserId = tenants?.[0]?.owner_user_id;
    if (ownerUserId) return ownerUserId;

    const { data: ownerRows } = await supabase
      .from('workspaces')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('role', 'owner')
      .limit(1);
    return ownerRows?.[0]?.user_id ?? null;
  } catch {
    return null;
  }
}

export async function initializeCustomerProfile(
  uid: string,
  info: { email: string; fullName?: string; roomNumber?: string; propertyName?: string }
): Promise<CustomerWorkspaceData> {
  const initialData = createInitialCustomerData(info);
  await persistCustomerLocalCache(uid, initialData);

  const { error } = await supabase.from('customer_workspaces').upsert({
    user_id: uid,
    workspace_data: stripUndefined(initialData),
    initialized: true,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;

  return initialData;
}

export async function ensureCustomerWorkspaceInitialized(
  uid: string,
  hints: { email?: string; fullName?: string; roomNumber?: string; propertyName?: string }
): Promise<CustomerWorkspaceData> {
  const cached = await loadCustomerLocalCache(uid);
  if (cached) {
    return cached;
  }

  try {
    const { data, error } = await supabase
      .from('customer_workspaces')
      .select('workspace_data')
      .eq('user_id', uid)
      .maybeSingle();

    if (!error && data?.workspace_data) {
      const merged = {
        ...createInitialCustomerData(hints),
        ...data.workspace_data,
      };
      await persistCustomerLocalCache(uid, merged);
      return merged;
    }
  } catch {
    // Offline or table not created
  }

  const initialData = createInitialCustomerData(hints);
  await persistCustomerLocalCache(uid, initialData);

  try {
    await supabase.from('customer_workspaces').upsert({
      user_id: uid,
      workspace_data: stripUndefined(initialData),
      initialized: true,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Ignore error
  }

  return initialData;
}

export function subscribeCustomerWorkspace(
  uid: string,
  hints: { email?: string; fullName?: string },
  onData: (data: CustomerWorkspaceData) => void,
  onError?: (error: unknown) => void
): () => void {
  let isCancelled = false;

  void loadCustomerLocalCache(uid).then((cached) => {
    if (isCancelled) return;
    if (cached && !isDirtyMockCustomerData(cached)) {
      onData(cached);
    } else {
      const fallback = createInitialCustomerData(hints);
      onData(fallback);
      void persistCustomerLocalCache(uid, fallback);
    }
  });

  void (async () => {
    try {
      const { data, error } = await supabase
        .from('customer_workspaces')
        .select('workspace_data')
        .eq('user_id', uid)
        .maybeSingle();

      if (isCancelled) return;
      if (error) {
        onError?.(error);
        return;
      }
      if (data?.workspace_data) {
        const merged: CustomerWorkspaceData = {
          ...createInitialCustomerData(hints),
          ...data.workspace_data,
        };
        void persistCustomerLocalCache(uid, merged);
        onData(merged);
      } else {
        const fresh = createInitialCustomerData(hints);
        void persistCustomerLocalCache(uid, fresh);
        onData(fresh);
        try {
          await supabase.from('customer_workspaces').upsert({
            user_id: uid,
            workspace_data: stripUndefined(fresh),
            initialized: true,
            updated_at: new Date().toISOString(),
          });
        } catch {
          // Ignore error
        }
      }
    } catch (err: unknown) {
      if (!isCancelled) onError?.(err);
    }
  })();

  const channel = supabase
    .channel(`public:customer_workspaces:${uid}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'customer_workspaces',
        filter: `user_id=eq.${uid}`,
      },
      (payload) => {
        if (isCancelled) return;
        const newRecord = payload.new as { user_id: string; workspace_data?: CustomerWorkspaceData };
        if (newRecord?.workspace_data) {
          void persistCustomerLocalCache(uid, newRecord.workspace_data);
          onData(newRecord.workspace_data);
        }
      }
    )
    .subscribe();

  return () => {
    isCancelled = true;
    void supabase.removeChannel(channel);
  };
}

export async function saveCustomerWorkspace(
  uid: string,
  data: CustomerWorkspaceData
): Promise<void> {
  await persistCustomerLocalCache(uid, data);
  const { error } = await supabase.from('customer_workspaces').upsert({
    user_id: uid,
    workspace_data: stripUndefined(data),
    initialized: true,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}
