import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createInitialCustomerData,
  createInitialResidentDocuments,
} from '../constants/customerInitialData';
import {
  ensureCustomerWorkspaceInitialized,
  DEPOSIT_PAYMENT_CATEGORY,
  deleteServiceRequestRow,
  fetchResidentHouseRules,
  fetchResidentRoomFromOwner,
  fetchResidentServiceRequests,
  formatRequestTimeLabel,
  insertServiceRequest,
  RENT_PAYMENT_CATEGORY,
  serviceRequestToCustomerRequest,
  type ServiceRequestRow,
  subscribeServiceRequests,
  updateServiceRequest,
  saveCustomerWorkspace,
  subscribeCustomerWorkspace,
} from '../services/supabaseService';
import { getGlobalMaintenanceMessage, isGlobalMaintenanceActive } from './AppRuntimeContext';
import type {
  CustomerProfile,
  CustomerServiceRequest,
  CustomerWorkspaceData,
  PaymentMode,
  PaymentRecord,
  PropertyRule,
  ResidentDocument,
  ResidentRoomFromOwner,
  RoomDepositOverride,
  ServiceRequestPriority,
  ServiceRequestStatus,
  CustomerNotice,
} from '../types/appData';
import { isRequestClosed } from '../types/appData';

import {
  deriveRoomRentList,
  formatRupeeAmount,
  formatShortDate,
  MONTHS_FULL,
  parseRupeeAmount,
} from '../utils/finance';

export interface CustomerPayRentInput {
  paidNum: number;
  mode: PaymentMode;
  referenceNote?: string;
}

export interface CreateServiceRequestInput {
  category: string;
  title: string;
  description: string;
  priority: ServiceRequestPriority;
  roomNumber?: string;
}

export interface AddDocumentInput {
  title: string;
  category: ResidentDocument['category'];
  fileType?: ResidentDocument['fileType'];
  description?: string;
}

interface CustomerDataContextValue {
  uid: string;
  data: CustomerWorkspaceData;
  isInitialLoading: boolean;
  syncError: string | null;
  dismissSyncError: () => void;
  refreshWorkspace: () => Promise<void>;
  payRent: (input: CustomerPayRentInput) => Promise<PaymentRecord>;
  payDeposit: (input: CustomerPayRentInput) => Promise<PaymentRecord>;
  unpayDeposit: () => Promise<void>;
  createServiceRequest: (input: CreateServiceRequestInput) => Promise<CustomerServiceRequest>;
  updateServiceRequestStatus: (requestId: string, status: ServiceRequestStatus) => Promise<void>;
  deleteServiceRequest: (requestId: string) => Promise<void>;
  markNoticeRead: (noticeId: string) => Promise<void>;
  markAllNoticesRead: () => Promise<void>;
  clearAllNotices: () => Promise<void>;
  updateCustomerProfile: (patch: Partial<CustomerProfile>) => Promise<void>;
  switchRoomSample: (roomNumber: string) => Promise<void>;
  addCustomerDocument: (input: AddDocumentInput) => Promise<ResidentDocument>;
}

const CustomerDataContext = createContext<CustomerDataContextValue | null>(null);

interface CustomerDataProviderProps {
  uid: string;
  userEmail?: string;
  userName?: string;
  children: React.ReactNode;
}

const getStorageKey = (uid: string) => `@luvora_customer_workspace_${uid}`;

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

const PAYMENT_CATEGORIES = new Set([RENT_PAYMENT_CATEGORY, DEPOSIT_PAYMENT_CATEGORY]);

/**
 * Notices from the shared requests table: messages the owner or staff sent to this
 * room, and status changes on the resident's own requests (In Progress, Resolved,
 * Rejected). Ids include the status, so each change is a new notice.
 */
