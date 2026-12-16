import type {
  CustomerNotice,
  CustomerServiceRequest,
  CustomerWorkspaceData,
  ResidentDocument,
  RoomDepositOverride,
  RoomItem,
  RoomRentMeta,
} from '../types/appData';
import { formatShortDate, MONTHS_SHORT } from '../utils/finance';
import { DEFAULT_WORKSPACE_SETTINGS } from './initialData';

function findInitialRoomByNumber(roomNumber?: string): RoomItem {
  const norm = roomNumber?.trim() || 'Room 101';
  const label = /^room(?:[\s-]+|(?=\d))/i.test(norm)
    ? `Room ${norm.replace(/^room(?:[\s-]+|(?=\d))/i, '').trim()}`
    : `Room ${norm}`;
  return {
    id: 'r-user',
    roomNumber: label,
    wing: 'Floor 1',
    type: '1 BHK',
    monthlyRent: '₹0',
    depositAmount: '₹0',
    joinedDate: formatShortDate(new Date()),
    status: 'Occupied',
    bookingType: 'Family',
    roomsCount: 1,
    bathrooms: 1,
    balconies: 0,
    areaSqFt: '',
    furnished: 'Unfurnished',
    members: [],
  };
}

export function createInitialCustomerRequests(now?: Date, roomNumber?: string): CustomerServiceRequest[] {
  return [];
}

export function createInitialCustomerNotices(
  now?: Date,
  roomNumber?: string,
  rentStatus?: RoomRentMeta['currentStatus'],
  rentAmount?: string,
  dueDateLabel?: string
): CustomerNotice[] {
  return [];
}

export function createInitialCustomerData(hints?: {
  email?: string;
  fullName?: string;
  roomNumber?: string;
  propertyName?: string;
}): CustomerWorkspaceData {
  const now = new Date();
  const room = findInitialRoomByNumber(hints?.roomNumber);

  const resolvedName = hints?.fullName?.trim() || 'Resident';
  const resolvedEmail = hints?.email?.trim() || '';
  const resolvedProperty = hints?.propertyName?.trim() || '';

  const fallbackDueDate = `1 ${MONTHS_SHORT[now.getMonth()]} ${now.getFullYear()}`;

  const rentMeta: RoomRentMeta = {
    roomId: room.id,
    maintenanceAmount: '₹0',
    advancePayment: '₹0',
    dueDate: fallbackDueDate,
    paymentCycle: 'Monthly',
    currentStatus: 'Paid',
    statusBadgeText: 'Paid',
    history: [],
  };

  const deposit: RoomDepositOverride = {
    roomId: room.id,
    roomNumber: room.roomNumber,
    amount: '₹0',
    numericAmount: 0,
    deductedAmount: '₹0',
    numericDeducted: 0,
    dateReceived: '',
    paymentMode: 'UPI',
    status: 'No Deposit',
    history: [],
  };

  return {
    profile: {
      fullName: resolvedName,
      email: resolvedEmail,
      phone: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      propertyName: resolvedProperty,
      roomNumber: room.roomNumber,
      alertsEnabled: true,
    },
    room,
    rentMeta,
    deposit,
    requests: [],
    notices: [],
    ownerContact: {
      name: resolvedProperty ? `${resolvedProperty} Management` : 'Property Management',
      phone: '',
      email: '',
      caretakerName: '',
      caretakerPhone: '',
      bankName: '',
      accountHolder: '',
      accountNumber: '',
      ifscCode: '',
      upiId: '',
    },
    leaseInfo: {
      startDate: formatShortDate(now),
      endDate: '',
      completedMonths: 0,
      totalMonths: 11,
      noticePeriodDays: 30,
      rentCycleDay: DEFAULT_WORKSPACE_SETTINGS.rentCycleDay,
      gracePeriod: DEFAULT_WORKSPACE_SETTINGS.gracePeriod,
      lateFee: DEFAULT_WORKSPACE_SETTINGS.lateFee,
    },
    // House rules come from the property owner's workspace (see fetchResidentHouseRules).
    rules: [],
    documents: [],
  };
}

export function createInitialResidentDocuments(roomNumber?: string): ResidentDocument[] {
  return [];
}

