import type {
  HandoverLoadState,
  Ingredient,
  StockHandoverRecord,
} from '../types';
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
  /** Previous month's confirmed end-of-month Leftover (`null` if missing or flagged). */
  previousLeftover: number | null;
  /** Confirmed stock newly issued for the start of the selected month (`null` if missing or flagged). */
  newlyIssued: number | null;
  /**
   * Selected month's Total Handover at month start:
   * previousLeftover + newlyIssued strictly when BOTH components are explicitly confirmed and valid.
   * Never falls back to `0` or an unsplit figure when either component is missing or invalid.
   */
  totalHandover: number | null;
  /** Remaining quantity on the last day from THIS month's Total Handover (`null` if missing or flagged). */
  leftover: number | null;
  totalSource: 'calculated_split' | 'flagged' | 'missing';
  issues: string[];
  isConflicted: boolean;
  hasUnitIssue: boolean;
  hasUnconfirmedRecords: boolean;
}

export interface MonthlyStockHandoverSummary {
  month: string;
  previousMonth: string;
  monthLabel: string;
  rows: StockHandoverRow[];
  confirmedTotalCount: number;
  confirmedLeftoverCount: number;
  flaggedCount: number;
  unconfirmedRecordCount: number;
  hasAnyConfirmedData: boolean;
  missingSourceDetails: string[];
}

export interface ParsedHandoverQuantity {
  value: number | null;
  issue: string | null;
  isUnitError: boolean;
}

const SHEET_ORDER = new Map(SHEET_ITEMS.map((item, idx) => [item.key, idx]));

/**
 * Classifies read-only `stock_handovers` query errors into actionable load states so
 * empty reads, missing tables, permission denials, and network failures are distinct.
 */
