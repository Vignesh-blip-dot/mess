import { describe, expect, it } from 'vitest';
import {
  SHEET_ITEMS,
  UNTRACKED_SHEET_KEYS,
  defaultSheetUnit,
} from '../lib/dailySheet';
import {
  buildMonthlyStockHandover,
  classifyHandoverFetchError,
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
    expect(octJeera.totalHandover).toBeNull();
    expect(octJeera.leftover).toBe(2);
    expect(formatHandoverQuantity(octJeera.leftover, octJeera.unit)).toBe('2 kg');
    expect(formatHandoverQuantity(octJeera.totalHandover, octJeera.unit)).toBe('Not recorded');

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

  it('requires explicit confirmation, treats explicit 0 as valid 0, never defaults missing/unconfirmed to 0, and requires both split components for Total Handover', () => {
    const ingredients = makeTrackedIngredients();
    const ragi = ingredients.find((i) => i.name === 'Ragi Flour')!;
    const dal = ingredients.find((i) => i.name === 'Toor Dal')!;
    const oil = ingredients.find((i) => i.name === 'Cooking Oil')!;
    const rice = ingredients.find((i) => i.name === 'Rice')!;
    const moong = ingredients.find((i) => i.name === 'Moong Dal')!;
    const sugar = ingredients.find((i) => i.name === 'Sugar')!;

    const records: StockHandoverRecord[] = [
      // Total without both split components must remain Not recorded under strict Total Handover rules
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
      // Explicitly false confirmed draft record must never appear
      {
        month: '2026-10',
        ingredient_id: rice.ingredient_id,
        leftover_quantity: 15,
        confirmed: false,
      },
      {
        month: '2026-11',
        ingredient_id: rice.ingredient_id,
        newly_issued_quantity: 40,
        leftover_quantity: 12,
        confirmed: false,
      },
      // Record with omitted confirmed property must NOT be treated as confirmed
      {
        month: '2026-11',
        ingredient_id: moong.ingredient_id,
        newly_issued_quantity: 5,
        leftover_quantity: 1,
      },
    ];

    const nov = buildMonthlyStockHandover(ingredients, records, '2026-11');

    const ragiRow = nov.rows.find((r) => r.englishName === 'Ragi Flour')!;
    expect(ragiRow.totalHandover).toBeNull();
    expect(ragiRow.totalSource).toBe('missing');
    expect(ragiRow.leftover).toBeNull();

    const dalRow = nov.rows.find((r) => r.englishName === 'Toor Dal')!;
    expect(dalRow.previousLeftover).toBe(0);
    expect(dalRow.newlyIssued).toBe(0);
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
    expect(riceRow.hasUnconfirmedRecords).toBe(true);

    const moongRow = nov.rows.find((r) => r.englishName === 'Moong Dal')!;
    expect(moongRow.newlyIssued).toBeNull();
    expect(moongRow.leftover).toBeNull();
    expect(moongRow.hasUnconfirmedRecords).toBe(true);
    expect(nov.unconfirmedRecordCount).toBe(3);

    // Completely unrecorded item must never inherit current_stock (999) or default to 0
    const sugarRow = nov.rows.find((r) => r.englishName === 'Sugar')!;
    expect(sugarRow.totalHandover).toBeNull();
    expect(sugarRow.leftover).toBeNull();
  });

  it('converts known compatible units including ingredient conversions, flags unknown units without relabeling as kg, and flags conflicting records', () => {
    const ingredients = makeTrackedIngredients();
    const jeera = ingredients.find((i) => i.name === 'Cumin Seeds')!;
    const wheat = ingredients.find((i) => i.name === 'Wheat Flour')!;
    const gram = ingredients.find((i) => i.name === 'Gram Flour')!;
    const toorDal = ingredients.find((i) => i.name === 'Toor Dal')!;

    const records: StockHandoverRecord[] = [
      // Compatible metric + ingredient conversion: 2000 g (= 2 kg) + 20 x '500g Pack' (= 10 kg) => 12 kg
      {
        month: '2026-10',
        ingredient_id: jeera.ingredient_id,
        leftover_quantity: 2000,
        unit: 'g',
        confirmed: true,
      },
      {
        month: '2026-11',
        ingredient_id: jeera.ingredient_id,
        newly_issued_quantity: 20,
        unit: '500g Pack',
        leftover_quantity: 500,
        confirmed: true,
      },
      // Unknown unit 'box' for Wheat Flour (expected kg): MUST NOT relabel as kg
      {
        month: '2026-10',
        ingredient_id: wheat.ingredient_id,
        leftover_quantity: 2,
        unit: 'box',
        confirmed: true,
      },
      {
        month: '2026-11',
        ingredient_id: wheat.ingredient_id,
        newly_issued_quantity: 10,
        unit: 'kg',
        confirmed: true,
      },
      // Conflicting confirmed records for Gram Flour in 2026-11
      {
        id: 'dup-1',
        month: '2026-10',
        ingredient_id: gram.ingredient_id,
        leftover_quantity: 3,
        unit: 'kg',
        confirmed: true,
      },
      {
        id: 'dup-2',
        month: '2026-11',
        ingredient_id: gram.ingredient_id,
        newly_issued_quantity: 5,
        unit: 'kg',
        confirmed: true,
      },
      {
        id: 'dup-3',
        month: '2026-11',
        ingredient_id: gram.ingredient_id,
        newly_issued_quantity: 9,
        unit: 'kg',
        confirmed: true,
      },
      // Stored total_handover_quantity contradicting split 1 + 4 (= 5 vs 12)
      {
        month: '2026-10',
        ingredient_id: toorDal.ingredient_id,
        leftover_quantity: 1,
        unit: 'kg',
        confirmed: true,
      },
      {
        month: '2026-11',
        ingredient_id: toorDal.ingredient_id,
        newly_issued_quantity: 4,
        total_handover_quantity: 12,
        unit: 'kg',
        confirmed: true,
      },
    ];

    const nov = buildMonthlyStockHandover(ingredients, records, '2026-11');

    const jeeraRow = nov.rows.find((r) => r.englishName === 'Cumin Seeds')!;
    expect(jeeraRow.previousLeftover).toBe(2);
    expect(jeeraRow.newlyIssued).toBe(10);
    expect(jeeraRow.totalHandover).toBe(12);
    expect(jeeraRow.leftover).toBe(250);
    expect(jeeraRow.issues).toEqual([]);

    const wheatRow = nov.rows.find((r) => r.englishName === 'Wheat Flour')!;
    expect(wheatRow.previousLeftover).toBeNull();
    expect(wheatRow.newlyIssued).toBe(10);
    expect(wheatRow.totalHandover).toBeNull();
    expect(wheatRow.totalSource).toBe('flagged');
    expect(wheatRow.hasUnitIssue).toBe(true);
    expect(wheatRow.issues[0]).toMatch(/Incompatible unit "box"/);

    const gramRow = nov.rows.find((r) => r.englishName === 'Gram Flour')!;
    expect(gramRow.newlyIssued).toBeNull();
    expect(gramRow.totalHandover).toBeNull();
    expect(gramRow.isConflicted).toBe(true);
    expect(gramRow.totalSource).toBe('flagged');
    expect(gramRow.issues[0]).toMatch(/Conflicting confirmed/);

    const dalRow = nov.rows.find((r) => r.englishName === 'Toor Dal')!;
    expect(dalRow.totalHandover).toBeNull();
    expect(dalRow.isConflicted).toBe(true);
    expect(dalRow.totalSource).toBe('flagged');
    expect(nov.flaggedCount).toBe(3);
  });

  it('keeps daily-sheet order with Ragi Flour once, jeera once, excludes untracked slots, and classifies source errors cleanly', () => {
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

    // Verify Supabase row normalizer preserves explicit 0 vs null and requires confirmed === true
    const zeroUnconfirmedRow = normalizeSupabaseHandoverRecord({
      month_start: '2026-10-01',
      ingredient_id: 'ing-cumin',
      newly_issued: 0,
      leftover: null,
    });
    expect(zeroUnconfirmedRow).toMatchObject({
      month: '2026-10',
      ingredient_id: 'ing-cumin',
      newly_issued_quantity: 0,
      leftover_quantity: null,
      confirmed: false,
    });

    const explicitConfirmedRow = normalizeSupabaseHandoverRecord({
      month_start: '2026-10-01',
      ingredient_id: 'ing-cumin',
      newly_issued: 0,
      leftover: 2,
      confirmed: true,
    });
    expect(explicitConfirmedRow?.confirmed).toBe(true);
    expect(explicitConfirmedRow?.leftover_quantity).toBe(2);

    // Source error classifier distinctions
    expect(
      classifyHandoverFetchError({ code: 'PGRST205', status: 404, message: "Could not find the table 'public.stock_handovers'" }).status,
    ).toBe('unavailable');
    expect(
      classifyHandoverFetchError({ code: '42501', status: 403, message: 'permission denied for table stock_handovers' }).status,
    ).toBe('denied');
    expect(
      classifyHandoverFetchError(new Error('Failed to fetch')).status,
    ).toBe('error');
  });
});
