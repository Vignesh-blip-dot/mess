import type { Ingredient, PurchaseTiming, PurchaseTimingInput, StockTransaction } from '../types';

export interface SheetItem {
  key: string;
  telugu: string;
  english: string;
  aliases: string[];
}
const item = (key: string, telugu: string, english: string, ...aliases: string[]): SheetItem => ({
  key,
  telugu,
  english,
  aliases,
});

// Column-major order of the hostel's printed daily issue sheet. These are display
// slots, never database IDs. Repeated printed items refer to the same ingredient.
export const SHEET_COLUMNS: SheetItem[][] = [
  [
    item('turmeric', 'పసుపు', 'Turmeric', 'turmeric powder'),
    item('rice', 'బియ్యం', 'Rice', 'sona masoori rice', 'సోనా మసూరి బియ్యం'),
    item('toor-dal', 'కందిపప్పు', 'Toor Dal', 'toor dal pappu', 'red gram', 'కంది పప్పు'),
    item('urad-dal', 'మినపప్పు', 'Urad Dal', 'urad', 'black gram', 'మినప పప్పు', 'మినపప్పు'),
    item('wheat-flour', 'గోధుమపిండి', 'Wheat Flour', 'atta', 'chakki fresh atta', 'గోధుమ పిండి'),
    item('idli-rava', 'ఇడ్లీరవ్వ', 'Idli Rava', 'idly rava', 'idli ravva', 'ఇడ్లీ రవ్వ'),
    item('chana-dal', 'శనగపప్పు', 'Chana Dal', 'channa dal', 'bengal gram', 'శనగ పప్పు'),
    item('moong-dal', 'పెసరపప్పు', 'Moong Dal', 'green gram', 'పెసర పప్పు'),
    item('soya-chunks', 'మీల్‌మేకర్', 'Soya Chunks', 'meal maker', 'mealmaker', 'మీల్ మేకర్'),
    item('corn-flour', 'కార్న్ ఫ్లోర్', 'Corn Flour', 'cornflour', 'corn starch'),
    item('maida', 'మైదా', 'Maida', 'refined flour'),
    item('cumin', 'జీలకర్ర', 'Cumin Seeds', 'jeera', 'cumin'),
    item('salt', 'సాల్ట్', 'Salt', 'ఉప్పు', 'refined iodised salt', 'table salt'),
    item('rock-salt', 'గళ్ళ ఉప్పు', 'Rock Salt', 'crystal salt', 'గల్లు ఉప్పు', 'గళ్ళఉప్పు'),
    item('tasting-salt', 'టేస్టింగ్', 'Tasting Salt', 'ajinomoto', 'msg', 'టేస్టింగ్ సాల్ట్'),
    item(
      'oil',
      'నూనె',
      'Cooking Oil',
      'oil',
      'freedom oil',
      'sunflower oil',
      'refined sunflower oil',
      'సన్ ఫ్లవర్ నూనె',
    ),
    item('ghee', 'నెయ్యి', 'Ghee'),
    item('vanaspati', 'డాల్డా', 'Vanaspati', 'dalda'),
    item('mustard', 'ఆవాలు', 'Mustard Seeds', 'mustard'),
    item('coriander-seeds', 'ధనియాలు', 'Coriander Seeds', 'dhaniya'),
    item('coriander-powder', 'ధనియాల పౌడర్', 'Coriander Powder', 'dhaniya powder', 'ధనియాలపొడి'),
    item(
      'chilli-powder',
      'మిర్చి పౌడర్',
      'Chilli Powder',
      'red chilli powder',
      'కారం',
      'మిర్చిపొడి',
    ),
    item(
      'kashmiri-chilli',
      'కాశ్మీర్ చిల్లీ పౌడర్',
      'Kashmiri Chilli Powder',
      'kashmiri chilli',
      'కాశ్మీర్ మిర్చి పౌడర్',
      'కాశ్మీరీ మిర్చి పౌడర్',
    ),
  ],
  [
    item('garam-masala', 'గరం మసాలా', 'Garam Masala', 'everest garam masala'),
    item('biryani-masala', 'బిర్యానీ మసాలా', 'Biryani Masala', 'బిర్యాని మసాలా', 'biriyani masala'),
    item('peanuts', 'వేరుశనగపలుకులు', 'Peanuts', 'groundnuts', 'వేరుశనగ పప్పు', 'వేరుశనగపప్పు'),
    item(
      'roasted-gram',
      'చట్నీ పప్పు',
      'Roasted Gram',
      'chutney dal',
      'fried gram',
      'పుట్నాల పప్పు',
    ),
    item('chicken-masala', 'చికెన్ మసాలా', 'Chicken Masala'),
    item('peppercorns', 'మిరియాలు', 'Peppercorns', 'pepper', 'whole black pepper'),
    item('cumin-powder', 'జీరా పౌడర్', 'Cumin Powder', 'jeera powder', 'జీలకర్ర పొడి'),
    item('cinnamon', 'దాల్చిన చెక్క', 'Cinnamon', 'dalchini'),
    item('cardamom', 'యాలకులు', 'Cardamom', 'elaichi', 'ఏలకులు'),
    item('cloves', 'లవంగాలు', 'Cloves'),
    item('star-anise', 'అనాసపువ్వు', 'Star Anise', 'అనాస పువ్వు'),
    item('mace', 'జాపత్రి', 'Mace', 'javitri'),
    item('poppy', 'గసగసాలు', 'Poppy Seeds', 'khus khus'),
    item('bay-leaf', 'బిర్యానీ ఆకు', 'Bay Leaf', 'బిర్యాని ఆకు', 'bay leaves', 'biryani leaf'),
    item('kasuri-methi', 'కసూరి మేథి', 'Kasuri Methi', 'కస్తూరీ మేతీ', 'dried fenugreek leaves'),
    item('asafoetida', 'ఇంగువ', 'Asafoetida', 'hing'),
    item('baking-soda', 'వంటసోడా', 'Baking Soda', 'cooking soda', 'వంట సోడా'),
    item('rasam-powder', 'రసంపొడి', 'Rasam Powder', 'రసం పొడి'),
    item('white-pepper', 'వైట్ పెప్పర్', 'White Pepper'),
    item('black-pepper-powder', 'బ్లాక్ పెప్పర్', 'Black Pepper Powder', 'black pepper', 'pepper powder', 'నల్ల మిరియాలు'),
    item('tomato-sauce', 'టమాటా సాస్', 'Tomato Sauce', 'టొమాటో సాస్', 'tomato ketchup'),
    item('chilli-sauce', 'చిల్లీ సాస్', 'Chilli Sauce', 'చిల్లి సాస్', 'green chilli sauce', 'red chilli sauce'),
    item('cashews', 'జీడిపప్పు', 'Cashews', 'cashew nuts'),
  ],
  [
    item('dry-chillies', 'ఎండుమిర్చి', 'Dried Red Chillies', 'dry chillies', 'ఎండు మిర్చి', 'ఎండిమిర్చి'),
    item('rice-flour', 'వరిపిండి', 'Rice Flour', 'వరి పిండి', 'బియ్యం పిండి'),
    item('wheat-rava', 'గోధుమనూక', 'Wheat Rava', 'wheat ravva', 'wheat ravva ap ravva', 'ap ravva', 'broken wheat', 'wheat sooji'),
    item('cashew-pieces', 'జీడినూక', 'Cashew Pieces', 'cashew nooka', 'broken cashews', 'జీడి నూక'),
    item('gram-flour', 'శనగపిండి', 'Gram Flour', 'besan', 'శనగ పిండి'),
    item('chickpeas', 'కాబూలీ శనగలు', 'Kabuli Chickpeas', 'kabuli chana', 'chickpeas'),
    item('sugar', 'పంచదార', 'Sugar', 'sugar m grade', 'చక్కెర'),
    item('tea', 'టీ పౌడర్', 'Tea Powder', 'tea powder red label', 'టీ పొడి'),
    item('onions', 'ఉల్లిపాయలు', 'Onions', 'onion', 'nasik red onions'),
    item('potatoes', 'బంగాళాదుంపలు', 'Potatoes', 'potato', 'fresh potatoes aloo'),
    item('cumin', 'జీలకర్ర', 'Cumin Seeds', 'jeera', 'cumin'),
    item('garlic', 'వెల్లుల్లి', 'Garlic'),
    item('melon-seeds', 'దోసపప్పు', 'Melon Seeds', 'దోస పప్పు', 'magaz', 'magaj', 'dosapappu', 'magaj dosapappu', 'watermelon seeds'),
    item('sambar-masala', 'సాంబారు మసాలా', 'Sambar Masala', 'sambar powder', 'సాంబార్ పొడి'),
    item('tamarind', 'చింతపండు', 'Tamarind'),
    item('green-peas', 'గ్రీన్ బఠాణి', 'Green Peas', 'గ్రీన్ బఠాణీ', 'పచ్చి బఠానీలు', 'peas', 'బఠాణీ'),
    item('jaggery', 'బెల్లం', 'Jaggery'),
    item('fenugreek', 'మెంతులు', 'Fenugreek Seeds', 'methi seeds'),
    item('papad', 'అప్పడాలు', 'Papad', 'papads', 'papadums'),
    item('raisins', 'కిస్మిస్', 'Raisins', 'kishmish'),
    item('vermicelli', 'సేమియాలు', 'Vermicelli', 'semiya', 'సేమియా'),
    item('sago', 'సగ్గుబియ్యం', 'Sago', 'sabudana'),
    item('multigrain-flour', 'హార్మోని గోధుమపిండి', 'Harmoni Atta', 'harmoni atta', 'harmoni efresh atta', 'multigrain flour', 'multigrain atta'),
    item('ragi-flour', 'రాగి పిండి', 'Ragi Flour', 'ragi', 'finger millet flour', 'రాగిపిండి', 'రాగులు'),
  ],
];
export const SHEET_ITEMS = [...new Map(SHEET_COLUMNS.flat().map((i) => [i.key, i])).values()];
export const normalizeIngredientName = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

