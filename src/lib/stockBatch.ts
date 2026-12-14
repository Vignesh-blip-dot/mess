import type { SupabaseClient } from '@supabase/supabase-js';
import { isValidDate, localDate, roundQuantity } from './dailySheet';

export interface BatchItem {
  ingredientId: string;
  quantity: number;
  totalCost?: number;
  expectedRate?: number;
  expectedQuantity?: number;
  purchaseTiming?: import('./dailySheet').PurchaseTiming;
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
const pendingInMemory = new Map<string, { fingerprint: string; id: string }>();

function groupBatchItems(items: BatchItem[], requireCost: boolean, patch = false) {
  const grouped = new Map<
    string,
    { ingredient_id: string; quantity: number; total_cost: number; expected_rate?: number; expected_quantity?: number; purchase_timing?: string }
  >();
  for (const item of items) {
    if (
      !item.ingredientId ||
      !Number.isFinite(item.quantity) ||
      item.quantity < 0 || (!patch && item.quantity === 0) ||
      (patch && (!Number.isFinite(item.expectedQuantity) || item.expectedQuantity! < 0)) ||
      item.quantity !== roundQuantity(item.quantity)
    )
      throw new Error('Enter positive quantities with at most three decimal places.');
    if (requireCost && (!Number.isFinite(item.totalCost) || item.totalCost! < 0))
      throw new Error('Enter a valid total cost for each ingredient.');
    const previous = grouped.get(item.ingredientId);
    if (previous && (patch || previous.expected_rate !== item.expectedRate || previous.purchase_timing !== item.purchaseTiming))
      throw new Error('Review duplicate entries for this ingredient.');
    grouped.set(item.ingredientId, {
      ingredient_id: item.ingredientId,
      ...(item.expectedRate != null && {expected_rate: item.expectedRate}),
      ...(patch && {expected_quantity: item.expectedQuantity}),
      ...(item.purchaseTiming && {purchase_timing: item.purchaseTiming}),
      quantity: roundQuantity((previous?.quantity || 0) + item.quantity),
      total_cost: Math.round(((previous?.total_cost || 0) + (item.totalCost || 0)) * 100) / 100,
    });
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
  // The server excludes preview rates from the canonical intent of a save.
  const fingerprintOf = (value: unknown) =>
    JSON.stringify(value, (key, field) => key === 'expected_rate' ? undefined : field);
  const fingerprint = fingerprintOf(payload);
  let pending = pendingInMemory.get(key);
  try {
    pending = JSON.parse(storage?.getItem(key) || 'null') || pending;
    // Normalize receipts stored by older app versions before comparing them.
    if (pending) pending = { ...pending, fingerprint: fingerprintOf(JSON.parse(pending.fingerprint)) };
  } catch {
    /* Memory still protects retries if storage is unavailable. */
  }
  if (!pending || pending.fingerprint !== fingerprint)
    pending = { fingerprint, id: crypto.randomUUID() };
  pendingInMemory.set(key, pending);
  try {
    storage?.setItem(key, JSON.stringify(pending));
  } catch {
    /* Browser storage may be full. */
  }
  const { data, error } = await client.rpc(rpcName, {
    ...payload,
    p_batch_id: pending.id,
  });
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883')
      throw new Error(
        'The database needs the daily-sheet update before entries can be saved. Contact your administrator.',
      );
    throw new Error(
      error.message || 'The save could not be confirmed. Retry this unchanged sheet.',
    );
  }
  if (!validate(data))
    throw new Error('The save could not be confirmed. Retry this unchanged sheet.');
  pendingInMemory.delete(key);
  try {
    storage?.removeItem(key);
  } catch {
    /* A stale receipt is safe: same ID returns the original result. */
  }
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
    `mess_pending_sheet:${identity}:${batch.kind}`,
    storage,
    (data): data is SavedBatch =>
      Boolean(
        data &&
          Array.isArray(data.ingredients) &&
          data.ingredients.length > 0 &&
          Array.isArray(data.transactions) &&
          data.transactions.length > 0,
      ),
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
  if (!edit.items.length) throw new Error('Select at least one correction.');
  const payload = {
    p_usage_date: edit.usageDate,
    p_items: groupBatchItems(edit.items, false, true),
    p_meal_type: edit.mealType || null,
    p_remarks: edit.remarks?.trim() ? edit.remarks.replace(/\n+$/, '') : null,
    p_reason: edit.reason?.trim() || null,
  };
  return runIdempotentRpc<SavedUsageEdit>(
    client,
    'patch_daily_usage',
    payload,
    `mess_pending_sheet:${identity}:usage_edit`,
    storage,
    (data): data is SavedUsageEdit =>
      Boolean(
        data &&
          Array.isArray(data.ingredients) &&
          Array.isArray(data.transactions) &&
          Array.isArray(data.deleted_ids),
      ),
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
    `mess_pending_sheet:${identity}:daily_remarks`,
    storage,
    (data): data is SavedDailyRemarks =>
      Boolean(data && data.remark && typeof data.remark.usage_date === 'string'),
  );
}
