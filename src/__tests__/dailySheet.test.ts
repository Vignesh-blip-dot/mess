import { describe, it, expect } from 'vitest';
import { INITIAL_INGREDIENTS } from '../lib/initialData';
import {
  SHEET_COLUMNS,
  buildSheetRows,
  matchSheetItem,
  parseQuantity,
  draftToQuantity,
  evaluateDailyUsageEdit,
  getEffectiveDailyRemarks,
  quantityToDraft,
  resolveHistoricalUsageRate,
  resolveIngredientHistoricalPrice,
  resolveTransactionDate,
  scannedUsageToDrafts,
  aggregateDailyUsage,
  toBaseQuantity,
  localDate,
  isValidDate,
  monthlySheetQuantities,
  mergeDailyRemarks,
  defaultSheetUnit,
  parseTimestampIST,
} from '../lib/dailySheet';
import type { Ingredient, StockTransaction } from '../types';
const ingredient = (name: string, id = name): Ingredient => ({
  ingredient_id: id,
  name,
  category: 'provisions',
  unit: 'kg',
  active: true,
  tracks_usage: true,
  current_stock: 100,
  current_price: 20,
});

describe('printed daily sheet', () => {
  it('keeps three ingredient blocks (23, 23, 24 rows) with Telugu and English labels', () => {
    expect(SHEET_COLUMNS.map((c) => c.length)).toEqual([23, 23, 24]);
    expect(SHEET_COLUMNS.map((c) => c[0].key)).toEqual([
      'turmeric',
      'garam-masala',
      'dry-chillies',
    ]);
    expect(SHEET_COLUMNS.flat().every((i) => i.english && /[\u0C00-\u0C7F]/.test(i.telugu))).toBe(
      true,
    );
  });
  it('binds database names without creating IDs or filtering former categories', () => {
    const rice = INITIAL_INGREDIENTS[0];
    const ragi = INITIAL_INGREDIENTS.find((i) => i.name === 'Ragi Flour')!;
    const onion = { ...ingredient('Onions'), category: 'perishable' as const, tracks_usage: false };
    const extra = ingredient('Saffron');
    const first = buildSheetRows([rice, ragi, onion, extra]);
    expect(first[1][0]?.ingredient?.ingredient_id).toBe(rice.ingredient_id);
    expect(first[23][0]).toBeUndefined();
    expect(first[23][1]).toBeUndefined();
    expect(first[23][2]?.ingredient?.ingredient_id).toBe(ragi.ingredient_id);
    expect(first[8][2]?.ingredient).toBeUndefined();
    expect(first).toHaveLength(24);
    expect(first.flat().some((s) => s?.ingredient?.ingredient_id === extra.ingredient_id)).toBe(false);
    expect(first[0][0]?.ingredient).toBeUndefined();
    expect(buildSheetRows([extra, onion, ragi, rice])).toEqual(first);
  });
  it('mirrors the printed cumin duplicate using one ingredient ID', () => {
    const cumin = ingredient('Cumin Seeds');
    const rows = buildSheetRows([cumin]);
    expect(rows[11][0]?.ingredient).toBe(cumin);
    expect(rows[10][2]?.ingredient).toBe(cumin);
    const drafts = scannedUsageToDrafts(
      [{ ingredientId: cumin.ingredient_id, quantity: '0.1', unit: 'kg' }],
      [cumin],
    ).drafts;
    expect(Object.keys(drafts)).toHaveLength(1);
  });
  it('does not append duplicate database items and chooses the more specific name', () => {
    const rows = buildSheetRows([ingredient('Cumin Seeds', 'a'), ingredient('Cumin Seeds', 'b')]);
    expect(rows).toHaveLength(24);
    expect(rows.flat().some((s) => s?.ingredient?.ingredient_id === 'b')).toBe(false);
    expect(matchSheetItem({ name: 'Black Pepper Powder' })?.key).toBe('black-pepper-powder');
    expect(matchSheetItem({ name: 'Coriander Powder' })?.key).toBe('coriander-powder');
    expect(matchSheetItem({ name: 'Magaj (Dosapappu)' })?.key).toBe('melon-seeds');
  });
});

