import { describe, expect, it } from 'vitest';
import {
  clearLedgerBrowserStorage,
  clearSessionOnSignOut,
  LEDGER_STORAGE_KEYS,
  SESSION_STORAGE_KEYS,
} from '../lib/browserStorage';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
    keys() {
      return [...map.keys()];
    },
  };
}

describe('shared-device browser storage isolation', () => {
  it('removes all operational ledger caches while preserving device endpoint configuration', () => {
    const local = createMemoryStorage({
      mess_custom_supabase_url: 'https://project.supabase.co',
      mess_custom_supabase_key: 'anon-key',
      mess_ingredients: '[{"name":"Rice"}]',
      mess_transactions: '[{"id":"t1"}]',
      mess_summaries: '{"2026-12-01":{}}',
      mess_daily_remarks: '{"2026-12-01":"Note"}',
      mess_audit_logs: '[{"action":"EDIT_USAGE"}]',
      mess_assignments: '[{"user_id":"u1"}]',
      mess_all_profiles: '[{"email":"admin@mess.test"}]',
      'mess_pending_sheet:u1:usage': '{"id":"b1"}',
    });
    const session = createMemoryStorage({
      mess_profile: '{"id":"u1"}',
      mess_ingredients: '[{"name":"Rice"}]',
    });

    clearLedgerBrowserStorage(local, session);

    for (const key of LEDGER_STORAGE_KEYS) {
      expect(local.getItem(key)).toBeNull();
      expect(session.getItem(key)).toBeNull();
    }
    expect(local.getItem('mess_pending_sheet:u1:usage')).toBeNull();
    expect(local.getItem('mess_custom_supabase_url')).toBe('https://project.supabase.co');
    expect(local.getItem('mess_custom_supabase_key')).toBe('anon-key');
    expect(session.getItem('mess_profile')).toBe('{"id":"u1"}');
  });

  it('wipes auth sessions, pending batch tokens, and ledger keys from both stores on sign-out', () => {
    const local = createMemoryStorage({
      mess_custom_supabase_url: 'https://project.supabase.co',
      mess_ingredients: '[1]',
      'sb-abc-auth-token': 'stale-token',
    });
    const session = createMemoryStorage({
      mess_profile: '{"id":"u1","role":"coordinator"}',
      mess_access_level: 'edit',
      mess_rejected_gemini_keys: '["k1"]',
      'mess_pending_sheet:https://db:u1:usage_edit': '{"id":"b2"}',
      'sb-abc-auth-token': 'jwt-token',
    });

    clearSessionOnSignOut(local, session);

    for (const key of [...LEDGER_STORAGE_KEYS, ...SESSION_STORAGE_KEYS]) {
      expect(local.getItem(key)).toBeNull();
      expect(session.getItem(key)).toBeNull();
    }
    expect(session.getItem('mess_pending_sheet:https://db:u1:usage_edit')).toBeNull();
    expect(session.getItem('sb-abc-auth-token')).toBeNull();
    expect(local.getItem('sb-abc-auth-token')).toBeNull();
    expect(local.getItem('mess_custom_supabase_url')).toBe('https://project.supabase.co');
  });
});
