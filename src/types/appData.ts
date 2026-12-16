export type FurnishedStatus = 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished';
export type BookingType = 'Family' | 'Bachelor' | 'Business' | 'Individual';
export type UnitCategory = 'room' | 'shop';

export interface RoomMember {
  id: string;
  name: string;
  role: string;
  phone: string;
  imageUri?: string;
  documentName?: string;
  documentUri?: string;
}

export interface RoomItem {
  id: string;
  roomNumber: string;
  unitCategory?: UnitCategory;
  floor?: string;
  wing: string;
  type: string;
  monthlyRent: string;
  depositAmount: string;
  pendingBalance?: string;
  /** Monthly maintenance the owner or staff set for this unit. */
  maintenanceAmount?: string;
  status: 'Occupied' | 'Rent due' | 'Vacant';
  joinedDate?: string;
  roomsCount?: number;
  bathrooms?: number;
  balconies?: number;
  furnished?: FurnishedStatus;
  furnishings?: string[];
  areaSqFt?: string;
  bookingType?: BookingType;
  members: RoomMember[];
}

export type RentFilter = 'All' | 'Paid' | 'Due';
export type PaymentStatus = 'Paid' | 'Pending' | 'Overdue';
export type RoomRentStatus = 'Paid' | 'Due' | 'Overdue';
export type PaymentMode = 'UPI' | 'Bank Transfer' | 'Cash' | 'Net Banking';

export interface PaymentRecord {
  id: string;
  title: string;
  amount: string;
  date: string;
  status: PaymentStatus;
  method?: string;
}

export interface RoomRentMeta {
  roomId: string;
  maintenanceAmount: string;
  advancePayment: string;
  dueDate: string;
  paymentCycle: string;
  currentStatus: RoomRentStatus;
  statusBadgeText: string;
  cyclePaidAmount?: number;
  /** Last rent cycle ('YYYY-MM') that has been charged, so each month is charged once. */
  lastChargedCycle?: string;
  /** Resident view only: what is owed right now (rent, maintenance and old balance). */
  amountDue?: string;
  history: PaymentRecord[];
}

export interface ResolvedRoomRent {
  id: string;
  roomNumber: string;
  tenantName: string;
  wing: string;
  maintenanceAmount: string;
  monthlyRent: string;
  numericFullRent: number;
  pendingBalance: string;
  numericPendingBalance: number;
  advancePayment: string;
  dueDate: string;
  paymentCycle: string;
  currentStatus: RoomRentStatus;
  statusBadgeText: string;
  cyclePaidAmount?: number;
  history: PaymentRecord[];
}

export type DepositStatus = 'Held' | 'Refunded' | 'No Deposit' | 'Due' | 'Pending' | 'Paid';
export type DepositPaymentMode = 'UPI' | 'Bank Transfer' | 'Cash' | 'Net Banking';

export interface DepositHistoryEntry {
  id: string;
  title: string;
  amount: string;
  date: string;
  mode: DepositPaymentMode | 'Deduction';
  note?: string;
}

export interface RoomDepositOverride {
  roomId?: string;
  roomNumber?: string;
  amount: string;
  numericAmount: number;
  deductedAmount: string;
  numericDeducted: number;
  dateReceived: string;
  dateRefunded?: string;
  paymentMode: DepositPaymentMode;
  status: DepositStatus;
  history: DepositHistoryEntry[];
}

export type TransactionKind = 'income' | 'expense';

export interface TransactionItem {
  id: string;
  kind: TransactionKind;
  title: string;
  subtitle: string;
  amount: string;
  numericAmount: number;
  date: string;
  dateIso: string;
  createdAt: number;
  roomId?: string;
}

export interface NotificationItem {
  id: string;
  type: 'customer' | 'system';
  title: string;
  roomNumber?: string;
  senderName?: string;
  phone?: string;
  tag: string;
  message: string;
  time: string;
  createdAt: number;
  isRead?: boolean;
  priority?: ServiceRequestPriority;
  status?: ServiceRequestStatus;
  assignedStaff?: string;
}

export interface OwnerProfile {
  fullName: string;
  email: string;
  phone: string;
  propertyName: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifscCode: string;
  /** UPI ID residents pay rent to. */
  upiId?: string;
  biometricEnabled: boolean;
  alertsEnabled: boolean;
}

export interface RoomTypeDefaultFinancials {
  rent: string;
  deposit: string;
}

export interface WorkspaceSettings {
  floors: string[];
  places?: string[];
  roomTypes: string[];
  shopTypes?: string[];
  roomTypeDefaults?: Record<string, RoomTypeDefaultFinancials>;
  maintenanceReasons: string[];
  rentCycleDay: string;
  gracePeriod: string;
  lateFee: string;
  autoReminder: boolean;
  maintenanceNotify: boolean;
  houseRules?: PropertyRule[];
  roomAgreements?: RoomAgreementRecord[];
}

/** A signed lease agreement uploaded for a room (file lives in Supabase Storage). */
export interface RoomAgreementRecord {
  id: string;
  roomNumber: string;
  residentName: string;
  fileName: string;
  fileSize?: string;
  /** Path in the private tenant-documents bucket. */
  storagePath?: string;
  /** Legacy device-only file URI (agreements saved before cloud storage). */
  fileUri?: string;
  uploadedAt: string;
  status: 'Active' | 'Pending';
}

export type StaffStatus = 'Active' | 'On Leave';
export type StaffShift = 'Full Day' | 'Morning' | 'Night' | 'On Call';

