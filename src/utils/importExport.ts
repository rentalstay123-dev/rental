import type { BookingType, FurnishedStatus, RoomItem } from '../types/appData';
import type { ImportEntityType } from '../types/devPortal';

export function compareSemver(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = b
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

export interface ParsedCsvResult {
  headers: string[];
  rows: Record<string, string>[];
}

/** RFC-4180 compliant CSV parser with zero native/Node dependencies. */
export function parseCsv(text: string): ParsedCsvResult {
  const input = text.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) matrix.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) matrix.push(row);
  }

  if (matrix.length === 0) return { headers: [], rows: [] };

  const headers = matrix[0].map((h) => h.trim());
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < matrix.length; r += 1) {
    const line = matrix[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c] || `col_${c}`;
      obj[key] = (line[c] ?? '').trim();
    }
    rows.push(obj);
  }
  return { headers, rows };
}

export function serializeCsv(rows: Record<string, unknown>[], explicitHeaders?: string[]): string {
  if (rows.length === 0 && (!explicitHeaders || explicitHeaders.length === 0)) {
    return '';
  }
  const headers = explicitHeaders ?? Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const escapeCell = (val: unknown): string => {
    const raw =
      val === null || val === undefined
        ? ''
        : typeof val === 'object'
        ? JSON.stringify(val)
        : String(val);
    if (/[",\r\n]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCell(row[h])).join(','));
  }
  return lines.join('\n');
}

export const ENTITY_TARGET_FIELDS: Record<ImportEntityType, { key: string; required: boolean; aliases: string[] }[]> = {
  rooms: [
    { key: 'roomNumber', required: true, aliases: ['roomnumber', 'room_number', 'room', 'unit', 'flat'] },
    { key: 'wing', required: false, aliases: ['wing', 'floor', 'block'] },
    { key: 'type', required: false, aliases: ['type', 'roomtype', 'room_type', 'category'] },
    { key: 'monthlyRent', required: true, aliases: ['monthlyrent', 'monthly_rent', 'rent', 'amount'] },
    { key: 'depositAmount', required: false, aliases: ['depositamount', 'deposit_amount', 'deposit'] },
    { key: 'status', required: false, aliases: ['status', 'state'] },
  ],
  members: [
    { key: 'name', required: true, aliases: ['name', 'fullname', 'full_name', 'resident', 'member'] },
    { key: 'email', required: true, aliases: ['email', 'mail'] },
    { key: 'password', required: false, aliases: ['password', 'loginpassword', 'login_password'] },
    { key: 'phone', required: false, aliases: ['phone', 'mobile', 'contact'] },
    { key: 'roomNumber', required: true, aliases: ['roomnumber', 'room_number', 'room'] },
    { key: 'rent', required: false, aliases: ['rent', 'monthlyrent', 'monthly_rent'] },
    { key: 'startDate', required: false, aliases: ['startdate', 'start_date', 'leasestart', 'joined'] },
    { key: 'endDate', required: false, aliases: ['enddate', 'end_date', 'leaseend'] },
    { key: 'emergencyContactPhone', required: false, aliases: ['emergencycontactphone', 'emergency_phone', 'emergency'] },
  ],
  staff: [
    { key: 'name', required: true, aliases: ['name', 'fullname', 'staffname'] },
    { key: 'role', required: false, aliases: ['role', 'designation', 'position'] },
    { key: 'email', required: false, aliases: ['email', 'mail'] },
    { key: 'password', required: false, aliases: ['password', 'loginpassword', 'login_password'] },
    { key: 'phone', required: false, aliases: ['phone', 'mobile'] },
    { key: 'salary', required: true, aliases: ['salary', 'numericsalary', 'pay', 'wage'] },
    { key: 'shift', required: false, aliases: ['shift'] },
    { key: 'status', required: false, aliases: ['status'] },
  ],
  transactions: [
    { key: 'kind', required: true, aliases: ['kind', 'type', 'direction'] },
    { key: 'title', required: true, aliases: ['title', 'description', 'name'] },
    { key: 'subtitle', required: false, aliases: ['subtitle', 'category', 'notes'] },
    { key: 'numericAmount', required: true, aliases: ['numericamount', 'amount', 'value'] },
    { key: 'dateIso', required: false, aliases: ['dateiso', 'date_iso', 'date'] },
  ],
  deposits: [
    { key: 'roomNumber', required: true, aliases: ['roomnumber', 'room_number', 'room'] },
    { key: 'numericAmount', required: true, aliases: ['numericamount', 'amount', 'deposit'] },
    { key: 'numericDeducted', required: false, aliases: ['numericdeducted', 'deducted', 'deductedamount'] },
    { key: 'paymentMode', required: false, aliases: ['paymentmode', 'payment_mode', 'mode'] },
    { key: 'status', required: false, aliases: ['status'] },
    { key: 'dateReceived', required: false, aliases: ['datereceived', 'date_received', 'date'] },
  ],
};

export function autoDetectColumnMapping(
  entityType: ImportEntityType,
  headers: string[]
): Record<string, string> {
  const fields = ENTITY_TARGET_FIELDS[entityType];
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  for (const field of fields) {
    const exact = normalizedHeaders.find((h) => h.norm === field.key.toLowerCase());
    if (exact) {
      mapping[field.key] = exact.raw;
      continue;
    }
    const aliasMatch = normalizedHeaders.find((h) => field.aliases.includes(h.norm));
    if (aliasMatch) {
      mapping[field.key] = aliasMatch.raw;
    }
  }
  return mapping;
}

export interface RowValidationResult {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  mapped: Record<string, unknown>;
}

function parseNumeric(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  return parseInt(String(raw ?? '').replace(/[^0-9-]/g, ''), 10) || 0;
}

export function validateImportRow(
  entityType: ImportEntityType,
  rawRow: Record<string, unknown>,
  mapping: Record<string, string>,
  rowNumber: number
): RowValidationResult {
  const mapped: Record<string, unknown> = { ...rawRow };
  for (const [target, source] of Object.entries(mapping)) {
    if (source && source in rawRow) {
      mapped[target] = rawRow[source];
    }
  }

  const errors: string[] = [];

  if (entityType === 'rooms') {
    if (!String(mapped.roomNumber ?? '').trim()) errors.push('Missing roomNumber');
    if (parseNumeric(mapped.monthlyRent) <= 0) errors.push('monthlyRent must be > 0');
  } else if (entityType === 'members') {
    if (!String(mapped.name ?? '').trim()) errors.push('Missing member name');
    if (!String(mapped.roomNumber ?? '').trim()) errors.push('Missing roomNumber');
    const email = String(mapped.email ?? '').trim();
    if (!email) errors.push('Missing email (needed for resident login)');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Invalid email format');
    const password = String(mapped.password ?? '').trim();
    if (password && password.length < 6) errors.push('Password must be at least 6 characters');
  } else if (entityType === 'staff') {
    if (!String(mapped.name ?? '').trim()) errors.push('Missing staff name');
    if (parseNumeric(mapped.salary) < 0) errors.push('salary cannot be negative');
    const email = String(mapped.email ?? '').trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Invalid email format');
    const password = String(mapped.password ?? '').trim();
    if (password && password.length < 6) errors.push('Password must be at least 6 characters');
  } else if (entityType === 'transactions') {
    if (!String(mapped.title ?? '').trim()) errors.push('Missing title');
    const kind = String(mapped.kind ?? 'income').toLowerCase();
    if (kind !== 'income' && kind !== 'expense') errors.push('kind must be income or expense');
    if (parseNumeric(mapped.numericAmount) <= 0) errors.push('amount must be > 0');
  } else if (entityType === 'deposits') {
    if (!String(mapped.roomNumber ?? '').trim()) errors.push('Missing roomNumber');
    if (parseNumeric(mapped.numericAmount) < 0) errors.push('amount cannot be negative');
  }

  return {
    rowNumber,
    valid: errors.length === 0,
    errors,
    mapped,
  };
}

export function validateImportBatch(
  entityType: ImportEntityType,
  rows: Record<string, unknown>[],
  mapping: Record<string, string>,
  previewLimit = 50
): {
  preview: RowValidationResult[];
  totalRows: number;
  validCount: number;
  errorCount: number;
} {
  const preview: RowValidationResult[] = [];
  let validCount = 0;
  let errorCount = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const res = validateImportRow(entityType, rows[i], mapping, i + 1);
    if (res.valid) validCount += 1;
    else errorCount += 1;
    if (i < previewLimit) preview.push(res);
  }

  return {
    preview,
    totalRows: rows.length,
    validCount,
    errorCount,
  };
}

export function evaluateFeatureFlag(
  enabled: boolean,
  rolloutPct: number,
  seedKey: string
): boolean {
  if (!enabled) return false;
  if (rolloutPct >= 100) return true;
  if (rolloutPct <= 0) return false;
  let hash = 0;
  for (let i = 0; i < seedKey.length; i += 1) {
    hash = (hash * 31 + seedKey.charCodeAt(i)) % 100000;
  }
  return (hash % 100) < rolloutPct;
}

export const ROOMS_CSV_TEMPLATE = [
  'roomNumber,floor,wing,type,monthlyRent,depositAmount,status,tenantName,phone,bookingType,furnished,areaSqFt',
  'Room 101,Floor 1,Floor 1 · Wing A,1 BHK,12000,25000,Occupied,Rahul Sharma,9876543210,Family,Semi-Furnished,650 sq.ft',
  'Room 102,Floor 1,Floor 1 · Wing A,2 BHK,18000,36000,Vacant,,,,Fully Furnished,950 sq.ft',
  'Room 201,Floor 2,Floor 2 · Wing B,1 BHK,12500,25000,Rent due,Ananya Verma,9811223344,Bachelor,Semi-Furnished,680 sq.ft',
].join('\n');

export interface ParsedCsvRoomEntry {
  rowNumber: number;
  room: RoomItem;
  isUpdate: boolean;
}

export interface ParsedCsvRoomError {
  rowNumber: number;
  roomNumber: string;
  message: string;
}

export interface ParsedRoomsCsvImportResult {
  totalRows: number;
  roomsToAdd: RoomItem[];
  roomsToUpdate: RoomItem[];
  previewEntries: ParsedCsvRoomEntry[];
  errors: ParsedCsvRoomError[];
  discoveredFloors: string[];
  discoveredRoomTypes: string[];
}

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getCsvField(row: Record<string, string>, aliases: string[]): string {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const match = entries.find(([k]) => normalizeHeaderKey(k) === alias);
    if (match && match[1].trim() !== '') {
      return match[1].trim();
    }
  }
  return '';
}

function normalizeCsvFloorLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) return `Floor ${parseInt(trimmed, 10)}`;
  const ord = trimmed.match(/^(\d+)(?:st|nd|rd|th)?\s*floor$/i);
  if (ord) return `Floor ${parseInt(ord[1], 10)}`;
  const pref = trimmed.match(/^floor\s*(\d+)$/i);
  if (pref) return `Floor ${parseInt(pref[1], 10)}`;
  if (/^ground(\s*floor)?$/i.test(trimmed)) return 'Ground Floor';
  return trimmed;
}

function inferFloorFromRoomOrWing(roomNumber: string, wing: string): string {
  if (wing) {
    const floorMatch = wing.match(/(ground\s*floor|floor\s*\d+|\d+(?:st|nd|rd|th)?\s*floor)/i);
    if (floorMatch) return normalizeCsvFloorLabel(floorMatch[1]);
    const primarySegment = wing.split('·')[0].trim();
    if (primarySegment) return normalizeCsvFloorLabel(primarySegment);
  }
  const digits = parseInt(roomNumber.replace(/[^0-9]/g, ''), 10);
  if (!Number.isNaN(digits) && digits >= 100) {
    return `Floor ${Math.floor(digits / 100)}`;
  }
  return 'Floor 1';
}

function formatInrRupee(amount: number): string {
  return `₹${Math.max(0, Math.round(amount)).toLocaleString('en-IN')}`;
}

