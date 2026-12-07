export const LEDGER_STORAGE_KEYS = [
  'mess_ingredients',
  'mess_transactions',
  'mess_summaries',
  'mess_daily_remarks',
  'mess_audit_logs',
  'mess_assignments',
  'mess_all_profiles',
] as const;

export const SESSION_STORAGE_KEYS = [
  'mess_profile',
  'mess_access_level',
  'mess_rejected_gemini_keys',
] as const;

function safeRemove(storage: Pick<Storage, 'removeItem'> | undefined | null, key: string) {
  try {
    storage?.removeItem(key);
  } catch {
    /* Ignore storage access failures in locked-down contexts. */
  }
}

function removeMatchingKeys(
  storage: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined | null,
  matcher: (key: string) => boolean,
) {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && matcher(k)) keys.push(k);
    }
    for (const k of keys) safeRemove(storage, k);
  } catch {
    /* Ignore storage iteration errors. */
  }
}

/**
 * Removes any operational mess data (ingredients, transactions, summaries,
 * remarks, audit logs, assignments, staff list) from persistent browser storage
 * so shared devices do not retain cached ledger copies across reloads or sessions.
 */
export function clearLedgerBrowserStorage(
  localStore: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined | null =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  sessionStore: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : undefined,
) {
  for (const key of LEDGER_STORAGE_KEYS) {
    safeRemove(localStore, key);
    safeRemove(sessionStore, key);
  }
  removeMatchingKeys(localStore, (k) => k.startsWith('mess_pending_sheet:'));
}

/**
 * Clears all session credentials, pending batch tokens, and any cached ledger
 * copies from both sessionStorage and localStorage on sign-out.
 */
export function clearSessionOnSignOut(
  localStore: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined | null =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  sessionStore: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : undefined,
) {
  clearLedgerBrowserStorage(localStore, sessionStore);
  const clearSessionPrefix = (k: string) =>
    (SESSION_STORAGE_KEYS as readonly string[]).includes(k) ||
    k.startsWith('mess_pending_sheet:') ||
    (k.startsWith('sb-') && k.endsWith('-auth-token'));
  removeMatchingKeys(sessionStore, clearSessionPrefix);
  removeMatchingKeys(localStore, clearSessionPrefix);
}
