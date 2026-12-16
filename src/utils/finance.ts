import type { ReportCadence, ReportPeriodData } from '../utils/rentalReportPdf';
import type {
  ResolvedRoomRent,
  RoomItem,
  RoomRentMeta,
  RoomRentStatus,
  TransactionItem,
} from '../types/appData';

export const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function parseRupeeAmount(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  }
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.startsWith('-')) {
    return 0;
  }
  const cleaned = trimmed.replace(/,/g, '').replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const dotIdx = cleaned.indexOf('.');
  const normalized =
    dotIdx === -1
      ? cleaned
      : `${cleaned.slice(0, dotIdx)}.${cleaned.slice(dotIdx + 1).replace(/\./g, '')}`;
  const parsed = parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

export function getTransactionAmount(
  tx: Pick<TransactionItem, 'numericAmount' | 'amount'>
): number {
  if (typeof tx.numericAmount === 'number' && Number.isFinite(tx.numericAmount)) {
    return Math.max(0, Math.round(tx.numericAmount));
  }
  return parseRupeeAmount(tx.amount || '0');
}

export function formatRupeeAmount(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}₹${Math.abs(rounded).toLocaleString('en-IN')}`;
}

export function formatShortDate(date: Date = new Date()): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = MONTHS_SHORT[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

export function toIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Converts 'DD Mon YYYY' (e.g. '11 Nov 2026') to 'YYYY-MM-DD'. */
export function parseShortDateToIso(shortDate: string, fallback: Date = new Date()): string {
  const match = shortDate.trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (!match) return toIsoDate(fallback);
  const day = parseInt(match[1], 10);
  const monthIdx = MONTHS_SHORT.findIndex(
    (m) => m.toLowerCase() === match[2].toLowerCase()
  );
  const year = parseInt(match[3], 10);
  if (monthIdx === -1 || Number.isNaN(day) || Number.isNaN(year)) {
    return toIsoDate(fallback);
  }
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function extractCycleDayNumber(rentCycleDay?: string): number {
  const match = rentCycleDay?.match(/(\d{1,2})/);
  if (!match) return 1;
  const day = parseInt(match[1], 10);
  if (Number.isNaN(day) || day < 1 || day > 28) return 1;
  return day;
}

export function getDefaultDueDateLabel(
  referenceDate: Date = new Date(),
  rentCycleDay?: string
): string {
  const day = extractCycleDayNumber(rentCycleDay);
  return `${day} ${MONTHS_SHORT[referenceDate.getMonth()]} ${referenceDate.getFullYear()}`;
}

/** Parses 'DD Mon YYYY' (e.g. '01 Jan 2027'); null when it is not in that form. */
export function parseShortDate(label?: string | null): Date | null {
  const match = (label || '').trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (!match) return null;
  const monthIdx = MONTHS_SHORT.findIndex((m) => m.toLowerCase() === match[2].toLowerCase());
  if (monthIdx === -1) return null;
  return new Date(parseInt(match[3], 10), monthIdx, parseInt(match[1], 10));
}

function cycleKeyOf(year: number, monthIdx: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
}

function cycleKeyToParts(key: string): { year: number; monthIdx: number } {
  const [y, m] = key.split('-').map((v) => parseInt(v, 10));
  return { year: y, monthIdx: m - 1 };
}

function nextCycleKey(key: string): string {
  const { year, monthIdx } = cycleKeyToParts(key);
  return monthIdx === 11 ? cycleKeyOf(year + 1, 0) : cycleKeyOf(year, monthIdx + 1);
}

/** The rent cycle ('YYYY-MM') whose rent day is the most recent one on or before `today`. */
export function currentRentCycleKey(today: Date, rentCycleDay?: string): string {
  const day = extractCycleDayNumber(rentCycleDay);
  if (today.getDate() >= day) return cycleKeyOf(today.getFullYear(), today.getMonth());
  return today.getMonth() === 0
    ? cycleKeyOf(today.getFullYear() - 1, 11)
    : cycleKeyOf(today.getFullYear(), today.getMonth() - 1);
}

function cycleDueLabel(key: string, rentCycleDay?: string): string {
  const { year, monthIdx } = cycleKeyToParts(key);
  const day = extractCycleDayNumber(rentCycleDay);
  return `${String(day).padStart(2, '0')} ${MONTHS_SHORT[monthIdx]} ${year}`;
}

/** Lease end date label: the day before `months` months after the start. */
export function leaseEndLabel(startDate: string, endDate: string, months: number): string {
  if (endDate && endDate.trim()) return endDate;
  const start = parseShortDate(startDate);
  if (!start || !(months > 0)) return '';
  const end = new Date(start.getFullYear(), start.getMonth() + months, start.getDate() - 1);
  return formatShortDate(end);
}

/** Grace period such as '5 days' → 5. */
export function extractGraceDays(gracePeriod?: string): number {
  const match = gracePeriod?.match(/(\d{1,3})/);
  return match ? parseInt(match[1], 10) : 0;
}

/** Rent plus maintenance charged for one cycle. */
export function cycleChargeOf(room: Pick<RoomItem, 'monthlyRent' | 'maintenanceAmount'>, meta?: RoomRentMeta): number {
  return (
    parseRupeeAmount(room.monthlyRent) +
    parseRupeeAmount(room.maintenanceAmount ?? meta?.maintenanceAmount ?? '0')
  );
}

/**
 * Charges one rent cycle: unpaid rent from the previous cycle moves to the old balance,
 * the advance pays first, and whatever is left becomes Due.
 */
function chargeCycle(
  room: RoomItem,
  meta: RoomRentMeta,
  key: string,
  rentCycleDay?: string
): { meta: RoomRentMeta; room: RoomItem } {
  const charge = cycleChargeOf(room, meta);
  const wasDue = meta.currentStatus === 'Due' || meta.currentStatus === 'Overdue';
  const carry = wasDue ? Math.max(0, charge - Math.max(0, meta.cyclePaidAmount ?? 0)) : 0;
  const nextPending = parseRupeeAmount(room.pendingBalance || '0') + carry;

  const advance = parseRupeeAmount(meta.advancePayment);
  const fromAdvance = Math.min(advance, charge);
  const remaining = charge - fromAdvance;
  const { year, monthIdx } = cycleKeyToParts(key);
  const dueLabel = cycleDueLabel(key, rentCycleDay);

  const history =
    fromAdvance > 0
      ? [
          {
            id: `rent-adv-${key}-${room.id}`,
            title: `Rent ${MONTHS_SHORT[monthIdx]} ${year} · paid from advance`,
            amount: formatRupeeAmount(fromAdvance),
            date: dueLabel,
            status: 'Paid' as const,
            method: 'Advance',
          },
          ...meta.history,
        ]
      : meta.history;

  const status: RoomRentStatus = remaining > 0 ? 'Due' : 'Paid';
  return {
    room: carry > 0 ? { ...room, pendingBalance: formatRupeeAmount(nextPending) } : room,
    meta: {
      ...meta,
      advancePayment: formatRupeeAmount(advance - fromAdvance),
      dueDate: dueLabel,
      currentStatus: status,
      statusBadgeText: status,
      cyclePaidAmount: remaining > 0 ? fromAdvance : 0,
      lastChargedCycle: key,
      history,
    },
  };
}

/**
 * Brings a room's rent record up to `today`: every rent day that has passed since the
 * last charged cycle adds that month's rent (advance used first). A record seen for the
 * first time is only stamped with the current cycle, never charged for past months.
 */
export function applyRentCycles(
  room: RoomItem,
  meta: RoomRentMeta | undefined,
  today: Date,
  rentCycleDay?: string
): { room: RoomItem; meta: RoomRentMeta | undefined; changed: boolean } {
  const currentKey = currentRentCycleKey(today, rentCycleDay);
  if ((room.status || '').trim().toLowerCase() === 'vacant') {
    // Empty months are never charged: keep the record stamped up to the current
    // cycle, so whoever moves in later isn't billed for the months it stood empty.
    if (meta && meta.lastChargedCycle && meta.lastChargedCycle < currentKey) {
      return { room, meta: { ...meta, lastChargedCycle: currentKey }, changed: true };
    }
    return { room, meta, changed: false };
  }
  let nextRoom = room;
  let nextMeta: RoomRentMeta;
  let changed = false;

  if (!meta) {
    const isDue = room.status === 'Rent due';
    nextMeta = {
      roomId: room.id,
      maintenanceAmount: room.maintenanceAmount ?? '₹0',
      advancePayment: '₹0',
      dueDate: cycleDueLabel(currentKey, rentCycleDay),
      paymentCycle: 'Monthly',
      currentStatus: isDue ? 'Due' : 'Paid',
      statusBadgeText: isDue ? 'Due' : 'Paid',
      cyclePaidAmount: 0,
      lastChargedCycle: currentKey,
      history: [],
    };
    changed = true;
  } else if (!meta.lastChargedCycle) {
    // Older records: the due date month is covered when it is still ahead; otherwise
    // never go back further than the current cycle.
    const due = parseShortDate(meta.dueDate);
    let inferred = currentKey;
    if (due && due > today) {
      const k = cycleKeyOf(due.getFullYear(), due.getMonth());
      const { year, monthIdx } = cycleKeyToParts(k);
      inferred = monthIdx === 0 ? cycleKeyOf(year - 1, 11) : cycleKeyOf(year, monthIdx - 1);
    }
    nextMeta = { ...meta, lastChargedCycle: inferred > currentKey ? inferred : currentKey };
    changed = true;
  } else {
    nextMeta = meta;
  }

  let guard = 0;
  while ((nextMeta.lastChargedCycle as string) < currentKey && guard < 36) {
    const key = nextCycleKey(nextMeta.lastChargedCycle as string);
    const res = chargeCycle(nextRoom, nextMeta, key, rentCycleDay);
    nextRoom = res.room;
    nextMeta = res.meta;
    changed = true;
    guard += 1;
  }
  return { room: nextRoom, meta: nextMeta, changed };
}

/** Owner/staff "Mark as due": charges the current cycle now (advance used first). */
export function markCurrentCycleDue(
  room: RoomItem,
  meta: RoomRentMeta | undefined,
  today: Date,
  rentCycleDay?: string
): { room: RoomItem; meta: RoomRentMeta } {
  const base = applyRentCycles(room, meta, today, rentCycleDay);
  const startMeta = base.meta as RoomRentMeta;
  if (startMeta.currentStatus === 'Due' || startMeta.currentStatus === 'Overdue') {
    return { room: base.room, meta: startMeta };
  }
  const currentKey = currentRentCycleKey(today, rentCycleDay);
  // Re-charge the current cycle even though it was already stamped.
  // If the advance covers it, the room stays Paid and the advance goes down.
  const res = chargeCycle(base.room, { ...startMeta, currentStatus: 'Paid' }, currentKey, rentCycleDay);
  // Marked by hand today, so it is due from today and the grace period starts now.
  return { room: res.room, meta: { ...res.meta, dueDate: formatShortDate(today) } };
}

export function sortRoomsByNumber(a: RoomItem, b: RoomItem): number {
  const numA = parseInt(a.roomNumber.replace(/[^0-9]/g, ''), 10);
  const numB = parseInt(b.roomNumber.replace(/[^0-9]/g, ''), 10);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  return a.roomNumber.localeCompare(b.roomNumber);
}

/** Combines live Rooms state with persisted rent metadata into the Rent ledger list. */
export function deriveRoomRentList(
  rooms: RoomItem[],
  rentMetaByRoomId: Record<string, RoomRentMeta>,
  defaultCycle = 'Monthly',
  rentCycleDay?: string,
  referenceDate: Date = new Date(),
  gracePeriod?: string
): ResolvedRoomRent[] {
  const defaultDue = getDefaultDueDateLabel(referenceDate, rentCycleDay);

  return [...rooms]
    .filter(
      (room) =>
        (room.status || '').trim().toLowerCase() !== 'vacant' ||
        (rentMetaByRoomId[room.id]?.history.length ?? 0) > 0
    )
    .sort(sortRoomsByNumber)
    .map((storedRoom) => {
      // Bring the record up to today so every screen shows rent that fell due.
      const cycled = applyRentCycles(
        storedRoom,
        rentMetaByRoomId[storedRoom.id],
        referenceDate,
        rentCycleDay
      );
      const room = cycled.room;
      const meta = cycled.meta;
      const primaryResident = room.members[0]?.name || (room.status === 'Vacant' ? 'Vacant' : 'Resident');
      // A cycle charges rent plus the maintenance the owner or staff set.
      const numericRent = cycleChargeOf(room, meta);
      const numericPendingBalance = parseRupeeAmount(room.pendingBalance || '0');

      let currentStatus: RoomRentStatus;
      let statusBadgeText: string;

      if (meta) {
        currentStatus = meta.currentStatus;
        statusBadgeText = meta.statusBadgeText;
      } else if (room.status === 'Rent due') {
        currentStatus = 'Due';
        statusBadgeText = 'Due';
      } else {
        currentStatus = 'Paid';
        statusBadgeText = 'Paid';
      }

      // Sync room.status overrides if room was explicitly marked Rent due while meta was unset
      if (room.status === 'Rent due' && currentStatus === 'Paid' && !meta) {
        currentStatus = 'Due';
        statusBadgeText = 'Due';
      }

      const isCurrentCycleDue =
        currentStatus === 'Due' || currentStatus === 'Overdue';
      const rawCyclePaid =
        typeof meta?.cyclePaidAmount === 'number' && Number.isFinite(meta.cyclePaidAmount)
          ? Math.max(0, Math.round(meta.cyclePaidAmount))
          : 0;
      const cyclePaidAmount = isCurrentCycleDue ? Math.min(numericRent, rawCyclePaid) : 0;
      const remainingCycleRent = isCurrentCycleDue ? Math.max(0, numericRent - cyclePaidAmount) : 0;
      let numericFullRent = isCurrentCycleDue ? remainingCycleRent : numericRent;

      // Unpaid past the grace period after the rent day → Overdue.
      if (currentStatus === 'Due' && gracePeriod) {
        const due = parseShortDate(meta?.dueDate);
        if (due) {
          // Whole days, so every device agrees regardless of the time of day.
          const graceEnd = new Date(due);
          graceEnd.setDate(graceEnd.getDate() + extractGraceDays(gracePeriod));
          const today = new Date(referenceDate);
          today.setHours(0, 0, 0, 0);
          if (today > graceEnd) {
            currentStatus = 'Overdue';
            statusBadgeText = 'Overdue';
          }
        }
      }

      if (numericPendingBalance > 0) {
        if (isCurrentCycleDue) {
          numericFullRent = remainingCycleRent + numericPendingBalance;
        } else {
          // Occupied/paid for current cycle, only previous month's pending balance is due
          currentStatus = 'Due';
          statusBadgeText = 'Old Bal';
          numericFullRent = numericPendingBalance;
        }
      }

      // A paid room shows when rent is next needed: the next rent day, or later if the
      // owner's record already moved it further.
      let displayDueDate = meta?.dueDate ?? defaultDue;
      if (currentStatus === 'Paid' && meta?.lastChargedCycle) {
        const nextLabel = cycleDueLabel(nextCycleKey(meta.lastChargedCycle), rentCycleDay);
        const stored = parseShortDate(meta.dueDate);
        const next = parseShortDate(nextLabel);
        if (!stored || (next && next > stored)) displayDueDate = nextLabel;
      }

      return {
        id: room.id,
        roomNumber: room.roomNumber,
        tenantName: primaryResident,
        wing: room.wing,
        // Only what the owner or staff set for the unit; otherwise ₹0.
        maintenanceAmount: room.maintenanceAmount ?? meta?.maintenanceAmount ?? '₹0',
        monthlyRent: formatRupeeAmount(parseRupeeAmount(room.monthlyRent)),
        numericFullRent,
        pendingBalance: formatRupeeAmount(numericPendingBalance),
        numericPendingBalance,
        advancePayment: meta?.advancePayment ?? '₹0',
        dueDate: displayDueDate,
        paymentCycle: meta?.paymentCycle ?? defaultCycle,
        currentStatus,
        statusBadgeText,
        cyclePaidAmount,
        history: meta?.history ?? [],
      };
    });
}

function isRentIncome(tx: TransactionItem): boolean {
  const lower = tx.title.toLowerCase();
  return lower.includes('rent');
}

function classifyExpenseCategory(tx: TransactionItem): 'repairs' | 'utilities' | 'staff' {
  const combined = `${tx.title} ${tx.subtitle}`.toLowerCase();
  if (
    combined.includes('utilit') ||
    combined.includes('water') ||
    combined.includes('power') ||
    combined.includes('electric') ||
    combined.includes('internet') ||
    combined.includes('wifi')
  ) {
    return 'utilities';
  }
  if (
    combined.includes('staff') ||
    combined.includes('security') ||
    combined.includes('salary') ||
    combined.includes('housekeep') ||
    combined.includes('suppl')
  ) {
    return 'staff';
  }
  return 'repairs';
}

function aggregateTransactionsIntoPeriod(
  id: string,
  label: string,
  fullTitle: string,
  shortLabel: string,
  asOfDate: string,
  txs: TransactionItem[],
  rooms: RoomItem[],
  pendingAmountNum: number,
  collectedRoomsText?: string
): ReportPeriodData {
  let rentRevenue = 0;
  let maintenanceCollected = 0;
  let repairsExpense = 0;
  let utilitiesExpense = 0;
  let staffExpense = 0;

  // Money actually received per room in this period (by room id, and by the room
  // number in titles like "Room rent (Room A101)"), for the report's room table.
  const roomIncome: Record<string, number> = {};
  for (const tx of txs) {
    const amt = getTransactionAmount(tx);
    if ((tx.kind || '').toLowerCase() === 'income') {
      const titleRoom = /\(([^)]+)\)\s*$/.exec(tx.title || '')?.[1]?.trim().toLowerCase();
      if (tx.roomId) roomIncome[`id:${tx.roomId}`] = (roomIncome[`id:${tx.roomId}`] ?? 0) + amt;
      else if (titleRoom) roomIncome[`no:${titleRoom}`] = (roomIncome[`no:${titleRoom}`] ?? 0) + amt;
      if (isRentIncome(tx)) {
        rentRevenue += amt;
      } else {
        maintenanceCollected += amt;
      }
    } else {
      const cat = classifyExpenseCategory(tx);
      if (cat === 'utilities') utilitiesExpense += amt;
      else if (cat === 'staff') staffExpense += amt;
      else repairsExpense += amt;
    }
  }

  const totalInflow = rentRevenue + maintenanceCollected;
  const totalOutflow = repairsExpense + utilitiesExpense + staffExpense;
  const netProfit = totalInflow - totalOutflow;
  const marginPct = totalInflow > 0 ? ((netProfit / totalInflow) * 100).toFixed(1) : '0.0';

  const totalRooms = Math.max(rooms.length, 0);
  const occupiedRooms = rooms.filter((r) => r.status !== 'Vacant').length;
  const occPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

  const expectedCollectionBase = totalInflow + pendingAmountNum;
  const collectionPct =
    expectedCollectionBase > 0
      ? ((totalInflow / expectedCollectionBase) * 100).toFixed(1)
      : '0.0';

  return {
    id,
    label,
    fullTitle,
    shortLabel,
    asOfDate,
    netProfit: formatRupeeAmount(netProfit),
    totalInflow: formatRupeeAmount(totalInflow),
    totalOutflow: formatRupeeAmount(totalOutflow),
    profitMargin: `${marginPct}%`,
    rentRevenue: formatRupeeAmount(rentRevenue),
    maintenanceCollected: formatRupeeAmount(maintenanceCollected),
    repairsExpense: formatRupeeAmount(repairsExpense),
    utilitiesExpense: formatRupeeAmount(utilitiesExpense),
    staffExpense: formatRupeeAmount(staffExpense),
    occupancyText: `${occupiedRooms} / ${totalRooms} Rooms (${occPct}%)`,
    collectionText: collectedRoomsText ?? `${formatRupeeAmount(totalInflow)} (${collectionPct}%)`,
    pendingText: formatRupeeAmount(pendingAmountNum),
    chartIncomeK: Number((totalInflow / 1000).toFixed(1)),
    chartExpenseK: Number((totalOutflow / 1000).toFixed(1)),
    roomIncome,
  };
}

/** Builds live Weekly, Monthly, and Yearly report periods from real transactions, rooms, and rent ledger. */
export function buildDynamicReports(
  cadence: ReportCadence,
  transactions: TransactionItem[],
  rooms: RoomItem[],
  rentList: ResolvedRoomRent[],
  now: Date = new Date()
): ReportPeriodData[] {
  const currentPendingNum = rentList
    .filter((r) => r.currentStatus === 'Due' || r.currentStatus === 'Overdue')
    .reduce((sum, r) => sum + r.numericFullRent, 0);

  if (cadence === 'Weekly') {
    const weeks: ReportPeriodData[] = [];
    for (let w = 3; w >= 0; w -= 1) {
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - w * 7);
      const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6);
      const startIso = toIsoDate(start);
      const endIso = toIsoDate(end);

      const windowTxs = transactions.filter((tx) => {
        const iso = parseTransactionDateParts(tx, now).dateIso;
        return iso >= startIso && iso <= endIso;
      });
      const startLbl = `${MONTHS_SHORT[start.getMonth()]} ${start.getDate()}`;
      const endLbl =
        start.getMonth() === end.getMonth()
          ? `${end.getDate()}`
          : `${MONTHS_SHORT[end.getMonth()]} ${end.getDate()}`;

      const paidCount = new Set(
        windowTxs.filter((tx) => tx.kind === 'income' && tx.roomId).map((tx) => tx.roomId)
      ).size;

      weeks.push(
        aggregateTransactionsIntoPeriod(
          `week-${startIso}`,
          `${startLbl}–${endLbl}`,
          `${startLbl} – ${MONTHS_SHORT[end.getMonth()]} ${end.getDate()}, ${end.getFullYear()}`,
          startLbl,
          formatShortDate(end),
          windowTxs,
          rooms,
          w === 0 ? currentPendingNum : 0,
          paidCount > 0 ? `${paidCount} ${paidCount === 1 ? 'Room' : 'Rooms'} Collected` : undefined
        )
      );
    }
    return weeks;
  }

  if (cadence === 'Yearly') {
    const currentYear = now.getFullYear();
    const years: ReportPeriodData[] = [];
    for (let y = currentYear - 2; y <= currentYear; y += 1) {
      const prefix = `${y}-`;
      const yearTxs = transactions.filter((tx) =>
        parseTransactionDateParts(tx, now).dateIso.startsWith(prefix)
      );
      const isCurrentYear = y === currentYear;
      const endDate = isCurrentYear ? now : new Date(y, 11, 31);

      years.push(
        aggregateTransactionsIntoPeriod(
          `year-${y}`,
          `${y}`,
          isCurrentYear ? `Jan 1 – ${formatShortDate(now)}` : `Year ${y} (Jan – Dec)`,
          `${y}`,
          formatShortDate(endDate),
          yearTxs,
          rooms,
          isCurrentYear ? currentPendingNum : 0
        )
      );
    }
    return years;
  }

  // Monthly (last 4 months including current month)
  const months: ReportPeriodData[] = [];
  for (let m = 3; m >= 0; m -= 1) {
    const target = new Date(now.getFullYear(), now.getMonth() - m, 1);
    const y = target.getFullYear();
    const monthIdx = target.getMonth();
    const prefix = `${y}-${String(monthIdx + 1).padStart(2, '0')}`;
    const monthTxs = transactions.filter((tx) =>
      parseTransactionDateParts(tx, now).dateIso.startsWith(prefix)
    );
    const isCurrentMonth = m === 0;
    const endDate = isCurrentMonth ? now : new Date(y, monthIdx + 1, 0);

    months.push(
      aggregateTransactionsIntoPeriod(
        `month-${prefix}`,
        isCurrentMonth
          ? `${MONTHS_SHORT[monthIdx]} 1–${now.getDate()}`
          : `${MONTHS_FULL[monthIdx]} ${y}`,
        isCurrentMonth
          ? `${MONTHS_SHORT[monthIdx]} 1 – ${formatShortDate(now)}`
          : `${MONTHS_FULL[monthIdx]} ${y}`,
        MONTHS_SHORT[monthIdx],
        formatShortDate(endDate),
        monthTxs,
        rooms,
        isCurrentMonth ? currentPendingNum : 0
      )
    );
  }
  return months;
}

export interface DashboardMetrics {
  monthLabel: string;
  totalIncome: number;
  totalExpenses: number;
  netProfit: number;
  marginPct: number;
  growthPct: number | null;
  totalRooms: number;
  occupiedRooms: number;
  vacantRooms: number;
  pendingRentTotal: number;
  pendingRoomsCount: number;
}

export function computeDashboardMetrics(
  rooms: RoomItem[],
  rentList: ResolvedRoomRent[],
  transactions: TransactionItem[],
  now: Date = new Date()
): DashboardMetrics {
  const currPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  let totalIncome = 0;
  let totalExpenses = 0;
  let prevIncome = 0;
  let prevExpenses = 0;

  for (const tx of transactions) {
    const iso = parseTransactionDateParts(tx, now).dateIso;
    const amt = getTransactionAmount(tx);
    const isIncome = (tx.kind || '').toLowerCase() === 'income';
    if (iso.startsWith(currPrefix)) {
      if (isIncome) totalIncome += amt;
      else totalExpenses += amt;
    } else if (iso.startsWith(prevPrefix)) {
      if (isIncome) prevIncome += amt;
      else prevExpenses += amt;
    }
  }

  const netProfit = totalIncome - totalExpenses;
  const marginPct =
    totalIncome > 0 ? Math.max(0, Math.min(100, Math.round((netProfit / totalIncome) * 100))) : 0;

  const prevNet = prevIncome - prevExpenses;
  const growthPct =
    prevNet > 0 ? Math.round(((netProfit - prevNet) / prevNet) * 100) : null;

  const totalRooms = rooms.length;
  const occupiedRooms = rooms.filter((r) => r.status !== 'Vacant').length;
  const vacantRooms = rooms.filter((r) => r.status === 'Vacant').length;

  const pendingItems = rentList.filter(
    (r) => r.currentStatus === 'Due' || r.currentStatus === 'Overdue'
  );
  const pendingRentTotal = pendingItems.reduce((sum, r) => sum + r.numericFullRent, 0);

  return {
    monthLabel: MONTHS_FULL[now.getMonth()],
    totalIncome,
    totalExpenses,
    netProfit,
    marginPct,
    growthPct,
    totalRooms,
    occupiedRooms,
    vacantRooms,
    pendingRentTotal,
    pendingRoomsCount: pendingItems.length,
  };
}

export interface PeriodicLedgerRow {
  id: string;
  category: string;
  type: 'Income' | 'Expense';
  dateIso: string;
  dateDisplay: string;
  amount: number;
  amountFormatted: string;
  reason: string;
  createdBy: string;
  timestamp: number;
}

/** Resolves a transaction's canonical local YYYY-MM-DD date and local-noon timestamp (immune to UTC midnight shifts). */
export function parseTransactionDateParts(
  tx: Pick<TransactionItem, 'dateIso' | 'date' | 'createdAt'>,
  fallback: Date = new Date()
): { dateIso: string; timestamp: number } {
  const rawIso = (tx.dateIso || '').trim();
  const isoMatch = rawIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    const createdAtTs = typeof tx.createdAt === 'number' && tx.createdAt > 0 ? tx.createdAt : 0;
    const noonTs = new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
    return {
      dateIso: rawIso,
      timestamp: createdAtTs > 0 && toIsoDate(new Date(createdAtTs)) === rawIso ? createdAtTs : noonTs,
    };
  }

  if (tx.date) {
    const parsedFromShort = parseShortDateToIso(tx.date, fallback);
    const shortMatch = parsedFromShort.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (shortMatch) {
      const y = parseInt(shortMatch[1], 10);
      const m = parseInt(shortMatch[2], 10);
      const d = parseInt(shortMatch[3], 10);
      return {
        dateIso: parsedFromShort,
        timestamp: new Date(y, m - 1, d, 12, 0, 0, 0).getTime(),
      };
    }
  }

  const ts = typeof tx.createdAt === 'number' && tx.createdAt > 0 ? tx.createdAt : fallback.getTime();
  return {
    dateIso: toIsoDate(new Date(ts)),
    timestamp: ts,
  };
}

function classifyPeriodicCategory(tx: TransactionItem): string {
  const title = (tx.title || '').trim();
  const lower = title.toLowerCase();
  if (lower.includes('room rent') || lower === 'rent' || lower.includes('rent payment')) {
    return 'Room Rent';
  }
  if (lower.includes('deposit')) {
    return 'Security Deposit';
  }
  if (lower.includes('staff') || lower.includes('salar')) {
    return 'Staff Salaries';
  }
  if (lower.includes('utilit') || lower.includes('power') || lower.includes('water') || lower.includes('electric')) {
    return 'Utilities';
  }
  if (lower.includes('repair') || lower.includes('maint')) {
    return 'Maintenance';
  }
  return title || (tx.kind === 'income' ? 'Room Rent' : 'Maintenance');
}

function formatPeriodicDateLabel(dateIso: string): string {
  const match = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateIso;
  const year = parseInt(match[1], 10);
  const monthIdx = parseInt(match[2], 10) - 1;
  const day = match[3];
  const monthName = MONTHS_SHORT[monthIdx] || match[2];
  return `${day} ${monthName} ${year}`;
}

/**
 * Builds canonical Periodic Details ledger rows strictly from recorded transactions
 * so added/deleted rent entries match Accounts, Reports, and Dashboard 1-to-1.
 */
export function buildPeriodicLedgerRows(
  transactions: TransactionItem[],
  createdByLabel = 'Main Admin'
): PeriodicLedgerRow[] {
  const rows: PeriodicLedgerRow[] = [];

  for (const tx of transactions) {
    const amount = getTransactionAmount(tx);
    if (amount <= 0) continue;

    const isIncome = (tx.kind || '').toLowerCase() === 'income';
    const { dateIso, timestamp } = parseTransactionDateParts(tx);
    const category = classifyPeriodicCategory(tx);
    const dateShort = formatPeriodicDateLabel(dateIso);
    const dateDisplay = tx.subtitle ? `${tx.subtitle} · ${dateShort}` : dateShort;

    rows.push({
      id: `tx-${tx.id}`,
      category,
      type: isIncome ? 'Income' : 'Expense',
      dateIso,
      dateDisplay,
      amount,
      amountFormatted: `${isIncome ? '+' : '-'} ${formatRupeeAmount(amount)}`,
      reason: tx.title || tx.subtitle || (isIncome ? 'Rent Payment' : 'Property Expense'),
      createdBy: createdByLabel,
      timestamp,
    });
  }

  rows.sort((a, b) => {
    if (a.dateIso !== b.dateIso) return b.dateIso.localeCompare(a.dateIso);
    return b.timestamp - a.timestamp;
  });

  return rows;
}

export interface PeriodicFilterSummary {
  rows: PeriodicLedgerRow[];
  totalInflow: number;
  totalOutflow: number;
  netBalance: number;
}

/** Sorts transactions by canonical local date (newest or oldest first). */
export function sortTransactionsByDate(
  transactions: TransactionItem[],
  sortOrder: 'desc' | 'asc' = 'desc'
): TransactionItem[] {
  const dir = sortOrder === 'asc' ? 1 : -1;
  return [...transactions].sort((a, b) => {
    const partsA = parseTransactionDateParts(a);
    const partsB = parseTransactionDateParts(b);
    if (partsA.dateIso !== partsB.dateIso) {
      return partsA.dateIso.localeCompare(partsB.dateIso) * dir;
    }
    if (partsA.timestamp !== partsB.timestamp) {
      return (partsA.timestamp - partsB.timestamp) * dir;
    }
    return ((a.createdAt || 0) - (b.createdAt || 0)) * dir;
  });
}

/** Filters transactions cleanly by This Month / All / Year / Specific YYYY-MM-DD Date. */
export function filterTransactionsByPeriod(
  transactions: TransactionItem[],
  options: {
    scope: 'This Month' | 'All';
    selectedYear?: number | 'All';
    selectedDateIso?: string | null;
    now?: Date;
  }
): TransactionItem[] {
  const { scope, selectedYear = 'All', selectedDateIso = null, now = new Date() } = options;

  if (selectedDateIso) {
    return transactions.filter(
      (tx) => parseTransactionDateParts(tx).dateIso === selectedDateIso
    );
  }
  if (selectedYear !== 'All') {
    const prefix = `${selectedYear}-`;
    return transactions.filter(
      (tx) => parseTransactionDateParts(tx).dateIso.startsWith(prefix)
    );
  }
  if (scope === 'This Month') {
    const currMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return transactions.filter(
      (tx) => parseTransactionDateParts(tx).dateIso.startsWith(currMonthPrefix)
    );
  }
  return transactions;
}

/** Filters periodic ledger rows using timezone-safe YYYY-MM-DD bounds and computes totals. */
export function filterAndSummarizePeriodicRows(
  rows: PeriodicLedgerRow[],
  options: {
    fromIso: string;
    toIso: string;
    typeFilter?: 'All' | 'Income' | 'Expense';
    searchQuery?: string;
    sortOrder?: 'desc' | 'asc';
  }
): PeriodicFilterSummary {
  const { fromIso, toIso, typeFilter = 'All', searchQuery = '', sortOrder = 'desc' } = options;
  const q = searchQuery.trim().toLowerCase();

  const filtered: PeriodicLedgerRow[] = [];
  let totalInflow = 0;
  let totalOutflow = 0;

  for (const row of rows) {
    if (row.dateIso < fromIso || row.dateIso > toIso) continue;
    if (typeFilter !== 'All' && row.type !== typeFilter) continue;
    if (q) {
      const matchCat = row.category.toLowerCase().includes(q);
      const matchDate = row.dateDisplay.toLowerCase().includes(q);
      const matchReason = row.reason.toLowerCase().includes(q);
      const matchCreated = row.createdBy.toLowerCase().includes(q);
      const matchAmount = String(row.amount).includes(q);
      if (!matchCat && !matchDate && !matchReason && !matchCreated && !matchAmount) continue;
    }

    filtered.push(row);
    if (row.type === 'Income') {
      totalInflow += row.amount;
    } else {
      totalOutflow += row.amount;
    }
  }

  const dir = sortOrder === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso) * dir;
    return (a.timestamp - b.timestamp) * dir;
  });

  return {
    rows: filtered,
    totalInflow,
    totalOutflow,
    netBalance: totalInflow - totalOutflow,
  };
}
