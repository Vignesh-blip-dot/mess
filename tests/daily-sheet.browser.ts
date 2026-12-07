// Runs the production build through a local request handler. No live services are contacted.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { SHEET_ITEMS, defaultSheetUnit, localDate } from '../src/lib/dailySheet';
import type { StockTransaction } from '../src/types';
const origin = process.env.UI_BASE_URL || 'https://sheet.test';
const output = process.env.UI_OUTPUT_DIR || '/tmp/mess-sheet-browser';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args:
    process.env.CHROMIUM_PATH && process.platform !== 'win32'
      ? [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--single-process',
          '--no-zygote',
        ]
      : undefined,
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  timezoneId: 'Asia/Kolkata',
});
const profile = {
  id: '00000000-0000-4000-8000-000000009999',
  name: 'Test Coordinator',
  role: 'admin',
  active: true,
};
const ingredients = [
  ...SHEET_ITEMS.map((i, n) => ({
    id: `00000000-0000-4000-8000-${String(n + 1).padStart(12, '0')}`,
    name: i.english,
    name_telugu: i.telugu,
    unit: defaultSheetUnit(i.key),
    category: i.key === 'onions' ? 'perishable' : 'provisions',
    tracks_usage: i.key !== 'onions',
    active: true,
    current_stock: 100,
    current_price: 50,
    conversions: [],
  })),
  {
    id: '00000000-0000-4000-8000-000000000100',
    name: 'Saffron',
    name_telugu: 'కుంకుమపువ్వు',
    unit: 'kg',
    category: 'provisions',
    tracks_usage: true,
    active: true,
    current_stock: 100,
    current_price: 50,
    conversions: [],
  },
];
const gram = ingredients.find((i) => i.name === 'Gram Flour')!;
const onion = ingredients.find((i) => i.name === 'Tea Powder')!;
const toorDal = ingredients.find((i) => i.name === 'Toor Dal')!;
const rice = ingredients.find((i) => i.name === 'Rice')!;
let txns: any[] = [];
const dailyRemarks = new Map<string, string>();
const batchReceipts = new Map<string, any>();
let failSave = false;
let rpcCalls: any[] = [];
const errors: string[] = [];
const page = await context.newPage();
page.on('pageerror', (error) => errors.push(error.message));
page.on('dialog', (dialog) => dialog.accept());
await context.addInitScript(
  ({ profile, ingredients }) => {
    sessionStorage.setItem('mess_profile', JSON.stringify(profile));
    sessionStorage.setItem('mess_access_level', 'n/a');
    localStorage.setItem('mess_custom_supabase_url', 'https://sheet-test.invalid');
    localStorage.setItem('mess_custom_supabase_key', 'fixture-key');
    localStorage.setItem('mess_gemini_api_key', 'fixture-ocr-key');
    // Seed stale legacy cache keys to verify startup scrubbing deletes them
    localStorage.setItem('mess_ingredients', JSON.stringify(ingredients));
    localStorage.setItem('mess_transactions', '[{"stale":true}]');
  },
  { profile, ingredients },
);
await context.routeWebSocket(/.*/, (socket) => socket.close());
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.origin === origin) {
    if (process.env.UI_BASE_URL) return route.continue();
    const file = path.join(
      process.cwd(),
      'dist',
      url.pathname === '/' ? 'index.html' : url.pathname,
    );
    const type: Record<string, string> = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.webmanifest': 'application/manifest+json',
    };
    try {
      return route.fulfill({
        body: await readFile(file),
        contentType: type[path.extname(file)] || 'application/octet-stream',
      });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  }
  const json = (body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (url.hostname === 'sheet-test.invalid') {
    const table = url.pathname.split('/').pop();
    if (table === 'record_mess_batch') {
      const payload = route.request().postDataJSON();
      rpcCalls.push(payload);
      if (failSave)
        return json({ message: 'Test save failure: insufficient stock', code: 'P0001' }, 400);
      if (payload.p_batch_id && batchReceipts.has(payload.p_batch_id)) {
        return json(batchReceipts.get(payload.p_batch_id));
      }
      const saved = payload.p_items.map((item: any) => {
        const ing = ingredients.find((i) => i.id === item.ingredient_id)!;
        ing.current_stock = Math.round((ing.current_stock + (payload.p_kind === 'usage' ? -item.quantity : item.quantity)) * 1000) / 1000;
        return {
          id: crypto.randomUUID(),
          ingredient_id: ing.id,
          txn_type: payload.p_kind,
          quantity: payload.p_kind === 'usage' ? -item.quantity : item.quantity,
          unit_price: payload.p_kind === 'usage' ? ing.current_price : null,
          total_cost:
            payload.p_kind === 'usage' ? Math.round(item.quantity * ing.current_price * 100) / 100 : item.total_cost,
          usage_date: payload.p_usage_date,
          meal_type: payload.p_meal_type,
          reason: payload.p_remarks,
          created_at: new Date().toISOString(),
          created_by: profile.id,
        };
      });
      txns = [...saved, ...txns];
      if (payload.p_kind === 'usage' && payload.p_remarks?.trim()) {
        dailyRemarks.set(payload.p_usage_date, payload.p_remarks.replace(/\n+$/, ''));
      }
      const res = {
        ingredients: payload.p_items.map((item: any) =>
          ingredients.find((i) => i.id === item.ingredient_id),
        ),
        transactions: saved,
      };
      if (payload.p_batch_id) batchReceipts.set(payload.p_batch_id, res);
      return json(res);
    }
    if (table === 'update_daily_usage') {
      const payload = route.request().postDataJSON();
      rpcCalls.push(payload);
      if (payload.p_batch_id && batchReceipts.has(payload.p_batch_id)) {
        return json(batchReceipts.get(payload.p_batch_id));
      }
      const round3 = (n: number) => Math.round(n * 1000) / 1000;
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const meal = payload.p_meal_type || null;
      const targetTxns = txns.filter(
        (t) =>
          t.txn_type === 'usage' &&
          t.usage_date === payload.p_usage_date &&
          (!meal || t.meal_type === meal),
      );
      const oldByIng = new Map<string, any[]>();
      for (const t of targetTxns) {
        const list = oldByIng.get(t.ingredient_id) || [];
        list.push(t);
        oldByIng.set(t.ingredient_id, list);
      }
      const newByIng = new Map<string, number>();
      for (const item of payload.p_items) {
        newByIng.set(item.ingredient_id, round3((newByIng.get(item.ingredient_id) || 0) + item.quantity));
      }
      const allIngIds = new Set([...oldByIng.keys(), ...newByIng.keys()]);
      const changedIds = new Set<string>();
      const deletedIds: string[] = [];
      const created: any[] = [];
      for (const ingId of allIngIds) {
        const oldRows = oldByIng.get(ingId) || [];
        const oldQty = round3(oldRows.reduce((s, r) => s + -r.quantity, 0));
        const newQty = round3(newByIng.get(ingId) || 0);
        if (oldQty === newQty) continue;
        changedIds.add(ingId);
        const ing = ingredients.find((i) => i.id === ingId)!;
        const rate =
          oldQty > 0
            ? Number(oldRows[0].unit_price ?? Number(oldRows[0].total_cost) / Math.abs(oldRows[0].quantity))
            : ing.current_price;
        ing.current_stock = round3(ing.current_stock + oldQty - newQty);
        for (const r of oldRows) deletedIds.push(r.id);
        if (newQty > 0) {
          created.push({
            id: crypto.randomUUID(),
            ingredient_id: ing.id,
            txn_type: 'usage',
            quantity: -newQty,
            unit_price: rate,
            total_cost: round2(newQty * rate),
            usage_date: payload.p_usage_date,
            meal_type: meal,
            reason: payload.p_remarks || null,
            created_at: new Date().toISOString(),
            created_by: profile.id,
          });
        }
      }
      if (!dailyRemarks.has(payload.p_usage_date)) {
        const legacyNote = [...new Set(targetTxns.map((t) => t.reason).filter(Boolean))].join('\n');
        if (legacyNote) dailyRemarks.set(payload.p_usage_date, legacyNote);
      }
      const deletedSet = new Set(deletedIds);
      txns = [...created, ...txns.filter((t) => !deletedSet.has(t.id))];
      const res = {
        deleted_ids: deletedIds,
        transactions: created,
        ingredients: [...changedIds].map((id) => ingredients.find((i) => i.id === id)!),
      };
      if (payload.p_batch_id) batchReceipts.set(payload.p_batch_id, res);
      return json(res);
    }
    if (table === 'save_daily_remarks') {
      const payload = route.request().postDataJSON();
      rpcCalls.push(payload);
      const text = String(payload.p_remarks ?? '').replace(/\n+$/, '');
      dailyRemarks.set(payload.p_usage_date, text);
      return json({ remark: { usage_date: payload.p_usage_date, remarks: text } });
    }
    if (table === 'daily_sheet_remarks') {
      return json([...dailyRemarks.entries()].map(([usage_date, remarks]) => ({ usage_date, remarks })));
    }
    if (table === 'ingredients') return json(ingredients);
    if (table === 'ingredient_current_stock')
      return json(ingredients.map((i) => ({ ...i, ingredient_id: i.id })));
    if (table === 'stock_transactions') {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        const row = {
          id: crypto.randomUUID(),
          ...body,
          created_at: new Date().toISOString(),
          created_by: body.created_by || profile.id,
        };
        const ing = ingredients.find((i) => i.id === row.ingredient_id);
        if (ing) ing.current_stock = Math.round((ing.current_stock + row.quantity) * 1000) / 1000;
        txns = [row, ...txns];
        return json(
          route.request().headers().accept?.includes('vnd.pgrst.object') ? row : [row],
        );
      }
      return json(txns);
    }
    if (table === 'profiles')
      return json(
        route.request().headers().accept?.includes('vnd.pgrst.object') ? profile : [profile],
      );
    if (table === 'daily_expenditure_summary' || table === 'daily_summaries')
      return json([
        {
          usage_date: localDate(),
          total_expenditure: txns.reduce((s, t) => s + t.total_cost, 0),
          student_count: null,
          guest_count: 0,
          total_people: null,
          cost_per_head: null,
        },
      ]);
    return json([]);
  }
  if (url.hostname === 'generativelanguage.googleapis.com') {
    if (url.pathname.endsWith('/models'))
      return json({
        models: [
          {
            name: 'models/gemini-flash-lite-latest',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      });
    return json({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  usage_date: localDate(),
                  items: [
                    {
                      raw_name: 'శనగపిండి',
                      matched_ingredient_id: gram.id,
                      quantity: '5+14',
                      unit: 'kg',
                      confidence: 0.99,
                    },
                    {
                      raw_name: 'Tea Powder',
                      matched_ingredient_id: onion.id,
                      quantity: 300,
                      unit: 'g',
                      confidence: 0.99,
                    },
                  ],
                }),
              },
            ],
          },
        },
      ],
    });
  }
  // Do not access any production API while testing. Optional fonts are blocked too.
  return route.abort();
});
try {
  await page.goto(origin);
  assert.equal(await page.locator('#nav-btn-adjustment').count(), 1);
  assert.equal(await page.locator('#nav-btn-adjustment-requests').count(), 0);
  assert.equal(await page.getByText('Adjustment Requests', { exact: true }).count(), 0);
  await page.locator('#nav-btn-log-usage').click();
  await page.getByRole('heading', { name: 'Log Meal Usage', exact: true }).waitFor();
  await page.locator('[aria-label="Ragi Flour kg"]:not([disabled])').waitFor();
  const leakedStorage = await page.evaluate(() => ({
    ing: localStorage.getItem('mess_ingredients'),
    txns: localStorage.getItem('mess_transactions'),
  }));
  assert.deepEqual(leakedStorage, { ing: null, txns: null });
  assert.equal(await page.locator('.sheet-table tbody tr').count(), 24);
  assert.equal(await page.locator('.sheet-name').filter({hasText:'(Saffron)'}).count(),0);
  assert.equal(await page.locator('.sheet-name').filter({hasText:'(Ragi Flour)'}).count(),1);
  assert.equal(await page.locator('.sheet-name').filter({hasText:'(Chilli Sauce)'}).count(),1);
  assert.equal(await page.locator('.sheet-name').filter({hasText:'(Capsicum Sauce)'}).count(),0);
  assert(await page.getByLabel('Ragi Flour kg',{exact:true}).isEnabled());
  assert(await page.getByLabel('Cooking Oil tin',{exact:true}).isEnabled());
  assert(await page.getByLabel('Rice bag',{exact:true}).isEnabled());
  assert(await page.getByLabel('Tamarind bag',{exact:true}).isEnabled());
  assert(await page.getByLabel('Salt bag',{exact:true}).isEnabled());
  assert(await page.getByLabel('Rock Salt bag',{exact:true}).isEnabled());
  assert(await page.getByLabel('Dried Red Chillies bag',{exact:true}).isEnabled());
  assert(await page.getByLabel('Tomato Sauce bottle',{exact:true}).isEnabled());
  assert(await page.getByLabel('Chilli Sauce bottle',{exact:true}).isEnabled());
  for(const name of ['Tasting Salt','Onions','Potatoes','Vanaspati','Black Pepper Powder','Harmoni Atta','Sago']) assert(await page.getByLabel(`${name} kg`,{exact:true}).isDisabled());
  assert.equal(await page.locator('.sheet-table tbody .sheet-remarks').count(),24);
  assert.equal(await page.locator('.sheet-name small').first().textContent(), '(Turmeric)');
  assert(!/perishable|provisions/i.test(await page.locator('main').innerText()));
  await page.locator(`[data-ingredient-id="${toorDal.id}"][data-part="major"]`).fill('2');
  await page.locator(`[data-ingredient-id="${toorDal.id}"][data-part="minor"]`).fill('300');
  failSave = true;
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Test save failure: insufficient stock', { exact: true }).waitFor();
  assert.equal(
    await page.locator(`[data-ingredient-id="${toorDal.id}"][data-part="major"]`).inputValue(),
    '2',
  );
  assert.equal(toorDal.current_stock, 100);
  failSave = false;
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Usage saved. Stock has been updated.', { exact: true }).waitFor();
  assert.equal(rpcCalls[0].p_batch_id, rpcCalls[1].p_batch_id);
  assert.equal(rpcCalls[1].p_items[0].quantity, 2.3);
  assert.equal(toorDal.current_stock, 97.7);
  await page.getByRole('button', { name: 'Scan daily sheet', exact: true }).click();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'sheet.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6l8AAAAASUVORK5CYII=',
        'base64',
      ),
    });
  await page.getByRole('button', { name: 'Extract Usages', exact: true }).first().click();
  await page.getByRole('button', { name: 'Apply to Usage Form (2)', exact: true }).click();
  assert.equal(
    await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).inputValue(),
    '19',
  );
  assert.equal(
    await page.locator(`[data-ingredient-id="${onion.id}"][data-part="minor"]`).inputValue(),
    '300',
  );
  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await page.screenshot({ path: `${output}/usage-desktop.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Usage saved. Stock has been updated.', { exact: true }).waitFor();
  await page.locator('#nav-btn-daily-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  assert.equal(
    await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).inputValue(),
    '19',
  );
  assert.equal(
    await page.locator(`[data-ingredient-id="${onion.id}"][data-part="minor"]`).inputValue(),
    '300',
  );
  assert.equal(txns.length, 3);
  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).fill('15');
  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="minor"]`).fill('500');
  await page.locator(`[data-ingredient-id="${onion.id}"][data-part="minor"]`).fill('');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.getByText('Daily usage updated. Stock has been recalculated.', { exact: true }).waitFor();
  assert.equal(gram.current_stock, 84.5);
  assert.equal(onion.current_stock, 100);
  assert.equal(txns.length, 2);
  await page.locator('#nav-btn-ingredients').click();
  await page.getByRole('heading', { name: 'Ingredients & Stock', exact: true, level: 2 }).waitFor();
  assert(!/perishable|provisions/i.test(await page.locator('main').innerText()));
  if (await page.getByRole('button', { name: 'Dismiss notification' }).isVisible())
    await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await page.screenshot({ path: `${output}/stock-desktop.png`, fullPage: true });
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('#desktop-sidebar').isVisible(), false);
  await page.pdf({
    path: `${output}/stock-print.pdf`,
    preferCSSPageSize: true,
    printBackground: true,
  });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${output}/stock-mobile.png`, fullPage: true });
  const dimensions = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    width: innerWidth,
    table: document.querySelector('.sheet-scroll')!.scrollWidth,
    region: document.querySelector('.sheet-scroll')!.clientWidth,
  }));
  assert(dimensions.page <= dimensions.width + 1, JSON.stringify(dimensions));
  assert(dimensions.table > dimensions.region);
  await page.locator('.sheet-scroll').evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await page.screenshot({ path: `${output}/stock-mobile-right.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#nav-btn-log-purchase').click();
  await page.getByRole('heading', { name: 'Log Bulk Purchases', exact: true, level: 2 }).waitFor();
  assert.equal(await page.locator('.sheet-table').count(), 0);
  assert(!/perishable|provisions/i.test(await page.locator('main').innerText()));
  await page.locator('#purchase-ing-0').click();
  await page.getByPlaceholder('Search by English or Telugu name...', { exact: true }).fill('Toor Dal');
  await page.locator('[data-purchase-row="0"] button').filter({ hasText: 'Toor Dal' }).last().click();
  await page.getByLabel('Row 1 quantity', { exact: true }).fill('1250');
  await page.getByLabel('Row 1 unit', { exact: true }).selectOption('g');
  await page.getByLabel('Row 1 total cost', { exact: true }).fill('75');
  await page.getByRole('button', { name: 'Add Another Ingredient', exact: true }).click();
  await page.locator('#purchase-ing-1').click();
  await page.getByPlaceholder('Search by English or Telugu name...', { exact: true }).fill('Rice');
  await page.locator('[data-purchase-row="1"] button').filter({ hasText: 'Stock: 100 bag' }).first().click();
  assert.equal(await page.getByLabel('Row 2 unit', { exact: true }).inputValue(), 'bag');
  await page.getByLabel('Row 2 quantity', { exact: true }).fill('2');
  await page.getByLabel('Row 2 total cost', { exact: true }).fill('2700');
  await page.locator('#purchase-submit-btn').click();
  await page.getByText('Purchase saved. Stock has been updated.', { exact: true }).waitFor();
  const savedPurchase = rpcCalls.at(-1).p_items;
  assert.equal(savedPurchase.find((x: any) => x.ingredient_id === toorDal.id).quantity, 1.25);
  assert.equal(savedPurchase.find((x: any) => x.ingredient_id === rice.id).quantity, 2);
  assert.equal(savedPurchase.find((x: any) => x.ingredient_id === rice.id).total_cost, 2700);
  await page.locator('#nav-btn-purchases').click();
  await page.getByRole('heading', { name: 'Purchase Register', exact: true, level: 2 }).waitFor();
  assert.equal(await page.locator('.sheet-table').count(), 0);
  await page.getByRole('button', { name: 'Grouped by Purchase Log', exact: true }).waitFor();
  assert(!/perishable|provisions|all 7 perishables|dry provisions/i.test(await page.locator('main').innerText()));
  await page.locator('#nav-btn-report').click();
  await page.getByRole('heading', { name: 'Monthly Report', exact: true, level: 2 }).waitFor();
  await page.getByLabel('Quantity sheet', { exact: true }).selectOption('closing');
  assert.equal(
    await page.getByRole('heading', { name: 'Monthly Closing Stock', exact: true }).count(),
    1,
  );
  assert(!/perishable|provisions/i.test(await page.locator('main').innerText()));
  await page.locator('#nav-btn-adjustment').click();
  await page.getByRole('heading', { name: 'Stock Adjustment Workbench', exact: true, level: 2 }).waitFor();
  await page.getByRole('button', { name: /Ragi Flour/ }).first().click();
  assert.equal(await page.getByText('Submit for Approval', { exact: true }).count(), 0);
  assert.equal(await page.getByText(/Skip Request Queue/i).count(), 0);
  await page.getByRole('button', { name: 'Add Stock', exact: true }).click();
  await page.getByPlaceholder('0.000', { exact: true }).fill('0.5');
  await page.locator('main select').selectOption('Found in Storage');
  await page.getByRole('button', { name: 'Stamp Adjustment', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm & Stamp', exact: true }).click();
  await page.getByText('Stock adjusted: Ragi Flour is now 100.5 kg', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: desktop sheet, kg/g entry, failed save and retry, OCR autofill, daily aggregation, stock, print, mobile scrolling; no page errors.',
  );
} catch (error) {
  console.error('Test failure:', error);
  try {
    console.error('Browser state:', (await page.locator('body').innerText({ timeout: 2000 })).slice(-1400));
    console.error('Page errors:', errors, 'RPC calls:', rpcCalls.length);
    await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
  } catch {
    console.error('Browser closed before diagnostic capture. Page errors:', errors, 'RPC calls:', rpcCalls.length);
  }
  throw error;
} finally {
  await browser.close();
}