export function matchSheetItem(
  ingredient: Pick<Ingredient, 'name' | 'name_telugu'>,
): SheetItem | undefined {
  const names = [ingredient.name, ingredient.name_telugu || '']
    .filter(Boolean)
    .map(normalizeIngredientName);
  const exact = SHEET_ITEMS.filter((i) =>
    [i.english, i.telugu, ...i.aliases].some((a) => names.includes(normalizeIngredientName(a))),
  );
  // Ambiguous database names must not be assigned to a printed row.
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const candidates = SHEET_ITEMS.map((i) => ({
    item: i,
    score: Math.max(
      0,
      ...[i.english, i.telugu, ...i.aliases].map((a) => {
        const n = normalizeIngredientName(a);
        return n.length >= 4 && names.some((name) => name.includes(n)) ? n.length : 0;
      }),
    ),
  }))
    .filter((i) => i.score > 0)
    .sort((a, b) => b.score - a.score);
  return candidates[0] && candidates[0].score !== candidates[1]?.score
    ? candidates[0].item
    : undefined;
}

export interface SheetSlot extends SheetItem {
  slotId: string;
  ingredient?: Ingredient;
}
export const UNTRACKED_SHEET_KEYS = new Set(['tasting-salt','onions','potatoes','vanaspati','black-pepper-powder','multigrain-flour','sago']);
export function isTrackedSheetIngredient(ingredient: Pick<Ingredient,'name'|'name_telugu'>) {
  const item = matchSheetItem(ingredient);
  return !!item && !UNTRACKED_SHEET_KEYS.has(item.key);
}
const METRIC_BASE_UNITS = new Set([
  'kg', 'kgs', 'kilogram', 'kilograms', 'g', 'gm', 'gms', 'gram', 'grams',
  'l', 'lt', 'ltr', 'litre', 'liter', 'litres', 'liters', 'ml', 'millilitre', 'milliliter',
]);

function candidateRank(item: SheetItem, ing: Ingredient): number {
  const en = normalizeIngredientName(ing.name);
  const te = normalizeIngredientName(ing.name_telugu || '');
  const activeScore = ing.active === false ? 0 : 100;
  const nameScore =
    en === normalizeIngredientName(item.english)
      ? 20
      : te === normalizeIngredientName(item.telugu)
        ? 10
        : 0;
  const unitScore = METRIC_BASE_UNITS.has(ing.unit.trim().toLowerCase()) ? 1 : 0;
  return activeScore + nameScore + unitScore;
}

export function trackedSheetIngredients(ingredients: Ingredient[]): Ingredient[] {
  const bindings = new Map<string, Ingredient>();
  const matched = ingredients
    .map((ing) => ({ ing, item: matchSheetItem(ing) }))
    .filter((pair): pair is { ing: Ingredient; item: SheetItem } =>
      !!pair.item && !UNTRACKED_SHEET_KEYS.has(pair.item.key),
    )
    .sort((a, b) => {
      const diff = candidateRank(b.item, b.ing) - candidateRank(a.item, a.ing);
      return diff !== 0 ? diff : a.ing.ingredient_id.localeCompare(b.ing.ingredient_id);
    });
  for (const { ing, item } of matched) {
    if (!bindings.has(item.key)) bindings.set(item.key, ing);
  }
  return [...bindings.values()];
}
export function buildSheetRows(ingredients: Ingredient[]): (SheetSlot | undefined)[][] {
  const bindings = new Map(trackedSheetIngredients(ingredients).map((ing) => [matchSheetItem(ing)!.key, ing]));
  const rowCount = Math.max(...SHEET_COLUMNS.map((c) => c.length));
  return Array.from({ length: rowCount }, (_, row) =>
    SHEET_COLUMNS.map((column, col) => {
      const entry = column[row];
      return entry
        ? { ...entry, slotId: `sheet-${col}-${row}`, ingredient: bindings.get(entry.key) }
        : undefined;
    }),
  );
}