export function classifyHandoverFetchError(
  err: unknown,
  checkedAt = new Date().toISOString(),
): HandoverLoadState {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const code = String(errObj.code ?? '').trim().toUpperCase();
  const status = Number(errObj.status ?? errObj.statusCode ?? 0);
  const rawMessage =
    typeof err === 'string'
      ? err
      : String(errObj.message ?? errObj.details ?? errObj.hint ?? '').trim();

  if (
    status === 404 ||
    code === 'PGRST205' ||
    code === '42P01' ||
    /could not find.*stock_handovers/i.test(rawMessage) ||
    /relation .*stock_handovers.*does not exist/i.test(rawMessage) ||
    /table .*stock_handovers.*does not exist/i.test(rawMessage)
  ) {
    return {
      status: 'unavailable',
      message:
        'Confirmed handover source table (public.stock_handovers) is not present in this database. Apply the non-destructive Stock Handover SQL migration before expecting handover records.',
      checkedAt,
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    code === '42501' ||
    /permission denied/i.test(rawMessage) ||
    /row-level security/i.test(rawMessage) ||
    /not authorized/i.test(rawMessage) ||
    /jwt/i.test(rawMessage)
  ) {
    return {
      status: 'denied',
      message:
        'Permission denied while reading public.stock_handovers. Verify that authenticated mess accounts have read-only SELECT access.',
      checkedAt,
    };
  }

  return {
    status: 'error',
    message: rawMessage
      ? `Could not load confirmed Stock Handover records (${rawMessage}).`
      : 'Could not load confirmed Stock Handover records due to a fetch error.',
    checkedAt,
  };
}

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
 * Parses a confirmed numeric handover figure and converts only between known compatible units
 * (including ingredient-specific pack conversions). Unknown/incompatible units are flagged instead
 * of relabeling as the ingredient's base unit, and explicit `0` is preserved distinctly from missing.
 */
export function parseConfirmedQuantity(
  value: unknown,
  fromUnit: string | null | undefined,
  targetIngredient: Ingredient,
): ParsedHandoverQuantity {
  if (value == null || value === '') {
    return { value: null, issue: null, isUnitError: false };
  }
  if (typeof value === 'boolean') {
    return {
      value: null,
      issue: `Invalid handover quantity for ${targetIngredient.name}`,
      isUnitError: false,
    };
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || num < 0) {
    return {
      value: null,
      issue: `Invalid negative or non-numeric handover quantity (${String(value)})`,
      isUnitError: false,
    };
  }
  const sourceUnit = fromUnit == null ? '' : String(fromUnit).trim();
  if (!sourceUnit || sourceUnit.toLowerCase() === targetIngredient.unit.trim().toLowerCase()) {
    return { value: roundQuantity(num), issue: null, isUnitError: false };
  }
  const converted = toBaseQuantity(num, sourceUnit, targetIngredient);
  if (converted == null) {
    return {
      value: null,
      issue: `Incompatible unit "${sourceUnit}" for ${targetIngredient.name} (expected ${targetIngredient.unit})`,
      isUnitError: true,
    };
  }
  return { value: roundQuantity(converted), issue: null, isUnitError: false };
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
 * Maps a raw database/API row into a `StockHandoverRecord` requiring explicit `confirmed === true`
 * and never estimating or filling missing values.
 */
export function normalizeSupabaseHandoverRecord(row: any): StockHandoverRecord | null {
  const month = normalizeHandoverMonth(row?.month ?? row?.handover_month ?? row?.month_start);
  const ingId = String(row?.ingredient_id || row?.item_id || '').trim();
  if (!month || !ingId) return null;

  const parseRawNum = (v: unknown): number | null => {
    if (v == null || v === '' || typeof v === 'boolean') return null;
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    return Number.isFinite(n) && n >= 0 ? roundQuantity(n) : null;
  };

  const rawUnit = row?.unit;
  return {
    id: row.id ? String(row.id) : undefined,
    month,
    ingredient_id: ingId,
    ingredient_name: row.ingredient_name ?? row.name ?? null,
    newly_issued_quantity: parseRawNum(row.newly_issued_quantity ?? row.newly_issued),
    total_handover_quantity: parseRawNum(row.total_handover_quantity ?? row.total_handover),
    leftover_quantity: parseRawNum(row.leftover_quantity ?? row.leftover),
    unit: typeof rawUnit === 'string' && rawUnit.trim() ? rawUnit.trim() : null,
    confirmed: row?.confirmed === true,
    confirmed_at: row.confirmed_at ?? null,
    confirmed_by: row.confirmed_by ?? null,
    notes: row.notes ?? null,
  };
}

interface PeriodHandoverResolution {
  leftover: number | null;
  newlyIssued: number | null;
  combinedTotal: number | null;
  issues: string[];
  isConflicted: boolean;
  hasUnitIssue: boolean;
}

function resolvePeriodRecords(
  records: StockHandoverRecord[],
  periodMonth: string,
  targetIng: Ingredient,
): PeriodHandoverResolution {
  const empty: PeriodHandoverResolution = {
    leftover: null,
    newlyIssued: null,
    combinedTotal: null,
    issues: [],
    isConflicted: false,
    hasUnitIssue: false,
  };
  if (records.length === 0) return empty;

  const issues: string[] = [];
  let isConflicted = false;
  let hasUnitIssue = false;

  const resolveField = (
    selector: (rec: StockHandoverRecord) => unknown,
    label: string,
  ): number | null => {
    const parsedValues: number[] = [];
    let fieldFailed = false;

    for (const rec of records) {
      const raw = selector(rec);
      if (raw == null || raw === '') continue;
      const parsed = parseConfirmedQuantity(raw, rec.unit, targetIng);
      if (parsed.issue) {
        fieldFailed = true;
        if (parsed.isUnitError) hasUnitIssue = true;
        const msg = `${label} (${periodMonth}): ${parsed.issue}`;
        if (!issues.includes(msg)) issues.push(msg);
      } else if (parsed.value !== null) {
        parsedValues.push(parsed.value);
      }
    }

    if (fieldFailed) return null;
    if (parsedValues.length === 0) return null;

    const first = parsedValues[0];
    const disagrees = parsedValues.some((v) => Math.abs(v - first) > 0.001);
    if (disagrees) {
      isConflicted = true;
      const distinctLabels = [...new Set(parsedValues.map((v) => formatHandoverQuantity(v, targetIng.unit)))];
      issues.push(
        `Conflicting confirmed ${label} records in ${periodMonth}: ${distinctLabels.join(' vs ')}`,
      );
      return null;
    }

    // Multiple confirmed records specifying the same field when total record set conflicts are caught below.
    return first;
  };

  let leftover = resolveField((r) => r.leftover_quantity, 'Leftover');
  let newlyIssued = resolveField((r) => r.newly_issued_quantity, 'Newly Issued');
  let combinedTotal = resolveField((r) => r.total_handover_quantity, 'Stored Total Handover');

  // If multiple confirmed rows exist for the same (month, ingredient) and any numeric values differ
  // or create ambiguity (e.g., two duplicate confirmed entries for the same period), refuse to cherry-pick.
  if (records.length > 1) {
    const signatures = records.map((rec) =>
      [
        rec.newly_issued_quantity ?? 'null',
        rec.total_handover_quantity ?? 'null',
        rec.leftover_quantity ?? 'null',
        (rec.unit ?? targetIng.unit).toLowerCase(),
      ].join('|'),
    );
    if (new Set(signatures).size > 1) {
      isConflicted = true;
      const msg = `Multiple conflicting confirmed handover records found for ${periodMonth}`;
      if (!issues.includes(msg)) issues.push(msg);
      leftover = null;
      newlyIssued = null;
      combinedTotal = null;
    }
  }

  return {
    leftover,
    newlyIssued,
    combinedTotal,
    issues,
    isConflicted,
    hasUnitIssue,
  };
}

/**
 * Builds read-only monthly Stock Handover data strictly from explicitly confirmed handover records.
 * Never treats missing/unconfirmed records as zero, never guesses unknown units as `kg`,
 * flags conflicting records instead of overwriting, and shows Total Handover ONLY when both
 * previous month's Leftover and the selected month's Newly Issued opening stock are known and valid.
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

  // Group ALL explicitly confirmed records by `(month, canonicalKey)`.
  const confirmedByMonthAndKey = new Map<string, StockHandoverRecord[]>();
  const unconfirmedKeys = new Set<string>();
  let unconfirmedRecordCount = 0;

  for (const rec of handoverRecords) {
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

    if (rec.confirmed !== true) {
      unconfirmedRecordCount += 1;
      unconfirmedKeys.add(key);
      continue;
    }

    const bucketKey = `${recMonth}:${key}`;
    const existing = confirmedByMonthAndKey.get(bucketKey);
    if (existing) {
      existing.push(rec);
    } else {
      confirmedByMonthAndKey.set(bucketKey, [rec]);
    }
  }

  const rows: StockHandoverRow[] = displayItems.map(({ slot, ing }) => {
    const prevRecs = confirmedByMonthAndKey.get(`${prevMonth}:${slot.key}`) || [];
    const currRecs = confirmedByMonthAndKey.get(`${normalizedMonth}:${slot.key}`) || [];

    const prevRes = resolvePeriodRecords(prevRecs, prevMonth, ing);
    const currRes = resolvePeriodRecords(currRecs, normalizedMonth, ing);

    const issues = [...prevRes.issues, ...currRes.issues];
    let isConflicted = prevRes.isConflicted || currRes.isConflicted;
    const hasUnitIssue = prevRes.hasUnitIssue || currRes.hasUnitIssue;

    const previousLeftover = prevRes.leftover;
    const newlyIssued = currRes.newlyIssued;
    const leftover = currRes.leftover;

    let totalHandover: number | null = null;
    let totalSource: StockHandoverRow['totalSource'] = 'missing';

    if (
      !prevRes.isConflicted &&
      !currRes.isConflicted &&
      !prevRes.hasUnitIssue &&
      !currRes.hasUnitIssue &&
      previousLeftover !== null &&
      newlyIssued !== null
    ) {
      const calculatedTotal = roundQuantity(previousLeftover + newlyIssued);
      if (
        currRes.combinedTotal !== null &&
        Math.abs(currRes.combinedTotal - calculatedTotal) > 0.001
      ) {
        isConflicted = true;
        issues.push(
          `Stored Total Handover (${formatHandoverQuantity(currRes.combinedTotal, ing.unit)}) conflicts with ${prevMonth} Leftover + ${normalizedMonth} Newly Issued (${formatHandoverQuantity(calculatedTotal, ing.unit)})`,
        );
        totalSource = 'flagged';
      } else {
        totalHandover = calculatedTotal;
        totalSource = 'calculated_split';
      }
    } else if (issues.length > 0 || isConflicted || hasUnitIssue) {
      totalSource = 'flagged';
    }

    return {
      key: slot.key,
      ingredientId: ing.ingredient_id,
      teluguName: (ing.name_telugu || slot.telugu || '').trim(),
      englishName: (ing.name || slot.english).trim(),
      unit: ing.unit.trim(),
      previousLeftover,
      newlyIssued,
      totalHandover,
      leftover,
      totalSource,
      issues,
      isConflicted,
      hasUnitIssue,
      hasUnconfirmedRecords: unconfirmedKeys.has(slot.key),
    };
  });

  const confirmedTotalCount = rows.filter((r) => r.totalHandover !== null).length;
  const confirmedLeftoverCount = rows.filter((r) => r.leftover !== null).length;
  const flaggedCount = rows.filter((r) => r.issues.length > 0).length;
  const hasAnyConfirmedData = rows.some(
    (r) =>
      r.totalHandover !== null ||
      r.leftover !== null ||
      r.previousLeftover !== null ||
      r.newlyIssued !== null ||
      r.issues.length > 0,
  );

  const missingSourceDetails: string[] = [];
  if (confirmedTotalCount === 0) {
    missingSourceDetails.push(
      `Both ${prevMonth} confirmed month-end Leftover and ${normalizedMonth} start-of-month Newly Issued quantities are needed before Total Handover can be shown for ${monthLabel}.`,
    );
  } else if (confirmedTotalCount < rows.length) {
    missingSourceDetails.push(
      `${rows.length - confirmedTotalCount} ingredient(s) are missing a confirmed split (${prevMonth} Leftover + ${normalizedMonth} Newly Issued) for ${monthLabel}.`,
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
  if (unconfirmedRecordCount > 0) {
    missingSourceDetails.push(
      `${unconfirmedRecordCount} unconfirmed handover record(s) were ignored until explicitly confirmed.`,
    );
  }
  if (flaggedCount > 0) {
    missingSourceDetails.push(
      `${flaggedCount} ingredient(s) have flagged unit mismatches or conflicting confirmed records.`,
    );
  }

  return {
    month: normalizedMonth,
    previousMonth: prevMonth,
    monthLabel,
    rows,
    confirmedTotalCount,
    confirmedLeftoverCount,
    flaggedCount,
    unconfirmedRecordCount,
    hasAnyConfirmedData,
    missingSourceDetails,
  };
}
