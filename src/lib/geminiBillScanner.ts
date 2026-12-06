import { parseQuantity, toBaseQuantity, trackedSheetIngredients } from './dailySheet';
import { Ingredient } from '../types';
import { findBestIngredientMatch } from './fuzzyMatch';
import {
  SUSPENDED_KEY_PREFIXES,
  isSuspendedKey,
  getDefaultGeminiApiKey,
  getGeminiApiKey,
  setGeminiApiKey,
  fileToBase64,
  optimizeImageForOcr,
  resolveBestUnit,
  callGeminiVisionJson,
  parseGeminiJsonResponse,
} from './geminiCore';

export {
  SUSPENDED_KEY_PREFIXES,
  isSuspendedKey,
  getDefaultGeminiApiKey,
  getGeminiApiKey,
  setGeminiApiKey,
  fileToBase64,
  optimizeImageForOcr,
};

export interface ExtractedBillItem {
  id: string;
  raw_name: string;
  matched_ingredient_id: string;
  matched_ingredient_name: string;
  quantity: number;
  unit: string;
  rate: number | null;
  total_cost: number;
  confidence: number;
  is_matched: boolean;
  page?: number;
}

export interface ExtractedBillData {
  vendor: string | null;
  invoice_date: string | null;
  invoice_number: string | null;
  total_amount: number | null;
  is_continued?: boolean;
  items: ExtractedBillItem[];
}

/**
 * Scans a provisional bill image/document using Gemini Vision.
 */
