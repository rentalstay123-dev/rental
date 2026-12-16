import assert from 'node:assert/strict';
import test from 'node:test';
import {
  autoDetectColumnMapping,
  compareSemver,
  evaluateFeatureFlag,
  parseCsv,
  parseRoomsCsvImport,
  serializeCsv,
  validateImportBatch,
  validateImportRow,
} from '../importExport.ts';
import { isDevPortalRole, normalizeUserRole } from '../../types/appData.ts';
import {
  applyRentCycles,
  markCurrentCycleDue,
  buildDynamicReports,
  buildPeriodicLedgerRows,
  computeDashboardMetrics,
  deriveRoomRentList,
  filterAndSummarizePeriodicRows,
  filterTransactionsByPeriod,
  getTransactionAmount,
  parseRupeeAmount,
  parseTransactionDateParts,
  sortTransactionsByDate,
} from '../finance.ts';

test('compareSemver compares semantic versions accurately', () => {
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '1.0.1'), -1);
  assert.equal(compareSemver('1.2.0', '1.10.0'), -1);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('v1.1.0', '1.0.5'), 1);
});

test('parseCsv and serializeCsv handle quoted fields and commas', () => {
  const input =
    'roomNumber,wing,monthlyRent,notes\n"Room 101","Floor 1",12000,"Corner, balcony"\nRoom 102,Floor 1,15000,Standard';
  const parsed = parseCsv(input);
  assert.deepEqual(parsed.headers, ['roomNumber', 'wing', 'monthlyRent', 'notes']);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].notes, 'Corner, balcony');

  const serialized = serializeCsv(parsed.rows);
  const reparsed = parseCsv(serialized);
  assert.equal(reparsed.rows[0].notes, 'Corner, balcony');
  assert.equal(reparsed.rows[1].roomNumber, 'Room 102');
});

test('autoDetectColumnMapping maps aliases to canonical target fields', () => {
  const mapping = autoDetectColumnMapping('rooms', ['Room', 'Floor', 'Rent', 'Deposit']);
  assert.equal(mapping.roomNumber, 'Room');
  assert.equal(mapping.wing, 'Floor');
  assert.equal(mapping.monthlyRent, 'Rent');
  assert.equal(mapping.depositAmount, 'Deposit');
});

test('validateImportRow and validateImportBatch catch invalid rows cleanly', () => {
  const mapping = { roomNumber: 'room', monthlyRent: 'rent' };
  const bad = validateImportRow('rooms', { room: '', rent: '0' }, mapping, 1);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.includes('Missing roomNumber'));
  assert.ok(bad.errors.includes('monthlyRent must be > 0'));

  const batch = validateImportBatch(
    'transactions',
    [
      { kind: 'income', title: 'Rent', numericAmount: '12000' },
      { kind: 'invalid', title: '', numericAmount: '0' },
    ],
    {}
  );
  assert.equal(batch.totalRows, 2);
  assert.equal(batch.validCount, 1);
  assert.equal(batch.errorCount, 1);
});

test('evaluateFeatureFlag respects enabled, 0%, 100%, and deterministic rollout', () => {
  assert.equal(evaluateFeatureFlag(false, 100, 'user-1'), false);
  assert.equal(evaluateFeatureFlag(true, 0, 'user-1'), false);
  assert.equal(evaluateFeatureFlag(true, 100, 'user-1'), true);
  const first = evaluateFeatureFlag(true, 50, 'flag-a:user-42');
  const second = evaluateFeatureFlag(true, 50, 'flag-a:user-42');
  assert.equal(first, second);
});

test('role helpers preserve owner/customer contracts and gate dev portal roles', () => {
  assert.equal(normalizeUserRole('customer'), 'customer');
  assert.equal(normalizeUserRole('owner'), 'owner');
  assert.equal(isDevPortalRole('platform_admin'), true);
  assert.equal(isDevPortalRole('tenant_admin'), true);
  assert.equal(isDevPortalRole('support'), true);
  assert.equal(isDevPortalRole('owner'), false);
  assert.equal(isDevPortalRole('customer'), false);
});