export function localDate(date = new Date()): string {
  // The mess's calendar is Indian Standard Time, including midnight boundaries.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return ['year', 'month', 'day']
    .map((type) => parts.find((p) => p.type === type)!.value)
    .join('-');
}
export const roundQuantity = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
export const formatMoney = (n: number) =>
  `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const isValidDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export interface ResolvedTransactionDate {
  date: string;
  flagged: boolean;
  reason: string | null;
}

/**
 * Converts a timestamp (or Date) into an Asia/Kolkata (IST) calendar date (`YYYY-MM-DD`).
 * Rejects impossible calendar prefixes like `2026-02-30T10:00:00Z` rather than rolling over.
 */
export function parseTimestampIST(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? localDate(value) : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed) && !isValidDate(trimmed.slice(0, 10))) {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  return Number.isFinite(parsed.getTime()) ? localDate(parsed) : null;
}

/**
 * Resolves a transaction's calendar date in Asia/Kolkata:
 * 1. Explicit valid `usage_date`
 * 2. Valid legacy `date`, or (when no saved date exists at all) `created_at` converted to IST
 * 3. Flags unreliable/missing-date rows instead of guessing today
 */
export function resolveTransactionDate(row: {
  usage_date?: unknown;
  date?: unknown;
  created_at?: unknown;
  date_flagged?: boolean;
  date_issue_reason?: string | null;
}): ResolvedTransactionDate {
  const usageRaw = typeof row.usage_date === 'string' ? row.usage_date.trim() : '';
  if (usageRaw && isValidDate(usageRaw)) {
    return { date: usageRaw, flagged: false, reason: null };
  }

  if (row.date_flagged) {
    return {
      date: '',
      flagged: true,
      reason: row.date_issue_reason || 'Transaction has no reliable date.',
    };
  }

  const legacyRaw = typeof row.date === 'string' ? row.date.trim() : '';
  if (legacyRaw) {
    if (isValidDate(legacyRaw)) {
      return { date: legacyRaw, flagged: false, reason: null };
    }
    const legacyTimestampDate =
      !/^\d{4}-\d{2}-\d{2}$/.test(legacyRaw) ? parseTimestampIST(legacyRaw) : null;
    if (legacyTimestampDate) {
      return { date: legacyTimestampDate, flagged: false, reason: null };
    }
  } else if (row.date instanceof Date) {
    const legacyDateObj = parseTimestampIST(row.date);
    if (legacyDateObj) {
      return { date: legacyDateObj, flagged: false, reason: null };
    }
  }

  const hasUnusableSavedDate = Boolean(
    usageRaw || legacyRaw || (row.usage_date != null && row.usage_date !== '') || row.date != null,
  );
  if (!hasUnusableSavedDate) {
    const createdIst = parseTimestampIST(row.created_at);
    if (createdIst) {
      return { date: createdIst, flagged: false, reason: null };
    }
  }

  const reason = usageRaw
    ? `Saved usage date "${usageRaw}" is invalid.`
    : legacyRaw
      ? `Saved legacy date "${legacyRaw}" is invalid.`
      : 'Transaction has no reliable usage date or timestamp.';
  return { date: '', flagged: true, reason };
}

export const DEFAULT_SHEET_UNITS: Record<string, string> = {
  oil: 'tin',
  rice: 'bag',
  tamarind: 'bag',
  salt: 'bag',
  'rock-salt': 'bag',
  'dry-chillies': 'bag',
  'tomato-sauce': 'bottle',
  'chilli-sauce': 'bottle',
};
export function defaultSheetUnit(key: string): string {
  return DEFAULT_SHEET_UNITS[key] || 'kg';
}
export function ingredientUnits(ingredient: Ingredient): string[] {
  const parts = unitParts(ingredient.unit);
  return [
    ...new Set([
      ingredient.unit,
      ...(parts.minor ? [parts.minor] : []),
      ...(ingredient.conversions?.map((c) => c.unit_name) || []),
    ]),
  ];
}

// Historical records can outlive a master-list entry. Keep them visible in reports.
export function withHistoricalIngredients(
  ingredients: Ingredient[],
  transactions: StockTransaction[],
): Ingredient[] {
  const result = new Map(ingredients.map((i) => [i.ingredient_id, i]));
  for (const t of transactions)
    if (!result.has(t.ingredient_id))
      result.set(t.ingredient_id, {
        ingredient_id: t.ingredient_id,
        name: t.ingredients?.name || 'Unknown ingredient',
        name_telugu: t.ingredients?.name_telugu,
        category: t.ingredients?.category || 'provisions',
        unit: t.ingredients?.unit || 'kg',
        active: false,
        tracks_usage: true,
        current_stock: 0,
        current_price: 0,
      });
  return [...result.values()];
}

// Only decimal numbers and addition are accepted; never evaluate OCR as code.
export function parseQuantity(value: string | number | null | undefined): number | null {
  if (value == null || String(value).trim() === '') return null;
  const text = String(value).trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)(?:\s*\+\s*(?:\d+(?:\.\d+)?|\.\d+))*$/.test(text)) return null;
  const result = text.split('+').reduce((s, p) => s + Number(p.trim()), 0);
  return Number.isFinite(result) && result >= 0 ? roundQuantity(result) : null;
}
export function unitParts(unit: string) {
  const normalized = unit.trim().toLowerCase();
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(normalized))
    return { major: 'kg', minor: 'g', factor: 1000 };
  if (['l', 'lt', 'ltr', 'litre', 'litres', 'liter', 'liters'].includes(normalized))
    return { major: 'L', minor: 'ml', factor: 1000 };
  return { major: unit || 'unit', minor: '', factor: 1 };
}
export interface QuantityDraft {
  major: string;
  minor: string;
}
export const EMPTY_QUANTITY: QuantityDraft = { major: '', minor: '' };
export function quantityToDraft(quantity: number, unit: string): QuantityDraft {
  const parts = unitParts(unit);
  if (!parts.minor) return { major: String(roundQuantity(quantity)), minor: '' };
  const scaled = Math.round(quantity * parts.factor);
  return {
    major: String(Math.floor(scaled / parts.factor)),
    minor: String(scaled % parts.factor).padStart(3, '0'),
  };
}
export function draftToQuantity(draft: QuantityDraft, unit: string): number | null {
  const parts = unitParts(unit);
  if (!draft.major.trim() && !draft.minor.trim()) return 0;
  const major = draft.major.trim() ? parseQuantity(draft.major) : 0;
  const minor = draft.minor.trim() ? parseQuantity(draft.minor) : 0;
  if (
    major == null ||
    minor == null ||
    (parts.minor && (!Number.isInteger(minor) || minor >= parts.factor))
  )
    return null;
  return roundQuantity(major + (parts.minor ? minor / parts.factor : 0));
}

export function toBaseQuantity(
  quantity: number,
  fromUnit: string,
  ingredient: Ingredient,
): number | null {
  const from = fromUnit.trim().toLowerCase();
  const to = ingredient.unit.trim().toLowerCase();
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  if (!from || from === to) return roundQuantity(quantity);
  const groups = [
    ['kg', 'kgs', 'kilogram', 'kilograms'],
    ['g', 'gm', 'gms', 'gram', 'grams'],
    ['l', 'lt', 'ltr', 'litre', 'liter', 'litres', 'liters'],
    ['ml', 'millilitre', 'milliliter'],
    ['pcs', 'piece', 'pieces', 'nos', 'number'],
    ['bag', 'bags'],
    ['tin', 'tins'],
    ['bottle', 'bottles', 'btl', 'btls'],
  ];
  const a = groups.findIndex((g) => g.includes(from)),
    b = groups.findIndex((g) => g.includes(to));
  if (a >= 0 && a === b) return roundQuantity(quantity);
  if ((a === 1 && b === 0) || (a === 3 && b === 2)) return roundQuantity(quantity / 1000);
  if ((a === 0 && b === 1) || (a === 2 && b === 3)) return roundQuantity(quantity * 1000);
  const conversion = ingredient.conversions?.find((c) => c.unit_name.trim().toLowerCase() === from);
  return conversion && Number.isFinite(conversion.multiplier) && conversion.multiplier > 0
    ? roundQuantity(quantity * conversion.multiplier)
    : null;
}

export function aggregateDailyUsage(transactions: StockTransaction[], date: string, meal = '') {
  const quantities: Record<string, number> = {};
  let cost = 0,
    count = 0;
  for (const txn of transactions) {
    const { date: txnDate } = resolveTransactionDate(txn);
    if (
      txn.txn_type !== 'usage' ||
      !txnDate ||
      txnDate !== date ||
      (meal && txn.meal_type !== meal)
    )
      continue;
    quantities[txn.ingredient_id] = roundQuantity(
      (quantities[txn.ingredient_id] || 0) + Math.abs(txn.quantity),
    );
    cost += Number(txn.total_cost) || 0;
    count++;
  }
  return { quantities, cost: Math.round(cost * 100) / 100, count };
}

export function mergeDailyRemarks(entries: StockTransaction[]): string {
  const unique = [...new Set(entries.map((t) => t.reason?.replace(/\n+$/, '')).filter((r): r is string => Boolean(r && r.trim())))];
  const rows: string[] = [];
  const appendToRow = (index: number, text: string) => {
    while (rows.length <= index) rows.push('');
    if (!rows[index]) rows[index] = text;
    else if (!rows[index].split(' · ').includes(text)) rows[index] = `${rows[index]} · ${text}`;
  };
  for (const reason of unique.filter((r) => r.includes('\n'))) {
    reason.split('\n').forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed) appendToRow(idx, trimmed);
    });
  }
  for (const reason of unique.filter((r) => !r.includes('\n'))) {
    const trimmed = reason.trim();
    const freeIdx = rows.findIndex((r) => !r);
    appendToRow(freeIdx >= 0 ? freeIdx : rows.length, trimmed);
  }
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  return rows.join('\n');
}

export function monthlySheetQuantities(
  ingredients: Ingredient[],
  transactions: StockTransaction[],
  start: string,
  end: string,
) {
  const result: Record<
    'opening' | 'purchased' | 'used' | 'adjusted' | 'closing',
    Record<string, number>
  > = { opening: {}, purchased: {}, used: {}, adjusted: {}, closing: {} };
  // Current stock includes seeded/opening balances that are absent from the ledger.
  for (const ing of ingredients) {
    result.opening[ing.ingredient_id] = ing.current_stock;
    result.closing[ing.ingredient_id] = ing.current_stock;
  }
  for (const txn of transactions) {
    const id = txn.ingredient_id;
    const { date } = resolveTransactionDate(txn);
    if (!date) continue;
    if (date >= start && id in result.opening)
      result.opening[id] = roundQuantity(result.opening[id] - txn.quantity);
    if (date > end && id in result.closing)
      result.closing[id] = roundQuantity(result.closing[id] - txn.quantity);
    if (date < start || date > end) continue;
    const metric =
      txn.txn_type === 'usage' ? 'used' : txn.txn_type === 'purchase' ? 'purchased' : 'adjusted';
    result[metric][id] = roundQuantity(
      (result[metric][id] || 0) + (metric === 'used' ? Math.abs(txn.quantity) : txn.quantity),
    );
  }
  return result;
}

export function scannedUsageToDrafts(
  items: { ingredientId: string; quantity: string; unit: string }[],
  ingredients: Ingredient[],
) {
  const totals: Record<string, number> = {};
  const errors: string[] = [];
  for (const item of items) {
    const ing = trackedSheetIngredients(ingredients).find((i) => i.ingredient_id === item.ingredientId && i.active);
    const raw = parseQuantity(item.quantity);
    const quantity = ing && raw != null ? toBaseQuantity(raw, item.unit, ing) : null;
    if (!ing || quantity == null || quantity <= 0) {
      errors.push(ing?.name || item.ingredientId);
      continue;
    }
    totals[ing.ingredient_id] = roundQuantity((totals[ing.ingredient_id] || 0) + quantity);
  }
  const drafts = Object.fromEntries(
    Object.entries(totals).map(([id, qty]) => [
      id,
      quantityToDraft(qty, ingredients.find((i) => i.ingredient_id === id)!.unit),
    ]),
  );
  return { drafts, errors };
}

export interface HistoricalPriceResolution {
  status: 'ok' | 'flagged' | 'needs_timing';
  rate: number | null;
  oldQty: number;
  oldCost: number;
  reason?: string;
  beforePurchaseRate?: number;
  afterPurchaseRate?: number;
  beforePurchaseAvailable?: number;
  sameDayPurchaseQty?: number;
  needsTimingConfirmationForExisting?: boolean;
}

export interface TimingPromptItem {
  ingredientId: string;
  name: string;
  unit: string;
  quantity: number;
  beforePurchaseRate: number;
  afterPurchaseRate: number;
  beforePurchaseAvailable: number;
  sameDayPurchaseQty: number;
  isExistingUntimed?: boolean;
}

export interface EvaluatedBatchItem {
  ingredientId: string;
  quantity: number;
  purchaseTiming?: PurchaseTiming | null;
  expectedRate?: number | null;
}

export interface DailyUsageEditEvaluation {
  items: EvaluatedBatchItem[];
  hasQuantityChanges: boolean;
  hasTimingChanges: boolean;
  totalCost: number;
  errors: Record<string, string>;
  flaggedItems: { ingredientId: string; name: string; reason: string }[];
  timingPrompts: TimingPromptItem[];
}

export function getEffectiveDailyRemarks(
  date: string,
  entries: StockTransaction[],
  dailySheetRemarks?: Record<string, string> | null,
): string {
  if (dailySheetRemarks && Object.prototype.hasOwnProperty.call(dailySheetRemarks, date)) {
    return dailySheetRemarks[date] ?? '';
  }
  return mergeDailyRemarks(entries);
}

export type HistoricalRateResolution =
  | {
      status: 'ok';
      rate: number;
      needsTimingChoice: false;
      beforePurchaseRate?: number;
      afterPurchaseRate?: number;
      beforePurchaseAvailable?: number;
      sameDayPurchaseQty?: number;
    }
  | {
      status: 'needs_timing';
      rate: null;
      needsTimingChoice: true;
      reason: string;
      beforePurchaseRate: number;
      afterPurchaseRate: number;
      beforePurchaseAvailable: number;
      sameDayPurchaseQty: number;
    }
  | {
      status: 'flagged';
      rate: null;
      needsTimingChoice: false;
      reason: string;
    };

export function resolveHistoricalUsageRate(
  ingredient: Ingredient,
  date: string,
  allTransactions: StockTransaction[],
  purchaseTiming?: PurchaseTimingInput | null,
  requestedQty?: number | null,
): HistoricalRateResolution {
  const ingTxns = allTransactions.filter((t) => t.ingredient_id === ingredient.ingredient_id);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const timing = typeof purchaseTiming === 'string' && purchaseTiming.trim() ? purchaseTiming.trim() : null;

  if (timing === 'spans_rate_change') {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Usage for ${ingredient.name} on ${date} spans a same-day rate change and cannot be priced at one rate. Flagged for review.`,
    };
  }
  if (timing && timing !== 'before_purchase' && timing !== 'after_purchase') {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Invalid purchase timing "${timing}" for ${ingredient.name}.`,
    };
  }

  let ledgerSum = 0;
  let hasAnyPurchase = false;
  let hasPurchaseFromDate = false;
  let hasMissingCost = false;
  let hasMissingDate = false;

  const normalized: Array<{
    txn: StockTransaction;
    effDate: string;
    qty: number;
    cost: number | null;
    timing: PurchaseTiming | null;
  }> = [];

  for (const t of ingTxns) {
    const resolved = resolveTransactionDate(t);
    if (resolved.flagged || !resolved.date) {
      hasMissingDate = true;
      break;
    }
    const qty = Number(t.quantity);
    const rawCost =
      t.total_cost != null && Number.isFinite(Number(t.total_cost)) ? Number(t.total_cost) : null;
    const rowTiming =
      t.purchase_timing === 'before_purchase' || t.purchase_timing === 'after_purchase'
        ? t.purchase_timing
        : null;
    ledgerSum = roundQuantity(ledgerSum + qty);
    if (t.txn_type === 'purchase' && qty > 0) {
      hasAnyPurchase = true;
      if (resolved.date >= date) hasPurchaseFromDate = true;
      if (resolved.date <= date && (rawCost === null || rawCost < 0)) hasMissingCost = true;
    }
    normalized.push({ txn: t, effDate: resolved.date, qty, cost: rawCost, timing: rowTiming });
  }

  if (hasMissingDate) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Historical rate for ${ingredient.name} on ${date} cannot be determined because a ledger entry has no reliable date. Flagged for review.`,
    };
  }

  if (hasMissingCost) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Historical rate for ${ingredient.name} on ${date} cannot be determined reliably because a purchase entry lacks cost history. Flagged for review.`,
    };
  }

  const openingStock = roundQuantity(Number(ingredient.current_stock || 0) - ledgerSum);

  const byDate = new Map<string, typeof normalized>();
  for (const row of normalized) {
    if (row.effDate > date) continue;
    const list = byDate.get(row.effDate);
    if (list) list.push(row);
    else byDate.set(row.effDate, [row]);
  }

  const replayPriorDays = ():
    | { ok: true; simStock: number; simRate: number | null }
    | { ok: false; reason: string } => {
    const priorDates = [...byDate.keys()].filter((d) => d < date).sort((a, b) => a.localeCompare(b));
    let simStock = 0;
    let simRate: number | null = null;

    for (const d of priorDates) {
      const rows = byDate.get(d)!;
      let pCount = 0;
      let pQty = 0;
      let pCost = 0;
      let pMinRate: number | null = null;
      let pMaxRate: number | null = null;
      let uQty = 0;
      let uBeforeQty = 0;
      let uAfterQty = 0;
      let uUntimedCount = 0;
      let uBadCost = false;
      let aQty = 0;

      for (const r of rows) {
        if (r.txn.txn_type === 'purchase' && r.qty > 0) {
          pCount += 1;
          pQty = roundQuantity(pQty + r.qty);
          pCost += r.cost ?? 0;
          const unitR = (r.cost ?? 0) / r.qty;
          pMinRate = pMinRate === null ? unitR : Math.min(pMinRate, unitR);
          pMaxRate = pMaxRate === null ? unitR : Math.max(pMaxRate, unitR);
        } else if (r.txn.txn_type === 'usage') {
          const absQ = Math.abs(r.qty);
          if (r.qty >= 0 || r.cost === null || r.cost < 0) uBadCost = true;
          uQty = roundQuantity(uQty + absQ);
          if (r.timing === 'before_purchase') uBeforeQty = roundQuantity(uBeforeQty + absQ);
          else if (r.timing === 'after_purchase') uAfterQty = roundQuantity(uAfterQty + absQ);
          else uUntimedCount += 1;
        } else if (r.txn.txn_type === 'adjustment') {
          aQty = roundQuantity(aQty + r.qty);
        }
      }

      const preStock = Math.max(simStock, 0);
      if (pQty > 0) {
        if (uQty > 0 && uBadCost) {
          return {
            ok: false,
            reason: `Historical rate for ${ingredient.name} on ${date} cannot be determined reliably because usage on ${d} lacks saved cost. Flagged for review.`,
          };
        }
        if (preStock > 0.0005) {
          const singlePRate = round2(pCost / pQty);
          if (
            simRate !== null &&
            (((pMaxRate ?? singlePRate) - (pMinRate ?? singlePRate)) > 0.01 ||
              Math.abs(simRate - singlePRate) > 0.01)
          ) {
            if (uUntimedCount > 0) {
              return {
                ok: false,
                reason: `Historical rate for ${ingredient.name} on ${date} cannot be determined reliably because usage on ${d} lacks confirmed purchase timing relative to that day's purchase. Flagged for review.`,
              };
            }
            if (pCount > 1 && (uQty > 0 || aQty !== 0)) {
              return {
                ok: false,
                reason: `Historical rate for ${ingredient.name} on ${date} is ambiguous because ${d} had multiple rate-changing purchases with same-day entries. Flagged for review.`,
              };
            }
          }
          if (aQty !== 0) {
            const adjPostRate = round2((preStock * (simRate ?? 0) + pCost) / (preStock + pQty));
            if (simRate === null || Math.abs(simRate - adjPostRate) > 0.01) {
              return {
                ok: false,
                reason: `Historical rate for ${ingredient.name} on ${date} is ambiguous because ${d} mixed a stock adjustment and a price-changing purchase on the same day. Flagged for review.`,
              };
            }
          }
          const effectivePre = roundQuantity(preStock - uBeforeQty);
          if (effectivePre < -0.0005) {
            return {
              ok: false,
              reason: `Before-purchase usage on ${d} for ${ingredient.name} exceeded available pre-delivery stock. Flagged for review.`,
            };
          }
          const dayPostRate = round2((effectivePre * (simRate ?? 0) + pCost) / (effectivePre + pQty));
          simStock = roundQuantity(effectivePre + pQty - (uQty - uBeforeQty) + aQty);
          simRate = simStock > 0 ? dayPostRate : null;
        } else {
          if (uBeforeQty > 0.0005) {
            return {
              ok: false,
              reason: `Before-purchase usage on ${d} for ${ingredient.name} exceeded pre-delivery stock (0). Flagged for review.`,
            };
          }
          if (pCount > 1 && (pMaxRate! - pMinRate!) > 0.01 && (uQty > 0 || aQty !== 0)) {
            return {
              ok: false,
              reason: `Historical rate for ${ingredient.name} on ${date} is ambiguous because ${d} had multiple purchases at different rates. Flagged for review.`,
            };
          }
          const dayPostRate = round2(pCost / pQty);
          simStock = roundQuantity(pQty - uQty + aQty);
          simRate = simStock > 0 ? dayPostRate : null;
        }
      } else {
        simStock = roundQuantity(simStock - uQty + aQty);
        if (simStock <= 0) simRate = null;
      }
    }

    return { ok: true, simStock, simRate };
  };

  if (!hasPurchaseFromDate) {
    if (Math.abs(openingStock) <= 0.0005 && hasAnyPurchase) {
      const check = replayPriorDays();
      if (check.ok === false) {
        return {
          status: 'flagged',
          rate: null,
          needsTimingChoice: false,
          reason: (check as { ok: false; reason: string }).reason,
        };
      }
    }
    const curr = Number(ingredient.current_price);
    if (!Number.isFinite(curr) || curr < 0) {
      return {
        status: 'flagged',
        rate: null,
        needsTimingChoice: false,
        reason: `Historical rate for ${ingredient.name} on ${date} is missing. Flagged for review.`,
      };
    }
    return { status: 'ok', rate: curr, needsTimingChoice: false };
  }

  if (Math.abs(openingStock) > 0.0005) {
    const purchaseDates = normalized
      .filter((x) => x.txn.txn_type === 'purchase' && x.qty > 0)
      .map((x) => x.effDate);

    const candidateDates = [
      ...new Set(
        normalized
          .filter(
            (x) =>
              x.txn.txn_type === 'usage' &&
              x.effDate <= date &&
              !purchaseDates.some((pd) => pd >= x.effDate && pd <= date),
          )
          .map((x) => x.effDate),
      ),
    ].sort((a, b) => b.localeCompare(a));

    if (candidateDates.length > 0) {
      const storedDate = candidateDates[0];
      const dayUsages = normalized
        .filter((x) => x.txn.txn_type === 'usage' && x.effDate === storedDate)
        .map((x) => x.txn);
      const storedCheck = resolveIngredientHistoricalPrice(
        ingredient,
        storedDate,
        dayUsages,
        allTransactions,
      );
      if (storedCheck.status === 'ok' && storedCheck.rate !== null) {
        return { status: 'ok', rate: storedCheck.rate, needsTimingChoice: false };
      }
    }

    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Historical rate for ${ingredient.name} on ${date} cannot be determined reliably because later purchases changed current price and opening stock history is missing. Flagged for review.`,
    };
  }

  const replay = replayPriorDays();
  if (replay.ok === false) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: (replay as { ok: false; reason: string }).reason,
    };
  }

  const { simStock, simRate } = replay;
  const targetRows = byDate.get(date) || [];
  const targetPurchases = targetRows.filter((r) => r.txn.txn_type === 'purchase' && r.qty > 0);
  const targetAdjustments = targetRows.filter((r) => r.txn.txn_type === 'adjustment');
  const targetUsages = targetRows.filter((r) => r.txn.txn_type === 'usage');

  const targetAQty = roundQuantity(targetAdjustments.reduce((s, r) => s + r.qty, 0));

  if (targetPurchases.length === 0) {
    if (simRate === null || roundQuantity(simStock + targetAQty) <= 0.0005) {
      return {
        status: 'flagged',
        rate: null,
        needsTimingChoice: false,
        reason: `Historical rate for ${ingredient.name} on ${date} cannot be determined reliably because no priced stock was available in the ledger for that date. Flagged for review.`,
      };
    }
    return { status: 'ok', rate: simRate, needsTimingChoice: false };
  }

  if (targetUsages.some((r) => r.qty >= 0 || r.cost === null || r.cost < 0)) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Existing usage for ${ingredient.name} on ${date} lacks valid cost history. Flagged for review.`,
    };
  }

  const dayPQty = roundQuantity(targetPurchases.reduce((s, r) => s + r.qty, 0));
  const dayPCost = targetPurchases.reduce((s, r) => s + (r.cost ?? 0), 0);
  const unitRates = targetPurchases.map((r) => (r.cost ?? 0) / r.qty);
  const minPRate = Math.min(...unitRates);
  const maxPRate = Math.max(...unitRates);
  const preStock = Math.max(simStock, 0);

  if (preStock <= 0.0005) {
    if (timing === 'before_purchase') {
      return {
        status: 'flagged',
        rate: null,
        needsTimingChoice: false,
        reason: `No pre-delivery stock existed for ${ingredient.name} before purchases on ${date}. Flagged for review.`,
      };
    }
    if (targetPurchases.length > 1 && maxPRate - minPRate > 0.01) {
      return {
        status: 'flagged',
        rate: null,
        needsTimingChoice: false,
        reason: `Historical rate for ${ingredient.name} on ${date} is ambiguous because multiple purchases at different rates share that date without reliable same-day ordering. Flagged for review.`,
      };
    }
    return { status: 'ok', rate: round2(dayPCost / dayPQty), needsTimingChoice: false };
  }

  const singlePRate = round2(dayPCost / dayPQty);
  const existingBeforeQty = roundQuantity(
    targetUsages
      .filter((r) => r.timing === 'before_purchase')
      .reduce((s, r) => s + Math.abs(r.qty), 0),
  );
  const existingAfterQty = roundQuantity(
    targetUsages
      .filter((r) => r.timing === 'after_purchase')
      .reduce((s, r) => s + Math.abs(r.qty), 0),
  );
  const existingUntimedCount = targetUsages.filter((r) => r.timing === null).length;

  if (
    simRate !== null &&
    targetAQty === 0 &&
    maxPRate - minPRate <= 0.01 &&
    Math.abs(simRate - singlePRate) <= 0.01
  ) {
    const beforeAvailNoChange = roundQuantity(preStock - existingBeforeQty);
    if (
      timing === 'before_purchase' &&
      requestedQty != null &&
      requestedQty > beforeAvailNoChange + 0.0005
    ) {
      return {
        status: 'flagged',
        rate: null,
        needsTimingChoice: false,
        reason: `Before-purchase quantity (${requestedQty} ${ingredient.unit}) for ${ingredient.name} on ${date} exceeds available pre-delivery stock (${beforeAvailNoChange} ${ingredient.unit}). Flagged for review.`,
      };
    }
    return { status: 'ok', rate: simRate, needsTimingChoice: false };
  }

  if (targetPurchases.length > 1) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Historical rate for ${ingredient.name} on ${date} is ambiguous because multiple rate-changing purchases share that date. Flagged for review.`,
    };
  }

  if (targetAQty !== 0) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Historical rate for ${ingredient.name} on ${date} is ambiguous because ${date} mixed a stock adjustment and a price-changing purchase on the same day. Flagged for review.`,
    };
  }

  if (existingUntimedCount > 0) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Historical rate for ${ingredient.name} on ${date} cannot be determined reliably because an existing usage entry on that date lacks confirmed Before/After purchase timing. Flagged for review.`,
    };
  }

  if (simRate === null) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Historical rate for ${ingredient.name} on ${date} lacks pre-delivery pricing history. Flagged for review.`,
    };
  }

  const beforeAvailable = roundQuantity(preStock - existingBeforeQty);
  if (beforeAvailable < -0.0005) {
    return {
      status: 'flagged',
      rate: null,
      needsTimingChoice: false,
      reason: `Confirmed before-purchase usage for ${ingredient.name} on ${date} exceeds available pre-delivery stock. Flagged for review.`,
    };
  }

  // Subtract ONLY confirmed before_purchase usage when computing post-purchase moving weighted average.
  const postDayRate = round2(
    (Math.max(beforeAvailable, 0) * simRate + dayPCost) /
      (Math.max(beforeAvailable, 0) + dayPQty),
  );

  if (!timing) {
    return {
      status: 'needs_timing',
      rate: null,
      needsTimingChoice: true,
      beforePurchaseRate: simRate,
      afterPurchaseRate: postDayRate,
      beforePurchaseAvailable: beforeAvailable,
      sameDayPurchaseQty: dayPQty,
      reason: `Purchase timing required for ${ingredient.name} on ${date}: confirm Before purchase (₹${simRate.toFixed(2)}/${ingredient.unit}, max ${beforeAvailable} ${ingredient.unit}) or After purchase (₹${postDayRate.toFixed(2)}/${ingredient.unit}).`,
    };
  }

  if (timing === 'before_purchase') {
    if (existingAfterQty > 0.0005) {
      return {
        status: 'flagged',
        rate: null,
        needsTimingChoice: false,
        reason: `${ingredient.name} already has After-purchase usage recorded on ${date}; adding Before-purchase usage would span a rate change. Flagged for review.`,
      };
    }
    if (requestedQty != null && requestedQty > beforeAvailable + 0.0005) {
      return {
        status: 'flagged',
        rate: null,
        needsTimingChoice: false,
        reason: `Before-purchase quantity (${requestedQty} ${ingredient.unit}) for ${ingredient.name} on ${date} exceeds available pre-delivery stock (${beforeAvailable} ${ingredient.unit}) and spans the rate change. Flagged for review.`,
      };
    }
    return {
      status: 'ok',
      rate: simRate,
      needsTimingChoice: false,
      beforePurchaseRate: simRate,
      afterPurchaseRate: postDayRate,
      beforePurchaseAvailable: beforeAvailable,
      sameDayPurchaseQty: dayPQty,
    };
  }

  return {
    status: 'ok',
    rate: postDayRate,
    needsTimingChoice: false,
    beforePurchaseRate: simRate,
    afterPurchaseRate: postDayRate,
    beforePurchaseAvailable: beforeAvailable,
    sameDayPurchaseQty: dayPQty,
  };
}

