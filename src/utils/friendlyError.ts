/**
 * Plain wording for save/sync errors shown to owners, staff and residents.
 * Never surfaces database or Supabase jargon.
 */
export function getFriendlySyncError(error: unknown): string {
  const code = String((error as { code?: string })?.code ?? '');
  const msg = String((error as { message?: string })?.message ?? '');
  if (code === 'permission-denied' || code === '42501' || /permission|row-level security/i.test(msg)) {
    return "You don't have permission to change this. Ask the property owner.";
  }
  if (/network|fetch|timeout|offline/i.test(msg) || code === 'unavailable') {
    return "Couldn't save: check your internet connection and try again.";
  }
  return "Couldn't save your change. Please try again.";
}