test('parseRoomsCsvImport parses room rows, detects existing rooms, and catches invalid rows', () => {
  const existing = [
    {
      id: 'r-101',
      roomNumber: 'Room 101',
      floor: 'Floor 1',
      wing: 'Floor 1',
      type: '1 BHK',
      monthlyRent: '₹10,000',
      depositAmount: '₹20,000',
      status: 'Vacant',
      members: [],
    },
  ];
  const csv = [
    'Room,Floor,Type,Rent,Deposit,Status,Tenant,Phone',
    '101,1,1 BHK,12000,25000,Occupied,Rahul Sharma,9876543210',
    '202,2nd Floor,2 BHK,18500,35000,Vacant,,,',
    '202,2,2 BHK,18500,35000,Vacant,,,',
    ',3,1 BHK,10000,20000,Vacant,,,',
    '303,3,1 BHK,0,20000,Vacant,,,',
  ].join('\n');

  const result = parseRoomsCsvImport(csv, existing, {
    existingRoomTypes: ['1 BHK', '2 BHK'],
  });

  assert.equal(result.totalRows, 5);
  assert.equal(result.roomsToUpdate.length, 1);
  assert.equal(result.roomsToUpdate[0].id, 'r-101');
  assert.equal(result.roomsToUpdate[0].monthlyRent, '₹12,000');
  assert.equal(result.roomsToUpdate[0].members[0].name, 'Rahul Sharma');
  assert.equal(result.roomsToAdd.length, 1);
  assert.equal(result.roomsToAdd[0].roomNumber, 'Room 202');
  assert.equal(result.roomsToAdd[0].floor, 'Floor 2');
  assert.equal(result.errors.length, 3);
  assert.deepEqual(result.discoveredFloors, ['Floor 1', 'Floor 2']);
  assert.deepEqual(result.discoveredRoomTypes, ['1 BHK', '2 BHK']);
});