function buildRequestNotices(rows: ServiceRequestRow[], readIds: Set<string>, clearedIds: Set<string>): CustomerNotice[] {
  const out: CustomerNotice[] = [];
  for (const row of rows) {
    const isPayment = PAYMENT_CATEGORIES.has(row.category);
    if (row.direction === 'to_resident') {
      const id = `sr-${row.id}`;
      if (clearedIds.has(id)) continue;
      out.push({
        id,
        category: 'Property',
        title: row.title || 'Notice from property management',
        message: row.message,
        createdAt: row.created_at,
        timeLabel: formatRequestTimeLabel(row.created_at),
        isRead: readIds.has(id) || row.resident_read,
      });
      continue;
    }
    if (row.status === 'Open') continue;
    const id = `sr-${row.id}-${row.status}`;
    if (clearedIds.has(id)) continue;
    const changedAt = row.updated_at ? Date.parse(row.updated_at) : row.created_at;
    const what = isPayment ? 'Your payment report' : 'Your request';
    const verb =
      row.status === 'Rejected'
        ? 'was rejected'
        : row.status === 'Resolved'
          ? isPayment
            ? 'was confirmed'
            : 'was resolved'
          : 'is in progress';
    out.push({
      id,
      category: isPayment ? 'Billing' : 'Maintenance',
      title: `${what} ${verb}`,
      message:
        row.status === 'Rejected' && isPayment
          ? `${row.title || row.category}. Contact the owner if you did pay this amount.`
          : row.title || row.message,
      createdAt: Number.isFinite(changedAt) ? changedAt : row.created_at,
      timeLabel: formatRequestTimeLabel(Number.isFinite(changedAt) ? changedAt : row.created_at),
      isRead: readIds.has(id),
    });
  }
  return out;
}

