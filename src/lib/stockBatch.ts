import type { SupabaseClient } from '@supabase/supabase-js';
import type { PurchaseTiming } from '../types';
import { isValidDate, localDate, roundQuantity } from './dailySheet';

export interface BatchItem {
  ingredientId: string;
  quantity: number;
  totalCost?: number;
  purchaseTiming?: PurchaseTiming | null;
  expectedRate?: number | null;
}
export interface StockBatch {
  kind: 'purchase' | 'usage';
  items: BatchItem[];
  usageDate: string;
  mealType?: string;
  vendor?: string;
  remarks?: string;
}
export interface DailyUsageEdit {
  items: BatchItem[];
  usageDate: string;
  mealType?: string;
  remarks?: string;
  reason?: string;
}
export interface DailyRemarksSave {
  usageDate: string;
  remarks: string;
}
export interface SavedBatch {
  ingredients: any[];
  transactions: any[];
}
export interface SavedUsageEdit extends SavedBatch {
  deleted_ids: string[];
}
export interface SavedDailyRemarks {
  remark: {
    usage_date: string;
    remarks: string;
    updated_by?: string | null;
    updated_by_name?: string | null;
    updated_at?: string;
  };
}

export type PendingBatchKind = 'purchase' | 'usage' | 'usage_edit' | 'daily_remarks';

export type ReconcilePendingResult<T> =
  | { status: 'none' }
  | { status: 'committed'; receipt: T }
  | { status: 'not_committed'; batchId: string };

export class BatchReconfirmRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BatchReconfirmRequiredError';
  }
}

interface PendingBatchRecord {
  id: string;
  rpcName?: string;
  intentFingerprint: string;
  ratesFingerprint: string;
  needsReconcile?: boolean;
  // Kept for compatibility with any stored/inspected shape that uses `fingerprint`.
  fingerprint?: string;
}

const pendingInMemory = new Map<string, PendingBatchRecord>();
const reconciledReceipts = new WeakSet<object>();

export function wasReceiptReconciled(receipt: unknown): boolean {
  return Boolean(receipt && typeof receipt === 'object' && reconciledReceipts.has(receipt));
}

function pendingKey(identity: string, kind: PendingBatchKind): string {
  return `mess_pending_sheet:${identity}:${kind}`;
}

function isSavedBatch(data: any): data is SavedBatch {
  return Boolean(
    data &&
      Array.isArray(data.ingredients) &&
      data.ingredients.length > 0 &&
      Array.isArray(data.transactions) &&
      data.transactions.length > 0,
  );
}

function isSavedUsageEdit(data: any): data is SavedUsageEdit {
  return Boolean(
    data &&
      Array.isArray(data.ingredients) &&
      Array.isArray(data.transactions) &&
      Array.isArray(data.deleted_ids),
  );
}

function isSavedDailyRemarks(data: any): data is SavedDailyRemarks {
  return Boolean(data && data.remark && typeof data.remark.usage_date === 'string');
}

function validatorForKind(kind: PendingBatchKind): (data: any) => boolean {
  if (kind === 'usage_edit') return isSavedUsageEdit;
  if (kind === 'daily_remarks') return isSavedDailyRemarks;
  return isSavedBatch;
}

function readPending(
  key: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): PendingBatchRecord | undefined {
  let pending = pendingInMemory.get(key);
  try {
    const raw = storage?.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.id === 'string') {
        pending = {
          id: parsed.id,
          rpcName: typeof parsed.rpcName === 'string' ? parsed.rpcName : undefined,
          intentFingerprint: String(parsed.intentFingerprint ?? parsed.fingerprint ?? ''),
          ratesFingerprint: String(parsed.ratesFingerprint ?? parsed.fingerprint ?? ''),
          needsReconcile: Boolean(parsed.needsReconcile),
          fingerprint: typeof parsed.fingerprint === 'string' ? parsed.fingerprint : undefined,
        };
      }
    }
  } catch {
    /* Memory still protects retries if storage is unavailable. */
  }
  return pending;
}

function writePending(
  key: string,
  pending: PendingBatchRecord,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
) {
  pendingInMemory.set(key, pending);
  try {
    storage?.setItem(key, JSON.stringify(pending));
  } catch {
    /* Browser storage may be full. */
  }
}

function clearPending(
  key: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
) {
  pendingInMemory.delete(key);
  try {
    storage?.removeItem(key);
  } catch {
    /* A stale receipt is safe: same ID returns the original result. */
  }
}

function stripExpectedRates(payload: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(payload.p_items)) return payload;
  return {
    ...payload,
    p_items: payload.p_items.map((item: any) => {
      if (!item || typeof item !== 'object') return item;
      const { expected_rate: _ignored, ...rest } = item;
      return rest;
    }),
  };
}

