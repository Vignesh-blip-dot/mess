import type { SupabaseClient } from '@supabase/supabase-js';
import { isValidDate, localDate, roundQuantity } from './dailySheet';

export interface BatchItem {
  ingredientId: string;
  quantity: number;
  totalCost?: number;
}
export interface StockBatch {
  kind: 'purchase' | 'usage';
  items: BatchItem[];
  usageDate: string;
  mealType?: string;
  vendor?: string;
  remarks?: string;
}
export interface SavedBatch {
  ingredients: any[];
  transactions: any[];
}
const pendingInMemory = new Map<string, { fingerprint: string; id: string }>();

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
  const grouped = new Map<
    string,
    { ingredient_id: string; quantity: number; total_cost: number }
  >();
  for (const item of batch.items) {
    if (
      !item.ingredientId ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity !== roundQuantity(item.quantity)
    )
      throw new Error('Enter positive quantities with at most three decimal places.');
    if (batch.kind === 'purchase' && (!Number.isFinite(item.totalCost) || item.totalCost! < 0))
      throw new Error('Enter a valid total cost for each ingredient.');
    const previous = grouped.get(item.ingredientId);
    grouped.set(item.ingredientId, {
      ingredient_id: item.ingredientId,
      quantity: roundQuantity((previous?.quantity || 0) + item.quantity),
      total_cost: Math.round(((previous?.total_cost || 0) + (item.totalCost || 0)) * 100) / 100,
    });
  }
  const payload = {
    p_kind: batch.kind,
    p_usage_date: batch.usageDate,
    p_items: [...grouped.values()].sort((a, b) => a.ingredient_id.localeCompare(b.ingredient_id)),
    p_meal_type: batch.mealType || null,
    p_vendor: batch.vendor?.trim() || null,
    p_remarks: batch.remarks?.trim() ? batch.remarks.replace(/\n+$/, '') : null,
  };
  const fingerprint = JSON.stringify(payload);
  const key = `mess_pending_sheet:${identity}:${batch.kind}`;
  let pending = pendingInMemory.get(key);
  try {
    pending = JSON.parse(storage?.getItem(key) || 'null') || pending;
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
  const { data, error } = await client.rpc('record_mess_batch', {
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
  if (
    !data ||
    !Array.isArray(data.ingredients) ||
    !data.ingredients.length ||
    !Array.isArray(data.transactions) ||
    !data.transactions.length
  )
    throw new Error('The save could not be confirmed. Retry this unchanged sheet.');
  pendingInMemory.delete(key);
  try {
    storage?.removeItem(key);
  } catch {
    /* A stale receipt is safe: same ID returns the original result. */
  }
  return data as SavedBatch;
}
