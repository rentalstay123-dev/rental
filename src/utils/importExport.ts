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
    { key: 'email', required: false, aliases: ['email', 'mail'] },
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
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Invalid email format');
  } else if (entityType === 'staff') {
    if (!String(mapped.name ?? '').trim()) errors.push('Missing staff name');
    if (parseNumeric(mapped.salary) < 0) errors.push('salary cannot be negative');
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