test('periodic ledger accurately calculates added/deleted rent and date ranges', () => {
  const rentTx1 = {
    id: 'tx-rent-1',
    kind: 'income',
    title: 'Room rent (Shop 1)',
    subtitle: 'Safwan · UPI',
    amount: '₹9,000',
    numericAmount: 9000,
    date: '01 Dec 2026',
    dateIso: '2026-12-01',
    createdAt: 1796112000000,
    roomId: 'shop-1',
  };
  const rentTx2 = {
    id: 'tx-rent-2',
    kind: 'income',
    title: 'Room rent (Shop 2)',
    subtitle: 'Karan · Cash',
    amount: '₹6,000',
    numericAmount: 6000,
    date: '12 Dec 2026',
    dateIso: '2026-12-12',
    createdAt: 1797062400000,
    roomId: 'shop-2',
  };
  const expenseTx = {
    id: 'tx-exp-1',
    kind: 'expense',
    title: 'Plumbing Repair',
    subtitle: 'Pipe fix',
    amount: '₹1,500',
    numericAmount: 1500,
    date: '10 Dec 2026',
    dateIso: '2026-12-10',
    createdAt: 1796889600000,
  };
  const lastMonthTx = {
    id: 'tx-prev-1',
    kind: 'income',
    title: 'Room rent (Shop 1)',
    subtitle: 'Safwan · UPI',
    amount: '₹9,000',
    numericAmount: 9000,
    date: '15 Nov 2026',
    dateIso: '2026-11-15',
    createdAt: 1794729600000,
    roomId: 'shop-1',
  };

  const parts = parseTransactionDateParts(rentTx1);
  assert.equal(parts.dateIso, '2026-12-01');

  // Initial state with 2 rent inflows + 1 expense in Dec, 1 inflow in Nov
  const rows = buildPeriodicLedgerRows([rentTx1, rentTx2, expenseTx, lastMonthTx], 'Maiyadi');
  const decSummary = filterAndSummarizePeriodicRows(rows, {
    fromIso: '2026-12-01',
    toIso: '2026-12-31',
  });
  assert.equal(decSummary.rows.length, 3);
  assert.equal(decSummary.totalInflow, 15000);
  assert.equal(decSummary.totalOutflow, 1500);
  assert.equal(decSummary.netBalance, 13500);

  // Deleting rentTx1 updates periodic inflow and net balance immediately
  const afterDeleteRows = buildPeriodicLedgerRows([rentTx2, expenseTx, lastMonthTx], 'Maiyadi');
  const afterDeleteSummary = filterAndSummarizePeriodicRows(afterDeleteRows, {
    fromIso: '2026-12-01',
    toIso: '2026-12-31',
  });
  assert.equal(afterDeleteSummary.rows.length, 2);
  assert.equal(afterDeleteSummary.totalInflow, 6000);
  assert.equal(afterDeleteSummary.totalOutflow, 1500);
  assert.equal(afterDeleteSummary.netBalance, 4500);

  // Expense-only filter
  const expenseOnly = filterAndSummarizePeriodicRows(afterDeleteRows, {
    fromIso: '2026-12-01',
    toIso: '2026-12-31',
    typeFilter: 'Expense',
  });
  assert.equal(expenseOnly.totalInflow, 0);
  assert.equal(expenseOnly.totalOutflow, 1500);
  assert.equal(expenseOnly.netBalance, -1500);

  // Date sort ascending / descending in both periodic ledger and transactions
  const ascSummary = filterAndSummarizePeriodicRows(rows, {
    fromIso: '2026-12-01',
    toIso: '2026-12-31',
    sortOrder: 'asc',
  });
  assert.deepEqual(
    ascSummary.rows.map((r) => r.dateIso),
    ['2026-12-01', '2026-12-10', '2026-12-12']
  );
  assert.equal(ascSummary.totalInflow, 15000);

  const sortedTxsAsc = sortTransactionsByDate([rentTx2, rentTx1, expenseTx], 'asc');
  assert.deepEqual(
    sortedTxsAsc.map((t) => t.id),
    ['tx-rent-1', 'tx-exp-1', 'tx-rent-2']
  );
  const sortedTxsDesc = sortTransactionsByDate([rentTx1, expenseTx, rentTx2], 'desc');
  assert.deepEqual(
    sortedTxsDesc.map((t) => t.id),
    ['tx-rent-2', 'tx-exp-1', 'tx-rent-1']
  );

  // filterTransactionsByPeriod supports This Month, All, Year, and specific Date filtering
  const refNow = new Date(2026, 11, 15, 10, 0, 0);
  const olderYearTx = {
    id: 'tx-2025',
    kind: 'expense',
    title: 'Maintenance 2025',
    subtitle: 'Old bill',
    amount: '₹500',
    numericAmount: 500,
    date: '10 Nov 2025',
    dateIso: '2025-11-10',
  };
  const allPeriodTxs = [rentTx1, expenseTx, rentTx2, lastMonthTx, olderYearTx];

  assert.deepEqual(
    filterTransactionsByPeriod(allPeriodTxs, { scope: 'This Month', now: refNow }).map((t) => t.id),
    ['tx-rent-1', 'tx-exp-1', 'tx-rent-2']
  );
  assert.deepEqual(
    filterTransactionsByPeriod(allPeriodTxs, { scope: 'All', now: refNow }).map((t) => t.id),
    ['tx-rent-1', 'tx-exp-1', 'tx-rent-2', 'tx-prev-1', 'tx-2025']
  );
  assert.deepEqual(
    filterTransactionsByPeriod(allPeriodTxs, { scope: 'All', selectedYear: 2025, now: refNow }).map((t) => t.id),
    ['tx-2025']
  );
  assert.deepEqual(
    filterTransactionsByPeriod(allPeriodTxs, { scope: 'All', selectedYear: 2026, now: refNow }).map((t) => t.id),
    ['tx-rent-1', 'tx-exp-1', 'tx-rent-2', 'tx-prev-1']
  );
  assert.deepEqual(
    filterTransactionsByPeriod(allPeriodTxs, { scope: 'All', selectedDateIso: '2026-12-10', now: refNow }).map(
      (t) => t.id
    ),
    ['tx-exp-1']
  );

  // parseRupeeAmount & getTransactionAmount protect against decimals, negatives, and NaN
  assert.equal(parseRupeeAmount('₹9,000'), 9000);
  assert.equal(parseRupeeAmount('5000.00'), 5000);
  assert.equal(parseRupeeAmount('3500.75'), 3501);
  assert.equal(parseRupeeAmount('-500'), 0);
  assert.equal(
    getTransactionAmount({ numericAmount: Number.NaN, amount: '₹4,200' }),
    4200
  );

  // Partial rent payment reduces remaining monthly rent due instead of keeping full rent due
  const partialRoom = {
    id: 'r-partial',
    roomNumber: 'Room 105',
    wing: 'Floor 1',
    type: '1 BHK',
    monthlyRent: '₹10,000',
    depositAmount: '₹20,000',
    pendingBalance: '₹0',
    status: 'Rent due',
    members: [{ id: 'm1', name: 'Asha', role: 'Primary', phone: '9999999999' }],
  };
  const partialRentList = deriveRoomRentList(
    [partialRoom],
    {
      'r-partial': {
        roomId: 'r-partial',
        maintenanceAmount: '₹0',
        advancePayment: '₹0',
        dueDate: '01 Dec 2026',
        paymentCycle: 'Monthly',
        currentStatus: 'Due',
        statusBadgeText: 'Due',
        cyclePaidAmount: 4000,
        history: [],
      },
    },
    'Monthly',
    '1st of every month',
    refNow
  );
  assert.equal(partialRentList.length, 1);
  assert.equal(partialRentList[0].numericFullRent, 6000);
  assert.equal(partialRentList[0].cyclePaidAmount, 4000);

  // Dashboard, Reports, and Accounts totals match even if a legacy tx is missing dateIso
  const legacyIncomeTx = {
    id: 'tx-legacy',
    kind: 'income',
    title: 'Parking Fee',
    subtitle: 'Additional income',
    amount: '₹2,500',
    numericAmount: 2500,
    date: '05 Dec 2026',
    dateIso: '',
  };
  const metrics = computeDashboardMetrics(
    [partialRoom],
    partialRentList,
    [rentTx1, rentTx2, expenseTx, legacyIncomeTx],
    refNow
  );
  assert.equal(metrics.totalIncome, 17500);
  assert.equal(metrics.totalExpenses, 1500);
  assert.equal(metrics.netProfit, 16000);
  assert.equal(metrics.pendingRentTotal, 6000);

  const monthlyReport = buildDynamicReports(
    'Monthly',
    [rentTx1, rentTx2, expenseTx, legacyIncomeTx],
    [partialRoom],
    partialRentList,
    refNow
  );
  const currentMonthReport = monthlyReport[monthlyReport.length - 1];
  assert.equal(currentMonthReport.totalInflow, '₹17,500');
  assert.equal(currentMonthReport.totalOutflow, '₹1,500');
  assert.equal(currentMonthReport.netProfit, '₹16,000');
});

