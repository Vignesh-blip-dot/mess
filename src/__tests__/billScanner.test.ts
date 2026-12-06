import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scanProvisionalBill } from '../lib/geminiBillScanner';
import { callGeminiVisionJson, resolveBestUnit } from '../lib/geminiCore';
import type { Ingredient } from '../types';

vi.mock('../lib/geminiCore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/geminiCore')>();
  return {
    ...actual,
    getGeminiApiKey: () => 'test-key',
    optimizeImageForOcr: vi.fn().mockResolvedValue({ base64Data: 'test', mimeType: 'image/jpeg' }),
    callGeminiVisionJson: vi.fn(),
    parseGeminiJsonResponse: JSON.parse,
  };
});

const catalog: Ingredient[] = [
  {
    ingredient_id: 'atta',
    name: 'Wheat Flour',
    name_telugu: 'గోధుమపిండి',
    category: 'provisions',
    unit: 'kg',
    active: true,
    tracks_usage: true,
    current_stock: 100,
    current_price: 45,
  },
  {
    ingredient_id: 'coriander',
    name: 'Coriander Powder',
    name_telugu: 'ధనియాల పౌడర్',
    category: 'provisions',
    unit: 'kg',
    active: true,
    tracks_usage: true,
    current_stock: 20,
    current_price: 200,
  },
  {
    ingredient_id: 'chilli',
    name: 'Chilli Powder',
    name_telugu: 'మిర్చి పౌడర్',
    category: 'provisions',
    unit: 'kg',
    active: true,
    tracks_usage: true,
    current_stock: 50,
    current_price: 330,
  },
  {
    ingredient_id: 'sauce',
    name: 'Tomato Sauce',
    name_telugu: 'టమాటా సాస్',
    category: 'provisions',
    unit: 'bottle',
    active: true,
    tracks_usage: true,
    current_stock: 10,
    current_price: 85,
  },
  {
    ingredient_id: 'drychilli',
    name: 'Dried Red Chillies',
    name_telugu: 'ఎండుమిర్చి',
    category: 'provisions',
    unit: 'bag',
    active: true,
    tracks_usage: true,
    current_stock: 4,
    current_price: 3800,
  },
];

beforeEach(() => vi.clearAllMocks());

describe('provisional bill OCR adapter', () => {
  it('computes tax-inclusive totals and converts pcs pack sizes into kg without scaling kg-billed lines', async () => {
    vi.mocked(callGeminiVisionJson).mockResolvedValue(
      JSON.stringify({
        vendor: 'Viswa Sai Traders',
        invoice_date: '2026-11-25',
        invoice_number: 'CREDIT/73/TAX',
        is_continued: true,
        total_amount: null,
        items: [
          {
            raw_name: 'ATTA 2KGS',
            matched_ingredient_id: 'atta',
            billed_quantity: 250,
            billed_unit: 'pcs',
            billed_rate_incl_tax: 95,
            quantity: 250,
            unit: 'kg',
            rate: 95,
            total_cost: 23750,
            confidence: 0.95,
          },
          {
            raw_name: 'DHANIYA POWDER 500GMS',
            matched_ingredient_id: 'coriander',
            billed_quantity: 30,
            billed_unit: 'pcs',
            billed_rate_incl_tax: 105,
            quantity: 15,
            unit: 'kg',
            rate: 105,
            total_cost: 3150,
            confidence: 0.95,
          },
          {
            raw_name: 'CHILLI POWDER 500GMS',
            matched_ingredient_id: 'chilli',
            billed_quantity: 75,
            billed_unit: 'kgs',
            billed_rate_incl_tax: 340,
            quantity: 75,
            unit: 'kg',
            rate: 340,
            total_cost: 25500,
            confidence: 0.96,
          },
          {
            raw_name: 'TOMATO SAUCE',
            matched_ingredient_id: 'sauce',
            billed_quantity: 12,
            billed_unit: 'pcs',
            billed_rate_incl_tax: 85,
            quantity: 12,
            unit: 'bottle',
            rate: 85,
            total_cost: 1020,
            confidence: 0.95,
          },
          {
            raw_name: 'DRY CHILLI',
            matched_ingredient_id: 'drychilli',
            billed_quantity: 50,
            billed_unit: 'kgs',
            billed_rate_incl_tax: 310,
            quantity: 50,
            unit: 'bag',
            rate: 310,
            total_cost: 15500,
            confidence: 0.99,
          },
        ],
      }),
    );

    const data = await scanProvisionalBill(new Blob(), catalog);
    expect(data.vendor).toBe('Viswa Sai Traders');
    expect(data.is_continued).toBe(true);
    expect(data.items.map((i) => [i.matched_ingredient_id, i.quantity, i.unit, i.rate, i.total_cost])).toEqual([
      ['atta', 500, 'kg', 47.5, 23750],
      ['coriander', 15, 'kg', 210, 3150],
      ['chilli', 75, 'kg', 340, 25500],
      ['sauce', 12, 'bottle', 85, 1020],
      ['drychilli', 50, 'kg', 310, 15500],
    ]);
    expect(resolveBestUnit('bottle', catalog[3])).toBe('bottle');
  });
});