export async function scanProvisionalBill(
  file: File | Blob,
  registeredIngredients: Ingredient[],
  customApiKey?: string,
  onProgress?: (message: string) => void,
  pageNumber: number = 1
): Promise<ExtractedBillData> {
  const apiKey = (customApiKey || getGeminiApiKey()).trim();

  if (!apiKey) {
    throw new Error(
      'Gemini API Key is not configured. Please enter your free Gemini API Key from Google AI Studio.'
    );
  }

  onProgress?.(`Optimizing invoice photo for Page ${pageNumber}...`);
  const { base64Data, mimeType } = await optimizeImageForOcr(file);

  const ingredients = trackedSheetIngredients(registeredIngredients).filter(
    (i) => i.active
  );

  const inventoryCatalog = ingredients
    .map((ing) => {
      const units = [
        ing.unit,
        ...(ing.conversions?.map((c) => `${c.unit_name} (=${c.multiplier}${ing.unit})`) || []),
      ];
      return `ID: "${ing.ingredient_id}" | Name: "${ing.name}"${ing.name_telugu ? ` (${ing.name_telugu})` : ''} | Units: [${units.join(', ')}]`;
    })
    .join('\n');

  const systemPrompt = `You are a specialized AI invoice parser for Indian student hostel mess bulk ingredients.
Your task is to accurately extract line items from this wholesale grocery / Kirana store invoice, tax invoice, or mandi receipt.

The user tracks inventory for these registered ingredients:
${inventoryCatalog}

CRITICAL MANDATORY RULE — ALWAYS USE "Rate (Incl. of Tax)" & BILL PACK WEIGHTS:
Many Indian wholesale GST invoices have multiple rate columns:
1. "Rate (Incl. of Tax)" (Unit rate including GST — per the invoice's "per" column: pcs, kgs, TINS)
2. "Rate" (Base taxable rate excluding GST)
3. "Amount" (Pre-tax subtotal = billed_quantity * base rate)

YOU MUST ALWAYS EXTRACT AND USE "Rate (Incl. of Tax)"!
- "billed_quantity": Exact numeric value in the invoice's "Quantity" column (e.g., 250 for "ATTA 2KGS" with "250 pcs", 30 for "DHANIYA POWDER 500GMS" with "30 pcs", 10 for "TURMERIC" with "10.000 kgs").
- "billed_unit": Unit in the invoice's "per" column (e.g., "pcs", "kgs", "TINS").
- "billed_rate_incl_tax": Exact numeric value in the "Rate (Incl. of Tax)" column (price per billed_unit, e.g., 95.00 per pcs, 105.00 per pcs, 2595.00 per TIN). DO NOT use pre-tax "Rate".
- "total_cost": Calculate strictly as: billed_quantity * billed_rate_incl_tax. DO NOT copy the pre-tax "Amount" column, and NEVER multiply kg-weight by per-pcs rate!
- Converting packs ("pcs") to weight ("kg") vs count units ("tin", "bag", "bottle", "pieces"):
  - If the catalog ingredient uses "kg" and the bill bills in "pcs" of a named pack weight (2KGS, 500GMS, 100GMS, 50GMS), convert "quantity" to total kg (billed_quantity * pack_kg) and set "unit" = "kg", and "rate" = total_cost / quantity (per kg), while keeping total_cost = billed_quantity * billed_rate_incl_tax!
  - If the catalog ingredient uses "bottle", "tin", "bag", or "pieces" (e.g., Tomato Sauce 12 pcs, Chilli Sauce 24 pcs, Hing 40 pcs, Freedom Oil 130 TINS), keep quantity = billed_quantity (12, 24, 40, 130), unit = catalog unit (bottle, tin, pieces), and rate = billed_rate_incl_tax.

Real examples from wholesale invoices:
- "TURMERIC": Quantity = 10 kgs, Rate (Incl. of Tax) = 220.00 per kgs
  -> billed_quantity = 10, billed_unit = "kgs", billed_rate_incl_tax = 220.00, quantity = 10, unit = "kg", rate = 220.00, total_cost = 2200.00
- "ATTA 2KGS": Quantity = 250 pcs, Rate (Incl. of Tax) = 95.00 per pcs
  -> billed_quantity = 250, billed_unit = "pcs", billed_rate_incl_tax = 95.00, quantity = 500 (250 * 2 kg), unit = "kg", total_cost = 23750.00 (250 * 95), rate = 47.50
- "DHANIYA POWDER 500GMS": Quantity = 30 pcs, Rate (Incl. of Tax) = 105.00 per pcs
  -> billed_quantity = 30, billed_unit = "pcs", billed_rate_incl_tax = 105.00, quantity = 15 (30 * 0.5 kg), unit = "kg", total_cost = 3150.00 (30 * 105), rate = 210.00
- "KASHMIRCHILLI 100GMS": Quantity = 100 pcs, Rate (Incl. of Tax) = 126.00 per pcs
  -> billed_quantity = 100, billed_unit = "pcs", billed_rate_incl_tax = 126.00, quantity = 10 (100 * 0.1 kg), unit = "kg", total_cost = 12600.00 (100 * 126), rate = 1260.00
- "FREEDOM OIL 15LTS": Quantity = 130 TINS, Rate (Incl. of Tax) = 2595.00 per TINS
  -> billed_quantity = 130, billed_unit = "TINS", billed_rate_incl_tax = 2595.00, quantity = 130, unit = "tin", rate = 2595.00, total_cost = 337350.00
- "TOMATO SAUCE": Quantity = 12 pcs, Rate (Incl. of Tax) = 85.00 per pcs
  -> billed_quantity = 12, billed_unit = "pcs", billed_rate_incl_tax = 85.00, quantity = 12, unit = "bottle", rate = 85.00, total_cost = 1020.00

CRITICAL MANDATORY RULE — MULTI-PAGE & CONTINUATION INVOICES:
This image may be Page 1, Page 2, or a continuation sheet of a multi-page invoice.
- If the image contains text such as "continued ...", "continued on page...", or indicates that more items follow on the next page, set "is_continued": true. Otherwise set "is_continued": false.
- If this is Page 2 or a continuation sheet, extract all items on this page (even if line numbers start from 35, 36, etc.).
- If this page has the final invoice summary at the bottom (e.g., CGST, SGST, Round Off, Loading/Transportation Charges, and the Invoice Grand Total like ₹4,42,360.00), set "total_amount" to that grand total. If it is an intermediate page without a grand total, "total_amount" can be null.

Instructions:
1. Identify the Vendor/Store name (e.g., "Viswa Sai Traders", "Sri Venkateswara Rice Mill").
2. Identify the Invoice Date in YYYY-MM-DD format (convert DD-MMM-YY or DD/MM/YYYY into YYYY-MM-DD).
3. Identify Invoice/Challan Number if present.
4. Extract each ingredient purchased:
   - "raw_name": The exact item text written on the bill.
   - "matched_ingredient_id": The ID of the matching item from the inventory catalog above (or null if no match).
   - "quantity": Number of units purchased (numeric e.g., 2, 5, 10, 25.5).
   - "unit": The unit used (e.g. "kg", "tin", "bag", "bottle", "litre", "25 kg Bag"). Match the exact unit name from the catalog if present.
   - "rate": The unit price INCLUSIVE of tax from "Rate (Incl. of Tax)" (numeric).
   - "total_cost": Total line cost in Rupees = quantity * rate_incl_of_tax (numeric).
   - "confidence": A score from 0.0 to 1.0 of your certainty.
5. Only extract grocery ingredients that appear on the daily mess sheet inventory catalog above. Exclude fresh perishables (milk, curd, eggs, paneer, chicken, fresh vegetables/tomatoes) and non-food or miscellaneous expenses (e.g. soap, detergents, cleaning liquids, sponges, phenyle, brooms, or other non-food supplies) — exclude them or mark matched_ingredient_id as null.
6. Return a STRICT JSON object with no markdown fences, matching:
{
  "vendor": string | null,
  "invoice_date": string | null,
  "invoice_number": string | null,
  "total_amount": number | null,
  "is_continued": boolean,
  "items": [
    {
      "raw_name": string,
      "matched_ingredient_id": string | null,
      "billed_quantity": number | null,
      "billed_unit": string | null,
      "billed_rate_incl_tax": number | null,
      "quantity": number,
      "unit": string,
      "rate": number | null,
      "total_cost": number,
      "confidence": number
    }
  ]
}`;

  const rawResponseText = await callGeminiVisionJson({
    apiKey,
    systemPrompt,
    mimeType,
    base64Data,
    actionLabel: 'Extracting invoice items',
    onProgress,
  });

  let parsed: any;
  try {
    parsed = parseGeminiJsonResponse(rawResponseText);
  } catch {
    console.error('Failed to parse Gemini response JSON:', rawResponseText);
    throw new Error('Could not parse bill data into structured format. Please check the image.');
  }

  const extractedItems: ExtractedBillItem[] = [];
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    const rawName = String(item.raw_name || `Item ${i + 1}`).trim();
    let matchedIng: Ingredient | null = null;
    let confidence = typeof item.confidence === 'number' ? item.confidence : 0.8;

    if (item.matched_ingredient_id) {
      matchedIng =
        ingredients.find((p) => p.ingredient_id === item.matched_ingredient_id) || null;
    }

    if (!matchedIng) {
      const fuzzy = findBestIngredientMatch(rawName, ingredients);
      matchedIng = fuzzy.ingredient;
      if (fuzzy.confidence > 0) {
        confidence = fuzzy.confidence;
      }
    }

    let qty = parseQuantity(item.quantity) ?? 0;
    const billedQty = parseQuantity(item.billed_quantity);
    const billedUnit = String(item.billed_unit || '').trim();
    const billedRateRaw = parseFloat(item.billed_rate_incl_tax);
    const billedRate = Number.isFinite(billedRateRaw) && billedRateRaw > 0 ? billedRateRaw : null;

    let resolvedUnit = item.unit || 'kg';
    if (matchedIng) {
      resolvedUnit = resolveBestUnit(item.unit, matchedIng);
      // Guard against AI coercing kg/litre invoice weights onto bag/tin/bottle catalog units without a weight conversion
      if (/^(kgs?|kilograms?)$/i.test(billedUnit) && toBaseQuantity(qty, 'kg', matchedIng) == null) {
        resolvedUnit = 'kg';
      } else if (/^(l|lt|ltr|litres?|liters?)$/i.test(billedUnit) && toBaseQuantity(qty, 'litre', matchedIng) == null) {
        resolvedUnit = 'litre';
      }
    }

    // If invoice billed in packets (pcs) of a named pack weight (e.g. 2KGS, 500GMS, 100GMS, 50GMS)
    // and catalog tracks kg, convert pack count -> total kg if AI left qty in pack count.
    if (
      matchedIng &&
      billedQty != null &&
      billedQty > 0 &&
      /^(pcs?|pieces?|pkt|pkts?|pack|packs?|packet|packets?)$/i.test(billedUnit) &&
      /^kgs?$/i.test(resolvedUnit.trim()) &&
      Math.abs(qty - billedQty) < 0.0001
    ) {
      const m = rawName.match(/\b(\d+(?:\.\d+)?)\s*(kgs?|g|gms?|grams?)\b/i);
      if (m) {
        const val = parseFloat(m[1]);
        const packKg = /^k/i.test(m[2]) ? val : val / 1000;
        if (Number.isFinite(packKg) && packKg > 0 && packKg !== 1) {
          qty = Math.round(billedQty * packKg * 1000) / 1000;
        }
      }
    }

    const rateNum =
      typeof item.rate === 'number' && item.rate > 0
        ? item.rate
        : item.rate
        ? parseFloat(item.rate)
        : null;

    // Preserve invoice billing cost (billed_quantity * billed_rate_incl_tax) when pack sizes differ from base unit
    let cost = 0;
    if (billedQty && billedQty > 0 && billedRate) {
      cost = Math.round(billedQty * billedRate * 100) / 100;
    } else if (rateNum && rateNum > 0) {
      cost = Math.round(qty * rateNum * 100) / 100;
    } else if (item.total_cost && parseFloat(item.total_cost) > 0) {
      cost = parseFloat(item.total_cost);
    }
    const finalRate =
      cost > 0 && qty > 0
        ? Math.round((cost / qty) * 100) / 100
        : rateNum;

    extractedItems.push({
      id: `ext-${Date.now()}-${pageNumber}-${i}-${Math.random().toString(36).substring(2, 6)}`,
      raw_name: rawName,
      matched_ingredient_id: matchedIng ? matchedIng.ingredient_id : '',
      matched_ingredient_name: matchedIng ? matchedIng.name : rawName,
      quantity: qty,
      unit: resolvedUnit,
      rate: finalRate,
      total_cost: cost,
      confidence: matchedIng ? confidence : 0.2,
      is_matched: Boolean(matchedIng),
      page: pageNumber,
    });
  }

  let validDate = null;
  if (parsed?.invoice_date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.invoice_date)) {
    validDate = parsed.invoice_date;
  }

  return {
    vendor: parsed?.vendor ? String(parsed.vendor).trim() : null,
    invoice_date: validDate,
    invoice_number: parsed?.invoice_number ? String(parsed.invoice_number).trim() : null,
    total_amount: typeof parsed?.total_amount === 'number' ? parsed.total_amount : null,
    is_continued: Boolean(parsed?.is_continued),
    items: extractedItems,
  };
}