test('rent falls due on the rent day, advance first, Overdue after grace', () => {
  const room = {
    id: 'r1', roomNumber: 'Room 101', wing: 'Floor 1', type: '1 BHK',
    monthlyRent: '₹10,000', depositAmount: '₹20,000', pendingBalance: '₹0',
    maintenanceAmount: '₹500', status: 'Occupied',
    members: [{ id: 'm1', name: 'Asha', role: 'Primary', phone: '1' }],
  };
  // First time seen on 16 Dec: stamped for Dec, never charged for the past.
  const first = applyRentCycles(room, undefined, new Date(2026, 11, 16), '1st of every month');
  assert.equal(first.meta.currentStatus, 'Paid');
  assert.equal(first.meta.lastChargedCycle, '2026-12');

  // 1 Jan: January rent + maintenance falls due.
  const jan = applyRentCycles(room, first.meta, new Date(2027, 0, 1), '1st of every month');
  assert.equal(jan.meta.currentStatus, 'Due');
  assert.equal(jan.meta.dueDate, '01 Jan 2027');
  const janList = deriveRoomRentList([room], { r1: first.meta }, 'Monthly', '1st of every month', new Date(2027, 0, 1), '5 days');
  assert.equal(janList[0].numericFullRent, 10500);
  assert.equal(janList[0].currentStatus, 'Due');
  // Same day again: charged only once.
  const again = applyRentCycles(room, jan.meta, new Date(2027, 0, 3), '1st of every month');
  assert.equal(again.changed, false);
  // Past grace (5 days) it shows Overdue.
  const late = deriveRoomRentList([room], { r1: jan.meta }, 'Monthly', '1st of every month', new Date(2027, 0, 7), '5 days');
  assert.equal(late[0].currentStatus, 'Overdue');
  // No grace ('0 days'): due on the 1st, Overdue from the 2nd.
  const noGraceDay1 = deriveRoomRentList([room], { r1: jan.meta }, 'Monthly', '1st of every month', new Date(2027, 0, 1, 18), '0 days');
  assert.equal(noGraceDay1[0].currentStatus, 'Due');
  const noGraceDay2 = deriveRoomRentList([room], { r1: jan.meta }, 'Monthly', '1st of every month', new Date(2027, 0, 2), '0 days');
  assert.equal(noGraceDay2[0].currentStatus, 'Overdue');
  // Unpaid January moves to old balance when February is charged.
  const feb = applyRentCycles(room, jan.meta, new Date(2027, 1, 2), '1st of every month');
  assert.equal(feb.room.pendingBalance, '₹10,500');
  const febList = deriveRoomRentList([feb.room], { r1: feb.meta }, 'Monthly', '1st of every month', new Date(2027, 1, 2), '5 days');
  assert.equal(febList[0].numericFullRent, 21000);

  // Advance pays first: ₹12,000 advance covers January, ₹1,500 left.
  const withAdvance = { ...first.meta, advancePayment: '₹12,000' };
  const janAdv = applyRentCycles(room, withAdvance, new Date(2027, 0, 1), '1st of every month');
  assert.equal(janAdv.meta.currentStatus, 'Paid');
  assert.equal(janAdv.meta.advancePayment, '₹1,500');
  assert.match(janAdv.meta.history[0].title, /paid from advance/);
  // Partial advance: ₹4,000 leaves ₹6,500 due.
  const janPart = applyRentCycles(room, { ...first.meta, advancePayment: '₹4,000' }, new Date(2027, 0, 1), '1st of every month');
  const partList = deriveRoomRentList([room], { r1: janPart.meta }, 'Monthly', '1st of every month', new Date(2027, 0, 1));
  assert.equal(partList[0].numericFullRent, 6500);

  // Old records without lastChargedCycle: a due date still ahead means that month is covered.
  const legacy = { roomId: 'r1', maintenanceAmount: '₹500', advancePayment: '₹10,500', dueDate: '1 Jan 2027',
    paymentCycle: 'Monthly', currentStatus: 'Paid', statusBadgeText: 'Paid', history: [] };
  const legacyDec = applyRentCycles(room, legacy, new Date(2026, 11, 20), '1st of every month');
  assert.equal(legacyDec.meta.lastChargedCycle, '2026-12');
  const legacyJan = applyRentCycles(room, legacyDec.meta, new Date(2027, 0, 1), '1st of every month');
  assert.equal(legacyJan.meta.currentStatus, 'Paid');
  assert.equal(legacyJan.meta.advancePayment, '₹0');

  // Manual "Mark as due" charges the current month now.
  const marked = markCurrentCycleDue(room, first.meta, new Date(2026, 11, 16), '1st of every month');
  assert.equal(marked.meta.currentStatus, 'Due');
  assert.equal(marked.meta.dueDate, '16 Dec 2026');
  const markedList = deriveRoomRentList([room], { r1: marked.meta }, 'Monthly', '1st of every month', new Date(2026, 11, 18), '5 days');
  assert.equal(markedList[0].currentStatus, 'Due');
  // A paid room shows the next rent day as its due date.
  const paidList = deriveRoomRentList([room], { r1: { ...first.meta, dueDate: '16 Dec 2026' } }, 'Monthly', '1st of every month', new Date(2026, 11, 17));
  assert.equal(paidList[0].dueDate, '01 Jan 2027');
  // Vacant rooms are never charged.
  const vacant = applyRentCycles({ ...room, status: 'Vacant' }, first.meta, new Date(2027, 2, 1), '1st of every month');
  // Empty months are skipped: the record is stamped to March but nothing is charged.
  assert.equal(vacant.meta.lastChargedCycle, '2027-03');
  assert.equal(vacant.room.pendingBalance, '₹0');
  assert.equal(vacant.meta.currentStatus, first.meta.currentStatus);
  const vacantAgain = applyRentCycles({ ...room, status: 'Vacant' }, vacant.meta, new Date(2027, 2, 20), '1st of every month');
  assert.equal(vacantAgain.changed, false);
  // Someone moves in during March: charged from April only, never Jan-Mar.
  const april = applyRentCycles(room, vacant.meta, new Date(2027, 3, 1), '1st of every month');
  assert.equal(april.meta.lastChargedCycle, '2027-04');
  assert.equal(april.meta.currentStatus, 'Due');
  // Only April is due: nothing from the empty months was carried into the balance.
  assert.equal(april.room.pendingBalance, '₹0');
});
