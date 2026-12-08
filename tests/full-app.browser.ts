// End-to-end whole-application browser verification across views, workflows, and roles.
// Uses isolated in-memory Supabase/Gemini HTTP mocks; no live services are contacted.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {
  SHEET_ITEMS,
  defaultSheetUnit,
  localDate,
  resolveHistoricalUsageRate,
} from '../src/lib/dailySheet';

const origin = process.env.UI_BASE_URL || 'https://full-app.test';
const output = process.env.UI_OUTPUT_DIR || '/tmp/mess-full-app-browser';
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args:
    process.env.CHROMIUM_PATH && process.platform !== 'win32'
      ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--single-process', '--no-zygote']
      : undefined,
});

const today = localDate();
const yesterday = localDate(new Date(Date.now() - 86400000));
const month = today.slice(0, 7);

const adminProfile = {
  id: '00000000-0000-4000-8000-000000009001',
  name: 'Test Admin',
  email: 'admin@mess.test',
  role: 'admin',
  active: true,
};
const inchargeProfile = {
  id: '00000000-0000-4000-8000-000000009002',
  name: 'Test Incharge',
  email: 'incharge@mess.test',
  role: 'incharge',
  active: true,
};
const coordProfile = {
  id: '00000000-0000-4000-8000-000000009003',
  name: 'Ravi Coordinator',
  email: 'ravi@mess.test',
  role: 'coordinator',
  active: true,
};
const offDutyCoordProfile = {
  id: '00000000-0000-4000-8000-000000009004',
  name: 'Offduty Coordinator',
  email: 'offduty@mess.test',
  role: 'coordinator',
  active: true,
};

let activeProfile: any = adminProfile;
const allProfiles: any[] = [adminProfile, inchargeProfile, coordProfile, offDutyCoordProfile];
let assignments: any[] = [];
const ingredients = SHEET_ITEMS.map((item, n) => ({
  id: `00000000-0000-4000-8000-${String(n + 1).padStart(12, '0')}`,
  name: item.english,
  name_telugu: item.telugu,
  unit: defaultSheetUnit(item.key),
  category: item.key === 'onions' ? 'perishable' : 'provisions',
  tracks_usage: true,
  active: true,
  current_stock: 100,
  current_price: 50,
  conversions: [] as any[],
}));

const rice = ingredients.find((i) => i.name === 'Rice')!;
const toorDal = ingredients.find((i) => i.name === 'Toor Dal')!;
const gram = ingredients.find((i) => i.name === 'Gram Flour')!;
const tea = ingredients.find((i) => i.name === 'Tea Powder')!;
const ragi = ingredients.find((i) => i.name === 'Ragi Flour')!;
const cumin = ingredients.find((i) => i.name === 'Cumin Seeds')!;
const wheat = ingredients.find((i) => i.name === 'Wheat Flour')!;
const sugar = ingredients.find((i) => i.name === 'Sugar')!;

// Rename Melon Seeds to match live DB 'Magaj (Dosapappu)' to verify alias binding in browser too
const melon = ingredients.find((i) => i.name === 'Melon Seeds')!;
melon.name = 'Magaj (Dosapappu)';
melon.name_telugu = null as any;

// Give Sugar an explicit packaging unit conversion for Stock Handover tests
sugar.conversions = [{ id: 'conv-sugar-pack', unit_name: '500g Pack', multiplier: 0.5 }];

// Keep Cumin Seeds (2026-10) and Sugar / Wheat Flour / Moong Dal (2026-09) clean for historical & same-day purchase pricing tests
cumin.current_stock = 20;
cumin.current_price = 75;
const moongDal = ingredients.find((i) => i.name === 'Moong Dal')!;
for (const sameDayIng of [sugar, wheat, moongDal]) {
  sameDayIng.current_stock = 20;
  sameDayIng.current_price = 75;
}

const sameDaySeedTxns = [sugar, wheat, moongDal].flatMap((ing) => [
  {
    id: crypto.randomUUID(),
    ingredient_id: ing.id,
    txn_type: 'purchase',
    quantity: 10,
    unit_price: 50,
    total_cost: 500,
    usage_date: '2026-09-10',
    meal_type: null,
    vendor: 'Sept Vendor 1',
    reason: null,
    created_at: '2026-09-10T08:00:00Z',
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
    ingredients: { name: ing.name, name_telugu: ing.name_telugu, category: ing.category, unit: ing.unit },
  },
  {
    id: crypto.randomUUID(),
    ingredient_id: ing.id,
    txn_type: 'purchase',
    quantity: 10,
    unit_price: 100,
    total_cost: 1000,
    usage_date: '2026-09-11',
    meal_type: null,
    vendor: 'Sept Vendor 2',
    reason: null,
    created_at: '2026-09-11T08:00:00Z',
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
    ingredients: { name: ing.name, name_telugu: ing.name_telugu, category: ing.category, unit: ing.unit },
  },
]);

let txns: any[] = [
  ...ingredients
    .filter((i) => ![cumin.id, sugar.id, wheat.id, moongDal.id].includes(i.id))
    .map((ing) => ({
      id: crypto.randomUUID(),
      ingredient_id: ing.id,
      txn_type: 'purchase',
      quantity: ing.current_stock,
      unit_price: ing.current_price,
      total_cost: Math.round(ing.current_stock * ing.current_price * 100) / 100,
      usage_date: '2025-01-01',
      meal_type: null,
      vendor: 'Opening Stock Seed',
      reason: null,
      created_at: '2025-01-01T08:00:00Z',
      created_by: adminProfile.id,
      profiles: { name: adminProfile.name },
      ingredients: {
        name: ing.name,
        name_telugu: ing.name_telugu,
        category: ing.category,
        unit: ing.unit,
      },
    })),
  ...sameDaySeedTxns,
  {
    id: crypto.randomUUID(),
    ingredient_id: cumin.id,
    txn_type: 'purchase',
    quantity: 10,
    unit_price: 50,
    total_cost: 500,
    usage_date: '2026-10-18',
    meal_type: null,
    vendor: 'Oct Vendor 1',
    reason: null,
    created_at: '2026-10-18T08:00:00Z',
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
    ingredients: { name: cumin.name, name_telugu: cumin.name_telugu, category: cumin.category, unit: cumin.unit },
  },
  {
    id: crypto.randomUUID(),
    ingredient_id: cumin.id,
    txn_type: 'purchase',
    quantity: 10,
    unit_price: 100,
    total_cost: 1000,
    usage_date: '2026-10-21',
    meal_type: null,
    vendor: 'Oct Vendor 2',
    reason: null,
    created_at: '2026-10-21T08:00:00Z',
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
    ingredients: { name: cumin.name, name_telugu: cumin.name_telugu, category: cumin.category, unit: cumin.unit },
  },
];
let stockHandoversMock: any[] = [];
let stockHandoverResponse: { status: number; body: any } | null = null;
const auditLogs: any[] = [];
const summaries = new Map<string, any>();
const dailyRemarks = new Map<string, string>();
const batchReceipts = new Map<string, any>();
let geminiMode: 'bill' | 'usage' = 'bill';
let failNextBatch = false;
let dropNextResponseAfterCommit = false;
const rpcCalls: any[] = [];
const pageErrors: string[] = [];

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const syncDailyExp = (d: string) => {
  const prev = summaries.get(d) || {
    usage_date: d,
    total_expenditure: 0,
    student_count: null,
    guest_count: null,
    total_people: null,
    cost_per_head: null,
  };
  const totalExp = round2(
    txns
      .filter((t) => t.usage_date === d && t.txn_type === 'usage')
      .reduce((s, t) => s + Number(t.total_cost || 0), 0),
  );
  const people = prev.total_people;
  summaries.set(d, {
    ...prev,
    total_expenditure: totalExp,
    cost_per_head: people && people > 0 ? round2(totalExp / people) : null,
  });
};

const samplePngBuffer = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6l8AAAAASUVORK5CYII=',
  'base64',
);

const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  timezoneId: 'Asia/Kolkata',
  acceptDownloads: true,
});
const page = await context.newPage();
page.on('pageerror', (err) => pageErrors.push(err.message));
page.on('dialog', (dialog) => dialog.accept());

await context.addInitScript(() => {
  localStorage.setItem('mess_custom_supabase_url', 'https://sheet-test.invalid');
  localStorage.setItem('mess_custom_supabase_key', 'fixture-key');
  localStorage.setItem('mess_gemini_api_key', 'fixture-ocr-key');
});