describe('quantity and date handling', () => {
  it('accepts sums from handwriting without evaluating arbitrary expressions', () => {
    expect(parseQuantity('5+14')).toBe(19);
    expect(parseQuantity('1+3')).toBe(4);
    expect(parseQuantity('.3')).toBe(0.3);
    for (const text of ['', 'abc', '1kg', '-1', '2*3', 'NaN', 'Infinity', '1;alert(1)'])
      expect(parseQuantity(text)).toBeNull();
  });
  it('keeps individual grams and millilitres through editing', () => {
    expect(quantityToDraft(0.001, 'kg')).toEqual({ major: '0', minor: '001' });
    expect(draftToQuantity({ major: '2', minor: '300' }, 'kg')).toBe(2.3);
    expect(draftToQuantity({ major: '5+14', minor: '' }, 'kg')).toBe(19);
    expect(draftToQuantity({ major: '', minor: '300' }, 'litre')).toBe(0.3);
    expect(draftToQuantity({ major: '1', minor: '1000' }, 'kg')).toBeNull();
    expect(draftToQuantity({ major: '', minor: '' }, 'kg')).toBe(0);
    expect(quantityToDraft(5, 'piece')).toEqual({ major: '5', minor: '' });
  });
  it('converts explicit units and never assumes a packet multiplier', () => {
    const dal = INITIAL_INGREDIENTS[1];
    expect(toBaseQuantity(300, 'g', dal)).toBe(0.3);
    expect(toBaseQuantity(2, '30 kg Bag', dal)).toBe(60);
    expect(toBaseQuantity(2, '', dal)).toBe(2);
    expect(toBaseQuantity(2, 'unknown', dal)).toBeNull();
    const result = scannedUsageToDrafts(
      [
        { ingredientId: dal.ingredient_id, quantity: '2', unit: 'kg' },
        { ingredientId: dal.ingredient_id, quantity: '300', unit: 'g' },
      ],
      [dal],
    );
    expect(result.drafts[dal.ingredient_id]).toEqual({ major: '2', minor: '300' });
    expect(result.errors).toEqual([]);
    expect(
      scannedUsageToDrafts([{ ingredientId: 'unknown', quantity: '1', unit: 'kg' }], [dal]).errors,
    ).toEqual(['unknown']);
  });
  it('aggregates every usage entry once and filters date and meal', () => {
    const txn = {
      ingredient_id: 'rice',
      txn_type: 'usage',
      usage_date: '2026-12-05',
      meal_type: 'lunch',
      quantity: -0.2,
      total_cost: 4,
    } as StockTransaction;
    const txns = [
      txn,
      { ...txn, quantity: -0.3, total_cost: 6 },
      { ...txn, usage_date: '2026-12-04' },
      { ...txn, txn_type: 'purchase' as const },
    ];
    expect(aggregateDailyUsage(txns, '2026-12-05')).toEqual({
      quantities: { rice: 0.5 },
      cost: 10,
      count: 2,
    });
    expect(aggregateDailyUsage(txns, '2026-12-05', 'dinner').count).toBe(0);
  });
  it('uses the mess IST calendar and validates real dates', () => {
    expect(localDate(new Date('2026-12-05T18:45:00Z'))).toBe('2026-12-06');
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2024-02-29')).toBe(true);
  });
});

it('reconstructs monthly balances including opening stock absent from transactions', () => {
  const rice = { ...ingredient('Rice', 'rice'), current_stock: 85 };
  const transactions = [
    { ingredient_id: 'rice', txn_type: 'purchase', quantity: 20, usage_date: '2026-11-15' },
    { ingredient_id: 'rice', txn_type: 'usage', quantity: -5, usage_date: '2026-11-15' },
    { ingredient_id: 'rice', txn_type: 'usage', quantity: -30, usage_date: '2026-12-01' },
  ] as StockTransaction[];
  expect(monthlySheetQuantities([rice], transactions, '2026-11-01', '2026-11-30')).toEqual({
    opening: { rice: 100 },
    purchased: { rice: 20 },
    used: { rice: 5 },
    adjusted: {},
    closing: { rice: 115 },
  });
});

it('rejects OCR quantities for off-sheet and explicitly untracked items', () => {
  for(const name of ['Saffron','Onions','Potatoes','Tasting Salt','Vanaspati','Black Pepper Powder','Harmoni Atta','Sago']) {
    const ing=ingredient(name);
    const result=scannedUsageToDrafts([{ingredientId:ing.ingredient_id,quantity:'1',unit:'kg'}],[ing]);
    expect(result.errors).toHaveLength(1);
    expect(result.drafts).toEqual({});
  }
});