function normalizeCsvRoomNumber(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\d+[a-zA-Z]?$/.test(trimmed)) return `Room ${trimmed}`;
  return trimmed;
}

function normalizeCsvRoomType(raw: string, existingRoomTypes: string[]): string {
  const trimmed = raw.trim();
  if (!trimmed) return existingRoomTypes[0] || '1 BHK';
  const norm = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
  const matched = existingRoomTypes.find(
    (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '') === norm
  );
  if (matched) return matched;
  if (norm === '1bhk') return '1 BHK';
  if (norm === '2bhk') return '2 BHK';
  if (norm === '3bhk') return '3 BHK';
  if (norm === 'studio' || norm === '1rk' || norm === 'studio1rk') return 'Studio / 1 RK';
  return trimmed;
}

function normalizeCsvStatus(
  raw: string,
  hasTenant: boolean
): 'Occupied' | 'Rent due' | 'Vacant' | null {
  const norm = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (!norm) return hasTenant ? 'Occupied' : 'Vacant';
  if (norm === 'occupied' || norm === 'active' || norm === 'booked' || norm === 'paid') {
    return 'Occupied';
  }
  if (norm === 'rentdue' || norm === 'due' || norm === 'overdue' || norm === 'pending') {
    return 'Rent due';
  }
  if (norm === 'vacant' || norm === 'available' || norm === 'empty' || norm === 'free') {
    return 'Vacant';
  }
  return null;
}