const applySessionProfile = async (
  profileObj: any,
  explicitAccessLevel?: 'edit' | 'grace' | 'view' | 'none' | 'n/a',
) => {
  activeProfile = profileObj;
  const levelToSet =
    explicitAccessLevel ??
    (profileObj.role === 'incharge' ? 'view' : profileObj.role === 'coordinator' ? 'none' : 'n/a');
  await page.evaluate(
    ({ profileObj, levelToSet }) => {
      sessionStorage.setItem('mess_profile', JSON.stringify(profileObj));
      sessionStorage.setItem('mess_access_level', levelToSet);
    },
    { profileObj, levelToSet },
  );
  await page.reload();
  await page.getByRole('heading', { name: 'Dashboard', exact: true, level: 2 }).waitFor();
};

await context.routeWebSocket(/.*/, (socket) => socket.close());
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.origin === origin) {
    if (process.env.UI_BASE_URL) return route.continue();
    const file = path.join(process.cwd(), 'dist', url.pathname === '/' ? 'index.html' : url.pathname);
    const ext = path.extname(file);
    const mimeMap: Record<string, string> = {
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.webmanifest': 'application/manifest+json',
      '.json': 'application/json',
    };
    const mime = mimeMap[ext] || 'text/html';
    try {
      return route.fulfill({ status: 200, contentType: mime, body: await readFile(file) });
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
  }

  const json = (body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  if (url.hostname === 'sheet-test.invalid') {
    const endpoint = url.pathname.split('/').pop();
    const method = route.request().method();

    if (endpoint === 'get_mess_batch_receipt') {
      const payload = route.request().postDataJSON();
      rpcCalls.push({ rpc: 'get_mess_batch_receipt', ...payload });
      if (payload.p_batch_id && batchReceipts.has(payload.p_batch_id)) {
        return json({ committed: true, result: batchReceipts.get(payload.p_batch_id) });
      }
      return json({ committed: false });
    }

    if (endpoint === 'record_mess_batch') {
      const payload = route.request().postDataJSON();
      rpcCalls.push({ rpc: 'record_mess_batch', ...payload });
      if (failNextBatch) {
        failNextBatch = false;
        return json({ message: 'Simulated transient error', code: 'P0001' }, 400);
      }
      if (payload.p_batch_id && batchReceipts.has(payload.p_batch_id)) {
        return json(batchReceipts.get(payload.p_batch_id));
      }
      const mappedTxns = txns.map((t) => ({ ...t, usage_date: t.usage_date || '' }));
      const resolvedRates = new Map<string, number>();
      if (payload.p_kind === 'usage') {
        for (const item of payload.p_items) {
          const ing = ingredients.find((i) => i.id === item.ingredient_id)!;
          const res = resolveHistoricalUsageRate(
            { ...ing, ingredient_id: ing.id } as any,
            payload.p_usage_date,
            mappedTxns,
            item.purchase_timing || null,
            item.quantity,
          );
          if (res.status === 'flagged' || res.status === 'needs_timing') {
            return json({ message: res.reason, code: 'P0001' }, 400);
          }
          if (
            item.purchase_timing === 'after_purchase' &&
            txns.some(
              (t) =>
                t.ingredient_id === ing.id &&
                t.txn_type === 'usage' &&
                t.usage_date === payload.p_usage_date &&
                t.purchase_timing === 'before_purchase',
            )
          ) {
            return json(
              {
                message: `Combined daily usage for ${ing.name} on ${payload.p_usage_date} spans a rate change (Before-purchase usage already saved today). Flagged for review.`,
                code: 'P0001',
              },
              400,
            );
          }
          if (item.expected_rate != null && Math.abs(res.rate - item.expected_rate) > 0.01) {
            return json(
              {
                message: `Ledger rate for ${ing.name} on ${payload.p_usage_date} changed from ₹${Number(item.expected_rate).toFixed(2)} to ₹${res.rate.toFixed(2)}.`,
                code: 'P0001',
              },
              400,
            );
          }
          resolvedRates.set(ing.id, res.rate);
        }
      }
      const saved = payload.p_items.map((item: any) => {
        const ing = ingredients.find((i) => i.id === item.ingredient_id)!;
        const delta = payload.p_kind === 'usage' ? -item.quantity : item.quantity;
        const prevStock = ing.current_stock;
        ing.current_stock = round3(ing.current_stock + delta);
        if (payload.p_kind === 'purchase' && ing.current_stock > 0) {
          ing.current_price = round2((prevStock * ing.current_price + item.total_cost) / Math.max(ing.current_stock, 1));
        }
        const appliedRate = payload.p_kind === 'usage' ? resolvedRates.get(ing.id)! : null;
        const row = {
          id: crypto.randomUUID(),
          ingredient_id: ing.id,
          txn_type: payload.p_kind,
          quantity: delta,
          unit_price: appliedRate,
          total_cost:
            payload.p_kind === 'usage' ? round2(item.quantity * appliedRate!) : item.total_cost,
          usage_date: payload.p_usage_date,
          meal_type: payload.p_meal_type,
          purchase_timing: payload.p_kind === 'usage' ? item.purchase_timing || null : null,
          vendor: payload.p_vendor,
          reason: payload.p_remarks,
          created_at: new Date().toISOString(),
          created_by: activeProfile.id,
          profiles: { name: activeProfile.name },
          ingredients: { name: ing.name, name_telugu: ing.name_telugu, category: ing.category, unit: ing.unit },
        };
        auditLogs.unshift({
          id: crypto.randomUUID(),
          created_at: row.created_at,
          user_id: activeProfile.id,
          user_name: activeProfile.name,
          action: 'insert',
          entity_name: 'stock_transactions',
          after_value: row,
          reason: row.reason,
          highlight_reason: null,
        });
        return row;
      });
      txns = [...saved, ...txns];
      if (payload.p_kind === 'usage') {
        for (const item of payload.p_items) {
          if (item.purchase_timing !== 'before_purchase') continue;
          const ing = ingredients.find((i) => i.id === item.ingredient_id)!;
          const postRes = resolveHistoricalUsageRate(
            { ...ing, ingredient_id: ing.id } as any,
            payload.p_usage_date,
            txns.map((t) => ({ ...t, usage_date: t.usage_date || '' })),
            'after_purchase',
            0,
          );
          if (postRes.status === 'ok') ing.current_price = postRes.rate;
        }
      }
      if (payload.p_kind === 'usage' && payload.p_remarks?.trim()) {
        dailyRemarks.set(payload.p_usage_date, payload.p_remarks.replace(/\n+$/, ''));
      }
      syncDailyExp(payload.p_usage_date);
      const res = {
        ingredients: payload.p_items.map((item: any) => ingredients.find((i) => i.id === item.ingredient_id)!),
        transactions: saved,
      };
      if (payload.p_batch_id) batchReceipts.set(payload.p_batch_id, res);
      if (dropNextResponseAfterCommit) {
        dropNextResponseAfterCommit = false;
        return json({ message: '504 Gateway Time-out' }, 504);
      }
      return json(res);
    }

    if (endpoint === 'update_daily_usage') {
      const payload = route.request().postDataJSON();
      rpcCalls.push({ rpc: 'update_daily_usage', ...payload });
      if (failNextBatch) {
        failNextBatch = false;
        return json({ message: 'Simulated transient error', code: 'P0001' }, 400);
      }
      if (payload.p_batch_id && batchReceipts.has(payload.p_batch_id)) {
        return json(batchReceipts.get(payload.p_batch_id));
      }
      const meal = payload.p_meal_type || null;
      const targetTxns = txns.filter(
        (t) => t.txn_type === 'usage' && t.usage_date === payload.p_usage_date && (!meal || t.meal_type === meal),
      );
      const oldByIng = new Map<string, any[]>();
      for (const t of targetTxns) {
        const list = oldByIng.get(t.ingredient_id) || [];
        list.push(t);
        oldByIng.set(t.ingredient_id, list);
      }
      const newByIng = new Map<string, { quantity: number; purchase_timing?: string | null; expected_rate?: number | null }>();
      for (const item of payload.p_items) {
        const prev = newByIng.get(item.ingredient_id);
        newByIng.set(item.ingredient_id, {
          quantity: round3((prev?.quantity || 0) + item.quantity),
          purchase_timing: item.purchase_timing || prev?.purchase_timing || null,
          expected_rate: item.expected_rate ?? prev?.expected_rate ?? null,
        });
      }
      const allIngIds = new Set([...oldByIng.keys(), ...newByIng.keys()]);
      const affected = new Set<string>();
      const deletedIds: string[] = [];
      const created: any[] = [];
      for (const ingId of allIngIds) {
        const oldRows = oldByIng.get(ingId) || [];
        const oldQty = round3(oldRows.reduce((s, r) => s + -r.quantity, 0));
        const itemSpec = newByIng.get(ingId);
        const newQty = round3(itemSpec?.quantity || 0);
        const timingChanged =
          oldQty > 0 &&
          newQty === oldQty &&
          Boolean(itemSpec?.purchase_timing) &&
          oldRows.some((r) => !r.purchase_timing);
        if (oldQty === newQty && !timingChanged) continue;
        const ing = ingredients.find((i) => i.id === ingId)!;
        const itemTiming = itemSpec?.purchase_timing || oldRows.find((r) => r.purchase_timing)?.purchase_timing || null;
        let rate: number;
        if (oldQty > 0 && !oldRows.some((r) => !r.purchase_timing && !itemTiming)) {
          rate = Number(oldRows[0].unit_price ?? Number(oldRows[0].total_cost) / Math.abs(oldRows[0].quantity));
        } else {
          const oldIdSet = new Set(oldRows.map((r) => r.id));
          const rateRes = resolveHistoricalUsageRate(
            { ...ing, ingredient_id: ing.id, current_stock: round3(ing.current_stock + oldQty) } as any,
            payload.p_usage_date,
            txns.filter((t) => !oldIdSet.has(t.id)).map((t) => ({ ...t, usage_date: t.usage_date || '' })),
            itemTiming as any,
            newQty,
          );
          if (rateRes.status === 'flagged' || rateRes.status === 'needs_timing') {
            return json({ message: rateRes.reason, code: 'P0001' }, 400);
          }
          if (itemSpec?.expected_rate != null && Math.abs(rateRes.rate - itemSpec.expected_rate) > 0.01) {
            return json(
              {
                message: `Ledger rate for ${ing.name} on ${payload.p_usage_date} changed from ₹${Number(itemSpec.expected_rate).toFixed(2)} to ₹${rateRes.rate.toFixed(2)}.`,
                code: 'P0001',
              },
              400,
            );
          }
          rate = rateRes.rate;
        }
        affected.add(ing.id);
        ing.current_stock = round3(ing.current_stock + oldQty - newQty);
        for (const r of oldRows) deletedIds.push(r.id);
        if (newQty > 0) {
          const row = {
            id: crypto.randomUUID(),
            ingredient_id: ing.id,
            txn_type: 'usage',
            quantity: -newQty,
            unit_price: rate,
            total_cost: round2(newQty * rate),
            usage_date: payload.p_usage_date,
            meal_type: meal,
            purchase_timing: itemTiming,
            reason: payload.p_remarks || null,
            created_at: new Date().toISOString(),
            created_by: activeProfile.id,
            profiles: { name: activeProfile.name },
            ingredients: { name: ing.name, name_telugu: ing.name_telugu, category: ing.category, unit: ing.unit },
          };
          created.push(row);
        }
      }
      if (!dailyRemarks.has(payload.p_usage_date)) {
        const legacyNote = [...new Set(targetTxns.map((t) => t.reason).filter(Boolean))].join('\n');
        if (legacyNote) dailyRemarks.set(payload.p_usage_date, legacyNote);
      }
      if (deletedIds.length || created.length) {
        auditLogs.unshift({
          id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          user_id: activeProfile.id,
          user_name: activeProfile.name,
          action: 'EDIT_USAGE',
          entity_name: 'stock_transactions',
          reason: payload.p_reason || `Corrected daily usage for ${payload.p_usage_date}`,
          highlight_reason: null,
        });
      }
      const deletedSet = new Set(deletedIds);
      txns = [...created, ...txns.filter((t) => !deletedSet.has(t.id))];
      syncDailyExp(payload.p_usage_date);
      const res = {
        deleted_ids: deletedIds,
        transactions: created,
        ingredients: [...affected].map((id) => ingredients.find((i) => i.id === id)!),
      };
      if (payload.p_batch_id) batchReceipts.set(payload.p_batch_id, res);
      return json(res);
    }

    if (endpoint === 'save_daily_remarks') {
      const payload = route.request().postDataJSON();
      rpcCalls.push({ rpc: 'save_daily_remarks', ...payload });
      const text = String(payload.p_remarks ?? '').replace(/\n+$/, '');
      dailyRemarks.set(payload.p_usage_date, text);
      auditLogs.unshift({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        user_id: activeProfile.id,
        user_name: activeProfile.name,
        action: 'SAVE_REMARKS',
        entity_name: 'daily_sheet_remarks',
        reason: `Saved plain-text remarks for ${payload.p_usage_date}`,
        highlight_reason: null,
      });
      return json({ remark: { usage_date: payload.p_usage_date, remarks: text } });
    }

    if (endpoint === 'daily_sheet_remarks') {
      return json([...dailyRemarks.entries()].map(([usage_date, remarks]) => ({ usage_date, remarks })));
    }

    if (endpoint === 'ingredients') {
      if (method === 'PATCH') {
        const idMatch = url.searchParams.get('id')?.replace('eq.', '');
        const body = route.request().postDataJSON();
        const ing = ingredients.find((i) => i.id === idMatch);
        if (ing) Object.assign(ing, body);
        return json(
          route.request().headers().accept?.includes('vnd.pgrst.object') ? { id: idMatch } : [{ id: idMatch }],
        );
      }
      return json(ingredients);
    }
    if (endpoint === 'ingredient_current_stock') {
      return json(ingredients.map((i) => ({ ...i, ingredient_id: i.id })));
    }
    if (endpoint === 'stock_transactions') {
      if (method === 'POST') {
        const body = route.request().postDataJSON();
        const ing = ingredients.find((i) => i.id === body.ingredient_id);
        if (ing) ing.current_stock = round3(ing.current_stock + Number(body.quantity || 0));
        const row = {
          id: crypto.randomUUID(),
          ...body,
          created_at: new Date().toISOString(),
          created_by: body.created_by || activeProfile.id,
          profiles: { name: activeProfile.name },
          ingredients: ing
            ? { name: ing.name, name_telugu: ing.name_telugu, category: ing.category, unit: ing.unit }
            : undefined,
        };
        txns = [row, ...txns];
        return json(
          route.request().headers().accept?.includes('vnd.pgrst.object') ? row : [row],
        );
      }
      return json(txns);
    }
    if (endpoint === 'profiles') {
      return json(
        route.request().headers().accept?.includes('vnd.pgrst.object') ? activeProfile : allProfiles,
      );
    }
    if (endpoint === 'coordinator_assignments') {
      if (method === 'POST') {
        const body = route.request().postDataJSON();
        const row = { id: crypto.randomUUID(), ...body };
        assignments = [row, ...assignments];
        return json(
          route.request().headers().accept?.includes('vnd.pgrst.object') ? row : [row],
        );
      }
      return json(assignments);
    }
    if (endpoint === 'audit_logs' || endpoint === 'audit_log') {
      if (method === 'POST') {
        const body = route.request().postDataJSON();
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...body };
        auditLogs.unshift(row);
        return json([row]);
      }
      return json(auditLogs);
    }
    if (endpoint === 'daily_expenditure_summary' || endpoint === 'daily_summaries' || endpoint === 'daily_headcount') {
      if (method === 'POST' || method === 'PATCH') {
        const body = route.request().postDataJSON();
        const d = body.usage_date || body.attendance_date || today;
        const prev = summaries.get(d) || { usage_date: d, total_expenditure: 0 };
        summaries.set(d, { ...prev, ...body });
        return json([summaries.get(d)]);
      }
      return json([...summaries.values()]);
    }
    if (url.pathname.includes('/auth/v1/signup')) {
      const body = route.request().postDataJSON();
      const newProf = {
        id: crypto.randomUUID(),
        name: body?.options?.data?.name || body?.data?.name || 'New Staff',
        email: body?.email,
        role: body?.options?.data?.role || body?.data?.role || 'coordinator',
        active: true,
      };
      allProfiles.push(newProf);
      return json({ user: { id: newProf.id, email: body?.email }, session: null });
    }
    if (endpoint === 'coordinator_access_level') {
      return json({ message: 'Function not found in fixture', code: 'PGRST202' }, 404);
    }
    if (endpoint === 'stock_handovers') {
      if (stockHandoverResponse) {
        return json(stockHandoverResponse.body, stockHandoverResponse.status);
      }
      return json(stockHandoversMock);
    }
    return json([]);
  }

  if (url.hostname === 'generativelanguage.googleapis.com') {
    if (url.pathname.endsWith('/models')) {
      return json({
        models: [{ name: 'models/gemini-flash-lite-latest', supportedGenerationMethods: ['generateContent'] }],
      });
    }
    if (geminiMode === 'bill') {
      return json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    vendor: 'Sri Sai Wholesale',
                    invoice_date: yesterday,
                    invoice_number: 'INV-42',
                    total_amount: 4050,
                    items: [
                      {
                        raw_name: 'Sona Masoori Rice Bag',
                        matched_ingredient_id: rice.id,
                        quantity: 3,
                        unit: 'bag',
                        total_cost: 4050,
                        confidence: 0.98,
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
    return json({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  usage_date: today,
                  meal_type: 'lunch',
                  items: [
                    { raw_name: 'Tea Powder', matched_ingredient_id: tea.id, quantity: 0.3, unit: 'kg', confidence: 0.98 },
                    { raw_name: 'Ragi - 3', matched_ingredient_id: ragi.id, quantity: 3, unit: 'kg', from_remarks: true, confidence: 0.96 },
                    { raw_name: 'రాగి పిండి', matched_ingredient_id: ragi.id, quantity: 3, unit: 'kg', confidence: 0.96 },
                  ],
                }),
              },
            ],
          },
        },
      ],
    });
  }

  return route.abort();
});