it('prefers active primary metric oil over Tin variant and separates Black Pepper from Pepper', () => {
  const freedomOil: Ingredient = { ...ingredient('Freedom oil', '09a'), name_telugu: 'నూనె', unit: 'Tin' };
  const cookingOil: Ingredient = { ...ingredient('Cooking Oil', '31c'), name_telugu: 'నూనె', unit: 'tin' };
  const pepper: Ingredient = { ...ingredient('Pepper', '161'), name_telugu: 'మిరియాలు' };
  const blackPepper: Ingredient = { ...ingredient('Black Pepper', 'a8e'), name_telugu: 'నల్ల మిరియాలు' };
  const rows = buildSheetRows([freedomOil, cookingOil, pepper, blackPepper]);
  expect(rows[15][0]?.ingredient?.ingredient_id).toBe('31c');
  expect(rows[5][1]?.ingredient?.ingredient_id).toBe('161');
  expect(rows[19][1]?.ingredient).toBeUndefined();
  expect(matchSheetItem({ name: 'Black Pepper', name_telugu: 'నల్ల మిరియాలు' })?.key).toBe('black-pepper-powder');
  expect(matchSheetItem({ name: 'Channa Dal ' })?.key).toBe('chana-dal');
  expect(matchSheetItem({ name: 'Wheat Ravva (AP Ravva)' })?.key).toBe('wheat-rava');
  expect(matchSheetItem({ name: 'Cashew Nooka' })?.key).toBe('cashew-pieces');
  expect(matchSheetItem({ name: 'Harmoni E-fresh Atta' })?.key).toBe('multigrain-flour');
  expect(matchSheetItem({ name: 'Kashmiri Chilli Powder', name_telugu: 'కాశ్మీర్ చిల్లీ పౌడర్' })?.key).toBe('kashmiri-chilli');
  expect(matchSheetItem({ name: 'Ragi Flour', name_telugu: 'రాగి పిండి' })?.key).toBe('ragi-flour');
  expect(matchSheetItem({ name: 'Ragi' })?.key).toBe('ragi-flour');
  expect(matchSheetItem({ name: 'Chilli Sauce', name_telugu: 'చిల్లీ సాస్' })?.key).toBe('chilli-sauce');
  expect(matchSheetItem({ name: 'Capsicum Sauce' })).toBeUndefined();
  expect(defaultSheetUnit('oil')).toBe('tin');
  expect(defaultSheetUnit('rice')).toBe('bag');
  expect(defaultSheetUnit('tamarind')).toBe('bag');
  expect(defaultSheetUnit('salt')).toBe('bag');
  expect(defaultSheetUnit('rock-salt')).toBe('bag');
  expect(defaultSheetUnit('dry-chillies')).toBe('bag');
  expect(defaultSheetUnit('tomato-sauce')).toBe('bottle');
  expect(defaultSheetUnit('chilli-sauce')).toBe('bottle');
  const ragiResult = scannedUsageToDrafts(
    [{ ingredientId: 'ragi-1', quantity: '3', unit: 'kg' }],
    [{ ...ingredient('Ragi Flour', 'ragi-1'), name_telugu: 'రాగి పిండి' }],
  );
  expect(ragiResult.errors).toEqual([]);
  expect(ragiResult.drafts['ragi-1']).toEqual({ major: '3', minor: '000' });
  expect(toBaseQuantity(3, 'bags', { ...ingredient('Rice', 'r'), unit: 'bag' })).toBe(3);
  expect(toBaseQuantity(2, 'tins', cookingOil)).toBe(2);
  expect(toBaseQuantity(4, 'bottles', { ...ingredient('Chilli Sauce', 'cs'), unit: 'bottle' })).toBe(4);
  expect(toBaseQuantity(2, 'btl', { ...ingredient('Tomato Sauce', 'ts'), unit: 'bottle' })).toBe(2);
});

it('preserves row-aligned newlines when merging daily usage remarks', () => {
  expect(mergeDailyRemarks([{ reason: '\n\n\nSalt - 2' } as StockTransaction])).toBe('\n\n\nSalt - 2');
  expect(
    mergeDailyRemarks([
      { reason: 'Row 1\n\nRow 3' } as StockTransaction,
      { reason: '\nRow 2' } as StockTransaction,
      { reason: 'Legacy comment' } as StockTransaction,
    ]),
  ).toBe('Row 1\nRow 2\nRow 3\nLegacy comment');
});

