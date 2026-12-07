import type { Ingredient, StockHandoverRecord } from '../types';
import {
  defaultSheetUnit,
  isValidDate,
  matchSheetItem,
  roundQuantity,
  SHEET_ITEMS,
  toBaseQuantity,
  trackedSheetIngredients,
  UNTRACKED_SHEET_KEYS,
} from './dailySheet';

export interface StockHandoverRow {
  key: string;
  ingredientId: string;
  teluguName: string;
  englishName: string;
  unit: string;
  /** Previous month's confirmed end-of-month Leftover (`null` if missing). */
  previousLeftover: number | null;
  /** Confirmed stock newly issued for the start of the selected month (`null` if missing). */
  newlyIssued: number | null;
  /** Directly confirmed combined Total Handover when split is unknown/overridden (`null` if missing). */
  confirmedTotalHandover: number | null;
  /**
   * Selected month's Total Handover at month start:
   * previousLeftover + newlyIssued when both are confirmed, or confirmedTotalHandover if explicitly recorded.
   * Never guesses `0` when an input is missing.
   */
  totalHandover: number | null;
  /** Remaining quantity on the last day from THIS month's Total Handover (`null` if missing). */
  leftover: number | null;
  totalSource: 'calculated_split' | 'confirmed_combined' | 'missing';
}

export interface MonthlyStockHandoverSummary {
  month: string;
  previousMonth: string;
  monthLabel: string;
  rows: StockHandoverRow[];
  confirmedTotalCount: number;
  confirmedLeftoverCount: number;
  hasAnyConfirmedData: boolean;
  missingSourceDetails: string[];
}

const SHEET_ORDER = new Map(SHEET_ITEMS.map((item, idx) => [item.key, idx]));

/**
 * Normalizes a stored month/date string (`YYYY-MM` or `YYYY-MM-DD`) into `YYYY-MM`,
 * returning `null` if invalid.
 */
export function normalizeHandoverMonth(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    const [, m] = trimmed.split('-').map(Number);
    return m >= 1 && m <= 12 ? trimmed : null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && isValidDate(trimmed)) {
    return trimmed.slice(0, 7);
  }
  return null;
}

/**
 * Returns the previous calendar month (`YYYY-MM`) for a valid `YYYY-MM` month string.
 */
export function previousCalendarMonth(monthStr: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) {
    throw new Error(`Invalid month "${monthStr}". Expected YYYY-MM.`);
  }
  const [year, month] = monthStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Parses a confirmed numeric handover figure. Explicitly distinguishes `0` from `null`/missing.
 */
export function parseConfirmedQuantity(
  value: unknown,
  fromUnit: string | null | undefined,
  targetIngredient: Ingredient,
): number | null {
  if (value == null || value === '') return null;
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || num < 0) return null;
  const sourceUnit = (fromUnit || '').trim();
  if (!sourceUnit || sourceUnit.toLowerCase() === targetIngredient.unit.trim().toLowerCase()) {
    return roundQuantity(num);
  }
  const converted = toBaseQuantity(num, sourceUnit, targetIngredient);
  return converted != null ? roundQuantity(converted) : roundQuantity(num);
}

/**
 * Formats a recorded handover number in display unit, or returns `'Not recorded'` when null.
 * Preserves numeric `0` explicitly whenever `0` was recorded.
 */
export function formatHandoverQuantity(value: number | null, unit: string): string {
  if (value === null) return 'Not recorded';
  const formatted = Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
  return unit ? `${formatted} ${unit}` : formatted;
}

/**
 * Maps a raw database/API row into a `StockHandoverRecord` without estimating or filling missing values.
 */
