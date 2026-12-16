import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  createInitialNotifications,
  createInitialRentMeta,
  createInitialTransactions,
  DEFAULT_OWNER_PROFILE,
  DEFAULT_WORKSPACE_SETTINGS,
  INITIAL_ROOMS,
  INITIAL_STAFF,
} from '../constants/initialData';
import {
  clearAllNotificationsInDb,
  DEPOSIT_PAYMENT_CATEGORY,
  normalizeRoomNumber,
  RENT_PAYMENT_CATEGORY,
  clearWorkspaceRecords,
  deleteRoomAndRelated,
  deleteRoomsAndRelated,
  deleteStaffMember,
  deleteTransaction,
  ensureUserWorkspaceInitialized,
  fetchOwnerServiceRequests,
  fetchRemoteOwnerWorkspace,
  insertServiceRequest,
  OwnerWorkspaceRow,
  serviceRequestToNotification,
  type ServiceRequestPatch,
  type ServiceRequestRow,
  subscribeServiceRequests,
  updateServiceRequest,
  recordPaymentBatch,
  saveOwnerProfile,
  saveRoomsFullList,
  saveWorkspaceSettings,
  saveWorkspaceSettingsAndRooms,
  subscribeUserWorkspace,
  upsertDepositOverride,
  upsertNotification,
  upsertRentMeta,
  upsertRoom,
  upsertRoomsBatch,
  upsertStaffMember,
  upsertTransaction,
} from '../services/supabaseService';
import { getGlobalMaintenanceMessage, isGlobalMaintenanceActive } from './AppRuntimeContext';
import type {
  NotificationItem,
  OwnerProfile,
  PaymentMode,
  PaymentRecord,
  ResolvedRoomRent,
  RoomDepositOverride,
  RoomItem,
  RoomRentMeta,
  ServiceRequestPriority,
  ServiceRequestStatus,
  StaffMember,
  TransactionItem,
  TransactionKind,
  WorkspaceSettings,
} from '../types/appData';
import { isRequestClosed } from '../types/appData';
import {
  computeDashboardMetrics,
  DashboardMetrics,
  applyRentCycles,
  deriveRoomRentList,
  extractCycleDayNumber,
  formatRupeeAmount,
  formatShortDate,
  markCurrentCycleDue,
  parseRupeeAmount,
  parseShortDateToIso,
  sortRoomsByNumber,
  toIsoDate,
} from '../utils/finance';

export interface RecordPaymentInput {
  room: ResolvedRoomRent;
  paidNum: number;
  rentAppliedNum: number;
  excessAdvanceNum: number;
  remainingPendingBalanceNum?: number;
  nextCyclePaidAmount?: number;
  updatedAdvanceFormatted: string;
  updatedDueDate: string;
  isThisMonthSettled: boolean;
  newRecords: PaymentRecord[];
  paymentDate: string;
  mode: PaymentMode;
}

export interface AddTransactionInput {
  kind: TransactionKind;
  title: string;
  subtitle: string;
  numericAmount: number;
  dateObj?: Date;
}

export interface AddNotificationInput {
  type: 'customer' | 'system';
  senderName: string;
  roomNumber: string;
  phone?: string;
  tag: string;
  message: string;
  priority?: ServiceRequestPriority;
  status?: ServiceRequestStatus;
  assignedStaff?: string;
}

interface AppDataContextValue {
  uid: string;
  profile: OwnerProfile;
  settings: WorkspaceSettings;
  rooms: RoomItem[];
  rentList: ResolvedRoomRent[];
  depositOverrides: Record<string, RoomDepositOverride>;
  transactions: TransactionItem[];
  notifications: NotificationItem[];
  staff: StaffMember[];
  dashboardMetrics: DashboardMetrics;
  isInitialLoading: boolean;
  /** Staff of the property: payment details and staff records are owner-only. */
  isStaff: boolean;
  syncError: string | null;
  dismissSyncError: () => void;
  refreshWorkspace: () => Promise<void>;
  updateProfile: (next: OwnerProfile) => Promise<void>;
  updateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  updateSettingsAndRooms: (
    patch: Partial<WorkspaceSettings>,
    roomsUpdater: RoomItem[] | ((prev: RoomItem[]) => RoomItem[])
  ) => Promise<void>;
  setFloors: React.Dispatch<React.SetStateAction<string[]>>;
  setRoomTypes: React.Dispatch<React.SetStateAction<string[]>>;
  setMaintenanceReasons: React.Dispatch<React.SetStateAction<string[]>>;
  upsertSingleRoom: (room: RoomItem) => Promise<void>;
  addRooms: (newRooms: RoomItem[]) => Promise<void>;
  setRoomsList: React.Dispatch<React.SetStateAction<RoomItem[]>>;
  removeRoom: (room: RoomItem) => Promise<void>;
  removeRooms: (targetRooms: RoomItem[], settingsPatch?: Partial<WorkspaceSettings>) => Promise<void>;
  recordRentPayment: (input: RecordPaymentInput) => Promise<void>;
  markRoomRentDue: (roomId: string) => Promise<void>;
  saveDepositOverride: (roomNumber: string, override: RoomDepositOverride) => Promise<void>;
  addTransaction: (input: AddTransactionInput) => Promise<void>;
  removeTransaction: (txId: string) => Promise<void>;
  addNotification: (input: AddNotificationInput) => Promise<void>;
  updateNotification: (noticeId: string, patch: Partial<NotificationItem>) => Promise<void>;
  markNotificationRead: (noticeId: string) => Promise<void>;
  clearNotifications: () => Promise<void>;
  upsertStaff: (member: StaffMember) => Promise<void>;
  removeStaff: (staffId: string) => Promise<void>;
  payStaffSalary: (member: StaffMember, amountNum?: number, dateObj?: Date) => Promise<void>;
  loadSampleStaff: () => Promise<void>;
  clearAllWorkspaceData: () => Promise<void>;
  restoreSampleWorkspaceData: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

interface AppDataProviderProps {
  uid: string;
  isStaff?: boolean;
  userEmail?: string;
  userName?: string;
  children: React.ReactNode;
}

function getFriendlySyncError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  if (code === 'permission-denied' || code === '42501') {
    return 'Supabase permission denied. Check your Row Level Security (RLS) policies.';
  }
  if (code === 'unavailable' || code === 'PGRST205') {
    return 'Supabase tables not configured yet. Changes are stored locally.';
  }
  const msg = (error as { message?: string })?.message;
  return msg ? `Cloud sync issue: ${msg}` : 'Could not sync with Supabase.';
}