function isUncertainRpcError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  if (code === '57014') return true;
  const status = String(error.status || '');
  if (status.startsWith('5') || status === '0') return true;
  const msg = String(error.message || '');
  return /timeout|timed out|network|fetch|connection|abort|gateway|502|503|504/i.test(msg);
}

async function queryBatchReceipt<T>(
  client: Pick<SupabaseClient, 'rpc'>,
  batchId: string,
  validate: (data: any) => data is T,
): Promise<{ committed: true; result: T } | { committed: false }> {
  let data: any;
  let error: any;
  try {
    ({ data, error } = await client.rpc('get_mess_batch_receipt', { p_batch_id: batchId }));
  } catch {
    throw new Error(
      'Could not verify whether your previous timed-out save completed. Check your connection and retry.',
    );
  }
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') {
      throw new Error(
        'The database needs the daily-sheet pricing update before pending saves can be reconciled.',
      );
    }
    throw new Error(
      'Could not verify whether your previous timed-out save completed. Retry before saving again.',
    );
  }
  if (!data || typeof data.committed !== 'boolean') {
    throw new Error('Could not verify your previous timed-out save status. Retry reconciliation.');
  }
  if (data.committed) {
    if (!validate(data.result)) {
      throw new Error('Original save completed, but its receipt could not be verified. Refresh data.');
    }
    return { committed: true, result: data.result };
  }
  return { committed: false };
}

export async function reconcilePendingBatch<T = SavedBatch>(
  client: Pick<SupabaseClient, 'rpc'>,
  identity: string,
  kind: PendingBatchKind,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  validate?: (data: any) => data is T,
): Promise<ReconcilePendingResult<T>> {
  if (!identity) return { status: 'none' };
  const key = pendingKey(identity, kind);
  const pending = readPending(key, storage);
  if (!pending || !pending.needsReconcile) return { status: 'none' };

  const guard = (validate || validatorForKind(kind)) as (data: any) => data is T;
  const check = await queryBatchReceipt(client, pending.id, guard);
  clearPending(key, storage);
  if (check.committed) {
    if (check.result && typeof check.result === 'object') {
      reconciledReceipts.add(check.result as object);
    }
    return { status: 'committed', receipt: check.result };
  }
  return { status: 'not_committed', batchId: pending.id };
}

interface GroupedBatchItem {
  ingredient_id: string;
  quantity: number;
  total_cost: number;
  purchase_timing?: PurchaseTiming;
  expected_rate?: number;
}

function groupBatchItems(items: BatchItem[], requireCost: boolean): GroupedBatchItem[] {
  const grouped = new Map<string, GroupedBatchItem>();
  for (const item of items) {
    if (
      !item.ingredientId ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity !== roundQuantity(item.quantity)
    )
      throw new Error('Enter positive quantities with at most three decimal places.');
    if (requireCost && (!Number.isFinite(item.totalCost) || item.totalCost! < 0))
      throw new Error('Enter a valid total cost for each ingredient.');
    const previous = grouped.get(item.ingredientId);
    const nextTiming = item.purchaseTiming || undefined;
    if (previous?.purchase_timing && nextTiming && previous.purchase_timing !== nextTiming) {
      throw new Error('Choose one same-day timing for each ingredient.');
    }
    const mergedTiming = previous?.purchase_timing || nextTiming;
    const expectedRate =
      item.expectedRate != null && Number.isFinite(item.expectedRate)
        ? Math.round(item.expectedRate * 100) / 100
        : previous?.expected_rate;
    const entry: GroupedBatchItem = {
      ingredient_id: item.ingredientId,
      quantity: roundQuantity((previous?.quantity || 0) + item.quantity),
      total_cost: Math.round(((previous?.total_cost || 0) + (item.totalCost || 0)) * 100) / 100,
    };
    if (mergedTiming) entry.purchase_timing = mergedTiming;
    if (expectedRate != null) entry.expected_rate = expectedRate;
    grouped.set(item.ingredientId, entry);
  }
  return [...grouped.values()].sort((a, b) => a.ingredient_id.localeCompare(b.ingredient_id));
}