export function normalizeSupabaseHandoverRecord(row: any): StockHandoverRecord | null {
  const month = normalizeHandoverMonth(row?.month ?? row?.handover_month ?? row?.month_start);
  const ingId = String(row?.ingredient_id || row?.item_id || '').trim();
  if (!month || !ingId) return null;

  const parseRawNum = (v: unknown): number | null => {
    if (v == null || v === '') return null;
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    return Number.isFinite(n) && n >= 0 ? roundQuantity(n) : null;
  };

  return {
    id: row.id ? String(row.id) : undefined,
    month,
    ingredient_id: ingId,
    ingredient_name: row.ingredient_name ?? row.name ?? null,
    newly_issued_quantity: parseRawNum(row.newly_issued_quantity ?? row.newly_issued),
    total_handover_quantity: parseRawNum(row.total_handover_quantity ?? row.total_handover),
    leftover_quantity: parseRawNum(row.leftover_quantity ?? row.leftover),
    unit: row.unit || null,
    confirmed: row.confirmed !== false,
    confirmed_at: row.confirmed_at ?? null,
    confirmed_by: row.confirmed_by ?? null,
    notes: row.notes ?? null,
  };
}

/**
 * Builds read-only monthly Stock Handover data strictly from confirmed handover records.
 * Never estimates Leftover from current stock, never infers which delivery was used, and
 * never counts mid-month purchases/top-ups or unconfirmed entries.
 */