describe('historical pricing resolution and plain-text remarks', () => {
  it('recomputes changed quantities using recorded ₹40/kg rate instead of current ₹60/kg and leaves unchanged items untouched', () => {
    const ragi = { ...ingredient('Ragi Flour', 'ragi-1'), current_stock: 10, current_price: 60 };
    const dal = { ...ingredient('Toor Dal', 'dal-1'), current_stock: 20, current_price: 150 };
    const date = '2026-12-01';
    const dayTxns: StockTransaction[] = [
      {
        id: 't-ragi',
        ingredient_id: ragi.ingredient_id,
        txn_type: 'usage',
        quantity: -5,
        unit_price: 40,
        total_cost: 200,
        usage_date: date,
        created_at: '2026-12-01T10:00:00Z',
        created_by: 'u1',
      },
      {
        id: 't-dal',
        ingredient_id: dal.ingredient_id,
        txn_type: 'usage',
        quantity: -2,
        unit_price: 100,
        total_cost: 200,
        usage_date: date,
        created_at: '2026-12-01T10:00:00Z',
        created_by: 'u1',
      },
    ];
    const laterPurchase: StockTransaction = {
      id: 'p-ragi',
      ingredient_id: ragi.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 600,
      usage_date: '2026-12-03',
      created_at: '2026-12-03T10:00:00Z',
      created_by: 'u1',
    };

    const preview = evaluateDailyUsageEdit(
      [ragi, dal],
      {
        [ragi.ingredient_id]: { major: '3', minor: '000' },
        [dal.ingredient_id]: { major: '2', minor: '000' },
      },
      { [ragi.ingredient_id]: 5, [dal.ingredient_id]: 2 },
      dayTxns,
      [...dayTxns, laterPurchase],
      date,
    );

    expect(preview.errors).toEqual({});
    expect(preview.flaggedItems).toEqual([]);
    expect(preview.hasQuantityChanges).toBe(true);
    // Ragi drops ₹200 -> ₹120 (NOT ₹180) and unchanged Dal remains at its recorded ₹200 (NOT ₹300)
    expect(preview.totalCost).toBe(320);

    // Clearing grams on a 0.3 kg entry leaves major='0', minor='' and cleanly clears the item without error
    const clearedZeroPreview = evaluateDailyUsageEdit(
      [ragi],
      { [ragi.ingredient_id]: { major: '0', minor: '' } },
      { [ragi.ingredient_id]: 0.3 },
      [dayTxns[0]],
      [dayTxns[0], laterPurchase],
      date,
    );
    expect(clearedZeroPreview.errors).toEqual({});
    expect(clearedZeroPreview.hasQuantityChanges).toBe(true);
    expect(clearedZeroPreview.items).toEqual([]);
    expect(clearedZeroPreview.totalCost).toBe(0);

    const singleRagiPreview = evaluateDailyUsageEdit(
      [ragi],
      { [ragi.ingredient_id]: { major: '3', minor: '000' } },
      { [ragi.ingredient_id]: 5 },
      [dayTxns[0]],
      [dayTxns[0], laterPurchase],
      date,
    );
    expect(singleRagiPreview.totalCost).toBe(120);
  });

  it('flags conflicting multiple historical rates or post-purchase new additions for review', () => {
    const ragi = { ...ingredient('Ragi Flour', 'ragi-1'), current_stock: 10, current_price: 60 };
    const sugar = { ...ingredient('Sugar', 'sugar-1'), current_stock: 10, current_price: 75 };
    const date = '2026-12-01';
    const conflictingTxns: StockTransaction[] = [
      {
        id: 't1',
        ingredient_id: ragi.ingredient_id,
        txn_type: 'usage',
        quantity: -2,
        total_cost: 80,
        usage_date: date,
        created_at: '2026-12-01T09:00:00Z',
        created_by: 'u1',
      },
      {
        id: 't2',
        ingredient_id: ragi.ingredient_id,
        txn_type: 'usage',
        quantity: -3,
        total_cost: 180,
        usage_date: date,
        created_at: '2026-12-01T14:00:00Z',
        created_by: 'u1',
      },
    ];
    const laterSugarPurchase: StockTransaction = {
      id: 'p-sugar',
      ingredient_id: sugar.ingredient_id,
      txn_type: 'purchase',
      quantity: 5,
      total_cost: 375,
      usage_date: '2026-12-05',
      created_at: '2026-12-05T10:00:00Z',
      created_by: 'u1',
    };

    const ragiCheck = resolveIngredientHistoricalPrice(ragi, date, conflictingTxns, conflictingTxns);
    expect(ragiCheck.status).toBe('flagged');
    expect(ragiCheck.rate).toBeNull();
    expect(ragiCheck.reason).toMatch(/Multiple original rates/i);

    const evalFlagged = evaluateDailyUsageEdit(
      [ragi, sugar],
      {
        [ragi.ingredient_id]: { major: '4', minor: '000' },
        [sugar.ingredient_id]: { major: '1', minor: '000' },
      },
      { [ragi.ingredient_id]: 5 },
      conflictingTxns,
      [...conflictingTxns, laterSugarPurchase],
      date,
    );
    expect(evalFlagged.flaggedItems).toHaveLength(2);
    expect(evalFlagged.errors[ragi.ingredient_id]).toMatch(/Flagged for review/i);
    expect(evalFlagged.errors[sugar.ingredient_id]).toMatch(/Flagged for review/i);
  });

  it('keeps legacy notes readable while allowing plain-text remarks overrides and clearing', () => {
    const legacyEntry = [{ reason: 'Older ledger note' } as StockTransaction];
    expect(getEffectiveDailyRemarks('2026-12-01', legacyEntry, {})).toBe('Older ledger note');
    expect(
      getEffectiveDailyRemarks('2026-12-01', legacyEntry, { '2026-12-01': 'Ragi - 3' }),
    ).toBe('Ragi - 3');
    expect(getEffectiveDailyRemarks('2026-12-01', legacyEntry, { '2026-12-01': '' })).toBe('');
  });

  it('resolves saved usage_date, legacy date, IST created_at, and flags unreliable dates', () => {
    // 1. Valid usage_date stays on Dec 1 even if logged Nov 30 evening IST
    expect(
      resolveTransactionDate({
        usage_date: '2026-12-01',
        created_at: '2026-11-30T15:30:00Z',
      }),
    ).toEqual({ date: '2026-12-01', flagged: false, reason: null });

    // 2a. Empty usage_date + valid legacy date keeps legacy date
    expect(
      resolveTransactionDate({
        usage_date: '',
        date: '2026-12-01',
        created_at: '2026-11-30T19:00:00Z',
      }),
    ).toEqual({ date: '2026-12-01', flagged: false, reason: null });

    // 2b. No saved date at all -> Dec 1 00:30 IST (Nov 30 19:00 UTC) converts to Asia/Kolkata Dec 1
    expect(
      resolveTransactionDate({
        usage_date: null,
        date: null,
        created_at: '2026-11-30T19:00:00Z',
      }),
    ).toEqual({ date: '2026-12-01', flagged: false, reason: null });
    expect(parseTimestampIST('2026-11-30T18:29:59Z')).toBe('2026-11-30');

    // 3. Corrupt saved date or missing/invalid timestamp -> flagged instead of guessing today
    const corruptSaved = resolveTransactionDate({
      usage_date: '2026-02-30',
      created_at: '2026-12-01T10:00:00Z',
    });
    expect(corruptSaved.flagged).toBe(true);
    expect(corruptSaved.date).toBe('');

    const missingAll = resolveTransactionDate({
      usage_date: null,
      date: null,
      created_at: null,
    });
    expect(missingAll.flagged).toBe(true);
    expect(missingAll.date).toBe('');

    // Ensure aggregateDailyUsage and monthlySheetQuantities ignore flagged rows cleanly
    const dal = { ...ingredient('Toor Dal', 'dal-1'), current_stock: 50 };
    const flaggedTxn: StockTransaction = {
      id: 'bad-1',
      ingredient_id: dal.ingredient_id,
      txn_type: 'usage',
      quantity: -5,
      total_cost: 500,
      usage_date: '',
      date_flagged: true,
      created_at: '',
      created_by: 'u1',
    };
    const decMidnightTxn: StockTransaction = {
      id: 'ist-1',
      ingredient_id: dal.ingredient_id,
      txn_type: 'usage',
      quantity: -2,
      total_cost: 200,
      usage_date: '',
      created_at: '2026-11-30T19:00:00Z',
      created_by: 'u1',
    };
    expect(aggregateDailyUsage([flaggedTxn, decMidnightTxn], '2026-11-30').cost).toBe(0);
    expect(aggregateDailyUsage([flaggedTxn, decMidnightTxn], '2026-12-01').cost).toBe(200);
    const sheetNov = monthlySheetQuantities([dal], [flaggedTxn, decMidnightTxn], '2026-11-01', '2026-11-30');
    expect(sheetNov.used[dal.ingredient_id] || 0).toBe(0);
    expect(sheetNov.opening[dal.ingredient_id]).toBe(52);
    expect(sheetNov.closing[dal.ingredient_id]).toBe(52);
    const sheetDec = monthlySheetQuantities([dal], [flaggedTxn, decMidnightTxn], '2026-12-01', '2026-12-31');
    expect(sheetDec.used[dal.ingredient_id]).toBe(2);
    expect(sheetDec.opening[dal.ingredient_id]).toBe(52);
    expect(sheetDec.closing[dal.ingredient_id]).toBe(50);
  });

  it('resolves first-time backdated moving weighted-average rates and flags missing/ambiguous history', () => {
    const ing = {
      ...ingredient('Cumin Seeds', 'cumin-hist'),
      current_stock: 17, // 10 (Nov 18) + 10 (Nov 21) - 3 (Nov 20 later logged, or simulated before log: 20 - 0 = 20)
      current_price: 75,
    };

    const nov18Purchase: StockTransaction = {
      id: 'p-nov18',
      ingredient_id: ing.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 500, // ₹50/kg
      usage_date: '2026-11-18',
      created_at: '2026-11-18T10:00:00Z',
      created_by: 'u1',
    };
    const nov21Purchase: StockTransaction = {
      id: 'p-nov21',
      ingredient_id: ing.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 1000, // combined 20 kg @ ₹1500 => ₹75/kg
      usage_date: '2026-11-21',
      created_at: '2026-11-21T10:00:00Z',
      created_by: 'u1',
    };

    // Ledger matches current_stock = 20 before Nov 20 log
    const cleanIng = { ...ing, current_stock: 20 };
    const txns = [nov18Purchase, nov21Purchase];

    // Nov 20 backdated entry must resolve to ₹50/kg (₹150 for 3 kg), NOT ₹75/kg (₹225)
    expect(resolveHistoricalUsageRate(cleanIng, '2026-11-20', txns)).toEqual({
      status: 'ok',
      rate: 50,
      needsTimingChoice: false,
    });
    // Current-date Nov 22 entry after Nov 21 purchase resolves to ₹75/kg
    expect(resolveHistoricalUsageRate(cleanIng, '2026-11-22', txns)).toEqual({
      status: 'ok',
      rate: 75,
      needsTimingChoice: false,
    });

    // Missing price history before Nov 21 purchase (no Nov 18 purchase and un-ledgered opening stock)
    const unledgeredIng = { ...ing, current_stock: 20 };
    expect(resolveHistoricalUsageRate(unledgeredIng, '2026-11-20', [nov21Purchase]).status).toBe(
      'flagged',
    );

    // Same-day price-changing purchase on Nov 21 prompts for Before/After timing when untimed
    const sameDayPrompt = resolveHistoricalUsageRate(cleanIng, '2026-11-21', txns, null, 3);
    expect(sameDayPrompt).toMatchObject({
      status: 'needs_timing',
      needsTimingChoice: true,
      beforePurchaseRate: 50,
      afterPurchaseRate: 75,
      beforePurchaseAvailable: 10,
      sameDayPurchaseQty: 10,
    });

    // After purchase -> ₹75/kg, Before purchase -> ₹50/kg, excess Before or Spans -> flagged
    expect(resolveHistoricalUsageRate(cleanIng, '2026-11-21', txns, 'after_purchase', 3)).toMatchObject({
      status: 'ok',
      rate: 75,
    });
    expect(resolveHistoricalUsageRate(cleanIng, '2026-11-21', txns, 'before_purchase', 3)).toMatchObject({
      status: 'ok',
      rate: 50,
    });
    expect(resolveHistoricalUsageRate(cleanIng, '2026-11-21', txns, 'before_purchase', 12).status).toBe(
      'flagged',
    );
    expect(resolveHistoricalUsageRate(cleanIng, '2026-11-21', txns, 'spans_rate_change', 3).status).toBe(
      'flagged',
    );

    // IST boundary: Nov 19 19:00 UTC = Nov 20 00:30 IST counts as Nov 20 purchase
    const midnightPurchase: StockTransaction = {
      id: 'p-ist-midnight',
      ingredient_id: ing.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 1000,
      usage_date: '',
      created_at: '2026-11-19T19:00:00Z',
      created_by: 'u1',
    };
    expect(
      resolveHistoricalUsageRate(cleanIng, '2026-11-19', [nov18Purchase, midnightPurchase]),
    ).toEqual({ status: 'ok', rate: 50, needsTimingChoice: false });
  });

  it('calculates post-purchase weighted average using only confirmed before-purchase usage and supports DailyUsageView edits', () => {
    const rice = { ...ingredient('Rice', 'rice-1'), current_stock: 18, current_price: 77.78 };
    const pBeforeDay: StockTransaction = {
      id: 'p1',
      ingredient_id: rice.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 500,
      usage_date: '2026-11-20',
      created_at: '2026-11-20T08:00:00Z',
      created_by: 'u1',
    };
    const pSameDay: StockTransaction = {
      id: 'p2',
      ingredient_id: rice.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 1000,
      usage_date: '2026-11-21',
      created_at: '2026-11-21T10:00:00Z',
      created_by: 'u1',
    };

    // Ordering A: 2 kg confirmed before_purchase -> post-purchase rate = (8*50 + 1000)/18 = ₹77.78/kg
    const beforeUsage: StockTransaction = {
      id: 'u-before',
      ingredient_id: rice.ingredient_id,
      txn_type: 'usage',
      quantity: -2,
      unit_price: 50,
      total_cost: 100,
      usage_date: '2026-11-21',
      purchase_timing: 'before_purchase',
      created_at: '2026-11-21T07:00:00Z',
      created_by: 'u1',
    };
    const resAfterBefore = resolveHistoricalUsageRate(
      rice,
      '2026-11-22',
      [pBeforeDay, beforeUsage, pSameDay],
    );
    expect(resAfterBefore).toEqual({ status: 'ok', rate: 77.78, needsTimingChoice: false });

    // Ordering B: 2 kg confirmed after_purchase -> post-purchase rate stays (10*50 + 1000)/20 = ₹75/kg
    const afterUsage: StockTransaction = {
      id: 'u-after',
      ingredient_id: rice.ingredient_id,
      txn_type: 'usage',
      quantity: -2,
      unit_price: 75,
      total_cost: 150,
      usage_date: '2026-11-21',
      purchase_timing: 'after_purchase',
      created_at: '2026-11-21T18:00:00Z',
      created_by: 'u1',
    };
    const resAfterPost = resolveHistoricalUsageRate(
      { ...rice, current_price: 75 },
      '2026-11-22',
      [pBeforeDay, pSameDay, afterUsage],
    );
    expect(resAfterPost).toEqual({ status: 'ok', rate: 75, needsTimingChoice: false });

    // Older untimed usage entry on same day as rate-changing purchase flags reliably instead of guessing
    const untimedUsage: StockTransaction = {
      ...afterUsage,
      id: 'u-untimed',
      purchase_timing: null,
    };
    expect(
      resolveHistoricalUsageRate(
        { ...rice, current_price: 75 },
        '2026-11-21',
        [pBeforeDay, pSameDay, untimedUsage],
        'after_purchase',
        1,
      ).status,
    ).toBe('flagged');

    // Same-day purchase without rate change (₹50/kg + ₹50/kg) auto-resolves silently
    const sameRatePurchase: StockTransaction = {
      ...pSameDay,
      id: 'p-same-rate',
      total_cost: 500,
    };
    expect(
      resolveHistoricalUsageRate(
        { ...rice, current_stock: 20, current_price: 50 },
        '2026-11-21',
        [pBeforeDay, sameRatePurchase],
      ),
    ).toEqual({ status: 'ok', rate: 50, needsTimingChoice: false });

    // Multiple rate-changing purchases on same day -> flagged
    const secondRateChangePurchase: StockTransaction = {
      ...pSameDay,
      id: 'p-multi-2',
      quantity: 5,
      total_cost: 600,
    };
    expect(
      resolveHistoricalUsageRate(
        { ...rice, current_stock: 25 },
        '2026-11-21',
        [pBeforeDay, pSameDay, secondRateChangePurchase],
        'after_purchase',
        1,
      ).status,
    ).toBe('flagged');

    // DailyUsageView evaluation for adding previously unlogged ingredient on rate-changing day
    const riceToday = { ...ingredient('Rice', 'rice-1'), current_stock: 20, current_price: 75 };
    const missingTimingEval = evaluateDailyUsageEdit(
      [riceToday],
      { [riceToday.ingredient_id]: { major: '3', minor: '' } },
      {},
      [],
      [pBeforeDay, pSameDay],
      '2026-11-21',
    );
    expect(missingTimingEval.timingPrompts).toHaveLength(1);
    expect(missingTimingEval.errors[riceToday.ingredient_id]).toMatch(/Before purchase.*After purchase/i);

    const confirmedAfterEval = evaluateDailyUsageEdit(
      [riceToday],
      { [riceToday.ingredient_id]: { major: '3', minor: '' } },
      {},
      [],
      [pBeforeDay, pSameDay],
      '2026-11-21',
      { [riceToday.ingredient_id]: 'after_purchase' },
    );
    expect(confirmedAfterEval.errors).toEqual({});
    expect(confirmedAfterEval.totalCost).toBe(225);
    expect(confirmedAfterEval.items).toEqual([
      {
        ingredientId: riceToday.ingredient_id,
        quantity: 3,
        purchaseTiming: 'after_purchase',
        expectedRate: 75,
      },
    ]);

    // DailyUsageView editing an existing untimed row on a rate-changing purchase day prompts timing
    const untimedEditEval = evaluateDailyUsageEdit(
      [{ ...riceToday, current_stock: 18 }],
      { [riceToday.ingredient_id]: { major: '3', minor: '' } },
      { [riceToday.ingredient_id]: 2 },
      [untimedUsage],
      [pBeforeDay, pSameDay, untimedUsage],
      '2026-11-21',
      { [riceToday.ingredient_id]: 'after_purchase' },
    );
    expect(untimedEditEval.timingPrompts[0]?.isExistingUntimed).toBe(true);
    expect(untimedEditEval.errors).toEqual({});
    expect(untimedEditEval.totalCost).toBe(225);

    // Same-day no-rate-change purchase with untimed usage subtracts that usage from next day's preStock (10+10-3=17)
    const nov22SameRateP: StockTransaction = {
      id: 'p-nov22',
      ingredient_id: rice.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 500,
      usage_date: '2026-11-22',
      created_at: '2026-11-22T09:00:00Z',
      created_by: 'u1',
    };
    const nov22UntimedU: StockTransaction = {
      id: 'u-nov22',
      ingredient_id: rice.ingredient_id,
      txn_type: 'usage',
      quantity: -3,
      unit_price: 50,
      total_cost: 150,
      usage_date: '2026-11-22',
      purchase_timing: null,
      created_at: '2026-11-22T18:00:00Z',
      created_by: 'u1',
    };
    const nov23RateChangeP: StockTransaction = {
      id: 'p-nov23',
      ingredient_id: rice.ingredient_id,
      txn_type: 'purchase',
      quantity: 10,
      total_cost: 1000,
      usage_date: '2026-11-23',
      created_at: '2026-11-23T09:00:00Z',
      created_by: 'u1',
    };
    // 10 + 10 - 3 = 17 preStock at ₹50 => after Nov 23 (10 @ ₹1,000): (17*50 + 1000)/27 = ₹68.52
    expect(
      resolveHistoricalUsageRate(
        { ...rice, current_stock: 27 },
        '2026-11-23',
        [
          { ...pBeforeDay, usage_date: '2026-11-21' },
          nov22SameRateP,
          nov22UntimedU,
          nov23RateChangeP,
        ],
        'after_purchase',
        1,
      ),
    ).toMatchObject({ status: 'ok', rate: 68.52 });

    // DailyUsageView flags adding after_purchase when another meal on the same day already saved before_purchase
    const conflictMealEval = evaluateDailyUsageEdit(
      [{ ...riceToday, current_stock: 18 }],
      { [riceToday.ingredient_id]: { major: '1', minor: '' } },
      {},
      [],
      [pBeforeDay, beforeUsage, pSameDay],
      '2026-11-21',
      { [riceToday.ingredient_id]: 'after_purchase' },
    );
    expect(conflictMealEval.flaggedItems).toHaveLength(1);
    expect(conflictMealEval.errors[riceToday.ingredient_id]).toMatch(/spans a rate change/i);
  });
});