export function resolveIngredientHistoricalPrice(
  ingredient: Ingredient,
  date: string,
  entries: StockTransaction[],
  allTransactions: StockTransaction[],
  purchaseTiming?: PurchaseTimingInput | null,
  requestedQty?: number | null,
): HistoricalPriceResolution {
  const ingEntries = entries.filter((t) => t.ingredient_id === ingredient.ingredient_id);
  const oldQty = roundQuantity(ingEntries.reduce((sum, t) => sum + Math.abs(t.quantity), 0));
  const oldCost =
    Math.round(ingEntries.reduce((sum, t) => sum + (Number(t.total_cost) || 0), 0) * 100) / 100;

  if (oldQty > 0) {
    const existingTimings = [
      ...new Set(
        ingEntries
          .map((e) => e.purchase_timing)
          .filter((t): t is PurchaseTiming => t === 'before_purchase' || t === 'after_purchase'),
      ),
    ];
    if (existingTimings.length > 1) {
      return {
        status: 'flagged',
        rate: null,
        oldQty,
        oldCost,
        reason: `Mixed Before-purchase and After-purchase timings found for ${ingredient.name} on ${date}. Flagged for review.`,
      };
    }

    const hasUntimed = ingEntries.some((e) => !e.purchase_timing);
    const timingInput = typeof purchaseTiming === 'string' && purchaseTiming.trim() ? purchaseTiming.trim() : null;

    if (hasUntimed && timingInput) {
      if (
        timingInput === 'after_purchase' &&
        allTransactions.some(
          (t) =>
            !ingEntries.some((e) => e.id === t.id) &&
            t.ingredient_id === ingredient.ingredient_id &&
            t.txn_type === 'usage' &&
            resolveTransactionDate(t).date === date &&
            t.purchase_timing === 'before_purchase',
        )
      ) {
        return {
          status: 'flagged',
          rate: null,
          oldQty,
          oldCost,
          reason: `Combined daily usage for ${ingredient.name} on ${date} spans a rate change (Before-purchase usage already saved today). Flagged for review.`,
        };
      }
      const strippedAll = allTransactions.filter(
        (t) => !ingEntries.some((e) => e.id === t.id),
      );
      const ingWithoutOld: Ingredient = {
        ...ingredient,
        current_stock: roundQuantity(ingredient.current_stock + oldQty),
      };
      const resolvedUntimed = resolveHistoricalUsageRate(
        ingWithoutOld,
        date,
        strippedAll,
        timingInput as PurchaseTimingInput,
        requestedQty,
      );
      if (resolvedUntimed.status === 'flagged') {
        return {
          status: 'flagged',
          rate: null,
          oldQty,
          oldCost,
          reason: resolvedUntimed.reason,
        };
      }
      if (resolvedUntimed.status === 'needs_timing') {
        return {
          status: 'needs_timing',
          rate: null,
          oldQty,
          oldCost,
          reason: resolvedUntimed.reason,
          beforePurchaseRate: resolvedUntimed.beforePurchaseRate,
          afterPurchaseRate: resolvedUntimed.afterPurchaseRate,
          beforePurchaseAvailable: resolvedUntimed.beforePurchaseAvailable,
          sameDayPurchaseQty: resolvedUntimed.sameDayPurchaseQty,
          needsTimingConfirmationForExisting: true,
        };
      }
      return { status: 'ok', rate: resolvedUntimed.rate, oldQty, oldCost };
    }

    // Check if an existing untimed entry sits on a rate-changing purchase date (needs confirmation).
    if (hasUntimed && !timingInput) {
      const strippedAll = allTransactions.filter(
        (t) => !ingEntries.some((e) => e.id === t.id),
      );
      const ingWithoutOld: Ingredient = {
        ...ingredient,
        current_stock: roundQuantity(ingredient.current_stock + oldQty),
      };
      const probe = resolveHistoricalUsageRate(ingWithoutOld, date, strippedAll, null, requestedQty);
      if (probe.status === 'needs_timing') {
        return {
          status: 'needs_timing',
          rate: null,
          oldQty,
          oldCost,
          reason: `Existing usage for ${ingredient.name} on ${date} lacks confirmed Before/After purchase timing relative to that day's purchase.`,
          beforePurchaseRate: probe.beforePurchaseRate,
          afterPurchaseRate: probe.afterPurchaseRate,
          beforePurchaseAvailable: probe.beforePurchaseAvailable,
          sameDayPurchaseQty: probe.sameDayPurchaseQty,
          needsTimingConfirmationForExisting: true,
        };
      }
      if (
        probe.status === 'flagged' &&
        strippedAll.some(
          (t) =>
            t.ingredient_id === ingredient.ingredient_id &&
            t.txn_type === 'purchase' &&
            t.quantity > 0 &&
            resolveTransactionDate(t).date === date,
        )
      ) {
        return {
          status: 'flagged',
          rate: null,
          oldQty,
          oldCost,
          reason: probe.reason,
        };
      }
    }

    if (
      existingTimings[0] === 'before_purchase' &&
      requestedQty != null &&
      requestedQty > oldQty
    ) {
      const strippedAll = allTransactions.filter(
        (t) => !ingEntries.some((e) => e.id === t.id),
      );
      const ingWithoutOld: Ingredient = {
        ...ingredient,
        current_stock: roundQuantity(ingredient.current_stock + oldQty),
      };
      const capCheck = resolveHistoricalUsageRate(
        ingWithoutOld,
        date,
        strippedAll,
        'before_purchase',
        requestedQty,
      );
      if (capCheck.status === 'flagged') {
        return {
          status: 'flagged',
          rate: null,
          oldQty,
          oldCost,
          reason: capCheck.reason,
        };
      }
    }

    let explicitPrice: number | null = null;
    let maxLower: number | null = null;
    let minUpper: number | null = null;
    let sumQty = 0;
    let sumCost = 0;

    for (const row of ingEntries) {
      const rowQty = Math.abs(row.quantity);
      if (!Number.isFinite(rowQty) || rowQty <= 0) {
        return {
          status: 'flagged',
          rate: null,
          oldQty,
          oldCost,
          reason: `Original quantity for ${ingredient.name} on ${date} is invalid. Flagged for review.`,
        };
      }

      const rawUnitPrice =
        row.unit_price != null && Number.isFinite(Number(row.unit_price))
          ? Number(row.unit_price)
          : null;
      const rawCost =
        row.total_cost != null && Number.isFinite(Number(row.total_cost))
          ? Number(row.total_cost)
          : null;

      let rowLower: number;
      let rowUpper: number;

      if (rawUnitPrice !== null) {
        if (rawUnitPrice < 0) {
          return {
            status: 'flagged',
            rate: null,
            oldQty,
            oldCost,
            reason: `Original recorded rate for ${ingredient.name} on ${date} is invalid. Flagged for review.`,
          };
        }
        if (
          rawCost !== null &&
          Math.abs(Math.round(rowQty * rawUnitPrice * 100) / 100 - rawCost) > 0.02
        ) {
          return {
            status: 'flagged',
            rate: null,
            oldQty,
            oldCost,
            reason: `Saved cost and recorded unit rate disagree for ${ingredient.name} on ${date}. Flagged for review.`,
          };
        }
        if (explicitPrice !== null && Math.abs(explicitPrice - rawUnitPrice) > 0.0001) {
          return {
            status: 'flagged',
            rate: null,
            oldQty,
            oldCost,
            reason: `Multiple original rates found for ${ingredient.name} on ${date}. Flagged for review instead of using current price.`,
          };
        }
        explicitPrice = rawUnitPrice;
        rowLower = rawUnitPrice;
        rowUpper = rawUnitPrice;
      } else {
        if (rawCost === null || rawCost <= 0) {
          return {
            status: 'flagged',
            rate: null,
            oldQty,
            oldCost,
            reason: `Original recorded rate for ${ingredient.name} on ${date} could not be determined reliably. Flagged for review instead of using current price.`,
          };
        }
        rowLower = (rawCost - 0.0051) / rowQty;
        rowUpper = (rawCost + 0.0051) / rowQty;
      }

      maxLower = maxLower === null ? rowLower : Math.max(maxLower, rowLower);
      minUpper = minUpper === null ? rowUpper : Math.min(minUpper, rowUpper);
      sumQty += rowQty;
      sumCost += rawCost !== null ? rawCost : Math.round(rowQty * (rawUnitPrice ?? 0) * 100) / 100;
    }

    if (
      sumQty <= 0 ||
      maxLower === null ||
      minUpper === null ||
      maxLower > minUpper + 0.000001 ||
      (explicitPrice !== null &&
        (explicitPrice < maxLower - 0.000001 || explicitPrice > minUpper + 0.000001))
    ) {
      return {
        status: 'flagged',
        rate: null,
        oldQty,
        oldCost,
        reason: `Multiple original rates found for ${ingredient.name} on ${date}. Flagged for review instead of using current price.`,
      };
    }

    const rate = explicitPrice !== null ? explicitPrice : sumCost / sumQty;
    return { status: 'ok', rate, oldQty, oldCost };
  }

  if (
    purchaseTiming === 'after_purchase' &&
    allTransactions.some(
      (t) =>
        t.ingredient_id === ingredient.ingredient_id &&
        t.txn_type === 'usage' &&
        resolveTransactionDate(t).date === date &&
        t.purchase_timing === 'before_purchase',
    )
  ) {
    return {
      status: 'flagged',
      rate: null,
      oldQty: 0,
      oldCost: 0,
      reason: `Combined daily usage for ${ingredient.name} on ${date} spans a rate change (Before-purchase usage already saved today). Flagged for review.`,
    };
  }

  const resolved = resolveHistoricalUsageRate(
    ingredient,
    date,
    allTransactions,
    purchaseTiming,
    requestedQty,
  );
  if (resolved.status === 'flagged') {
    return {
      status: 'flagged',
      rate: null,
      oldQty: 0,
      oldCost: 0,
      reason: resolved.reason,
    };
  }
  if (resolved.status === 'needs_timing') {
    return {
      status: 'needs_timing',
      rate: null,
      oldQty: 0,
      oldCost: 0,
      reason: resolved.reason,
      beforePurchaseRate: resolved.beforePurchaseRate,
      afterPurchaseRate: resolved.afterPurchaseRate,
      beforePurchaseAvailable: resolved.beforePurchaseAvailable,
      sameDayPurchaseQty: resolved.sameDayPurchaseQty,
    };
  }

  return {
    status: 'ok',
    rate: resolved.rate,
    oldQty: 0,
    oldCost: 0,
  };
}