async function runIdempotentRpc<T>(
  client: Pick<SupabaseClient, 'rpc'>,
  rpcName: string,
  payload: Record<string, unknown>,
  key: string,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined,
  validate: (data: any) => data is T,
): Promise<T> {
  const intentFingerprint = JSON.stringify(stripExpectedRates(payload));
  const ratesFingerprint = JSON.stringify(payload);
  let pending = readPending(key, storage);

  if (pending && pending.needsReconcile) {
    const exactRetry =
      pending.intentFingerprint === intentFingerprint &&
      pending.ratesFingerprint === ratesFingerprint;
    if (!exactRetry) {
      // Reconcile the original timed-out batch ID before allowing any new batch ID.
      const check = await queryBatchReceipt(client, pending.id, validate);
      clearPending(key, storage);
      if (check.committed) {
        if (check.result && typeof check.result === 'object') {
          reconciledReceipts.add(check.result as object);
        }
        return check.result;
      }
      if (pending.ratesFingerprint !== ratesFingerprint) {
        throw new BatchReconfirmRequiredError(
          'Your earlier timed-out save did not go through, and ingredient rates have since changed. Review the updated preview and save again to confirm.',
        );
      }
      pending = undefined;
    }
  }

  if (
    !pending ||
    pending.intentFingerprint !== intentFingerprint ||
    pending.ratesFingerprint !== ratesFingerprint
  ) {
    pending = {
      id: crypto.randomUUID(),
      rpcName,
      intentFingerprint,
      ratesFingerprint,
      needsReconcile: false,
      fingerprint: ratesFingerprint,
    };
  }

  writePending(key, pending, storage);

  let data: any;
  let error: any;
  try {
    ({ data, error } = await client.rpc(rpcName, {
      ...payload,
      p_batch_id: pending.id,
    }));
  } catch (thrown) {
    writePending(key, { ...pending, needsReconcile: true }, storage);
    throw thrown;
  }

  if (error) {
    if (isUncertainRpcError(error)) {
      writePending(key, { ...pending, needsReconcile: true }, storage);
    } else {
      clearPending(key, storage);
    }
    if (error.code === 'PGRST202' || error.code === '42883')
      throw new Error(
        'The database needs the daily-sheet update before entries can be saved. Contact your administrator.',
      );
    throw new Error(
      error.message || 'The save could not be confirmed. Retry this unchanged sheet.',
    );
  }

  if (!validate(data)) {
    writePending(key, { ...pending, needsReconcile: true }, storage);
    throw new Error('The save could not be confirmed. Retry this unchanged sheet.');
  }

  clearPending(key, storage);
  return data;
}

// Retain the same request ID after a failed/ambiguous response. The database can
// return the original receipt on retry instead of deducting the sheet twice.
export async function saveStockBatch(
  client: Pick<SupabaseClient, 'rpc'>,
  batch: StockBatch,
  identity: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): Promise<SavedBatch> {
  if (
    !identity ||
    !isValidDate(batch.usageDate) ||
    batch.usageDate > localDate() ||
    !batch.items.length
  )
    throw new Error('Choose a valid date and enter ingredient quantities.');
  const payload = {
    p_kind: batch.kind,
    p_usage_date: batch.usageDate,
    p_items: groupBatchItems(batch.items, batch.kind === 'purchase'),
    p_meal_type: batch.mealType || null,
    p_vendor: batch.vendor?.trim() || null,
    p_remarks: batch.remarks?.trim() ? batch.remarks.replace(/\n+$/, '') : null,
  };
  return runIdempotentRpc<SavedBatch>(
    client,
    'record_mess_batch',
    payload,
    pendingKey(identity, batch.kind),
    storage,
    isSavedBatch,
  );
}

export async function saveDailyUsageEdit(
  client: Pick<SupabaseClient, 'rpc'>,
  edit: DailyUsageEdit,
  identity: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): Promise<SavedUsageEdit> {
  if (!identity || !isValidDate(edit.usageDate) || edit.usageDate > localDate())
    throw new Error('Choose a valid date before saving changes.');
  const payload = {
    p_usage_date: edit.usageDate,
    p_items: groupBatchItems(edit.items, false),
    p_meal_type: edit.mealType || null,
    p_remarks: edit.remarks?.trim() ? edit.remarks.replace(/\n+$/, '') : null,
    p_reason: edit.reason?.trim() || null,
  };
  return runIdempotentRpc<SavedUsageEdit>(
    client,
    'update_daily_usage',
    payload,
    pendingKey(identity, 'usage_edit'),
    storage,
    isSavedUsageEdit,
  );
}

export async function saveDailyRemarksEdit(
  client: Pick<SupabaseClient, 'rpc'>,
  edit: DailyRemarksSave,
  identity: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): Promise<SavedDailyRemarks> {
  if (!identity || !isValidDate(edit.usageDate) || edit.usageDate > localDate())
    throw new Error('Choose a valid date before saving remarks.');
  const payload = {
    p_usage_date: edit.usageDate,
    p_remarks: edit.remarks.trim() ? edit.remarks.replace(/\n+$/, '') : '',
  };
  return runIdempotentRpc<SavedDailyRemarks>(
    client,
    'save_daily_remarks',
    payload,
    pendingKey(identity, 'daily_remarks'),
    storage,
    isSavedDailyRemarks,
  );
}