try {
  // Bootstrap admin session cleanly
  await page.goto(origin);
  await applySessionProfile(adminProfile);
  await page.getByRole('heading', { name: 'Dashboard', exact: true, level: 2 }).waitFor();

  // 1. Verify Nav & Adjustment menu policy
  assert.equal(await page.locator('#nav-btn-adjustment').count(), 1);
  assert.equal(await page.locator('#nav-btn-adjustment-requests').count(), 0);
  assert.equal(await page.getByText('Adjustment Requests', { exact: true }).count(), 0);

  // 2. Ingredients & Stock: 62/62 binding check (including Magaj (Dosapappu)) & unit conversions
  await page.locator('#nav-btn-ingredients').click();
  await page.getByRole('heading', { name: 'Ingredients & Stock', exact: true, level: 2 }).waitFor();
  assert.equal(await page.locator('.sheet-name').filter({ hasText: '(Melon Seeds)' }).count(), 1);
  assert.equal(await page.locator('.sheet-name').filter({ hasText: '(Ragi Flour)' }).count(), 1);
  await page.locator('.sheet-name').filter({ hasText: '(Rice)' }).click();
  await page.getByLabel('Unit name', { exact: true }).fill('50 kg Bag');
  await page.getByLabel('Quantity in bag', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Add unit', exact: true }).click();
  await page.getByRole('button', { name: 'Save packaging units', exact: true }).click();
  await page.getByText('Packaging units saved.', { exact: true }).waitFor();
  assert.equal(rice.conversions.length, 1);

  // 3. Log a Purchase: Bill OCR scan + failed retry idempotency + Purchase Register
  await page.locator('#nav-btn-log-purchase').click();
  await page.getByRole('heading', { name: 'Log Bulk Purchases', exact: true, level: 2 }).waitFor();
  geminiMode = 'bill';
  await page.locator('#scan-purchase-bill-btn').click();
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'bill.png', mimeType: 'image/png', buffer: samplePngBuffer });
  await page.getByRole('button', { name: 'Extract Line Items', exact: true }).click();
  await page.getByRole('button', { name: 'Apply to Purchase Form (1)', exact: true }).click();
  assert.equal(await page.locator('#purchase-vendor').inputValue(), 'Sri Sai Wholesale');
  failNextBatch = true;
  await page.locator('#purchase-submit-btn').click();
  await page.getByText('Simulated transient error', { exact: true }).waitFor();
  await page.locator('#purchase-submit-btn').click();
  await page.getByText('Purchase saved. Stock has been updated.', { exact: true }).waitFor();
  assert.equal(rpcCalls[0].p_batch_id, rpcCalls[1].p_batch_id);
  assert.equal(rice.current_stock, 103);

  await page.locator('#nav-btn-purchases').click();
  await page.getByRole('heading', { name: 'Purchase Register', exact: true, level: 2 }).waitFor();
  await page.getByText('Sri Sai Wholesale').last().waitFor();
  await page.getByRole('button', { name: 'Individual Items', exact: true }).click();
  await page.getByText(/Rice/i).first().waitFor();
  await page.getByRole('button', { name: 'Grouped by Purchase Log', exact: true }).click();

  // 4. Log Meal Usage (Breakfast manual + Lunch via Usage OCR)
  await page.locator('#nav-btn-log-usage').click();
  await page.getByRole('heading', { name: 'Log Meal Usage', exact: true, level: 2 }).waitFor();
  await page.locator('select').first().selectOption('breakfast');
  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).fill('2');
  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="minor"]`).fill('500');
  await page.locator(`[data-ingredient-id="${rice.id}"][data-part="major"]`).fill('2');
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Usage saved. Stock has been updated.', { exact: true }).waitFor();
  assert.equal(gram.current_stock, 97.5);
  assert.equal(rice.current_stock, 101);

  geminiMode = 'usage';
  await page.getByRole('button', { name: 'Scan daily sheet', exact: true }).click();
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'sheet.png', mimeType: 'image/png', buffer: samplePngBuffer });
  await page.getByRole('button', { name: 'Extract Usages', exact: true }).first().click();
  await page.getByRole('button', { name: 'Apply to Usage Form (2)', exact: true }).click();
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Usage saved. Stock has been updated.', { exact: true }).waitFor();
  assert.equal(tea.current_stock, 99.7);
  assert.equal(ragi.current_stock, 97);

  // 5. Daily Stock Usage: filter Breakfast -> Reset check -> Edit & Save -> Clear Lunch to 0
  await page.locator('#nav-btn-daily-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  const mealSelect = page.locator('main select').first();
  await mealSelect.selectOption('breakfast');
  assert.equal(await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).inputValue(), '2');
  assert.equal(await page.locator(`[data-ingredient-id="${gram.id}"][data-part="minor"]`).inputValue(), '500');
  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).fill('4');
  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="minor"]`).fill('');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  assert.equal(await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).inputValue(), '2');

  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="major"]`).fill('4');
  await page.locator(`[data-ingredient-id="${gram.id}"][data-part="minor"]`).fill('');
  await page.locator(`[data-ingredient-id="${rice.id}"][data-part="major"]`).fill('');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.getByText('Daily usage updated. Stock has been recalculated.', { exact: true }).waitFor();
  assert.equal(gram.current_stock, 96);
  assert.equal(rice.current_stock, 103);

  await page.getByLabel('Sheet remarks row 1', { exact: true }).fill('Updated breakfast');
  assert(await page.getByRole('button', { name: 'Save Changes', exact: true }).isDisabled());
  await page.getByRole('button', { name: 'Save Remarks', exact: true }).click();
  await page.getByText('Remarks saved without changing quantities, stock, or totals.', { exact: true }).waitFor();
  assert.equal(gram.current_stock, 96);
  assert.equal(rice.current_stock, 103);

  await mealSelect.selectOption('lunch');
  await page.locator(`[data-ingredient-id="${tea.id}"][data-part="major"]`).fill('');
  await page.locator(`[data-ingredient-id="${tea.id}"][data-part="minor"]`).fill('');
  await page.locator(`[data-ingredient-id="${ragi.id}"][data-part="major"]`).fill('');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.getByText('Daily usage updated. Stock has been recalculated.', { exact: true }).waitFor();
  assert.equal(tea.current_stock, 100);
  assert.equal(ragi.current_stock, 100);

  // 5b. Historical repricing & plain-text Remarks browser verification (₹200 -> ₹120, +2 kg stock, keep ₹60 price & untouched sibling)
  const histDate = localDate(new Date(Date.now() - 86400000 * 3));
  const untouchedDalTxn = {
    id: crypto.randomUUID(),
    ingredient_id: toorDal.id,
    txn_type: 'usage',
    quantity: -2,
    unit_price: 50,
    total_cost: 100,
    usage_date: histDate,
    meal_type: null,
    reason: 'Legacy sheet remark',
    created_at: new Date(Date.now() - 86400000 * 3).toISOString(),
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
    ingredients: { name: toorDal.name, name_telugu: toorDal.name_telugu, category: toorDal.category, unit: toorDal.unit },
  };
  const oldRagiTxn = {
    id: crypto.randomUUID(),
    ingredient_id: ragi.id,
    txn_type: 'usage',
    quantity: -5,
    unit_price: 40,
    total_cost: 200,
    usage_date: histDate,
    meal_type: null,
    reason: 'Legacy sheet remark',
    created_at: new Date(Date.now() - 86400000 * 3).toISOString(),
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
    ingredients: { name: ragi.name, name_telugu: ragi.name_telugu, category: ragi.category, unit: ragi.unit },
  };
  txns = [oldRagiTxn, untouchedDalTxn, ...txns];
  ragi.current_price = 60;
  syncDailyExp(histDate);
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-daily-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  await page.locator('main input[type="date"]').fill(histDate);
  assert(await page.locator('.sheet-total').innerText().then((t) => t.includes('300.00')));
  assert.equal(await page.getByLabel('Sheet remarks row 1', { exact: true }).inputValue(), 'Legacy sheet remark');

  // Reduce Ragi 5 -> 3 while leaving Toor Dal at 2: preview shows ₹220.00 (Ragi ₹120 + Dal ₹100, NOT ₹280.00)
  await page.locator(`[data-ingredient-id="${ragi.id}"][data-part="major"]`).fill('3');
  assert(await page.locator('.sheet-total').innerText().then((t) => t.includes('220.00')));
  await page.getByPlaceholder('Why is this quantity being corrected?', { exact: true }).fill('Scoop recount');
  failNextBatch = true;
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.getByText('Simulated transient error', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.getByText('Daily usage updated. Stock has been recalculated.', { exact: true }).waitFor();
  assert.equal(ragi.current_stock, 102);
  assert.equal(ragi.current_price, 60);
  assert(txns.some((t) => t.id === untouchedDalTxn.id && t.total_cost === 100));
  assert.equal(summaries.get(histDate).total_expenditure, 220);

  // Remarks-only update and clear on histDate must leave txns, stock, prices, and summaries identical
  const txnSnapshot = JSON.stringify(txns.map((t) => ({ id: t.id, qty: t.quantity, cost: t.total_cost })));
  await page.getByLabel('Sheet remarks row 1', { exact: true }).fill('Ragi - 3');
  assert(await page.getByRole('button', { name: 'Save Changes', exact: true }).isDisabled());
  await page.getByRole('button', { name: 'Save Remarks', exact: true }).click();
  await page.getByText('Remarks saved without changing quantities, stock, or totals.', { exact: true }).waitFor();
  assert.equal(JSON.stringify(txns.map((t) => ({ id: t.id, qty: t.quantity, cost: t.total_cost }))), txnSnapshot);
  assert.equal(ragi.current_stock, 102);
  assert.equal(ragi.current_price, 60);
  assert.equal(summaries.get(histDate).total_expenditure, 220);
  await page.getByLabel('Sheet remarks row 1', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Save Remarks', exact: true }).click();
  await page.getByText('Remarks cleared without changing quantities, stock, or totals.', { exact: true }).waitFor();
  assert.equal(JSON.stringify(txns.map((t) => ({ id: t.id, qty: t.quantity, cost: t.total_cost }))), txnSnapshot);
  assert.equal(summaries.get(histDate).total_expenditure, 220);

  // 5c. First-time backdated daily usage pricing (₹150 vs ₹225), current-date ₹75, flagged missing history, and retry safety
  await page.locator('#nav-btn-log-usage').click();
  await page.getByRole('heading', { name: 'Log Meal Usage', exact: true, level: 2 }).waitFor();
  await page.locator('main input[type="date"]').fill('2026-10-15');
  await page.locator(`[data-ingredient-id="${cumin.id}"][data-part="major"]`).first().fill('2');
  assert(await page.getByText(/Flagged for review/i).first().isVisible());
  assert(await page.getByRole('button', { name: 'Save Usage', exact: true }).isDisabled());

  await page.locator('main input[type="date"]').fill('2026-10-20');
  await page.locator(`[data-ingredient-id="${cumin.id}"][data-part="major"]`).first().fill('3');
  await page.getByText('Estimated usage cost ₹150.00', { exact: true }).waitFor();
  failNextBatch = true;
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Simulated transient error', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Usage saved. Stock has been updated.', { exact: true }).waitFor();
  assert.equal(cumin.current_stock, 17);
  assert.equal(cumin.current_price, 75);
  const oct20CuminUsage = txns.find((t) => t.ingredient_id === cumin.id && t.usage_date === '2026-10-20' && t.txn_type === 'usage')!;
  assert.equal(oct20CuminUsage.unit_price, 50);
  assert.equal(oct20CuminUsage.total_cost, 150);

  await page.locator('main input[type="date"]').fill('2026-10-22');
  await page.locator(`[data-ingredient-id="${cumin.id}"][data-part="major"]`).first().fill('2');
  await page.getByText('Estimated usage cost ₹150.00', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Usage saved. Stock has been updated.', { exact: true }).waitFor();
  assert.equal(cumin.current_stock, 15);
  const oct22CuminUsage = txns.find((t) => t.ingredient_id === cumin.id && t.usage_date === '2026-10-22' && t.txn_type === 'usage')!;
  assert.equal(oct22CuminUsage.unit_price, 75);
  assert.equal(oct22CuminUsage.total_cost, 150);

  // 5d. Same-day purchase -> daily usage pricing regression, timing UI, lost-response recovery, and unlogged Daily Usage add
  await page.locator('main input[type="date"]').fill('2026-09-11');
  await page.locator(`[data-ingredient-id="${sugar.id}"][data-part="major"]`).first().fill('3');
  await page.locator('#same-day-timing-panel').waitFor();
  const sugarTimingSelect = page.getByLabel('Purchase timing for Sugar', { exact: true });
  assert(await page.getByRole('button', { name: 'Save Usage', exact: true }).isDisabled());
  await sugarTimingSelect.selectOption('spans_rate_change');
  assert(await page.getByText(/spans a same-day rate change/i).first().isVisible());
  assert(await page.getByRole('button', { name: 'Save Usage', exact: true }).isDisabled());

  await sugarTimingSelect.selectOption('after_purchase');
  await page.getByText('Estimated usage cost ₹225.00', { exact: true }).waitFor();
  dropNextResponseAfterCommit = true;
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText(/504 Gateway Time-out/i).first().waitFor();
  assert.equal(sugar.current_stock, 17);
  // Retrying unchanged after 504 keeps original p_batch_id and does not deduct Sugar stock twice
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText('Usage saved. Stock has been updated.', { exact: true }).waitFor();
  assert.equal(sugar.current_stock, 17);
  const sugarUsageCalls = rpcCalls.filter((c) => c.rpc === 'record_mess_batch' && c.p_items?.[0]?.ingredient_id === sugar.id);
  assert.equal(sugarUsageCalls[0].p_batch_id, sugarUsageCalls[1].p_batch_id);
  const septSugarUsage = txns.find((t) => t.ingredient_id === sugar.id && t.usage_date === '2026-09-11' && t.txn_type === 'usage')!;
  assert.equal(septSugarUsage.unit_price, 75);
  assert.equal(septSugarUsage.total_cost, 225);
  assert.equal(septSugarUsage.purchase_timing, 'after_purchase');

  await page.locator(`[data-ingredient-id="${wheat.id}"][data-part="major"]`).first().fill('3');
  await page.locator('#same-day-timing-panel').waitFor();
  await page.getByLabel('Purchase timing for Wheat Flour', { exact: true }).selectOption('before_purchase');
  await page.getByText('Estimated usage cost ₹150.00', { exact: true }).waitFor();
  // Drop response after commit on Wheat Flour, then reload app to verify automatic get_mess_batch_receipt reconciliation
  dropNextResponseAfterCommit = true;
  await page.getByRole('button', { name: 'Save Usage', exact: true }).click();
  await page.getByText(/504 Gateway Time-out/i).first().waitFor();
  assert.equal(wheat.current_stock, 17);
  await page.reload();
  await page.getByText(/Your previous timed-out save had already completed/i).waitFor();
  assert.equal(wheat.current_stock, 17);
  assert.equal(wheat.current_price, 79.41);
  assert(rpcCalls.some((c) => c.rpc === 'get_mess_batch_receipt'));
  const septWheatUsage = txns.find((t) => t.ingredient_id === wheat.id && t.usage_date === '2026-09-11' && t.txn_type === 'usage')!;
  assert.equal(septWheatUsage.unit_price, 50);
  assert.equal(septWheatUsage.total_cost, 150);
  assert.equal(septWheatUsage.purchase_timing, 'before_purchase');

  // Add previously unlogged Moong Dal on 2026-09-11 through Daily Stock Usage with timing confirmation
  await page.locator('#nav-btn-daily-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  await page.locator('main input[type="date"]').fill('2026-09-11');
  await page.locator(`[data-ingredient-id="${moongDal.id}"][data-part="major"]`).fill('3');
  await page.locator('#same-day-timing-panel').waitFor();
  assert(await page.getByRole('button', { name: 'Save Changes', exact: true }).isDisabled());
  await page.getByLabel('Purchase timing for Moong Dal', { exact: true }).selectOption('after_purchase');
  await page.getByText('Updated usage cost ₹600.00 (using recorded rates)', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.getByText('Daily usage updated. Stock has been recalculated.', { exact: true }).waitFor();
  assert.equal(moongDal.current_stock, 17);
  const septMoongUsage = txns.find((t) => t.ingredient_id === moongDal.id && t.usage_date === '2026-09-11' && t.txn_type === 'usage')!;
  assert.equal(septMoongUsage.unit_price, 75);
  assert.equal(septMoongUsage.total_cost, 225);
  assert.equal(septMoongUsage.purchase_timing, 'after_purchase');

  // 6. Direct Stock Adjustment: overflow check, Physical Count = 0 preview, direct Stamp
  await page.locator('#nav-btn-adjustment').click();
  await page.getByRole('heading', { name: 'Stock Adjustment Workbench', exact: true, level: 2 }).waitFor();
  await page.getByRole('button', { name: /Ragi Flour/ }).first().click();
  assert.equal(await page.getByText('Submit for Approval', { exact: true }).count(), 0);
  assert.equal(await page.getByText(/Skip Request Queue/i).count(), 0);
  await page.getByPlaceholder('0.000', { exact: true }).fill('200');
  assert(await page.getByText(/Cannot deduct more than available stock/).isVisible());
  assert(await page.getByRole('button', { name: 'Stamp Adjustment', exact: true }).isDisabled());
  await page.getByRole('button', { name: 'Physical Count', exact: true }).click();
  await page.getByPlaceholder('0.000', { exact: true }).fill('0');
  assert(await page.getByText('0.000').first().isVisible());
  await page.getByRole('button', { name: 'Add Stock', exact: true }).click();
  await page.getByPlaceholder('0.000', { exact: true }).fill('1.5');
  await page.locator('main select').selectOption('Found in Storage');
  await page.getByRole('button', { name: 'Stamp Adjustment', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm & Stamp', exact: true }).click();
  await page.getByText('Stock adjusted: Ragi Flour is now 103.5 kg', { exact: true }).waitFor();
  assert.equal(ragi.current_stock, 103.5);

  // 7. Confirm headcount option is removed from navigation and dashboard
  assert.equal(await page.locator('#nav-btn-headcount').count(), 0);
  await page.locator('#nav-btn-dashboard').click();
  await page.getByRole('heading', { name: 'Dashboard', exact: true, level: 2 }).waitFor();
  assert.equal(await page.getByText(/Enter Headcount|Students Ate|Guests Ate|Cost Per Head/i).count(), 0);

  // 8. Monthly Report: all sheet views & absence of misleading Finalize Month controls across switches and reload
  await page.locator('#nav-btn-report').click();
  await page.getByRole('heading', { name: 'Monthly Report', exact: true, level: 2 }).waitFor();
  assert.equal(await page.getByText(/Person-Days|Avg Cost Per Head|Cost \/ Head/i).count(), 0);
  assert.equal(await page.locator('#finalize-report-btn').count(), 0);
  assert.equal(await page.getByText(/Draft — Not Yet Finalized|Finalized on/i).count(), 0);
  assert(await page.getByText(/Daily Expenditure Breakdown/i).first().isVisible());
  for (const opt of ['opening', 'purchased', 'used', 'adjusted', 'closing']) {
    await page.getByLabel('Quantity sheet', { exact: true }).selectOption(opt);
  }
  await page.locator('#report-month-input, main input[type="month"]').first().fill('2025-11');
  assert.equal(await page.locator('#finalize-report-btn').count(), 0);
  assert.equal(await page.getByText(/Draft — Not Yet Finalized|Finalized on/i).count(), 0);
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-report').click();
  await page.getByRole('heading', { name: 'Monthly Report', exact: true, level: 2 }).waitFor();
  assert.equal(await page.locator('#finalize-report-btn').count(), 0);
  assert.equal(await page.getByText(/Draft — Not Yet Finalized|Finalized on/i).count(), 0);

  // 8b. Monthly Report Excel export (.xlsx) + short month + print/PDF verification
  assert(await page.locator('#download-excel-btn').isVisible());
  assert(await page.getByRole('button', { name: 'Print / Save PDF', exact: true }).isVisible());

  const downloadReportWorkbook = async (filenamePrefix: string) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#download-excel-btn').click(),
    ]);
    const suggested = download.suggestedFilename();
    const savedPath = path.join(output, `${filenamePrefix}-${suggested}`);
    await download.saveAs(savedPath);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(savedPath);
    return { suggested, wb };
  };

  const mainExport = await downloadReportWorkbook('current');
  const mainDaily = mainExport.wb.getWorksheet('Daily Consumption');
  const mainSummary = mainExport.wb.getWorksheet('Summary');
  assert(mainDaily && mainSummary);

  const mainDailyHeader = mainDaily.getRow(1).values as any[];
  assert(!mainDailyHeader.includes('Days Used'));
  assert.equal(mainDailyHeader[1], 'Telugu Name');
  assert.equal(mainDailyHeader[2], 'English Name');
  assert.equal(mainDailyHeader[3], 'Unit');
  assert.equal(mainDailyHeader[mainDailyHeader.length - 2], 'Total Used');
  assert.equal(mainDailyHeader[mainDailyHeader.length - 1], 'Total Usage Cost (₹)');

  const readSummaryRows = (ws: ExcelJS.Worksheet) => {
    const out: Array<{ telugu: any; english: any; unit: any; totalUsed: any; totalCost: any }> = [];
    for (let r = 2; r < ws.rowCount; r++) {
      const row = ws.getRow(r);
      out.push({
        telugu: row.getCell(1).value,
        english: row.getCell(2).value,
        unit: row.getCell(3).value,
        totalUsed: row.getCell(4).value,
        totalCost: row.getCell(5).value,
      });
    }
    return out;
  };

  const dailySummaryPairs = [];
  const totalUsedCol = mainDailyHeader.length - 2;
  const totalCostCol = mainDailyHeader.length - 1;
  for (let r = 2; r <= mainDaily.rowCount; r++) {
    const row = mainDaily.getRow(r);
    dailySummaryPairs.push({
      telugu: row.getCell(1).value,
      english: row.getCell(2).value,
      unit: row.getCell(3).value,
      totalUsed: row.getCell(totalUsedCol).value,
      totalCost: row.getCell(totalCostCol).value,
    });
  }
  const summaryRows = readSummaryRows(mainSummary);
  assert.deepEqual(dailySummaryPairs, summaryRows);

  assert.equal(summaryRows.filter((r) => r.english === 'Cumin Seeds').length, 1);
  assert.equal(summaryRows.filter((r) => r.english === 'Ragi Flour').length, 1);
  assert.equal(summaryRows.some((r) => r.english === 'Onions'), false);

  const grandTotalRow = mainSummary.getRow(mainSummary.rowCount);
  assert.equal(grandTotalRow.getCell(2).value, 'Grand Total');
  assert.equal(grandTotalRow.getCell(4).value, null);

  const gramRow = summaryRows.find((r) => r.english === 'Gram Flour')!;
  assert.equal(gramRow.totalUsed, 4);
  assert.equal(gramRow.totalCost, 200);
  const reportText = await page.locator('main').innerText();
  assert(!reportText.includes('Stock Handover'));
  assert(!reportText.includes('Total Handover'));

  if (histDate.slice(0, 7) === month) {
    const ragiRow = summaryRows.find((r) => r.english === 'Ragi Flour')!;
    const dalRow = summaryRows.find((r) => r.english === 'Toor Dal')!;
    assert.equal(ragiRow.totalUsed, 3);
    assert.equal(ragiRow.totalCost, 120);
    assert.equal(dalRow.totalUsed, 2);
    assert.equal(dalRow.totalCost, 100);
    assert.equal(grandTotalRow.getCell(5).value, 420);
  } else {
    assert.equal(grandTotalRow.getCell(5).value, 200);
  }

  const monthInput = page.locator('#report-month-input, main input[type="month"]').first();
  await monthInput.fill('2026-09');
  const septText = await page.locator('main').innerText();
  assert(septText.includes('225.00'));
  assert(septText.includes('150.00'));
  assert(septText.includes('600.00'));
  const septExport = await downloadReportWorkbook('sept2026');
  assert.equal(septExport.suggested, 'Sep_2026_Mess_Consumption_30_Days.xlsx');
  const septSummaryRows = readSummaryRows(septExport.wb.getWorksheet('Summary')!);
  assert.equal(septSummaryRows.find((r) => r.english === 'Sugar')!.totalCost, 225);
  assert.equal(septSummaryRows.find((r) => r.english === 'Wheat Flour')!.totalCost, 150);
  assert.equal(septSummaryRows.find((r) => r.english === 'Moong Dal')!.totalCost, 225);
  assert.equal(septExport.wb.getWorksheet('Summary')!.getRow(septExport.wb.getWorksheet('Summary')!.rowCount).getCell(5).value, 600);

  await monthInput.fill('2026-02');
  const febExport = await downloadReportWorkbook('feb');
  assert.equal(febExport.suggested, 'Feb_2026_Mess_Consumption_28_Days.xlsx');
  const febDaily = febExport.wb.getWorksheet('Daily Consumption')!;
  assert.equal((febDaily.getRow(1).values as any[]).length - 1, 3 + 28 + 2);

  await monthInput.fill(month);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('#download-excel-btn').isVisible(), false);
  assert(await page.locator('.report-page').first().isVisible());
  const pdfBytes = await page.pdf({ format: 'A4', printBackground: true });
  assert(pdfBytes.byteLength > 1000 && pdfBytes.subarray(0, 5).toString() === '%PDF-');
  await page.emulateMedia({ media: 'screen' });

  // 8c. AppContext IST boundary normalization & flagged missing-date row (2025-11 vs 2025-12)
  const wheatFlour = wheat;
  const boundaryRow = {
    id: crypto.randomUUID(),
    ingredient_id: moongDal.id,
    txn_type: 'usage',
    quantity: -2,
    unit_price: 90,
    total_cost: 180,
    usage_date: null,
    created_at: '2025-11-30T19:00:00Z', // Dec 1 00:30 IST (= Nov 30 19:00 UTC)
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
  };
  const preloggedBreakfastRow = {
    id: crypto.randomUUID(),
    ingredient_id: wheatFlour.id,
    txn_type: 'usage',
    quantity: -5,
    unit_price: 50,
    total_cost: 250,
    usage_date: '2025-12-01',
    meal_type: 'breakfast',
    created_at: '2025-11-30T14:00:00Z',
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
  };
  const unreliableDateRow = {
    id: crypto.randomUUID(),
    ingredient_id: gram.id,
    txn_type: 'usage',
    quantity: -9,
    total_cost: 900,
    usage_date: null,
    date: null,
    created_at: null,
    created_by: adminProfile.id,
    profiles: { name: adminProfile.name },
  };
  const savedTxnsBackup = txns;
  txns = [boundaryRow, preloggedBreakfastRow, unreliableDateRow, ...txns];
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-report').click();
  await page.getByRole('heading', { name: 'Monthly Report', exact: true, level: 2 }).waitFor();
  await page.locator('#flagged-date-banner').waitFor();

  const reportMonthInput = page.locator('#report-month-input, main input[type="month"]').first();
  await reportMonthInput.fill('2025-11');
  const nov2025Export = await downloadReportWorkbook('nov2025');
  assert.equal(nov2025Export.suggested, 'Nov_2025_Mess_Consumption_30_Days.xlsx');
  const nov2025Summary = nov2025Export.wb.getWorksheet('Summary')!;
  const nov2025Rows = readSummaryRows(nov2025Summary);
  assert.equal(nov2025Rows.find((r) => r.english === 'Moong Dal')!.totalUsed, 0);
  assert.equal(nov2025Rows.find((r) => r.english === 'Moong Dal')!.totalCost, 0);
  assert.equal(nov2025Rows.find((r) => r.english === 'Wheat Flour')!.totalCost, 0);
  assert.equal(nov2025Summary.getRow(nov2025Summary.rowCount).getCell(5).value, 0);

  await reportMonthInput.fill('2025-12');
  const dec2025Export = await downloadReportWorkbook('dec2025');
  assert.equal(dec2025Export.suggested, 'Dec_2025_Mess_Consumption_31_Days.xlsx');
  const dec2025Daily = dec2025Export.wb.getWorksheet('Daily Consumption')!;
  const dec2025Summary = dec2025Export.wb.getWorksheet('Summary')!;
  const dec2025Rows = readSummaryRows(dec2025Summary);
  const moongRowIdx = dec2025Rows.findIndex((r) => r.english === 'Moong Dal') + 2;
  assert.equal(dec2025Daily.getRow(moongRowIdx).getCell(4).value, 2); // 01 Dec
  assert.equal(dec2025Rows.find((r) => r.english === 'Moong Dal')!.totalUsed, 2);
  assert.equal(dec2025Rows.find((r) => r.english === 'Moong Dal')!.totalCost, 180);
  assert.equal(dec2025Rows.find((r) => r.english === 'Wheat Flour')!.totalUsed, 5);
  assert.equal(dec2025Rows.find((r) => r.english === 'Wheat Flour')!.totalCost, 250);
  assert.equal(dec2025Rows.find((r) => r.english === 'Gram Flour')!.totalUsed, 0);
  assert.equal(dec2025Summary.getRow(dec2025Summary.rowCount).getCell(5).value, 430);
  txns = savedTxnsBackup;

  // 8d. Stock Handover view-only screen: unavailable/denied/error states, stale-clearing, strict confirmations, conversions, conflicts, and 2 + 10 = 12
  stockHandoverResponse = {
    status: 404,
    body: { message: "Could not find the table 'public.stock_handovers'", code: 'PGRST205' },
  };
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-stock-handover').click();
  await page.getByRole('heading', { name: 'Stock Handover', exact: true, level: 2 }).waitFor();
  await page.locator('#handover-source-alert[data-handover-status="unavailable"]').waitFor();
  assert((await page.locator('[data-handover-key="cumin"]').innerText()).includes('Not recorded'));

  stockHandoverResponse = {
    status: 403,
    body: { message: 'permission denied for table stock_handovers', code: '42501' },
  };
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-stock-handover').click();
  await page.locator('#handover-source-alert[data-handover-status="denied"]').waitFor();

  stockHandoverResponse = null;
  stockHandoversMock = [];
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-stock-handover').click();
  await page.getByRole('heading', { name: 'Stock Handover', exact: true, level: 2 }).waitFor();
  await page.locator('#handover-missing-notice[data-handover-status="ready"]').waitFor();
  assert.equal(await page.locator('#stock-handover-table tbody tr').count(), 62);
  assert.equal(await page.locator('[data-handover-key="cumin"]').count(), 1);
  assert.equal(await page.locator('[data-handover-key="ragi-flour"]').count(), 1);
  assert.equal(await page.locator('[data-handover-key="onions"]').count(), 0);
  assert((await page.locator('[data-handover-key="cumin"]').innerText()).includes('Not recorded'));
  assert.equal(await page.locator('main button').count(), 0);
  assert.equal(await page.locator('main form').count(), 0);

  stockHandoversMock = [
    { month: '2026-10', ingredient_id: cumin.id, leftover_quantity: 2, unit: 'kg', confirmed: true },
    { month: '2026-11', ingredient_id: cumin.id, newly_issued_quantity: 10, total_handover_quantity: null, leftover_quantity: null, unit: 'kg', confirmed: true },
    { month: '2026-10', ingredient_id: sugar.id, leftover_quantity: 2000, unit: 'g', confirmed: true },
    { month: '2026-11', ingredient_id: sugar.id, newly_issued_quantity: 20, unit: '500g Pack', confirmed: true },
    { month: '2026-11', ingredient_id: ragi.id, total_handover_quantity: 18, leftover_quantity: null, confirmed: true },
    { month: '2026-10', ingredient_id: toorDal.id, leftover_quantity: 0, confirmed: true },
    { month: '2026-11', ingredient_id: toorDal.id, newly_issued_quantity: 0, leftover_quantity: 0, confirmed: true },
    { month: '2026-11', ingredient_id: rice.id, total_handover_quantity: 50, newly_issued_quantity: 25, leftover_quantity: 20 },
    { month: '2026-10', ingredient_id: wheat.id, leftover_quantity: 2, unit: 'box', confirmed: true },
    { month: '2026-11', ingredient_id: wheat.id, newly_issued_quantity: 10, unit: 'kg', confirmed: true },
    { month: '2026-10', ingredient_id: gram.id, leftover_quantity: 3, unit: 'kg', confirmed: true },
    { month: '2026-11', ingredient_id: gram.id, newly_issued_quantity: 5, unit: 'kg', confirmed: true },
    { month: '2026-11', ingredient_id: gram.id, newly_issued_quantity: 9, unit: 'kg', confirmed: true },
  ];
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-stock-handover').click();
  await page.getByRole('heading', { name: 'Stock Handover', exact: true, level: 2 }).waitFor();

  await page.locator('#handover-month-input').fill('2026-10');
  const octJeeraCells = page.locator('[data-handover-key="cumin"] td');
  assert((await octJeeraCells.nth(3).innerText()).includes('Not recorded'));
  assert((await octJeeraCells.nth(4).innerText()).includes('2 kg'));
  assert((await page.locator('[data-handover-key="toor-dal"] td').nth(4).innerText()).includes('0 kg'));

  await page.locator('#handover-month-input').fill('2026-11');
  await page.locator('#handover-flagged-banner').waitFor();
  const novJeeraCells = page.locator('[data-handover-key="cumin"] td');
  assert((await novJeeraCells.nth(3).innerText()).includes('12 kg'));
  assert((await novJeeraCells.nth(4).innerText()).includes('Not recorded'));
  const novSugarCells = page.locator('[data-handover-key="sugar"] td');
  assert((await novSugarCells.nth(3).innerText()).includes('12 kg'));
  const novRagiCells = page.locator('[data-handover-key="ragi-flour"] td');
  assert((await novRagiCells.nth(3).innerText()).includes('Not recorded'));
  assert((await novRagiCells.nth(4).innerText()).includes('Not recorded'));
  const novDalCells = page.locator('[data-handover-key="toor-dal"] td');
  assert((await novDalCells.nth(3).innerText()).includes('0 kg'));
  assert((await novDalCells.nth(4).innerText()).includes('0 kg'));
  assert((await page.locator('[data-handover-key="rice"] td').nth(3).innerText()).includes('Not recorded'));
  assert((await page.locator('[data-handover-key="wheat-flour"] td').nth(3).innerText()).includes('Flagged'));
  assert((await page.locator('[data-handover-key="gram-flour"] td').nth(3).innerText()).includes('Flagged'));

  stockHandoverResponse = { status: 500, body: { message: 'Simulated handover fetch timeout' } };
  await applySessionProfile(adminProfile);
  await page.locator('#nav-btn-stock-handover').click();
  await page.locator('#handover-source-alert[data-handover-status="error"]').waitFor();
  await page.locator('#handover-month-input').fill('2026-11');
  assert(!(await page.locator('[data-handover-key="cumin"] td').nth(3).innerText()).includes('12 kg'));
  assert((await page.locator('[data-handover-key="cumin"] td').nth(3).innerText()).includes('Not recorded'));
  stockHandoverResponse = null;
  stockHandoversMock = [];

  // 9. Audit Log: verifies EDIT_USAGE + STOCK_ADJUSTMENT + Filters
  await page.locator('#nav-btn-audit-log').click();
  await page.getByRole('heading', { name: 'Audit Log', exact: true, level: 2 }).waitFor();
  assert(await page.getByText('EDIT_USAGE').first().isVisible());
  assert(await page.getByText('STOCK_ADJUSTMENT').first().isVisible());

  // 10. Manage Coordinators & Create Account (Admin)
  await page.locator('#nav-btn-coordinators').click();
  await page.getByRole('heading', { name: 'Manage Coordinators', exact: true, level: 2 }).waitFor();
  await page.locator('#assign-user').selectOption(coordProfile.id);
  await page.locator('#assign-start').fill(today);
  await page.locator('#assign-end').fill(today);
  await page.getByRole('button', { name: 'Save Duty Assignment', exact: true }).click();
  await page.getByText('On-duty').first().waitFor();

  await page.locator('#nav-btn-create-account').click();
  await page.getByRole('heading', { name: 'Create User Account', exact: true, level: 1 }).waitFor();
  assert.equal(await page.getByText(/adjustment request/i).count(), 0);
  await page.locator('#admin-create-name').fill('New Duty Coord');
  await page.locator('#admin-create-email').fill('newcoord@mess.test');
  await page.locator('#admin-create-password').fill('Secret123!');
  await page.locator('#admin-create-account-submit').click();
  await page.getByText('Account successfully created for New Duty Coord (coordinator).', { exact: true }).waitFor();

  // 11. Mobile Quick Action Modal & Bottom Bar (Daily Usage, no Headcount)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#mobile-quick-action-fab').click();
  assert.equal(await page.getByRole('button', { name: /Stock Adjustment/i }).count(), 1);
  assert.equal(await page.getByText('Adjustment Requests').count(), 0);
  assert.equal(await page.getByText('Daily Headcount').count(), 0);
  await page.getByRole('button', { name: /Stock Adjustment/i }).click();
  await page.getByRole('heading', { name: 'Stock Adjustment Workbench', exact: true, level: 2 }).waitFor();
  await page.locator('#mobile-nav-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1000 });

  // 12. Role Isolation Tests: Incharge (read-only), Off-duty Coordinator, On-Duty Coordinator
  await applySessionProfile(inchargeProfile, 'view');
  await page.locator('#nav-btn-daily-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  await page.getByText('Your account has view-only access.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Save Changes', exact: true }).count(), 0);
  assert.equal(await page.locator('#nav-btn-log-purchase').count(), 0);
  assert.equal(await page.locator('#nav-btn-adjustment').count(), 0);
  assert.equal(await page.locator('#nav-btn-coordinators').count(), 0);
  assert.equal(await page.locator('#nav-btn-stock-handover').count(), 1);
  await page.locator('#nav-btn-stock-handover').click();
  await page.getByRole('heading', { name: 'Stock Handover', exact: true, level: 2 }).waitFor();
  assert.equal(await page.locator('main button').count(), 0);

  await applySessionProfile(offDutyCoordProfile, 'none');
  assert.equal(await page.locator('#nav-btn-log-purchase').count(), 0);
  assert.equal(await page.locator('#nav-btn-adjustment').count(), 0);
  await page.locator('#nav-btn-daily-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  await page.getByText('Your account has view-only access.', { exact: true }).waitFor();

  await applySessionProfile(coordProfile, 'edit');
  await page.locator('#nav-btn-daily-usage').waitFor();
  assert.equal(await page.locator('#nav-btn-log-purchase').count(), 1);
  assert.equal(await page.locator('#nav-btn-log-usage').count(), 1);
  assert.equal(await page.locator('#nav-btn-adjustment').count(), 1);
  assert.equal(await page.locator('#nav-btn-adjustment-requests').count(), 0);
  assert.equal(await page.locator('#nav-btn-coordinators').count(), 0);
  await page.locator('#nav-btn-daily-usage').click();
  await page.getByRole('heading', { name: 'Daily Stock Usage', exact: true, level: 2 }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Save Changes', exact: true }).count(), 1);

  // 13. PWA verification: manifest, NetworkOnly SW rules, offline banner, and install prompt button
  const manifestRes = await page.evaluate(async () => {
    const manifestLink = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
    const manifest = await (await fetch(manifestLink || '/manifest.webmanifest')).json();
    const swText = await (await fetch('/sw.js')).text();
    const iconStatuses = await Promise.all(
      (manifest.icons || []).map(async (ic: any) => (await fetch(ic.src)).status),
    );
    return { manifestLink, manifest, swText, iconStatuses };
  });
  assert.equal(manifestRes.manifestLink, '/manifest.webmanifest');
  assert.equal(manifestRes.manifest.display, 'standalone');
  assert.equal(manifestRes.manifest.theme_color, '#163e2c');
  assert.equal(manifestRes.iconStatuses.every((s: number) => s === 200), true);
  assert(manifestRes.swText.includes('NetworkOnly'));
  assert(manifestRes.swText.includes('supabase'));
  assert(manifestRes.swText.includes('generativelanguage'));

  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.locator('#pwa-offline-banner').waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  assert.equal(await page.locator('#pwa-offline-banner').count(), 0);

  await page.evaluate(() => {
    const ev = new Event('beforeinstallprompt', { cancelable: true }) as any;
    ev.prompt = async () => {};
    ev.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });
    window.dispatchEvent(ev);
  });
  await page.locator('#pwa-install-desktop-btn').waitFor();

  // 14. Draft protection during PWA updates + shared-device storage isolation on sign-out
  await page.locator(`[data-ingredient-id="${ragi.id}"][data-part="major"]`).fill('7');
  await page.evaluate(() => window.dispatchEvent(new Event('mess:pwa-need-refresh')));
  await page.locator('#pwa-update-banner').waitFor();
  assert((await page.locator('#pwa-update-banner').innerText()).includes('Daily Stock Usage'));
  await page.locator('#pwa-reload-btn').click();
  await page.locator('#pwa-confirm-discard-reload-btn').waitFor();
  assert.equal(await page.locator(`[data-ingredient-id="${ragi.id}"][data-part="major"]`).inputValue(), '7');
  await page.locator('#pwa-keep-editing-btn').click();
  assert.equal(await page.locator('#pwa-update-banner').count(), 0);
  assert.equal(await page.locator(`[data-ingredient-id="${ragi.id}"][data-part="major"]`).inputValue(), '7');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();

  await page.locator('#signout-desktop-btn').click();
  await page.getByRole('heading', { name: 'Sign In to Mess Ledger', exact: true }).waitFor();
  const postSignOutKeys = await page.evaluate(() => ({
    local: Object.keys(localStorage).filter((k) => k.startsWith('mess_') && !k.startsWith('mess_custom_') && k !== 'mess_gemini_api_key'),
    session: Object.keys(sessionStorage),
  }));
  assert.deepEqual(postSignOutKeys, { local: [], session: [] });

  assert.deepEqual(pageErrors, []);
  console.log('PASS: full-app E2E across all 13 screens, PWA manifest/SW/offline UX, draft-safe update prompt, shared-device sign-out cleanup, OCR modals, editable daily usage, direct stock adjustment, role matrix, and mobile navigation; 0 page errors.');
} catch (error) {
  console.error('Full-app E2E failure:', error);
  try {
    console.error('Page snippet:', (await page.locator('body').innerText({ timeout: 2000 })).slice(-1400));
    console.error('Page errors:', pageErrors);
    await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
  } catch {}
  throw error;
} finally {
  await browser.close();
}
