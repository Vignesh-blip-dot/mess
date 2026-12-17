import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { normalizeSupabaseTransaction } from '../context/AppContext';
import {
  SHEET_ITEMS,
  UNTRACKED_SHEET_KEYS,
  defaultSheetUnit,
} from '../lib/dailySheet';
import {
  createMonthlyConsumptionWorkbookBuffer,
  transactionUsageDateIST,
  usageQuantityInDisplayUnit,
} from '../lib/monthlyConsumptionExport';
import type { Ingredient, StockTransaction } from '../types';

function makeFullTrackedIngredients(): Ingredient[] {
  return SHEET_ITEMS.map((item, idx) => ({
    ingredient_id: `ing-${item.key}-${idx}`,
    name: item.english,
    name_telugu: item.telugu,
    category: 'provisions',
    unit: defaultSheetUnit(item.key),
    active: true,
    tracks_usage: true,
    current_stock: 100,
    current_price: 999, // High current price to confirm export uses saved txn costs, never current_price
    conversions:
      item.key === 'gram-flour'
        ? [{ id: 'c1', unit_name: '25 kg Bag', multiplier: 25 }]
        : [],
  }));
}

describe('monthly consumption .xlsx export', () => {
  it('exports tracked ingredients in daily-sheet order with Ragi once, no duplicate jeera, no untracked slots, mid-month rate changes, corrections, IST dates, unit conversions, and matching tabs', async () => {
    const ingredients = makeFullTrackedIngredients();
    const ragi = ingredients.find((i) => i.name === 'Ragi Flour')!;
    const toor = ingredients.find((i) => i.name === 'Toor Dal')!;
    const jeera = ingredients.find((i) => i.name === 'Cumin Seeds')!;
    const gram = ingredients.find((i) => i.name === 'Gram Flour')!;
    const rice = ingredients.find((i) => i.name === 'Rice')!;
    const onions = ingredients.find((i) => i.name === 'Onions')!;
    const dalda = ingredients.find((i) => i.name === 'Vanaspati')!;

    // Seed transactions matching every rule in Nov 2026:
    const transactions: StockTransaction[] = [
      // 1) Toor Dal: 5 kg @ ₹100/kg on Nov 5 (Breakfast) + 3 kg @ ₹120/kg on Nov 18 => 8 kg, ₹860 (ignoring ₹999 current_price)
      {
        id: 't-toor-1',
        ingredient_id: toor.ingredient_id,
        txn_type: 'usage',
        quantity: -5,
        unit_price: 100,
        total_cost: 500,
        usage_date: '2026-11-05',
        meal_type: 'breakfast',
        created_at: '2026-11-05T03:00:00Z',
        created_by: 'u1',
      },
      {
        id: 't-toor-2',
        ingredient_id: toor.ingredient_id,
        txn_type: 'usage',
        quantity: -3,
        unit_price: 120,
        total_cost: 360,
        usage_date: '2026-11-18',
        meal_type: 'lunch',
        created_at: '2026-11-18T08:00:00Z',
        created_by: 'u1',
      },
      // 2) Ragi Flour: usage_date '2026-11-03' even though created on Nov 20 (already corrected 5 -> 3 kg @ ₹40/kg = ₹120)
      {
        id: 't-ragi-corrected',
        ingredient_id: ragi.ingredient_id,
        txn_type: 'usage',
        quantity: -3,
        unit_price: 40,
        total_cost: 120,
        usage_date: '2026-11-03',
        meal_type: null,
        reason: 'Ragi - 99',
        created_at: '2026-11-20T10:00:00Z',
        created_by: 'u1',
      },
      // 3) Jeera: usage_date omitted, created_at '2026-11-10T20:00:00Z' == 2026-11-11 01:30 IST -> must land on 11 Nov!
      {
        id: 't-jeera-ist',
        ingredient_id: jeera.ingredient_id,
        txn_type: 'usage',
        quantity: -1.5,
        unit_price: 200,
        total_cost: 300,
        usage_date: '',
        meal_type: 'dinner',
        created_at: '2026-11-10T20:00:00Z',
        created_by: 'u1',
      },
      // 4) Gram Flour unit conversion: snapshot in grams (500 g -> 0.5 kg) + packaging conversion (1 bag * 25 -> 25 kg) on same day
      {
        id: 't-gram-g',
        ingredient_id: gram.ingredient_id,
        txn_type: 'usage',
        quantity: -500,
        total_cost: 40,
        usage_date: '2026-11-12',
        created_at: '2026-11-12T06:00:00Z',
        created_by: 'u1',
        ingredients: { name: 'Gram Flour', category: 'provisions', unit: 'g' },
      },
      {
        id: 't-gram-bag',
        ingredient_id: gram.ingredient_id,
        txn_type: 'usage',
        quantity: -1,
        total_cost: 2000,
        usage_date: '2026-11-12',
        created_at: '2026-11-12T12:00:00Z',
        created_by: 'u1',
        ingredients: { name: 'Gram Flour', category: 'provisions', unit: '25 kg Bag' },
      },
      // 5) Exclusions: purchase, adjustment, untracked slots (Onions, Dalda), and out-of-month October entry
      {
        id: 'p-rice',
        ingredient_id: rice.ingredient_id,
        txn_type: 'purchase',
        quantity: 20,
        total_cost: 26000,
        usage_date: '2026-11-02',
        created_at: '2026-11-02T09:00:00Z',
        created_by: 'u1',
      },
      {
        id: 'adj-ragi',
        ingredient_id: ragi.ingredient_id,
        txn_type: 'adjustment',
        quantity: -2,
        total_cost: 120,
        usage_date: '2026-11-14',
        created_at: '2026-11-14T09:00:00Z',
        created_by: 'u1',
      },
      {
        id: 'u-onions',
        ingredient_id: onions.ingredient_id,
        txn_type: 'usage',
        quantity: -10,
        total_cost: 500,
        usage_date: '2026-11-15',
        created_at: '2026-11-15T09:00:00Z',
        created_by: 'u1',
      },
      {
        id: 'u-dalda',
        ingredient_id: dalda.ingredient_id,
        txn_type: 'usage',
        quantity: -2,
        total_cost: 300,
        usage_date: '2026-11-15',
        created_at: '2026-11-15T09:00:00Z',
        created_by: 'u1',
      },
      {
        id: 'u-october',
        ingredient_id: rice.ingredient_id,
        txn_type: 'usage',
        quantity: -5,
        total_cost: 7000,
        usage_date: '2026-10-31',
        created_at: '2026-11-01T02:00:00Z', // created Nov 1, usage Oct 31 -> must stay out of Nov!
        created_by: 'u1',
      },
    ];

    expect(transactionUsageDateIST(transactions[3])).toBe('2026-11-11');

    const { buffer, filename, report } = await createMonthlyConsumptionWorkbookBuffer(
      ingredients,
      transactions,
      '2026-11',
    );
    expect(filename).toBe('Nov_2026_Mess_Consumption_30_Days.xlsx');
    expect(report.rows).toHaveLength(62);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);

    const dailyWs = wb.getWorksheet('Daily Consumption')!;
    const summaryWs = wb.getWorksheet('Summary')!;
    expect(dailyWs).toBeDefined();
    expect(summaryWs).toBeDefined();

    // Verify Daily Consumption headers (30 days + 5 columns = 35 cols, no Days Used)
    const dailyHeaders = dailyWs.getRow(1).values as Array<string | undefined>;
    expect(dailyHeaders.slice(1)).toEqual([
      'Telugu Name',
      'English Name',
      'Unit',
      ...Array.from({ length: 30 }, (_, i) => `${String(i + 1).padStart(2, '0')} Nov`),
      'Total Used',
      'Total Usage Cost (₹)',
    ]);
    expect(dailyHeaders.join('|')).not.toContain('Days Used');

    const summaryHeaders = (summaryWs.getRow(1).values as Array<string | undefined>).slice(1);
    expect(summaryHeaders).toEqual([
      'Telugu Name',
      'English Name',
      'Unit',
      'Total Used',
      'Total Usage Cost (₹)',
    ]);

    // Check row counts & daily-sheet order
    expect(dailyWs.rowCount).toBe(63); // 1 header + 62 tracked ingredients
    expect(summaryWs.rowCount).toBe(64); // 1 header + 62 tracked ingredients + 1 Grand Total

    const expectedOrder = SHEET_ITEMS.filter((s) => !UNTRACKED_SHEET_KEYS.has(s.key)).map(
      (s) => s.english,
    );
    const actualDailyNames: string[] = [];
    const actualSummaryNames: string[] = [];
    for (let r = 2; r <= 63; r++) {
      actualDailyNames.push(String(dailyWs.getRow(r).getCell(2).value));
      actualSummaryNames.push(String(summaryWs.getRow(r).getCell(2).value));
      // Verify both tabs agree completely on Telugu name, English name, Unit, Total Used, Total Cost
      expect(summaryWs.getRow(r).getCell(1).value).toBe(dailyWs.getRow(r).getCell(1).value);
      expect(summaryWs.getRow(r).getCell(2).value).toBe(dailyWs.getRow(r).getCell(2).value);
      expect(summaryWs.getRow(r).getCell(3).value).toBe(dailyWs.getRow(r).getCell(3).value);
      expect(summaryWs.getRow(r).getCell(4).value).toBe(dailyWs.getRow(r).getCell(34).value);
      expect(summaryWs.getRow(r).getCell(5).value).toBe(dailyWs.getRow(r).getCell(35).value);
    }
    expect(actualDailyNames).toEqual(expectedOrder);
    expect(actualSummaryNames).toEqual(expectedOrder);
    expect(actualDailyNames.filter((n) => n === 'Cumin Seeds')).toHaveLength(1);
    expect(actualDailyNames.at(-1)).toBe('Ragi Flour');
    expect(actualDailyNames).not.toContain('Onions');
    expect(actualDailyNames).not.toContain('Vanaspati');

    const findDailyRow = (name: string) =>
      dailyWs.getRow(actualDailyNames.indexOf(name) + 2);

    // Toor Dal: Nov 5 = 5, Nov 18 = 3, empty days blank (null), Total Used = 8, Cost = 860 (numeric!)
    const toorRow = findDailyRow('Toor Dal');
    expect(toorRow.getCell(3 + 5).value).toBe(5);
    expect(toorRow.getCell(3 + 18).value).toBe(3);
    expect(toorRow.getCell(3 + 1).value).toBeNull();
    expect(toorRow.getCell(34).value).toBe(8);
    expect(toorRow.getCell(35).value).toBe(860);

    // Ragi Flour: Nov 3 = 3, Nov 14 (adjustment excluded) = null, Total Used = 3, Cost = 120
    const ragiRow = findDailyRow('Ragi Flour');
    expect(ragiRow.getCell(3 + 3).value).toBe(3);
    expect(ragiRow.getCell(3 + 14).value).toBeNull();
    expect(ragiRow.getCell(3 + 20).value).toBeNull(); // creation date was Nov 20, usage date Nov 3
    expect(ragiRow.getCell(34).value).toBe(3);
    expect(ragiRow.getCell(35).value).toBe(120);

    // Cumin Seeds (jeera): IST rollover landed on Nov 11 (not Nov 10)
    const jeeraRow = findDailyRow('Cumin Seeds');
    expect(jeeraRow.getCell(3 + 10).value).toBeNull();
    expect(jeeraRow.getCell(3 + 11).value).toBe(1.5);
    expect(jeeraRow.getCell(35).value).toBe(300);

    // Gram Flour: 500g (0.5kg) + 1*25kg Bag (25kg) = 25.5kg on Nov 12, Cost = 2040
    const gramRow = findDailyRow('Gram Flour');
    expect(gramRow.getCell(3 + 12).value).toBe(25.5);
    expect(gramRow.getCell(34).value).toBe(25.5);
    expect(gramRow.getCell(35).value).toBe(2040);

    // Rice: Oct 31 usage + Nov purchase both excluded -> 0 used, ₹0
    const riceRow = findDailyRow('Rice');
    expect(riceRow.getCell(3 + 2).value).toBeNull();
    expect(riceRow.getCell(34).value).toBe(0);
    expect(riceRow.getCell(35).value).toBe(0);

    // Summary Grand Total: cost = 860 + 120 + 300 + 2040 = 3320, Total Used cell stays BLANK!
    const grandTotalRow = summaryWs.getRow(64);
    expect(grandTotalRow.getCell(2).value).toBe('Grand Total');
    expect(grandTotalRow.getCell(4).value).toBeNull();
    expect(grandTotalRow.getCell(5).value).toBe(3320);
  });

  it('generates exact calendar-day columns for short 28-day and 29-day February months', async () => {
    const ingredients = makeFullTrackedIngredients();
    const feb28 = await createMonthlyConsumptionWorkbookBuffer(ingredients, [], '2026-02');
    expect(feb28.filename).toBe('Feb_2026_Mess_Consumption_28_Days.xlsx');
    const wb28 = new ExcelJS.Workbook();
    await wb28.xlsx.load(feb28.buffer as any);
    const headers28 = (wb28.getWorksheet('Daily Consumption')!.getRow(1).values as any[]).slice(1);
    expect(headers28).toHaveLength(3 + 28 + 2);
    expect(headers28[3]).toBe('01 Feb');
    expect(headers28[30]).toBe('28 Feb');
    expect(headers28[31]).toBe('Total Used');

    const feb29 = await createMonthlyConsumptionWorkbookBuffer(ingredients, [], '2024-02');
    expect(feb29.filename).toBe('Feb_2024_Mess_Consumption_29_Days.xlsx');
    const wb29 = new ExcelJS.Workbook();
    await wb29.xlsx.load(feb29.buffer as any);
    const headers29 = (wb29.getWorksheet('Daily Consumption')!.getRow(1).values as any[]).slice(1);
    expect(headers29).toHaveLength(3 + 29 + 2);
    expect(headers29[31]).toBe('29 Feb');
  });

  it('normalizes Supabase rows with Asia/Kolkata boundary dates and moves Dec 1 00:30 IST (Nov 30 19:00 UTC) out of November into December', async () => {
    const ingredients = makeFullTrackedIngredients();
    const ragi = ingredients.find((i) => i.name === 'Ragi Flour')!;
    const toor = ingredients.find((i) => i.name === 'Toor Dal')!;
    const jeera = ingredients.find((i) => i.name === 'Cumin Seeds')!;
    const gram = ingredients.find((i) => i.name === 'Gram Flour')!;

    // 1. Legacy row with null usage_date created at 2026-12-01 00:30 IST (= 2026-11-30 19:00 UTC)
    const txDecMidnight = normalizeSupabaseTransaction(
      {
        id: 'sb-dec1-ist',
        ingredient_id: ragi.ingredient_id,
        txn_type: 'usage',
        quantity: -4,
        total_cost: 240,
        usage_date: null,
        created_at: '2026-11-30T19:00:00Z',
      },
      ragi,
    );
    expect(txDecMidnight.usage_date).toBe('2026-12-01');
    expect(txDecMidnight.date_flagged).toBeUndefined();

    // 2. Breakfast pre-logged on Nov 30 evening IST with explicit Dec 1 usage_date keeps Dec 1
    const txBreakfastPrelogged = normalizeSupabaseTransaction(
      {
        id: 'sb-bfast-dec1',
        ingredient_id: toor.ingredient_id,
        txn_type: 'usage',
        quantity: -5,
        total_cost: 500,
        usage_date: '2026-12-01',
        meal_type: 'breakfast',
        created_at: '2026-11-30T14:00:00Z',
      },
      toor,
    );
    expect(txBreakfastPrelogged.usage_date).toBe('2026-12-01');

    // 3. Legacy `date` column fallback when `usage_date` is empty
    const txLegacyDate = normalizeSupabaseTransaction(
      {
        id: 'sb-legacy-date',
        ingredient_id: jeera.ingredient_id,
        txn_type: 'usage',
        quantity: -2,
        total_cost: 400,
        usage_date: null,
        date: '2026-12-02',
        created_at: '2026-12-05T10:00:00Z',
      },
      jeera,
    );
    expect(txLegacyDate.usage_date).toBe('2026-12-02');

    // 4. Unreliable / missing date -> flagged instead of guessing today
    const txUnreliable = normalizeSupabaseTransaction(
      {
        id: 'sb-bad-date',
        ingredient_id: gram.ingredient_id,
        txn_type: 'usage',
        quantity: -9,
        total_cost: 900,
        usage_date: null,
        date: null,
        created_at: null,
      },
      gram,
    );
    expect(txUnreliable.usage_date).toBe('');
    expect(txUnreliable.date_flagged).toBe(true);

    const normalizedTxns = [txDecMidnight, txBreakfastPrelogged, txLegacyDate, txUnreliable];

    // November 2026 workbook: Dec 1 IST row and breakfast entry MUST NOT appear on 30 Nov
    const novExport = await createMonthlyConsumptionWorkbookBuffer(ingredients, normalizedTxns, '2026-11');
    expect(novExport.filename).toBe('Nov_2026_Mess_Consumption_30_Days.xlsx');
    expect(novExport.report.grandTotalCost).toBe(0);
    expect(novExport.report.flaggedTransactions.map((t) => t.id)).toEqual(['sb-bad-date']);

    const novWb = new ExcelJS.Workbook();
    await novWb.xlsx.load(novExport.buffer as any);
    const novDaily = novWb.getWorksheet('Daily Consumption')!;
    const novSummary = novWb.getWorksheet('Summary')!;
    const novRowIdx = (name: string) =>
      novExport.report.rows.findIndex((r) => r.englishName === name) + 2;
    expect(novDaily.getRow(novRowIdx('Ragi Flour')).getCell(3 + 30).value).toBeNull();
    expect(novDaily.getRow(novRowIdx('Ragi Flour')).getCell(34).value).toBe(0);
    expect(novDaily.getRow(novRowIdx('Ragi Flour')).getCell(35).value).toBe(0);
    expect(novSummary.getRow(64).getCell(5).value).toBe(0);

    // December 2026 workbook: entry appears once under 01 Dec and cost (₹240) moves with it
    const decExport = await createMonthlyConsumptionWorkbookBuffer(ingredients, normalizedTxns, '2026-12');
    expect(decExport.filename).toBe('Dec_2026_Mess_Consumption_31_Days.xlsx');
    expect(decExport.report.flaggedTransactions.map((t) => t.id)).toEqual(['sb-bad-date']);

    const decWb = new ExcelJS.Workbook();
    await decWb.xlsx.load(decExport.buffer as any);
    const decDaily = decWb.getWorksheet('Daily Consumption')!;
    const decSummary = decWb.getWorksheet('Summary')!;
    const decRowIdx = (name: string) =>
      decExport.report.rows.findIndex((r) => r.englishName === name) + 2;

    const ragiDecRow = decDaily.getRow(decRowIdx('Ragi Flour'));
    expect(ragiDecRow.getCell(3 + 1).value).toBe(4); // 01 Dec
    expect(ragiDecRow.getCell(35).value).toBe(4); // Total Used (31 days -> col 3 + 31 + 1 = 35)
    expect(ragiDecRow.getCell(36).value).toBe(240); // Total Usage Cost (₹)

    const toorDecRow = decDaily.getRow(decRowIdx('Toor Dal'));
    expect(toorDecRow.getCell(3 + 1).value).toBe(5);
    expect(toorDecRow.getCell(36).value).toBe(500);

    const jeeraDecRow = decDaily.getRow(decRowIdx('Cumin Seeds'));
    expect(jeeraDecRow.getCell(3 + 2).value).toBe(2);
    expect(jeeraDecRow.getCell(36).value).toBe(400);

    const gramDecRow = decDaily.getRow(decRowIdx('Gram Flour'));
    expect(gramDecRow.getCell(35).value).toBe(0);
    expect(gramDecRow.getCell(36).value).toBe(0);

    expect(decSummary.getRow(decRowIdx('Ragi Flour')).getCell(4).value).toBe(4);
    expect(decSummary.getRow(decRowIdx('Ragi Flour')).getCell(5).value).toBe(240);
    expect(decSummary.getRow(64).getCell(4).value).toBeNull();
    expect(decSummary.getRow(64).getCell(5).value).toBe(1140);
  });
});

it('stops the workbook when a historic package has no known conversion', () => {
  const ingredient = makeFullTrackedIngredients().find(i => i.name === 'Gram Flour')!;
  for (const row of [
    {quantity: -2, ingredients: {unit: 'unweighed sack'}},
    {quantity: 0, entered_quantity: 2, entered_unit: 'unweighed sack'},
  ]) {
    expect(() => usageQuantityInDisplayUnit(
      {...row, usage_date:'2026-11-25'} as StockTransaction, ingredient,
    )).toThrow(/Gram Flour on 2026-11-25.*unweighed sack to kg/);
  }
});