export function buildMonthlyStockHandover(
  ingredients: Ingredient[],
  handoverRecords: StockHandoverRecord[],
  monthStr: string,
): MonthlyStockHandoverSummary {
  const normalizedMonth = normalizeHandoverMonth(monthStr);
  if (!normalizedMonth) {
    throw new Error(`Invalid handover month "${monthStr}". Expected YYYY-MM.`);
  }
  const prevMonth = previousCalendarMonth(normalizedMonth);
  const [year, month] = normalizedMonth.split('-').map(Number);
  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  // Always preserve daily-sheet ingredient order, including Ragi Flour, with Cumin Seeds once.
  const trackedBindings = trackedSheetIngredients(ingredients)
    .map((ing) => {
      const slot = matchSheetItem(ing);
      return slot ? { slot, ing, order: SHEET_ORDER.get(slot.key) ?? Number.MAX_SAFE_INTEGER } : null;
    })
    .filter(
      (pair): pair is { slot: NonNullable<ReturnType<typeof matchSheetItem>>; ing: Ingredient; order: number } =>
        Boolean(pair && !UNTRACKED_SHEET_KEYS.has(pair.slot.key)),
    )
    .sort((a, b) => a.order - b.order);

  // Fallback to canonical SHEET_ITEMS definitions if ingredients are empty (e.g. unloaded screen).
  const displayItems =
    trackedBindings.length > 0
      ? trackedBindings
      : SHEET_ITEMS.filter((slot) => !UNTRACKED_SHEET_KEYS.has(slot.key)).map((slot, order) => ({
          slot,
          ing: {
            ingredient_id: `slot:${slot.key}`,
            name: slot.english,
            name_telugu: slot.telugu,
            category: 'provisions' as const,
            unit: defaultSheetUnit(slot.key),
            tracks_usage: true,
            active: true,
            current_stock: 0,
            current_price: 0,
            conversions: [],
          },
          order,
        }));

  const keyByIngredientId = new Map<string, string>();
  const targetIngByKey = new Map<string, Ingredient>();
  for (const { slot, ing } of displayItems) {
    keyByIngredientId.set(ing.ingredient_id, slot.key);
    targetIngByKey.set(slot.key, ing);
  }
  for (const ing of ingredients) {
    const slot = matchSheetItem(ing);
    if (slot && !UNTRACKED_SHEET_KEYS.has(slot.key) && targetIngByKey.has(slot.key)) {
      keyByIngredientId.set(ing.ingredient_id, slot.key);
    }
  }

  // Index confirmed records by (month, canonicalKey). Only confirmed records count.
  const recordByMonthAndKey = new Map<string, StockHandoverRecord>();
  for (const rec of handoverRecords) {
    if (rec.confirmed === false) continue;
    const recMonth = normalizeHandoverMonth(rec.month);
    if (recMonth !== normalizedMonth && recMonth !== prevMonth) continue;
    let key = keyByIngredientId.get(rec.ingredient_id);
    if (!key && rec.ingredient_name) {
      const slot = matchSheetItem({ name: rec.ingredient_name });
      if (slot && !UNTRACKED_SHEET_KEYS.has(slot.key)) {
        key = slot.key;
      }
    }
    if (!key) continue;
    recordByMonthAndKey.set(`${recMonth}:${key}`, rec);
  }

  const rows: StockHandoverRow[] = displayItems.map(({ slot, ing }) => {
    const prevRec = recordByMonthAndKey.get(`${prevMonth}:${slot.key}`);
    const currRec = recordByMonthAndKey.get(`${normalizedMonth}:${slot.key}`);

    const previousLeftover = prevRec
      ? parseConfirmedQuantity(prevRec.leftover_quantity, prevRec.unit, ing)
      : null;
    const newlyIssued = currRec
      ? parseConfirmedQuantity(currRec.newly_issued_quantity, currRec.unit, ing)
      : null;
    const confirmedTotalHandover = currRec
      ? parseConfirmedQuantity(currRec.total_handover_quantity, currRec.unit, ing)
      : null;
    const leftover = currRec
      ? parseConfirmedQuantity(currRec.leftover_quantity, currRec.unit, ing)
      : null;

    let totalHandover: number | null = null;
    let totalSource: StockHandoverRow['totalSource'] = 'missing';
    if (previousLeftover !== null && newlyIssued !== null) {
      totalHandover = roundQuantity(previousLeftover + newlyIssued);
      totalSource = 'calculated_split';
    } else if (confirmedTotalHandover !== null) {
      totalHandover = confirmedTotalHandover;
      totalSource = 'confirmed_combined';
    }

    return {
      key: slot.key,
      ingredientId: ing.ingredient_id,
      teluguName: (ing.name_telugu || slot.telugu || '').trim(),
      englishName: (ing.name || slot.english).trim(),
      unit: ing.unit.trim(),
      previousLeftover,
      newlyIssued,
      confirmedTotalHandover,
      totalHandover,
      leftover,
      totalSource,
    };
  });

  const confirmedTotalCount = rows.filter((r) => r.totalHandover !== null).length;
  const confirmedLeftoverCount = rows.filter((r) => r.leftover !== null).length;
  const hasAnyConfirmedData = rows.some(
    (r) =>
      r.totalHandover !== null ||
      r.leftover !== null ||
      r.previousLeftover !== null ||
      r.newlyIssued !== null,
  );

  const missingSourceDetails: string[] = [];
  if (confirmedTotalCount === 0) {
    missingSourceDetails.push(
      `Confirmed handover receipts for ${monthLabel} (start-of-month newly issued quantities or combined Total Handover, plus ${prevMonth} month-end Leftover) are missing.`,
    );
  } else if (confirmedTotalCount < rows.length) {
    missingSourceDetails.push(
      `${rows.length - confirmedTotalCount} ingredient(s) are missing a confirmed start-of-month Total Handover or previous-month Leftover split for ${monthLabel}.`,
    );
  }
  if (confirmedLeftoverCount === 0) {
    missingSourceDetails.push(
      `Confirmed month-end Leftover figures for ${monthLabel} are missing (not estimated from current stock or mid-month deliveries).`,
    );
  } else if (confirmedLeftoverCount < rows.length) {
    missingSourceDetails.push(
      `${rows.length - confirmedLeftoverCount} ingredient(s) do not yet have a confirmed month-end Leftover count for ${monthLabel}.`,
    );
  }

  return {
    month: normalizedMonth,
    previousMonth: prevMonth,
    monthLabel,
    rows,
    confirmedTotalCount,
    confirmedLeftoverCount,
    hasAnyConfirmedData,
    missingSourceDetails,
  };
}