export function evaluateDailyUsageEdit(
  ingredients: Ingredient[],
  drafts: Record<string, QuantityDraft>,
  savedQuantities: Record<string, number>,
  dateEntries: StockTransaction[],
  allTransactions: StockTransaction[],
  date: string,
  purchaseTimings?: Record<string, PurchaseTimingInput>,
): DailyUsageEditEvaluation {
  const items: EvaluatedBatchItem[] = [];
  const errors: Record<string, string> = {};
  const flaggedItems: { ingredientId: string; name: string; reason: string }[] = [];
  const timingPrompts: TimingPromptItem[] = [];
  let totalCost = 0;
  let hasQuantityChanges = false;
  let hasTimingChanges = false;

  for (const ing of ingredients) {
    const ingEntries = dateEntries.filter((t) => t.ingredient_id === ing.ingredient_id);
    const oldQty = roundQuantity(savedQuantities[ing.ingredient_id] || 0);
    const oldCost =
      Math.round(
        ingEntries.reduce((sum, t) => sum + (Number(t.total_cost) || 0), 0) * 100,
      ) / 100;

    const draft = drafts[ing.ingredient_id] ?? EMPTY_QUANTITY;
    const hasInput = Boolean(draft.major.trim() || draft.minor.trim());
    const qty = draftToQuantity(draft, ing.unit);

    if (hasInput && (qty == null || qty < 0)) {
      errors[ing.ingredient_id] = 'Enter a non-negative quantity (up to 3 decimals)';
      continue;
    }

    const newQty = roundQuantity(qty || 0);
    const chosenTiming = purchaseTimings?.[ing.ingredient_id] || null;
    const isTimingConfirmOnUntimed =
      oldQty > 0 && newQty === oldQty && Boolean(chosenTiming) && ingEntries.some((e) => !e.purchase_timing);

    if (newQty === oldQty && !isTimingConfirmOnUntimed) {
      if (newQty > 0) {
        items.push({ ingredientId: ing.ingredient_id, quantity: newQty });
      }
      totalCost += oldCost;
      continue;
    }

    if (newQty !== oldQty) hasQuantityChanges = true;
    if (isTimingConfirmOnUntimed) hasTimingChanges = true;

    const availableStock = roundQuantity(ing.current_stock + oldQty);
    if (newQty > oldQty && !ing.active) {
      errors[ing.ingredient_id] = 'Inactive ingredient cannot add new usage';
      continue;
    }
    if (newQty > oldQty && newQty > availableStock) {
      errors[ing.ingredient_id] = `Only ${availableStock} ${ing.unit} available`;
      continue;
    }

    if (newQty === 0) {
      continue;
    }

    // Probe without timing so the UI can keep showing the timing selector even after a choice is made.
    const baseProbe = resolveIngredientHistoricalPrice(
      ing,
      date,
      dateEntries,
      allTransactions,
      null,
      newQty,
    );
    const resolution = chosenTiming
      ? resolveIngredientHistoricalPrice(
          ing,
          date,
          dateEntries,
          allTransactions,
          chosenTiming,
          newQty,
        )
      : baseProbe;

    if (baseProbe.status === 'needs_timing') {
      timingPrompts.push({
        ingredientId: ing.ingredient_id,
        name: ing.name,
        unit: ing.unit,
        quantity: newQty,
        beforePurchaseRate: baseProbe.beforePurchaseRate!,
        afterPurchaseRate: baseProbe.afterPurchaseRate!,
        beforePurchaseAvailable: baseProbe.beforePurchaseAvailable!,
        sameDayPurchaseQty: baseProbe.sameDayPurchaseQty!,
        isExistingUntimed: baseProbe.needsTimingConfirmationForExisting,
      });
    }

    if (resolution.status === 'needs_timing') {
      const reason =
        resolution.reason ||
        `Confirm Before or After same-day purchase for ${ing.name} on ${date}.`;
      errors[ing.ingredient_id] = reason;
      items.push({ ingredientId: ing.ingredient_id, quantity: newQty });
      continue;
    }

    if (resolution.status === 'flagged' || resolution.rate === null) {
      const reason =
        resolution.reason ||
        `Original rate for ${ing.name} on ${date} is flagged for review instead of using current price.`;
      errors[ing.ingredient_id] = reason;
      flaggedItems.push({ ingredientId: ing.ingredient_id, name: ing.name, reason });
      items.push({ ingredientId: ing.ingredient_id, quantity: newQty });
      continue;
    }

    const timingToSend =
      chosenTiming === 'before_purchase' || chosenTiming === 'after_purchase'
        ? chosenTiming
        : undefined;

    items.push({
      ingredientId: ing.ingredient_id,
      quantity: newQty,
      ...(timingToSend ? { purchaseTiming: timingToSend } : {}),
      ...(oldQty === 0 || isTimingConfirmOnUntimed ? { expectedRate: resolution.rate } : {}),
    });
    totalCost += Math.round(newQty * resolution.rate * 100) / 100;
  }

  return {
    items,
    hasQuantityChanges,
    hasTimingChanges,
    totalCost: Math.round(totalCost * 100) / 100,
    errors,
    flaggedItems,
    timingPrompts,
  };
}