/**
 * Scans multiple pages of a multi-page provisional invoice sequentially,
 * accumulating extracted line items and preserving the latest invoice metadata.
 */
export async function scanMultipleProvisionalBillPages(
  files: (File | Blob)[],
  registeredIngredients: Ingredient[],
  customApiKey?: string,
  onProgress?: (message: string) => void
): Promise<ExtractedBillData> {
  if (files.length === 0) {
    throw new Error('No files provided to scan.');
  }

  const allItems: ExtractedBillItem[] = [];
  let detectedVendor: string | null = null;
  let detectedDate: string | null = null;
  let detectedInvoiceNumber: string | null = null;
  let detectedTotal: number | null = null;
  let lastIsContinued = false;

  for (let p = 0; p < files.length; p++) {
    const pageNum = p + 1;
    const file = files[p];
    onProgress?.(`Starting Page ${pageNum} of ${files.length}...`);

    const result = await scanProvisionalBill(
      file,
      registeredIngredients,
      customApiKey,
      (msg) => onProgress?.(`Page ${pageNum}/${files.length}: ${msg}`),
      pageNum
    );

    if (result.vendor && !detectedVendor) detectedVendor = result.vendor;
    if (result.invoice_date && !detectedDate) detectedDate = result.invoice_date;
    if (result.invoice_number && !detectedInvoiceNumber) detectedInvoiceNumber = result.invoice_number;
    if (result.total_amount !== null) detectedTotal = result.total_amount;
    lastIsContinued = Boolean(result.is_continued);

    allItems.push(...result.items);
  }

  return {
    vendor: detectedVendor,
    invoice_date: detectedDate,
    invoice_number: detectedInvoiceNumber,
    total_amount: detectedTotal,
    is_continued: lastIsContinued,
    items: allItems,
  };
}
