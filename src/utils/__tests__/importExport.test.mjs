import assert from 'node:assert/strict';
import test from 'node:test';
import {
  autoDetectColumnMapping,
  compareSemver,
  evaluateFeatureFlag,
  parseCsv,
  serializeCsv,
  validateImportBatch,
  validateImportRow,
} from '../importExport.ts';
import { isDevPortalRole, normalizeUserRole } from '../../types/appData.ts';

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