let nextClientSeq = 0;
function nextUniqueId(prefix: string, ts: number = Date.now()): string {
  nextClientSeq += 1;
  return `${prefix}-${ts}-${nextClientSeq}`;
}

export function AppDataProvider({ uid, isStaff = false, userEmail, userName, children }: AppDataProviderProps) {
  const [profile, setProfile] = useState<OwnerProfile>(() => ({
    ...DEFAULT_OWNER_PROFILE,
    email: userEmail || DEFAULT_OWNER_PROFILE.email,
    fullName: userName || DEFAULT_OWNER_PROFILE.fullName,
  }));
  const [settings, setSettings] = useState<WorkspaceSettings>(DEFAULT_WORKSPACE_SETTINGS);
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [rentMetaByRoomId, setRentMetaByRoomId] = useState<Record<string, RoomRentMeta>>({});
  const [depositOverrides, setDepositOverrides] = useState<Record<string, RoomDepositOverride>>({});
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  // Owner-only notifications kept in the workspace JSON (system notices, legacy items)
  const [workspaceNotifications, setNotifications] = useState<NotificationItem[]>([]);
  // Requests shared with residents live in their own table (one row per request)
  const [serviceRequests, setServiceRequests] = useState<ServiceRequestRow[]>([]);
  const serviceRequestsRef = useRef<ServiceRequestRow[]>([]);
  const notifications = useMemo(
    () =>
      [
        ...workspaceNotifications,
        ...serviceRequests.filter((r) => !r.owner_dismissed).map(serviceRequestToNotification),
      ].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    [workspaceNotifications, serviceRequests]
  );
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(() => !uid.startsWith('local-'));
  const [syncError, setSyncError] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  const roomsRef = useRef(rooms);
  const rentMetaRef = useRef(rentMetaByRoomId);
  const transactionsRef = useRef(transactions);
  const notificationsRef = useRef(notifications);
  const workspaceNotificationsRef = useRef(workspaceNotifications);

  useEffect(() => {
    settingsRef.current = settings;
    roomsRef.current = rooms;
    rentMetaRef.current = rentMetaByRoomId;
    transactionsRef.current = transactions;
    notificationsRef.current = notifications;
    serviceRequestsRef.current = serviceRequests;
    workspaceNotificationsRef.current = workspaceNotifications;
  }, [settings, rooms, rentMetaByRoomId, transactions, notifications, serviceRequests, workspaceNotifications]);

  const loadServiceRequests = useCallback(async () => {
    if (uid.startsWith('local-')) return;
    try {
      const rows = await fetchOwnerServiceRequests(uid);
      serviceRequestsRef.current = rows;
      setServiceRequests(rows);
    } catch (err) {
      setSyncError(getFriendlySyncError(err));
    }
  }, [uid]);

  useEffect(() => {
    if (uid.startsWith('local-')) return;
    const t = setTimeout(() => {
      void loadServiceRequests();
    }, 0);
    // Live updates when a resident or staff member changes a request
    const unsubscribe = subscribeServiceRequests(`owner-${uid}`, () => {
      void loadServiceRequests();
    });
    return () => {
      clearTimeout(t);
      unsubscribe();
    };
  }, [uid, loadServiceRequests]);

  const persistSafe = useCallback(
    async (action: () => Promise<void>) => {
      if (isGlobalMaintenanceActive()) {
        setSyncError(getGlobalMaintenanceMessage());
        return;
      }
      if (uid.startsWith('local-')) return;
      try {
        await action();
        setSyncError(null);
      } catch (err) {
        setSyncError(getFriendlySyncError(err));
      }
    },
    [uid]
  );

  const applyRemoteWorkspaceRow = useCallback((row: OwnerWorkspaceRow) => {
    settingsRef.current = row.settings;
    setProfile(row.profile);
    setSettings(row.settings);
    const sortedRooms = [...(row.rooms || [])].sort(sortRoomsByNumber);
    roomsRef.current = sortedRooms;
    setRooms(sortedRooms);
    setRentMetaByRoomId(row.rent_records || {});
    setDepositOverrides(row.deposits || {});
    setTransactions(
      (row.transactions || []).slice().sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    );
    setNotifications(
      (row.notifications || []).slice().sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    );
    setStaff((row.staff || []).slice().sort((a, b) => a.name.localeCompare(b.name)));
  }, []);

  const bootstrapAndSubscribe = useCallback(() => {
    if (uid.startsWith('local-')) {
      return () => {};
    }

    let active = true;
    let unsub: (() => void) | undefined;

    (async () => {
      try {
        await ensureUserWorkspaceInitialized(uid, {
          email: userEmail,
          fullName: userName,
        });
      } catch (err) {
        if (active) {
          setSyncError(getFriendlySyncError(err));
        }
      } finally {
        if (active) {
          setIsInitialLoading(false);
        }
      }

      if (!active) return;

      unsub = subscribeUserWorkspace(
        uid,
        { email: userEmail, fullName: userName },
        {
          onWorkspaceDoc: (nextProfile, nextSettings) => {
            settingsRef.current = nextSettings;
            setProfile(nextProfile);
            setSettings(nextSettings);
            setSyncError(null);
          },
          onRooms: (nextRooms) => {
            const sortedRooms = [...nextRooms].sort(sortRoomsByNumber);
            roomsRef.current = sortedRooms;
            setRooms(sortedRooms);
          },
          onRentMeta: (nextRentMeta) => {
            setRentMetaByRoomId(nextRentMeta);
          },
          onDeposits: (nextDeposits) => {
            setDepositOverrides(nextDeposits);
          },
          onTransactions: (nextTransactions) => {
            setTransactions(nextTransactions);
          },
          onNotifications: (nextNotifications) => {
            setNotifications(nextNotifications);
          },
          onStaff: (nextStaff) => {
            setStaff(nextStaff);
          },
          onError: (err) => {
            setSyncError(getFriendlySyncError(err));
          },
        }
      );
    })();

    return () => {
      active = false;
      unsub?.();
    };
  }, [uid, userEmail, userName]);

  useEffect(() => {
    return bootstrapAndSubscribe();
  }, [bootstrapAndSubscribe]);

  const refreshWorkspace = useCallback(async () => {
    if (uid.startsWith('local-')) {
      setSyncError(null);
      return;
    }
    try {
      const remote = await fetchRemoteOwnerWorkspace(uid, {
        email: userEmail,
        fullName: userName,
      });
      void loadServiceRequests();
      if (remote) {
        applyRemoteWorkspaceRow(remote);
      } else {
        await ensureUserWorkspaceInitialized(uid, {
          email: userEmail,
          fullName: userName,
        });
      }
      setSyncError(null);
    } catch (err) {
      setSyncError(getFriendlySyncError(err));
    }
  }, [uid, userEmail, userName, applyRemoteWorkspaceRow, loadServiceRequests]);

  useEffect(() => {
    if (uid.startsWith('local-')) return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshWorkspace();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [uid, refreshWorkspace]);

  const dismissSyncError = useCallback(() => {
    setSyncError(null);
  }, []);

  const updateProfile = useCallback(
    async (next: OwnerProfile) => {
      setProfile(next);
      await persistSafe(() => saveOwnerProfile(uid, next));
    },
    [uid, persistSafe]
  );

  const updateSettings = useCallback(
    async (patch: Partial<WorkspaceSettings>) => {
      const prevCycle = settingsRef.current.rentCycleDay;
      const next = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);

      const cycleChanged =
        typeof patch.rentCycleDay === 'string' &&
        patch.rentCycleDay.trim() !== '' &&
        patch.rentCycleDay !== prevCycle;

      const updatedMetaList: RoomRentMeta[] = [];
      if (cycleChanged) {
        const nextDay = extractCycleDayNumber(next.rentCycleDay);
        const currMeta = rentMetaRef.current;
        const nextMap: Record<string, RoomRentMeta> = { ...currMeta };
        for (const [rId, meta] of Object.entries(currMeta)) {
          const monthMatch = meta.dueDate.match(/^\d{1,2}\s+([A-Za-z]{3})\s+(\d{4})$/);
          if (monthMatch) {
            const updatedDueDate = `${nextDay} ${monthMatch[1]} ${monthMatch[2]}`;
            const updatedBadge =
              meta.currentStatus === 'Due'
                ? 'Due'
                : meta.statusBadgeText;
            const updatedMeta: RoomRentMeta = {
              ...meta,
              dueDate: updatedDueDate,
              statusBadgeText: updatedBadge,
            };
            nextMap[rId] = updatedMeta;
            updatedMetaList.push(updatedMeta);
          }
        }
        if (updatedMetaList.length > 0) {
          rentMetaRef.current = nextMap;
          setRentMetaByRoomId(nextMap);
        }
      }

      await persistSafe(async () => {
        await saveWorkspaceSettings(uid, next);
        for (const meta of updatedMetaList) {
          await upsertRentMeta(uid, meta);
        }
      });
    },
    [uid, persistSafe]
  );

  const updateSettingsAndRooms = useCallback(
    async (
      patch: Partial<WorkspaceSettings>,
      roomsUpdater: RoomItem[] | ((prev: RoomItem[]) => RoomItem[])
    ) => {
      const nextSettings = { ...settingsRef.current, ...patch };
      const rawNextRooms =
        typeof roomsUpdater === 'function' ? roomsUpdater(roomsRef.current) : roomsUpdater;
      const sortedRooms = [...rawNextRooms].sort(sortRoomsByNumber);

      settingsRef.current = nextSettings;
      roomsRef.current = sortedRooms;
      setSettings(nextSettings);
      setRooms(sortedRooms);

      await persistSafe(() => saveWorkspaceSettingsAndRooms(uid, nextSettings, sortedRooms));
    },
    [uid, persistSafe]
  );

  const setFloors: React.Dispatch<React.SetStateAction<string[]>> = useCallback(
    (updater) => {
      const nextFloors =
        typeof updater === 'function' ? updater(settingsRef.current.floors) : updater;
      void updateSettings({ floors: nextFloors });
    },
    [updateSettings]
  );

  const setRoomTypes: React.Dispatch<React.SetStateAction<string[]>> = useCallback(
    (updater) => {
      const nextTypes =
        typeof updater === 'function' ? updater(settingsRef.current.roomTypes) : updater;
      void updateSettings({ roomTypes: nextTypes });
    },
    [updateSettings]
  );

  const setMaintenanceReasons: React.Dispatch<React.SetStateAction<string[]>> = useCallback(
    (updater) => {
      const nextReasons =
        typeof updater === 'function'
          ? updater(settingsRef.current.maintenanceReasons)
          : updater;
      void updateSettings({ maintenanceReasons: nextReasons });
    },
    [updateSettings]
  );

  const upsertSingleRoom = useCallback(
    async (room: RoomItem) => {
      setRooms((prev) => {
        const exists = prev.some((r) => r.id === room.id);
        const updated = exists ? prev.map((r) => (r.id === room.id ? room : r)) : [...prev, room];
        const sorted = updated.sort(sortRoomsByNumber);
        roomsRef.current = sorted;
        return sorted;
      });
      await persistSafe(() => upsertRoom(uid, room));
    },
    [uid, persistSafe]
  );

  const addRooms = useCallback(
    async (newRooms: RoomItem[]) => {
      if (newRooms.length === 0) return;
      setRooms((prev) => {
        const sorted = [...prev, ...newRooms].sort(sortRoomsByNumber);
        roomsRef.current = sorted;
        return sorted;
      });
      await persistSafe(() => upsertRoomsBatch(uid, newRooms));
    },
    [uid, persistSafe]
  );

  const removeRoom = useCallback(
    async (room: RoomItem) => {
      setRooms((prev) => {
        const filtered = prev.filter((r) => r.id !== room.id);
        roomsRef.current = filtered;
        return filtered;
      });
      setRentMetaByRoomId((prev) => {
        const next = { ...prev };
        delete next[room.id];
        rentMetaRef.current = next;
        return next;
      });
      setDepositOverrides((prev) => {
        const next = { ...prev };
        delete next[room.roomNumber];
        return next;
      });
      await persistSafe(() => deleteRoomAndRelated(uid, room.id, room.roomNumber));
    },
    [uid, persistSafe]
  );

  const removeRooms = useCallback(
    async (targetRooms: RoomItem[], settingsPatch?: Partial<WorkspaceSettings>) => {
      let nextSettings: WorkspaceSettings | undefined;
      if (settingsPatch) {
        nextSettings = { ...settingsRef.current, ...settingsPatch };
        settingsRef.current = nextSettings;
        setSettings(nextSettings);
      }
      if (targetRooms.length === 0 && !nextSettings) return;

      const idSet = new Set(targetRooms.map((r) => r.id));
      const numSet = new Set(targetRooms.map((r) => r.roomNumber));

      if (targetRooms.length > 0) {
        setRooms((prev) => {
          const filtered = prev.filter((r) => !idSet.has(r.id));
          roomsRef.current = filtered;
          return filtered;
        });
        setRentMetaByRoomId((prev) => {
          const next = { ...prev };
          idSet.forEach((id) => delete next[id]);
          return next;
        });
        setDepositOverrides((prev) => {
          const next = { ...prev };
          idSet.forEach((id) => delete next[id]);
          numSet.forEach((num) => delete next[num]);
          return next;
        });
      }

      await persistSafe(() =>
        deleteRoomsAndRelated(
          uid,
          targetRooms.map((r) => r.id),
          targetRooms.map((r) => r.roomNumber),
          nextSettings
        )
      );
    },
    [uid, persistSafe]
  );

  const setRoomsList: React.Dispatch<React.SetStateAction<RoomItem[]>> = useCallback(
    (updater) => {
      const prevRooms = roomsRef.current;
      const nextRooms = typeof updater === 'function' ? updater(prevRooms) : updater;
      const sorted = [...nextRooms].sort(sortRoomsByNumber);
      roomsRef.current = sorted;
      setRooms(sorted);

      void persistSafe(() => saveRoomsFullList(uid, sorted));
    },
    [uid, persistSafe]
  );

  const applyServiceRequestPatch = useCallback(
    async (id: string, patch: ServiceRequestPatch): Promise<boolean> => {
      const before = serviceRequestsRef.current.find((r) => r.id === id);
      const next = serviceRequestsRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r));
      serviceRequestsRef.current = next;
      setServiceRequests(next);
      try {
        if (!uid.startsWith('local-')) await updateServiceRequest(id, patch);
        setSyncError(null);
        return true;
      } catch (err) {
        // Not saved: put the request back so the screen matches the database.
        if (before) {
          const reverted = serviceRequestsRef.current.map((r) => (r.id === id ? before : r));
          serviceRequestsRef.current = reverted;
          setServiceRequests(reverted);
        }
        setSyncError(getFriendlySyncError(err));
        return false;
      }
    },
    [uid]
  );

  /** Close the resident's open payment reports for a room once the owner records it. */
  const resolvePaymentReports = useCallback(
    async (roomNumber: string, category: string) => {
      const key = normalizeRoomNumber(roomNumber);
      const open = serviceRequestsRef.current.filter(
        (r) =>
          r.direction === 'to_owner' &&
          r.category === category &&
          !isRequestClosed(r.status) &&
          normalizeRoomNumber(r.room_number) === key
      );
      for (const row of open) {
        await applyServiceRequestPatch(row.id, { status: 'Resolved', owner_read: true });
      }
    },
    [applyServiceRequestPatch]
  );

  const recordRentPayment = useCallback(
    async (input: RecordPaymentInput) => {
      const {
        room,
        paidNum,
        remainingPendingBalanceNum,
        nextCyclePaidAmount,
        updatedAdvanceFormatted,
        updatedDueDate,
        isThisMonthSettled,
        newRecords,
        paymentDate,
        mode,
      } = input;

      const existingMeta = rentMetaRef.current[room.id];
      const wasOnlyOldBal = room.statusBadgeText === 'Old Bal';
      const fallbackUnsettledStatus = wasOnlyOldBal
        ? existingMeta?.currentStatus ?? 'Paid'
        : room.currentStatus;
      const fallbackUnsettledBadge = wasOnlyOldBal
        ? existingMeta?.statusBadgeText ?? 'Paid'
        : room.statusBadgeText;

      const nextMeta: RoomRentMeta = {
        roomId: room.id,
        maintenanceAmount: existingMeta?.maintenanceAmount ?? room.maintenanceAmount,
        advancePayment: updatedAdvanceFormatted,
        dueDate: updatedDueDate,
        paymentCycle: existingMeta?.paymentCycle ?? room.paymentCycle,
        currentStatus: isThisMonthSettled ? 'Paid' : fallbackUnsettledStatus,
        statusBadgeText: isThisMonthSettled ? 'Paid' : fallbackUnsettledBadge,
        cyclePaidAmount: isThisMonthSettled
          ? 0
          : nextCyclePaidAmount ?? existingMeta?.cyclePaidAmount ?? room.cyclePaidAmount ?? 0,
        lastChargedCycle: existingMeta?.lastChargedCycle,
        history: [...newRecords, ...(existingMeta?.history ?? room.history)],
      };

      rentMetaRef.current = { ...rentMetaRef.current, [room.id]: nextMeta };
      setRentMetaByRoomId((prev) => ({ ...prev, [room.id]: nextMeta }));

      const targetRoom = roomsRef.current.find((r) => r.id === room.id);
      const oldBalNum = room.numericPendingBalance ?? 0;
      const nextPendingBalNum =
        remainingPendingBalanceNum !== undefined
          ? Math.max(0, remainingPendingBalanceNum)
          : Math.max(0, oldBalNum - Math.min(paidNum, oldBalNum));
      const existingStoredBalNum = targetRoom ? parseRupeeAmount(targetRoom.pendingBalance || '0') : 0;
      const shouldClearRentDue = Boolean(isThisMonthSettled && targetRoom?.status === 'Rent due');
      const shouldUpdatePendingBal = Boolean(targetRoom && nextPendingBalNum !== existingStoredBalNum);

      let updatedRoom: RoomItem | null = null;
      if (targetRoom && (shouldClearRentDue || shouldUpdatePendingBal)) {
        updatedRoom = {
          ...targetRoom,
          ...(shouldClearRentDue ? { status: 'Occupied' as const } : {}),
          ...(shouldUpdatePendingBal
            ? { pendingBalance: nextPendingBalNum > 0 ? formatRupeeAmount(nextPendingBalNum) : '₹0' }
            : {}),
        };
        const nextRooms = roomsRef.current.map((r) => (r.id === updatedRoom!.id ? updatedRoom! : r));
        roomsRef.current = nextRooms;
        setRooms(nextRooms);
      }

      const now = Date.now();
      const tx: TransactionItem = {
        id: nextUniqueId('tx-rent', now),
        kind: 'income',
        title: `Room rent (${room.roomNumber})`,
        subtitle: `${room.tenantName} · ${mode}`,
        amount: formatRupeeAmount(paidNum),
        numericAmount: paidNum,
        date: paymentDate,
        dateIso: parseShortDateToIso(paymentDate),
        createdAt: now,
        roomId: room.id,
      };
      setTransactions((prev) => {
        const next = [tx, ...prev];
        transactionsRef.current = next;
        return next;
      });

      const paymentNotice: NotificationItem = {
        id: nextUniqueId('sys-pay', now),
        type: 'system',
        title: `${room.tenantName} · ${room.roomNumber}`,
        roomNumber: room.roomNumber,
        senderName: room.tenantName,
        tag: 'Payment',
        message: `Received ${formatRupeeAmount(paidNum)} via ${mode} on ${paymentDate}.`,
        time: 'Just now',
        createdAt: now,
        isRead: false,
      };
      setNotifications((prev) => {
        const next = [paymentNotice, ...prev];
        notificationsRef.current = next;
        return next;
      });

      await persistSafe(() =>
        recordPaymentBatch(uid, nextMeta, updatedRoom, tx, paymentNotice)
      );
      await resolvePaymentReports(room.roomNumber, RENT_PAYMENT_CATEGORY);
    },
    [uid, persistSafe, resolvePaymentReports]
  );

  const markRoomRentDue = useCallback(
    async (roomId: string) => {
      const targetRoom = roomsRef.current.find((r) => r.id === roomId);
      if (!targetRoom || targetRoom.status === 'Vacant') return;

      const { room: cycledRoom, meta: nextMeta } = markCurrentCycleDue(
        targetRoom,
        rentMetaRef.current[roomId],
        new Date(),
        settingsRef.current.rentCycleDay
      );
      const updatedRoom: RoomItem =
        nextMeta.currentStatus === 'Paid' ? cycledRoom : { ...cycledRoom, status: 'Rent due' };

      const nextRooms = roomsRef.current.map((r) => (r.id === roomId ? updatedRoom : r));
      roomsRef.current = nextRooms;
      setRooms(nextRooms);
      rentMetaRef.current = { ...rentMetaRef.current, [roomId]: nextMeta };
      setRentMetaByRoomId((prev) => ({ ...prev, [roomId]: nextMeta }));

      await persistSafe(async () => {
        await upsertRoom(uid, updatedRoom);
        await upsertRentMeta(uid, nextMeta);
      });
    },
    [uid, persistSafe]
  );

  // Rent falls due on its own: each rent day that passes charges that month's rent
  // (advance first) and the result is saved so owner, staff and residents agree.
  const [rentClockDay, setRentClockDay] = useState(() => new Date().setHours(0, 0, 0, 0));
  useEffect(() => {
    const t = setInterval(() => {
      const today = new Date().setHours(0, 0, 0, 0);
      setRentClockDay((prev) => (prev === today ? prev : today));
    }, 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (isInitialLoading || uid.startsWith('local-') || rooms.length === 0) return;
    // Runs again whenever rooms or rent records arrive (cache, download, live update);
    // once a record is up to date nothing changes, so it does not loop.
    const t = setTimeout(() => {
      const today = new Date(rentClockDay);
      const cycleDay = settingsRef.current.rentCycleDay;
      const changedMeta: RoomRentMeta[] = [];
      const changedRooms: RoomItem[] = [];
      const nextMap = { ...rentMetaRef.current };
      const nextRooms = roomsRef.current.map((room) => {
        const res = applyRentCycles(room, rentMetaRef.current[room.id], today, cycleDay);
        if (!res.changed || !res.meta) return room;
        nextMap[room.id] = res.meta;
        changedMeta.push(res.meta);
        const fellDue = res.meta.currentStatus === 'Due' && room.status === 'Occupied';
        const roomOut = fellDue ? { ...res.room, status: 'Rent due' as const } : res.room;
        if (roomOut !== room) changedRooms.push(roomOut);
        return roomOut;
      });
      if (changedMeta.length === 0) return;
      rentMetaRef.current = nextMap;
      setRentMetaByRoomId(nextMap);
      if (changedRooms.length > 0) {
        roomsRef.current = nextRooms;
        setRooms(nextRooms);
      }
      void persistSafe(async () => {
        for (const meta of changedMeta) await upsertRentMeta(uid, meta);
        for (const room of changedRooms) await upsertRoom(uid, room);
      });
    }, 0);
    return () => clearTimeout(t);
  }, [uid, isInitialLoading, rooms, rentMetaByRoomId, rentClockDay, settings.rentCycleDay, persistSafe]);

  const saveDepositOverride = useCallback(
    async (roomNumber: string, override: RoomDepositOverride) => {
      setDepositOverrides((prev) => ({ ...prev, [roomNumber]: override }));
      await persistSafe(() => upsertDepositOverride(uid, roomNumber, override));
      if (override.status === 'Held') {
        await resolvePaymentReports(roomNumber, DEPOSIT_PAYMENT_CATEGORY);
      }
    },
    [uid, persistSafe, resolvePaymentReports]
  );

  const addTransaction = useCallback(
    async (input: AddTransactionInput) => {
      const dateObj = input.dateObj ?? new Date();
      const now = Date.now();
      const safeAmount = Math.max(0, Math.round(input.numericAmount));
      const tx: TransactionItem = {
        id: nextUniqueId('tx', now),
        kind: input.kind,
        title: input.title,
        subtitle: input.subtitle,
        amount: formatRupeeAmount(safeAmount),
        numericAmount: safeAmount,
        date: formatShortDate(dateObj),
        dateIso: toIsoDate(dateObj),
        createdAt: now,
      };
      setTransactions((prev) => {
        const next = [tx, ...prev];
        transactionsRef.current = next;
        return next;
      });
      await persistSafe(() => upsertTransaction(uid, tx));
    },
    [uid, persistSafe]
  );

  const removeTransaction = useCallback(
    async (txId: string) => {
      setTransactions((prev) => {
        const next = prev.filter((t) => t.id !== txId);
        transactionsRef.current = next;
        return next;
      });
      await persistSafe(() => deleteTransaction(uid, txId));
    },
    [uid, persistSafe]
  );

  const addNotification = useCallback(
    async (input: AddNotificationInput) => {
      const now = Date.now();
      if (input.type === 'customer' && !uid.startsWith('local-')) {
        // Requests to residents are shared rows the resident can read.
        const targets =
          input.roomNumber === 'Due Rooms'
            ? roomsRef.current.filter((r) => r.status === 'Rent due').map((r) => r.roomNumber)
            : [input.roomNumber];
        const created: ServiceRequestRow[] = [];
        await persistSafe(async () => {
          for (const roomNumber of targets) {
            created.push(
              await insertServiceRequest({
                ownerUserId: uid,
                roomNumber,
                direction: 'to_resident',
                senderName: input.senderName,
                phone: input.phone,
                category: input.tag,
                message: input.message,
                priority: input.priority,
                status: input.status,
                assignedStaff: input.assignedStaff,
              })
            );
          }
        });
        if (created.length > 0) {
          const next = [...created, ...serviceRequestsRef.current];
          serviceRequestsRef.current = next;
          setServiceRequests(next);
        }
        return;
      }
      const notice: NotificationItem = {
        id: `${input.type === 'customer' ? 'msg' : 'sys'}-${now}`,
        type: input.type,
        title: `${input.senderName} · ${input.roomNumber}`,
        senderName: input.senderName,
        roomNumber: input.roomNumber,
        phone: input.phone,
        tag: input.tag,
        message: input.message,
        time: 'Just now',
        createdAt: now,
        isRead: false,
        priority: input.priority ?? 'Normal',
        status: input.status ?? 'Open',
        assignedStaff: input.assignedStaff,
      };
      setNotifications((prev) => [notice, ...prev]);
      await persistSafe(() => upsertNotification(uid, notice));
    },
    [uid, persistSafe]
  );

  const updateNotification = useCallback(
    async (noticeId: string, patch: Partial<NotificationItem>) => {
      if (serviceRequestsRef.current.some((r) => r.id === noticeId)) {
        const rowPatch: ServiceRequestPatch = {};
        if (patch.status) rowPatch.status = patch.status;
        if (patch.priority) rowPatch.priority = patch.priority;
        if (patch.assignedStaff !== undefined) rowPatch.assigned_staff = patch.assignedStaff;
        if (patch.isRead !== undefined) rowPatch.owner_read = patch.isRead;
        if (!(await applyServiceRequestPatch(noticeId, rowPatch))) {
          throw new Error('Could not update the request.');
        }
        return;
      }
      const target = workspaceNotificationsRef.current.find((n) => n.id === noticeId);
      if (!target) return;
      const updated = { ...target, ...patch };
      setNotifications((prev) => prev.map((n) => (n.id === noticeId ? updated : n)));
      await persistSafe(() => upsertNotification(uid, updated));
    },
    [uid, persistSafe, applyServiceRequestPatch]
  );

  const markNotificationRead = useCallback(
    async (noticeId: string) => {
      const row = serviceRequestsRef.current.find((r) => r.id === noticeId);
      if (row) {
        if (!row.owner_read) await applyServiceRequestPatch(noticeId, { owner_read: true });
        return;
      }
      const target = workspaceNotificationsRef.current.find((n) => n.id === noticeId);
      if (!target || target.isRead) return;
      const updated = { ...target, isRead: true };
      setNotifications((prev) => prev.map((n) => (n.id === noticeId ? updated : n)));
      await persistSafe(() => upsertNotification(uid, updated));
    },
    [uid, persistSafe, applyServiceRequestPatch]
  );

  const clearNotifications = useCallback(async () => {
    const ids = workspaceNotificationsRef.current.map((n) => n.id);
    setNotifications([]);
    // Shared requests are only hidden for the owner; the resident keeps them.
    const visibleRows = serviceRequestsRef.current.filter((r) => !r.owner_dismissed);
    const nextRows = serviceRequestsRef.current.map((r) => ({
      ...r,
      owner_dismissed: true,
      owner_read: true,
    }));
    serviceRequestsRef.current = nextRows;
    setServiceRequests(nextRows);
    await persistSafe(async () => {
      await clearAllNotificationsInDb(uid, ids);
      for (const row of visibleRows) {
        await updateServiceRequest(row.id, { owner_dismissed: true, owner_read: true });
      }
    });
  }, [uid, persistSafe]);

  const upsertStaff = useCallback(
    async (member: StaffMember) => {
      setStaff((prev) => {
        const exists = prev.some((s) => s.id === member.id);
        const next = exists ? prev.map((s) => (s.id === member.id ? member : s)) : [...prev, member];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      await persistSafe(() => upsertStaffMember(uid, member));
    },
    [uid, persistSafe]
  );

  const removeStaff = useCallback(
    async (staffId: string) => {
      setStaff((prev) => prev.filter((s) => s.id !== staffId));
      await persistSafe(() => deleteStaffMember(uid, staffId));
    },
    [uid, persistSafe]
  );

  const payStaffSalary = useCallback(
    async (member: StaffMember, amountNum?: number, dateObj?: Date) => {
      const payDate = dateObj ?? new Date();
      const paidDateStr = formatShortDate(payDate);
      const numericAmount = amountNum && amountNum > 0 ? amountNum : member.numericSalary;
      const now = Date.now();

      const updatedMember: StaffMember = {
        ...member,
        lastPaidDate: paidDateStr,
      };
      setStaff((prev) => prev.map((s) => (s.id === member.id ? updatedMember : s)));

      const tx: TransactionItem = {
        id: nextUniqueId('tx-staff', now),
        kind: 'expense',
        title: `Staff Salary (${member.name})`,
        subtitle: `${member.role} · ${member.shift}`,
        amount: formatRupeeAmount(numericAmount),
        numericAmount,
        date: paidDateStr,
        dateIso: toIsoDate(payDate),
        createdAt: now,
      };
      setTransactions((prev) => {
        const next = [tx, ...prev];
        transactionsRef.current = next;
        return next;
      });

      await persistSafe(async () => {
        await upsertStaffMember(uid, updatedMember);
        await upsertTransaction(uid, tx);
      });
    },
    [uid, persistSafe]
  );

  const loadSampleStaff = useCallback(async () => {
    setStaff(INITIAL_STAFF);
    await persistSafe(async () => {
      for (const member of INITIAL_STAFF) {
        await upsertStaffMember(uid, member);
      }
    });
  }, [uid, persistSafe]);

  const clearAllWorkspaceData = useCallback(async () => {
    setRooms([]);
    setRentMetaByRoomId({});
    setDepositOverrides({});
    setTransactions([]);
    setNotifications([]);
    setStaff([]);
    await persistSafe(() => clearWorkspaceRecords(uid));
  }, [uid, persistSafe]);

  const restoreSampleWorkspaceData = useCallback(async () => {
    const now = new Date();
    const nextRentMeta = createInitialRentMeta(now);
    const nextTx = createInitialTransactions(now);
    const nextNotices = createInitialNotifications(now);

    setRooms(INITIAL_ROOMS);
    setRentMetaByRoomId(nextRentMeta);
    setDepositOverrides({});
    setTransactions(nextTx);
    setNotifications(nextNotices);
    setStaff(INITIAL_STAFF);

    await persistSafe(async () => {
      await clearWorkspaceRecords(uid);
      await upsertRoomsBatch(uid, INITIAL_ROOMS);
      for (const meta of Object.values(nextRentMeta)) {
        await upsertRentMeta(uid, meta);
      }
      for (const tx of nextTx) {
        await upsertTransaction(uid, tx);
      }
      for (const notice of nextNotices) {
        await upsertNotification(uid, notice);
      }
      for (const member of INITIAL_STAFF) {
        await upsertStaffMember(uid, member);
      }
    });
  }, [uid, persistSafe]);

  const rentList = useMemo(
    () =>
      deriveRoomRentList(
        rooms,
        rentMetaByRoomId,
        'Monthly',
        settings.rentCycleDay,
        new Date(rentClockDay),
        settings.gracePeriod
      ),
    [rooms, rentMetaByRoomId, settings.rentCycleDay, rentClockDay, settings.gracePeriod]
  );

  const dashboardMetrics = useMemo(
    () => computeDashboardMetrics(rooms, rentList, transactions),
    [rooms, rentList, transactions]
  );

  const value: AppDataContextValue = useMemo(
    () => ({
      uid,
      profile,
      settings,
      rooms,
      rentList,
      depositOverrides,
      transactions,
      notifications,
      staff,
      dashboardMetrics,
      isInitialLoading,
      isStaff,
      syncError,
      dismissSyncError,
      refreshWorkspace,
      updateProfile,
      updateSettings,
      updateSettingsAndRooms,
      setFloors,
      setRoomTypes,
      setMaintenanceReasons,
      upsertSingleRoom,
      addRooms,
      setRoomsList,
      removeRoom,
      removeRooms,
      recordRentPayment,
      markRoomRentDue,
      saveDepositOverride,
      addTransaction,
      removeTransaction,
      addNotification,
      updateNotification,
      markNotificationRead,
      clearNotifications,
      upsertStaff,
      removeStaff,
      payStaffSalary,
      loadSampleStaff,
      clearAllWorkspaceData,
      restoreSampleWorkspaceData,
    }),
    [
      uid,
      profile,
      settings,
      rooms,
      rentList,
      depositOverrides,
      transactions,
      notifications,
      staff,
      dashboardMetrics,
      isInitialLoading,
      isStaff,
      syncError,
      dismissSyncError,
      refreshWorkspace,
      updateProfile,
      updateSettings,
      updateSettingsAndRooms,
      setFloors,
      setRoomTypes,
      setMaintenanceReasons,
      upsertSingleRoom,
      addRooms,
      setRoomsList,
      removeRoom,
      removeRooms,
      recordRentPayment,
      markRoomRentDue,
      saveDepositOverride,
      addTransaction,
      removeTransaction,
      addNotification,
      updateNotification,
      markNotificationRead,
      clearNotifications,
      upsertStaff,
      removeStaff,
      payStaffSalary,
      loadSampleStaff,
      clearAllWorkspaceData,
      restoreSampleWorkspaceData,
    ]
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) {
    throw new Error('useAppData must be used inside AppDataProvider');
  }
  return ctx;
}

