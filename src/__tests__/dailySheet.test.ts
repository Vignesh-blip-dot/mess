import { describe, it, expect } from 'vitest';
import { INITIAL_INGREDIENTS } from '../lib/initialData';
import {
  SHEET_COLUMNS,
  buildSheetRows,
  matchSheetItem,
  parseQuantity,
  draftToQuantity,
  quantityToDraft,
  scannedUsageToDrafts,
  aggregateDailyUsage,
  toBaseQuantity,
  localDate,
  isValidDate,
  monthlySheetQuantities,
  mergeDailyRemarks,
  defaultSheetUnit,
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