export function CustomerDataProvider({
  uid,
  userEmail,
  userName,
  children,
}: CustomerDataProviderProps) {
  const [data, setData] = useState<CustomerWorkspaceData>(() =>
    createInitialCustomerData({ email: userEmail, fullName: userName })
  );
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  // House rules, furnishings and the signed agreement are owned by the property
  // owner and read from their workspace (the resident row is a separate copy).
  const [houseRules, setHouseRules] = useState<PropertyRule[]>([]);
  const [ownerRoom, setOwnerRoom] = useState<ResidentRoomFromOwner | null>(null);
  // Requests are shared rows the owner and staff also see.
  const [sharedRequests, setSharedRequests] = useState<ServiceRequestRow[]>([]);
  const sharedRequestsRef = useRef<ServiceRequestRow[]>([]);

  const setSharedRequestRows = useCallback((rows: ServiceRequestRow[]) => {
    sharedRequestsRef.current = rows;
    setSharedRequests(rows);
  }, []);

  const loadSharedRequests = useCallback(async () => {
    if (uid.startsWith('local-')) return;
    try {
      setSharedRequestRows(await fetchResidentServiceRequests());
    } catch (err) {
      setSyncError(getFriendlySyncError(err));
    }
  }, [uid, setSharedRequestRows]);


  const loadHouseRules = useCallback(async () => {
    if (uid.startsWith('local-')) return;
    const [rulesResult, roomResult] = await Promise.allSettled([
      fetchResidentHouseRules(),
      fetchResidentRoomFromOwner(),
    ]);
    // Keep the last known values if a lookup fails
    if (rulesResult.status === 'fulfilled') setHouseRules(rulesResult.value);
    if (roomResult.status === 'fulfilled') setOwnerRoom(roomResult.value);
  }, [uid]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadHouseRules();
    }, 0);
    return () => clearTimeout(t);
  }, [loadHouseRules]);

  useEffect(() => {
    if (uid.startsWith('local-')) return;
    const t = setTimeout(() => {
      void loadSharedRequests();
    }, 0);
    const unsubscribe = subscribeServiceRequests(`resident-${uid}`, () => {
      void loadSharedRequests();
      void loadHouseRules();
    });
    return () => {
      clearTimeout(t);
      unsubscribe();
    };
  }, [uid, loadSharedRequests, loadHouseRules]);

  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const persistData = useCallback(
    async (next: CustomerWorkspaceData) => {
      if (isGlobalMaintenanceActive()) {
        setSyncError(getGlobalMaintenanceMessage());
        return;
      }
      try {
        await AsyncStorage.setItem(getStorageKey(uid), JSON.stringify(next));
      } catch {
        // Ignore local cache write failures
      }
      if (uid.startsWith('local-')) return;
      try {
        await saveCustomerWorkspace(uid, next);
      } catch (err) {
        setSyncError(getFriendlySyncError(err));
      }
    },
    [uid]
  );

  useEffect(() => {
    let isMounted = true;
    let unsub: (() => void) | undefined;

    const depositIsUnpaid = (deposit?: CustomerWorkspaceData['deposit']) => {
      if (!deposit) return false;
      const status = String(deposit.status || '').toLowerCase();
      return status !== 'held' && status !== 'paid';
    };

    const bootstrap = async () => {
      const resetKey = `@luvora_deposit_unpaid_test_v1_${uid}`;
      const needsDepositUnpay = !(await AsyncStorage.getItem(resetKey).catch(() => null));

      try {
        const cachedRaw = await AsyncStorage.getItem(getStorageKey(uid));
        if (cachedRaw && isMounted) {
          const parsed = JSON.parse(cachedRaw) as CustomerWorkspaceData;
          if (parsed?.room && parsed?.profile) {
            if (needsDepositUnpay && depositIsUnpaid(parsed.deposit)) {
              parsed.deposit = {
                ...parsed.deposit,
                status: 'Due',
                dateReceived: '',
                history: [],
              };
              if (parsed.rentMeta?.history) {
                parsed.rentMeta.history = parsed.rentMeta.history.filter(
                  (h) =>
                    !h.title.toLowerCase().includes('deposit') &&
                    !h.id.toLowerCase().includes('dep')
                );
              }
              await AsyncStorage.setItem(getStorageKey(uid), JSON.stringify(parsed)).catch(() => {});
              await AsyncStorage.setItem(resetKey, 'true').catch(() => {});
            }
            if (!parsed.documents || parsed.documents.length === 0) {
              parsed.documents = createInitialResidentDocuments(parsed.room?.roomNumber);
            }
            setData(parsed);
          }
        }
      } catch {
        // Ignore cache read error
      }

      if (uid.startsWith('local-')) {
        if (isMounted) setIsInitialLoading(false);
        return;
      }

      try {
        const initialized = await ensureCustomerWorkspaceInitialized(uid, {
          email: userEmail,
          fullName: userName,
        });
        if (isMounted) {
          if (needsDepositUnpay && depositIsUnpaid(initialized.deposit)) {
            initialized.deposit = {
              ...initialized.deposit,
              status: 'Due',
              dateReceived: '',
              history: [],
            };
            if (initialized.rentMeta?.history) {
              initialized.rentMeta.history = initialized.rentMeta.history.filter(
                (h) =>
                  !h.title.toLowerCase().includes('deposit') &&
                  !h.id.toLowerCase().includes('dep')
              );
            }
            await saveCustomerWorkspace(uid, initialized).catch(() => {});
            await AsyncStorage.setItem(getStorageKey(uid), JSON.stringify(initialized)).catch(() => {});
            await AsyncStorage.setItem(resetKey, 'true').catch(() => {});
          }
          if (!initialized.documents || initialized.documents.length === 0) {
            initialized.documents = createInitialResidentDocuments(initialized.room?.roomNumber);
          }
          setData(initialized);
        }
      } catch (err) {
        if (isMounted) {
          setSyncError(getFriendlySyncError(err));
        }
      } finally {
        if (isMounted) {
          setIsInitialLoading(false);
        }
      }

      unsub = subscribeCustomerWorkspace(
        uid,
        { email: userEmail, fullName: userName },
        (remote) => {
          if (!isMounted) return;
          if (!remote.documents || remote.documents.length === 0) {
            remote.documents = createInitialResidentDocuments(remote.room?.roomNumber);
          }
          setData(remote);
          void AsyncStorage.setItem(getStorageKey(uid), JSON.stringify(remote)).catch(() => {});
        },
        (err) => {
          if (!isMounted) return;
          setSyncError(getFriendlySyncError(err));
        }
      );
    };

    void bootstrap();

    return () => {
      isMounted = false;
      unsub?.();
    };
  }, [uid, userEmail, userName]);

  const dismissSyncError = useCallback(() => {
    setSyncError(null);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (uid.startsWith('local-')) {
      setSyncError(null);
      return;
    }
    try {
      const fresh = await ensureCustomerWorkspaceInitialized(uid, {
        email: userEmail,
        fullName: userName,
      });
      setData(fresh);
      setSyncError(null);
      void loadHouseRules();
      void loadSharedRequests();
    } catch (err) {
      setSyncError(getFriendlySyncError(err));
    }
  }, [uid, userEmail, userName, loadHouseRules, loadSharedRequests]);

  const payRent = useCallback(
    async ({ paidNum, mode, referenceNote }: CustomerPayRentInput): Promise<PaymentRecord> => {
      const current = dataRef.current;
      const now = new Date();
      const dateStr = formatShortDate(now);
      const amount = formatRupeeAmount(paidNum);
      const note = referenceNote?.trim();
      const isAdvance = current.rentMeta.currentStatus === 'Paid';
      const title = note || (isAdvance ? 'Advance Rent Payment' : `${MONTHS_FULL[now.getMonth()]} Rent`);

      // Rent belongs to the owner's records: report the payment to them.
      // It shows as Pending until the owner records it on their Rent screen.
      const row = await insertServiceRequest({
        roomNumber: current.room.roomNumber,
        direction: 'to_owner',
        senderName: current.profile.fullName || 'Resident',
        phone: current.profile.phone || undefined,
        category: RENT_PAYMENT_CATEGORY,
        title: `${title} paid · ${amount}`,
        message: `Resident reports paying ${amount} (${title}) via ${mode} on ${dateStr}${
          note && note !== title ? ` (ref: ${note})` : ''
        }. Please record it on the Rent screen.`,
        priority: 'Normal',
        amount: paidNum,
        paymentMode: mode,
      });
      setSharedRequestRows([row, ...sharedRequestsRef.current]);

      return {
        id: row.id,
        title,
        amount,
        date: dateStr,
        status: 'Pending',
        method: mode,
      };
    },
    [setSharedRequestRows]
  );

  const payDeposit = useCallback(
    async ({ paidNum, mode, referenceNote }: CustomerPayRentInput): Promise<PaymentRecord> => {
      const current = dataRef.current;
      const now = new Date();
      const dateStr = formatShortDate(now);
      const amount = formatRupeeAmount(paidNum);
      const note = referenceNote?.trim();

      // The deposit belongs to the owner's records: report the payment to them.
      // It shows as Pending until the owner records it as collected.
      const row = await insertServiceRequest({
        roomNumber: current.room.roomNumber,
        direction: 'to_owner',
        senderName: current.profile.fullName || 'Resident',
        phone: current.profile.phone || undefined,
        category: DEPOSIT_PAYMENT_CATEGORY,
        title: `Security deposit paid · ${amount}`,
        message: `Resident reports paying the security deposit of ${amount} via ${mode} on ${dateStr}${
          note ? ` (ref: ${note})` : ''
        }. Please confirm it in Deposits.`,
        priority: 'Normal',
        amount: paidNum,
        paymentMode: mode,
      });
      setSharedRequestRows([row, ...sharedRequestsRef.current]);

      return {
        id: row.id,
        title: note ? `Security Deposit (${note})` : 'Security Deposit',
        amount,
        date: dateStr,
        status: 'Pending',
        method: mode,
      };
    },
    [setSharedRequestRows]
  );

  const unpayDeposit = useCallback(async () => {
    const current = dataRef.current;
    const nextDeposit: RoomDepositOverride = {
      ...current.deposit,
      status: 'Due',
      dateReceived: '',
      history: [],
    };

    const nextRentHistory = current.rentMeta.history.filter(
      (h) =>
        !h.title.toLowerCase().includes('deposit') &&
        !h.id.toLowerCase().includes('dep')
    );

    const next: CustomerWorkspaceData = {
      ...current,
      deposit: nextDeposit,
      rentMeta: {
        ...current.rentMeta,
        history: nextRentHistory,
      },
    };

    setData(next);
    await persistData(next);
  }, [persistData]);

  const createServiceRequest = useCallback(
    async ({
      category,
      title,
      description,
      priority,
      roomNumber,
    }: CreateServiceRequestInput): Promise<CustomerServiceRequest> => {
      const current = dataRef.current;
      const targetRoom = roomNumber?.trim() || current.room.roomNumber;
      // One shared row: the owner and staff see it in their Requests list.
      const row = await insertServiceRequest({
        roomNumber: targetRoom,
        direction: 'to_owner',
        senderName: current.profile.fullName || 'Resident',
        phone: current.profile.phone || undefined,
        category: category.trim(),
        title: title.trim(),
        message: description.trim(),
        priority,
      });
      setSharedRequestRows([row, ...sharedRequestsRef.current]);
      return serviceRequestToCustomerRequest(row);
    },
    [setSharedRequestRows]
  );

  const updateServiceRequestStatus = useCallback(
    async (requestId: string, status: ServiceRequestStatus) => {
      if (sharedRequestsRef.current.some((r) => r.id === requestId)) {
        setSharedRequestRows(
          sharedRequestsRef.current.map((r) => (r.id === requestId ? { ...r, status } : r))
        );
        try {
          await updateServiceRequest(requestId, { status });
        } catch (err) {
          setSyncError(getFriendlySyncError(err));
          void loadSharedRequests();
        }
        return;
      }
      const current = dataRef.current;
      const next: CustomerWorkspaceData = {
        ...current,
        requests: current.requests.map((req) =>
          req.id === requestId ? { ...req, status } : req
        ),
      };
      setData(next);
      await persistData(next);
    },
    [persistData, setSharedRequestRows, loadSharedRequests]
  );

  const deleteServiceRequest = useCallback(
    async (requestId: string) => {
      if (sharedRequestsRef.current.some((r) => r.id === requestId)) {
        setSharedRequestRows(sharedRequestsRef.current.filter((r) => r.id !== requestId));
        try {
          await deleteServiceRequestRow(requestId);
        } catch (err) {
          setSyncError(getFriendlySyncError(err));
          void loadSharedRequests();
        }
        return;
      }
      const current = dataRef.current;
      const next: CustomerWorkspaceData = {
        ...current,
        requests: current.requests.filter((req) => req.id !== requestId),
      };
      setData(next);
      await persistData(next);
    },
    [persistData, setSharedRequestRows, loadSharedRequests]
  );

  const markNoticeRead = useCallback(
    async (noticeId: string) => {
      const current = dataRef.current;
      if (noticeId.startsWith('sr-')) {
        if ((current.readNoticeIds ?? []).includes(noticeId)) return;
        const next = { ...current, readNoticeIds: [...(current.readNoticeIds ?? []), noticeId].slice(-300) };
        setData(next);
        await persistData(next);
        return;
      }
      const target = current.notices.find((n) => n.id === noticeId);
      if (!target || target.isRead) return;
      const next: CustomerWorkspaceData = {
        ...current,
        notices: current.notices.map((n) =>
          n.id === noticeId ? { ...n, isRead: true } : n
        ),
      };
      setData(next);
      await persistData(next);
    },
    [persistData]
  );

  const markAllNoticesRead = useCallback(async () => {
    const current = dataRef.current;
    const requestIds = buildRequestNotices(sharedRequestsRef.current, new Set(), new Set()).map((n) => n.id);
    const next: CustomerWorkspaceData = {
      ...current,
      notices: current.notices.map((n) => ({ ...n, isRead: true })),
      readNoticeIds: Array.from(new Set([...(current.readNoticeIds ?? []), ...requestIds])).slice(-300),
    };
    setData(next);
    await persistData(next);
  }, [persistData]);

  const clearAllNotices = useCallback(async () => {
    const current = dataRef.current;
    const requestIds = buildRequestNotices(sharedRequestsRef.current, new Set(), new Set()).map((n) => n.id);
    const next: CustomerWorkspaceData = {
      ...current,
      notices: [],
      clearedNoticeIds: Array.from(new Set([...(current.clearedNoticeIds ?? []), ...requestIds])).slice(-300),
    };
    setData(next);
    await persistData(next);
  }, [persistData]);

  const updateCustomerProfile = useCallback(
    async (patch: Partial<CustomerProfile>) => {
      const current = dataRef.current;
      const updatedProfile: CustomerProfile = {
        ...current.profile,
        ...patch,
      };
      const updatedMembers = current.room.members.map((m, idx) =>
        idx === 0
          ? {
              ...m,
              name: updatedProfile.fullName,
              phone: updatedProfile.phone,
            }
          : m
      );
      const next: CustomerWorkspaceData = {
        ...current,
        profile: updatedProfile,
        room: {
          ...current.room,
          members: updatedMembers,
        },
      };
      setData(next);
      await persistData(next);
    },
    [persistData]
  );

  const switchRoomSample = useCallback(
    async (roomNumber: string) => {
      const fresh = createInitialCustomerData({
        email: dataRef.current.profile.email,
        fullName: dataRef.current.profile.fullName,
        roomNumber,
        propertyName: dataRef.current.profile.propertyName,
      });
      setData(fresh);
      await persistData(fresh);
    },
    [persistData]
  );

  const addCustomerDocument = useCallback(
    async (input: AddDocumentInput): Promise<ResidentDocument> => {
      const current = dataRef.current;
      const roomNum = current.room?.roomNumber || 'Room';
      const cleanRef = `DOC-${roomNum.replace(/\s+/g, '')}-${Date.now().toString().slice(-4)}`;
      const newDoc: ResidentDocument = {
        id: `doc-${Date.now()}`,
        title: input.title.trim(),
        category: input.category,
        fileType: input.fileType || 'PDF',
        fileSize: '1.2 MB',
        status: 'Uploaded',
        uploadedDate: formatShortDate(new Date()),
        referenceNumber: cleanRef,
        description: input.description?.trim() || 'Uploaded resident document.',
      };
      const next: CustomerWorkspaceData = {
        ...current,
        documents: [newDoc, ...(current.documents ?? [])],
      };
      setData(next);
      await persistData(next);
      return newDoc;
    },
    [persistData]
  );

  // What the resident sees: their own copy, overlaid with what the owner owns
  // (rules, furnishings, deposit, shared requests) so both sides always agree.
  const dataWithRules = useMemo<CustomerWorkspaceData>(() => {
    const standardDeposit = ownerRoom?.depositAmount || data.room.depositAmount;
    const ownerDeposit = ownerRoom?.deposit ?? null;
    let deposit: RoomDepositOverride = ownerDeposit
      ? { ...data.deposit, ...ownerDeposit }
      : {
          ...data.deposit,
          amount: formatRupeeAmount(parseRupeeAmount(standardDeposit || '0')),
          numericAmount: parseRupeeAmount(standardDeposit || '0'),
          deductedAmount: '₹0',
          numericDeducted: 0,
          dateReceived: '',
          status: 'Due',
          history: [],
        };
    const settled = deposit.status === 'Held' || deposit.status === 'Paid' || deposit.status === 'Refunded';
    const reportedPayment = sharedRequests.find(
      (r) => r.direction === 'to_owner' && r.category === DEPOSIT_PAYMENT_CATEGORY && !isRequestClosed(r.status)
    );
    if (!settled && reportedPayment) {
      deposit = { ...deposit, status: 'Pending' };
    }
    // Rent status, amounts and recorded payments come from the owner's record,
    // resolved exactly the way the owner's Rent screen resolves them.
    let rentMeta = data.rentMeta;
    let monthlyRent = data.room.monthlyRent;
    if (ownerRoom?.ownerRoom) {
      const ownerRent = deriveRoomRentList(
        [{ ...ownerRoom.ownerRoom, members: ownerRoom.ownerRoom.members ?? [] }],
        ownerRoom.rentMeta ? { [ownerRoom.ownerRoom.id]: ownerRoom.rentMeta } : {},
        'Monthly',
        ownerRoom.rentCycleDay ?? undefined,
        new Date(),
        ownerRoom.gracePeriod ?? undefined
      )[0];
      if (ownerRent) {
        monthlyRent = ownerRent.monthlyRent;
        rentMeta = {
          roomId: ownerRent.id,
          maintenanceAmount: ownerRent.maintenanceAmount,
          advancePayment: ownerRent.advancePayment,
          dueDate: ownerRent.dueDate,
          paymentCycle: ownerRent.paymentCycle,
          currentStatus: ownerRent.currentStatus,
          statusBadgeText: ownerRent.statusBadgeText,
          amountDue: formatRupeeAmount(ownerRent.numericFullRent),
          history: ownerRent.history,
        };
      }
    }
    // Payments the resident reported that the owner has not recorded yet.
    const reportedPayments = sharedRequests.filter(
      (r) =>
        r.direction === 'to_owner' &&
        !isRequestClosed(r.status) &&
        (r.category === RENT_PAYMENT_CATEGORY || r.category === DEPOSIT_PAYMENT_CATEGORY)
    );
    const pendingRecords: PaymentRecord[] = reportedPayments.map((r) => ({
      id: r.id,
      title: r.category === DEPOSIT_PAYMENT_CATEGORY ? 'Security Deposit' : r.title?.split(' paid ·')[0] || 'Rent',
      amount: formatRupeeAmount(Number(r.amount ?? 0)),
      date: formatShortDate(new Date(r.created_at)),
      status: 'Pending',
      method: r.payment_mode ?? undefined,
    }));
    const rentReported = reportedPayments.some((r) => r.category === RENT_PAYMENT_CATEGORY);
    if (rentReported && rentMeta.currentStatus !== 'Paid') {
      rentMeta = { ...rentMeta, statusBadgeText: 'Pending' };
    }
    rentMeta = { ...rentMeta, history: [...pendingRecords, ...rentMeta.history] };

    return {
      ...data,
      rules: houseRules,
      room: {
        // Room details (type, floor, furnishing, rooms, balconies, area, members)
        // are the owner's; keep only the resident's own id and room number.
        ...(ownerRoom?.ownerRoom
          ? {
              ...ownerRoom.ownerRoom,
              members: ownerRoom.ownerRoom.members ?? data.room.members,
              id: data.room.id,
              roomNumber: data.room.roomNumber,
            }
          : data.room),
        monthlyRent,
        depositAmount: standardDeposit,
        furnishings: ownerRoom?.furnishings ?? [],
      },
      rentMeta,
      deposit,
      requests: sharedRequests.map(serviceRequestToCustomerRequest),
      ownerAgreement: ownerRoom?.agreement ?? null,
      notices: [
        ...buildRequestNotices(
          sharedRequests,
          new Set(data.readNoticeIds ?? []),
          new Set(data.clearedNoticeIds ?? [])
        ),
        // Older notices kept in the resident's own record; show their real age.
        ...data.notices.map((n) =>
          n.createdAt ? { ...n, timeLabel: formatRequestTimeLabel(n.createdAt) } : n
        ),
      ].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
      // Owner name, phone and payment details come from the owner's profile.
      ownerContact: ownerRoom?.ownerContact
        ? {
            ...data.ownerContact,
            ...Object.fromEntries(
              Object.entries(ownerRoom.ownerContact).filter(
                ([, v]) => typeof v === 'string' && v.trim() !== ''
              )
            ),
          }
        : data.ownerContact,
    };
  }, [data, houseRules, ownerRoom, sharedRequests]);

  const value = useMemo<CustomerDataContextValue>(
    () => ({
      uid,
      data: dataWithRules,
      isInitialLoading,
      syncError,
      dismissSyncError,
      refreshWorkspace,
      payRent,
      payDeposit,
      unpayDeposit,
      createServiceRequest,
      updateServiceRequestStatus,
      deleteServiceRequest,
      markNoticeRead,
      markAllNoticesRead,
      clearAllNotices,
      updateCustomerProfile,
      switchRoomSample,
      addCustomerDocument,
    }),
    [
      uid,
      dataWithRules,
      isInitialLoading,
      syncError,
      dismissSyncError,
      refreshWorkspace,
      payRent,
      payDeposit,
      unpayDeposit,
      createServiceRequest,
      updateServiceRequestStatus,
      deleteServiceRequest,
      markNoticeRead,
      markAllNoticesRead,
      clearAllNotices,
      updateCustomerProfile,
      switchRoomSample,
      addCustomerDocument,
    ]
  );

  return (
    <CustomerDataContext.Provider value={value}>{children}</CustomerDataContext.Provider>
  );
}

export function useCustomerData(): CustomerDataContextValue {
  const ctx = useContext(CustomerDataContext);
  if (!ctx) {
    throw new Error('useCustomerData must be used inside CustomerDataProvider');
  }
  return ctx;
}

