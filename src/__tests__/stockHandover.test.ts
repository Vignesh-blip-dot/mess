import { describe, expect, it } from 'vitest';
import {
  SHEET_ITEMS,
  UNTRACKED_SHEET_KEYS,
  defaultSheetUnit,
} from '../lib/dailySheet';
import {
  buildMonthlyStockHandover,
  formatHandoverQuantity,
  normalizeSupabaseHandoverRecord,
  previousCalendarMonth,
} from '../lib/stockHandover';
import type { Ingredient, StockHandoverRecord } from '../types';

function makeTrackedIngredients(): Ingredient[] {
  return SHEET_ITEMS.map((item, idx) => ({
    ingredient_id: `ing-${item.key}-${idx}`,
    name: item.english,
    name_telugu: item.telugu,
    category: 'provisions',
    unit: defaultSheetUnit(item.key),
    active: true,
    tracks_usage: true,
    current_stock: 999, // High stock value confirms Stock Handover never estimates from current_stock
    current_price: 100,
    conversions:
      item.key === 'cumin'
        ? [{ id: 'conv-1', unit_name: '500g Pack', multiplier: 0.5 }]
        : [],
  }));
}

describe('stock handover calculations', () => {
  it('calculates October 2 kg Leftover + November 10 kg newly issued => November 12 kg Total Handover (Not November Leftover)', () => {
    const ingredients = makeTrackedIngredients();
    const jeera = ingredients.find((i) => i.name === 'Cumin Seeds')!;

    const records: StockHandoverRecord[] = [
      {
        id: 'h-oct-jeera',
        month: '2026-10',
        ingredient_id: jeera.ingredient_id,
        total_handover_quantity: 5,
        leftover_quantity: 2,
        confirmed: true,
      },
      {
        id: 'h-nov-jeera',
        month: '2026-11',
        ingredient_id: jeera.ingredient_id,
        newly_issued_quantity: 10,
        total_handover_quantity: null,
        leftover_quantity: null,
        confirmed: true,
      },
    ];

    const oct = buildMonthlyStockHandover(ingredients, records, '2026-10');
    const octJeera = oct.rows.find((r) => r.englishName === 'Cumin Seeds')!;
    expect(octJeera.totalHandover).toBe(5);
    expect(octJeera.leftover).toBe(2);
    expect(formatHandoverQuantity(octJeera.leftover, octJeera.unit)).toBe('2 kg');

    const nov = buildMonthlyStockHandover(ingredients, records, '2026-11');
    const novJeera = nov.rows.find((r) => r.englishName === 'Cumin Seeds')!;
    expect(novJeera.previousLeftover).toBe(2);
    expect(novJeera.newlyIssued).toBe(10);
    expect(novJeera.totalHandover).toBe(12);
    expect(novJeera.totalSource).toBe('calculated_split');
    expect(novJeera.leftover).toBeNull();
    expect(formatHandoverQuantity(novJeera.totalHandover, novJeera.unit)).toBe('12 kg');
    expect(formatHandoverQuantity(novJeera.leftover, novJeera.unit)).toBe('Not recorded');
  });

  it('distinguishes confirmed 0 from missing ("Not recorded") and handles combined Total Handover when split is unknown', () => {
    const ingredients = makeTrackedIngredients();
    const ragi = ingredients.find((i) => i.name === 'Ragi Flour')!;
    const dal = ingredients.find((i) => i.name === 'Toor Dal')!;
    const oil = ingredients.find((i) => i.name === 'Cooking Oil')!;
    const rice = ingredients.find((i) => i.name === 'Rice')!;
    const sugar = ingredients.find((i) => i.name === 'Sugar')!;

    const records: StockHandoverRecord[] = [
      // Combined Total Handover confirmed directly in Nov, Leftover split unknown
      {
        month: '2026-11',
        ingredient_id: ragi.ingredient_id,
        total_handover_quantity: 18,
        leftover_quantity: null,
        confirmed: true,
      },
      // Confirmed 0 left in Oct + 0 issued in Nov + 0 left in Nov => 0 everywhere, NOT "Not recorded"
      {
        month: '2026-10',
        ingredient_id: dal.ingredient_id,
        leftover_quantity: 0,
        confirmed: true,
      },
      {
        month: '2026-11',
        ingredient_id: dal.ingredient_id,
        newly_issued_quantity: 0,
        leftover_quantity: 0,
        confirmed: true,
      },
      // Missing Oct Leftover + 10 newly issued in Nov => Total Handover stays null ("Not recorded")
      {
        month: '2026-11',
        ingredient_id: oil.ingredient_id,
        newly_issued_quantity: 10,
        confirmed: true,
      },
      // Unconfirmed draft record must never appear
      {
        month: '2026-11',
        ingredient_id: rice.ingredient_id,
        total_handover_quantity: 40,
        leftover_quantity: 12,
        confirmed: false,
      },
    ];

    const nov = buildMonthlyStockHandover(ingredients, records, '2026-11');

    const ragiRow = nov.rows.find((r) => r.englishName === 'Ragi Flour')!;
    expect(ragiRow.totalHandover).toBe(18);
    expect(ragiRow.totalSource).toBe('confirmed_combined');
    expect(ragiRow.leftover).toBeNull();
    expect(formatHandoverQuantity(ragiRow.leftover, ragiRow.unit)).toBe('Not recorded');

    const dalRow = nov.rows.find((r) => r.englishName === 'Toor Dal')!;
    expect(dalRow.totalHandover).toBe(0);
    expect(dalRow.leftover).toBe(0);
    expect(formatHandoverQuantity(dalRow.totalHandover, dalRow.unit)).toBe('0 kg');
    expect(formatHandoverQuantity(dalRow.leftover, dalRow.unit)).toBe('0 kg');

    const oilRow = nov.rows.find((r) => r.englishName === 'Cooking Oil')!;
    expect(oilRow.previousLeftover).toBeNull();
    expect(oilRow.newlyIssued).toBe(10);
    expect(oilRow.totalHandover).toBeNull();

    const riceRow = nov.rows.find((r) => r.englishName === 'Rice')!;
    expect(riceRow.totalHandover).toBeNull();
    expect(riceRow.leftover).toBeNull();

    // Completely unrecorded item must never inherit current_stock (999) or default to 0
    const sugarRow = nov.rows.find((r) => r.englishName === 'Sugar')!;
    expect(sugarRow.totalHandover).toBeNull();
    expect(sugarRow.leftover).toBeNull();
  });

  it('keeps daily-sheet order with Ragi Flour once, jeera once, excludes untracked slots, and reports missing data accurately', () => {
    const ingredients = makeTrackedIngredients();
    const emptyNov = buildMonthlyStockHandover(ingredients, [], '2026-11');

    const expectedOrder = SHEET_ITEMS.filter((s) => !UNTRACKED_SHEET_KEYS.has(s.key)).map(
      (s) => s.english,
    );
    expect(emptyNov.rows.map((r) => r.englishName)).toEqual(expectedOrder);
    expect(emptyNov.rows.filter((r) => r.englishName === 'Cumin Seeds')).toHaveLength(1);
    expect(emptyNov.rows.at(-1)?.englishName).toBe('Ragi Flour');
    expect(emptyNov.rows.some((r) => r.englishName === 'Onions')).toBe(false);
    expect(emptyNov.hasAnyConfirmedData).toBe(false);
    expect(emptyNov.missingSourceDetails.length).toBeGreaterThanOrEqual(2);
    expect(previousCalendarMonth('2026-01')).toBe('2025-12');

    // Verify Supabase row normalizer preserves explicit 0 vs null
    const zeroRow = normalizeSupabaseHandoverRecord({
      month_start: '2026-10-01',
      ingredient_id: 'ing-cumin',
      newly_issued: 0,
      leftover: null,
    });
    expect(zeroRow).toMatchObject({
      month: '2026-10',
      ingredient_id: 'ing-cumin',
      newly_issued_quantity: 0,
      leftover_quantity: null,
      confirmed: true,
    });
  });
});