function normalizeCsvFurnished(raw: string): FurnishedStatus | undefined {
  const norm = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (!norm) return undefined;
  if (norm.includes('semi')) return 'Semi-Furnished';
  if (norm.includes('unfurnish') || norm === 'none') return 'Unfurnished';
  if (norm.includes('full')) return 'Fully Furnished';
  return undefined;
}

function normalizeCsvBookingType(raw: string): BookingType | undefined {
  const norm = raw.trim().toLowerCase();
  if (!norm) return undefined;
  if (norm.includes('business') || norm.includes('commercial') || norm.includes('shop')) {
    return 'Business';
  }
  if (norm.includes('individual') || norm.includes('proprietor')) return 'Individual';
  if (norm.includes('bachelor') || norm.includes('single')) return 'Bachelor';
  if (norm.includes('family')) return 'Family';
  return undefined;
}

/**
 * Parses and validates a CSV file of rooms into `RoomItem` records ready to merge
 * into the Admin Rooms workspace.
 */
export function parseRoomsCsvImport(
  csvText: string,
  existingRooms: RoomItem[],
  options?: { existingRoomTypes?: string[] }
): ParsedRoomsCsvImportResult {
  const { headers, rows } = parseCsv(csvText);
  if (headers.length === 0 || rows.length === 0) {
    return {
      totalRows: 0,
      roomsToAdd: [],
      roomsToUpdate: [],
      previewEntries: [],
      errors: [
        {
          rowNumber: 1,
          roomNumber: '—',
          message: 'CSV file is empty or missing data rows.',
        },
      ],
      discoveredFloors: [],
      discoveredRoomTypes: [],
    };
  }

  const existingByNumber = new Map<string, RoomItem>();
  for (const room of existingRooms) {
    existingByNumber.set(room.roomNumber.trim().toLowerCase(), room);
  }

  const seenInCsv = new Set<string>();
  const existingRoomTypes = options?.existingRoomTypes ?? [];
  const roomsToAdd: RoomItem[] = [];
  const roomsToUpdate: RoomItem[] = [];
  const previewEntries: ParsedCsvRoomEntry[] = [];
  const errors: ParsedCsvRoomError[] = [];
  const discoveredFloorsSet = new Set<string>();
  const discoveredTypesSet = new Set<string>();
  const batchSeed = Date.now();

  rows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // 1-indexed header + row
    const rawRoomNumber = getCsvField(rawRow, [
      'roomnumber',
      'roomno',
      'room',
      'unit',
      'unitno',
      'flat',
      'flatno',
    ]);
    const roomNumber = normalizeCsvRoomNumber(rawRoomNumber);
    if (!roomNumber) {
      errors.push({
        rowNumber,
        roomNumber: `Row ${rowNumber}`,
        message: 'Missing roomNumber.',
      });
      return;
    }

    const roomKey = roomNumber.toLowerCase();
    if (seenInCsv.has(roomKey)) {
      errors.push({
        rowNumber,
        roomNumber,
        message: `Duplicate roomNumber "${roomNumber}" in CSV.`,
      });
      return;
    }
    seenInCsv.add(roomKey);

    const rawRent = getCsvField(rawRow, [
      'monthlyrent',
      'rent',
      'rentamount',
      'amount',
    ]);
    const rentDigits = rawRent.replace(/[^0-9-]/g, '');
    const numericRent = rentDigits ? parseInt(rentDigits, 10) : NaN;
    if (Number.isNaN(numericRent) || numericRent <= 0) {
      errors.push({
        rowNumber,
        roomNumber,
        message: 'monthlyRent must be a positive number.',
      });
      return;
    }

    const rawDeposit = getCsvField(rawRow, [
      'depositamount',
      'deposit',
      'securitydeposit',
    ]);
    const depositDigits = rawDeposit.replace(/[^0-9-]/g, '');
    const numericDeposit = depositDigits ? parseInt(depositDigits, 10) : 0;
    if (Number.isNaN(numericDeposit) || numericDeposit < 0) {
      errors.push({
        rowNumber,
        roomNumber,
        message: 'depositAmount cannot be negative.',
      });
      return;
    }

    const rawWing = getCsvField(rawRow, ['wing', 'block', 'section']);
    const rawFloor = getCsvField(rawRow, ['floor', 'floorname', 'level']);
    const floor = rawFloor
      ? normalizeCsvFloorLabel(rawFloor)
      : inferFloorFromRoomOrWing(roomNumber, rawWing);
    const wing = rawWing || floor;

    const rawType = getCsvField(rawRow, [
      'type',
      'roomtype',
      'category',
      'bhk',
      'configuration',
      'config',
    ]);
    const roomType = normalizeCsvRoomType(rawType, existingRoomTypes);

    const tenantName = getCsvField(rawRow, [
      'tenantname',
      'tenant',
      'residentname',
      'resident',
      'membername',
      'member',
      'occupant',
      'name',
    ]);
    const phone = getCsvField(rawRow, [
      'phone',
      'mobile',
      'contact',
      'contactnumber',
      'phonenumber',
    ]);

    const rawStatus = getCsvField(rawRow, ['status', 'state', 'occupancy']);
    const status = normalizeCsvStatus(rawStatus, Boolean(tenantName));
    if (!status) {
      errors.push({
        rowNumber,
        roomNumber,
        message: `Invalid status "${rawStatus}". Use Occupied, Rent due, or Vacant.`,
      });
      return;
    }

    const bookingType = normalizeCsvBookingType(
      getCsvField(rawRow, ['bookingtype', 'staytype', 'residenttype'])
    );
    const furnished = normalizeCsvFurnished(
      getCsvField(rawRow, ['furnished', 'furnishing', 'furnishedstatus'])
    );
    const areaSqFt = getCsvField(rawRow, ['areasqft', 'area', 'sqft', 'size']);
    const joinedDate = getCsvField(rawRow, [
      'joineddate',
      'moveindate',
      'startdate',
      'joined',
    ]);

    const existing = existingByNumber.get(roomKey);
    const id = existing ? existing.id : `csv-${batchSeed}-${idx + 1}`;
    const members =
      status !== 'Vacant' && tenantName
        ? [
            {
              id: `${id}-m1`,
              name: tenantName,
              role: 'Primary Resident',
              phone: phone || '—',
            },
          ]
        : existing && status !== 'Vacant'
          ? existing.members
          : [];

    const room: RoomItem = {
      ...(existing ?? {}),
      id,
      roomNumber,
      floor,
      wing,
      type: roomType,
      monthlyRent: formatInrRupee(numericRent),
      depositAmount: formatInrRupee(numericDeposit),
      status,
      ...(joinedDate
        ? { joinedDate }
        : status !== 'Vacant' && existing?.joinedDate
          ? { joinedDate: existing.joinedDate }
          : {}),
      ...(furnished ? { furnished } : {}),
      ...(areaSqFt ? { areaSqFt } : {}),
      ...(bookingType ? { bookingType } : {}),
      members,
    };

    discoveredFloorsSet.add(floor);
    discoveredTypesSet.add(roomType);

    if (existing) {
      roomsToUpdate.push(room);
    } else {
      roomsToAdd.push(room);
    }
    previewEntries.push({
      rowNumber,
      room,
      isUpdate: Boolean(existing),
    });
  });

  return {
    totalRows: rows.length,
    roomsToAdd,
    roomsToUpdate,
    previewEntries,
    errors,
    discoveredFloors: Array.from(discoveredFloorsSet),
    discoveredRoomTypes: Array.from(discoveredTypesSet),
  };
}
