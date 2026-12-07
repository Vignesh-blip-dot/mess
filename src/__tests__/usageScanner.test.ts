import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scanMealUsageSheet } from '../lib/geminiUsageScanner';
import { callGeminiVisionJson } from '../lib/geminiCore';
import type { Ingredient } from '../types';
vi.mock('../lib/geminiCore', () => ({
  getGeminiApiKey: () => 'test',
  optimizeImageForOcr: vi.fn().mockResolvedValue({ base64Data: 'test', mimeType: 'image/png' }),
  callGeminiVisionJson: vi.fn(),
  parseGeminiJsonResponse: JSON.parse,
}));
const items: Ingredient[] = [
  {
    ingredient_id: 'gram',
    name: 'Gram Flour',
    name_telugu: 'శనగపిండి',
    category: 'provisions',
    unit: 'kg',
    active: true,
    tracks_usage: true,
    current_stock: 50,
    current_price: 50,
  },
  {
    ingredient_id: 'onion',
    name: 'Tea Powder',
    name_telugu: 'టీ పౌడర్',
    category: 'perishable',
    unit: 'kg',
    active: true,
    tracks_usage: false,
    current_stock: 50,
    current_price: 50,
  },
  {
    ingredient_id: 'ragi',
    name: 'Ragi Flour',
    name_telugu: 'రాగి పిండి',
    category: 'provisions',
    unit: 'kg',
    active: true,
    tracks_usage: true,
    current_stock: 25,
    current_price: 48,
  },
  {
    ingredient_id: 'rice',
    name: 'Rice',
    name_telugu: 'బియ్యం',
    category: 'provisions',
    unit: 'bag',
    active: true,
    tracks_usage: true,
    current_stock: 10,
    current_price: 1350,
  },
  {
    ingredient_id: 'oil',
    name: 'Cooking Oil',
    name_telugu: 'నూనె',
    category: 'provisions',
    unit: 'tin',
    active: true,
    tracks_usage: true,
    current_stock: 10,
    current_price: 2500,
  },
];
const mockResponse = (value: unknown) =>
  vi.mocked(callGeminiVisionJson).mockResolvedValue(JSON.stringify(value));
beforeEach(() => vi.clearAllMocks());
describe('usage sheet OCR adapter', () => {
  it('fills sums and formerly excluded ingredients, retaining explicit old dates', async () => {
    mockResponse({
      usage_date: '2024-11-23',
      items: [
        { raw_name: 'శనగపిండి', quantity: '5+14', unit: 'kg', confidence: 0.9 },
        {
          raw_name: 'Tea Powder',
          matched_ingredient_id: 'onion',
          quantity: 300,
          unit: 'g',
          confidence: 0.9,
        },
      ],
    });
    const result = await scanMealUsageSheet(new Blob(), items);
    expect(result.usage_date).toBe('2024-11-23');
    expect(result.items.map((i) => [i.matched_ingredient_id, i.quantity, i.unit])).toEqual([
      ['gram', 19, 'kg'],
      ['onion', 300, 'g'],
    ]);
    const prompt = vi.mocked(callGeminiVisionJson).mock.calls[0][0].systemPrompt;
    expect(prompt).toContain('Only extract rows with a handwritten quantity');
    expect(prompt).toContain('Tea Powder');
  });
  it('keeps unreadable quantities, ignores items sourced from Remarks, and still reads Ragi Flour from its cell', async () => {
    mockResponse({
      usage_date: '2026-02-30',
      items: [
        { raw_name: 'Gram Flour', matched_ingredient_id: 'gram', quantity: null, confidence: 0.2 },
        { raw_name: 'Saffron', quantity: 3, unit: 'kg', confidence: 0.9 },
        { raw_name: 'Ragi - 3', matched_ingredient_id: 'ragi', quantity: 3, unit: 'kg', confidence: 0.9, from_remarks: true },
        { raw_name: 'Ragi - 3', matched_ingredient_id: 'ragi', quantity: 3, unit: 'kg', confidence: 0.9, source: 'remarks' },
        { raw_name: 'రాగి పిండి', matched_ingredient_id: 'ragi', quantity: 3, unit: 'kg', confidence: 0.95 },
      ],
    });
    const result = await scanMealUsageSheet(new Blob(), items);
    expect(result.usage_date).toBeNull();
    expect(result.items).toHaveLength(3);
    expect(result.items[0].quantity).toBe(0);
    expect(result.items[0].confidence).toBe(0);
    expect(result.items[1].matched_ingredient_id).toBe('');
    expect(result.items[2].matched_ingredient_id).toBe('ragi');
    expect(result.items[2].quantity).toBe(3);

    const prompt = vi.mocked(callGeminiVisionJson).mock.calls[0][0].systemPrompt;
    expect(prompt).toContain('NEVER treat notes or numbers written in the Remarks area (such as "Ragi - 3") as ingredient quantities');
    expect(prompt).toContain("an ingredient is ONLY extracted when a handwritten quantity appears in that ingredient's dedicated quantity cell");
    expect(prompt).not.toContain('extract it as an item');
  });
  it('maps generic kg/litre column readings to bag/tin/bottle catalog units when non-convertible', async () => {
    mockResponse({
      usage_date: '2026-11-23',
      items: [
        { raw_name: 'బియ్యం', matched_ingredient_id: 'rice', quantity: 7, unit: 'kg', confidence: 0.95 },
        { raw_name: 'నూనె', matched_ingredient_id: 'oil', quantity: 4, unit: 'litre', confidence: 0.95 },
      ],
    });
    const result = await scanMealUsageSheet(new Blob(), items);
    expect(result.items.map((i) => [i.matched_ingredient_id, i.quantity, i.unit])).toEqual([
      ['rice', 7, 'bag'],
      ['oil', 4, 'tin'],
    ]);
  });
});