export interface StaffMember {
  id: string;
  name: string;
  role: string;
  phone: string;
  salary: string;
  numericSalary: number;
  shift: StaffShift;
  status: StaffStatus;
  joinedDate: string;
  lastPaidDate?: string;
  notes?: string;
}

export type UserRole =
  | 'owner'
  | 'customer'
  | 'admin'
  | 'platform_admin'
  | 'tenant_admin'
  | 'tenant_operator'
  | 'support'
  | 'billing';

export type DevPortalRole =
  | 'platform_admin'
  | 'tenant_admin'
  | 'tenant_operator'
  | 'support'
  | 'billing';

export const DEV_PORTAL_ROLES: readonly DevPortalRole[] = [
  'platform_admin',
  'tenant_admin',
  'tenant_operator',
  'support',
  'billing',
] as const;

export function isDevPortalRole(role?: string | null): role is DevPortalRole {
  return Boolean(role && (DEV_PORTAL_ROLES as readonly string[]).includes(role));
}

export function normalizeUserRole(role?: string | null): 'owner' | 'customer' {
  if (!role) return 'owner';
  const lower = role.toLowerCase().trim();
  if (lower === 'customer' || lower === 'resident' || lower === 'tenant') return 'customer';
  return 'owner';
}

export type ServiceRequestStatus = 'Open' | 'In Progress' | 'Resolved' | 'Rejected';

/** Resolved or Rejected: nothing left to do on the request. */
export function isRequestClosed(status?: ServiceRequestStatus | null): boolean {
  return status === 'Resolved' || status === 'Rejected';
}
export type ServiceRequestPriority = 'Normal' | 'Urgent';

export interface CustomerServiceRequest {
  id: string;
  category: string;
  title: string;
  description: string;
  priority: ServiceRequestPriority;
  status: ServiceRequestStatus;
  createdAt: number;
  timeLabel: string;
  roomNumber?: string;
  assignedTo?: string;
  ownerNote?: string;
  /** True when the property owner or staff sent this to the resident. */
  fromOwner?: boolean;
}

export interface CustomerNotice {
  id: string;
  category: 'Property' | 'Billing' | 'Maintenance';
  title: string;
  message: string;
  timeLabel: string;
  createdAt: number;
  isRead: boolean;
}

export interface CustomerProfile {
  fullName: string;
  email: string;
  phone: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  propertyName: string;
  roomNumber: string;
  alertsEnabled: boolean;
}

export interface CustomerLeaseInfo {
  startDate: string;
  endDate: string;
  completedMonths: number;
  totalMonths: number;
  noticePeriodDays: number;
  rentCycleDay: string;
  gracePeriod: string;
  lateFee: string;
}

export interface CustomerOwnerContact {
  name: string;
  phone: string;
  email: string;
  caretakerName: string;
  caretakerPhone: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
}

export interface PropertyRule {
  id: string;
  category: 'General' | 'Security' | 'Visitors' | 'Cleanliness' | 'Quiet Hours';
  title: string;
  summary: string;
  details?: string;
  timing?: string;
  enforcementLevel?: 'Mandatory' | 'Standard' | 'Guideline';
  imageUri?: string;
}

export interface ResidentDocument {
  id: string;
  title: string;
  category: 'Agreement' | 'Identification' | 'Receipt' | 'Verification' | 'Other';
  fileType: 'PDF' | 'DOC' | 'IMG';
  fileSize: string;
  status: 'Verified' | 'Active' | 'Pending' | 'Uploaded';
  uploadedDate: string;
  referenceNumber?: string;
  description?: string;
}

export interface CustomerWorkspaceData {
  profile: CustomerProfile;
  room: RoomItem;
  rentMeta: RoomRentMeta;
  deposit: RoomDepositOverride;
  requests: CustomerServiceRequest[];
  notices: CustomerNotice[];
  /** Notices built from shared requests that the resident has read or cleared. */
  readNoticeIds?: string[];
  clearedNoticeIds?: string[];
  ownerContact: CustomerOwnerContact;
  leaseInfo: CustomerLeaseInfo;
  rules?: PropertyRule[];
  documents?: ResidentDocument[];
  /** Signed agreement the owner uploaded for this room (read from the owner's workspace). */
  ownerAgreement?: ResidentOwnerAgreement | null;
}

export interface ResidentOwnerAgreement {
  fileName: string;
  fileSize?: string;
  uploadedAt?: string;
  storagePath: string;
}

/** What a resident may read about their own room from the owner's workspace. */
export interface ResidentRoomFromOwner {
  furnishings: string[] | null;
  agreement: ResidentOwnerAgreement | null;
  /** The owner's deposit record for this room, if they have recorded one. */
  deposit: RoomDepositOverride | null;
  /** The standard deposit the owner set for this room. */
  depositAmount: string | null;
  /** The owner's entry for this room (rent, pending balance, status). */
  ownerRoom: RoomItem | null;
  /** The owner's rent record for this room, if any. */
  rentMeta: RoomRentMeta | null;
  /** The owner's rent cycle day setting. */
  rentCycleDay: string | null;
  gracePeriod: string | null;
  /** The owner's "Maintenance reasons" from Settings: the categories residents pick from. */
  maintenanceReasons?: string[] | null;
  ownerContact: Partial<CustomerOwnerContact> | null;
  /** Raw caretaker from the RPC; merged into ownerContact when parsed. */
  caretaker?: { name?: string; phone?: string; role?: string } | null;
}

