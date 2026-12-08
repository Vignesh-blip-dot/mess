import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Save, RotateCcw, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
import { SameDayTimingPanel } from './SameDayTimingPanel';
import { ScanUsageModal } from './ScanUsageModal';
import { getElementGenieOrigin, type GenieOrigin } from './GenieModal';
import {
  draftToQuantity,
  formatMoney,
  isValidDate,
  localDate,
  resolveHistoricalUsageRate,
  scannedUsageToDrafts,
  trackedSheetIngredients,
  type QuantityDraft,
  type TimingPromptItem,
} from '../lib/dailySheet';
import type { MealType, PurchaseTiming, PurchaseTimingInput } from '../types';

export function LogUsageView() {
  const {
    ingredients: allIngredients,
    transactions,
    logUsageBatch,
    setUnsavedDraft,
    hasStockEditAccess,
    showToast,
  } = useApp();
  const ingredients = trackedSheetIngredients(allIngredients);
  const [date, setDate] = useState(localDate());
  const [purchaseTimings, setPurchaseTimings] = useState<Record<string, PurchaseTimingInput>>({});
  const [meal, setMeal] = useState<MealType | ''>('');
  const [drafts, setDrafts] = useState<Record<string, QuantityDraft>>({});
  const [remarks, setRemarks] = useState('');
  const [scannedIds, setScannedIds] = useState<string[]>([]);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanOrigin, setScanOrigin] = useState<GenieOrigin | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [search, setSearch] = useState('');
  const activeIngredients = useMemo(() => ingredients.filter((i) => i.active), [ingredients]);
  const errors: Record<string, string> = {};
  const timingPrompts: TimingPromptItem[] = [];
  const items: {
    ingredientId: string;
    quantity: number;
    purchaseTiming?: PurchaseTiming | null;
    expectedRate?: number | null;
  }[] = [];
  let cost = 0;
  const dateOk = isValidDate(date);
  for (const [id, draft] of Object.entries(drafts) as [string, QuantityDraft][]) {
    const ing = ingredients.find((i) => i.ingredient_id === id);
    if (!ing) {
      errors[id] = 'Ingredient no longer available';
      continue;
    }
    const qty = draftToQuantity(draft, ing.unit);
    if (qty == null) {
      errors[id] = 'Check quantity (g/ml: 0–999)';
      continue;
    }
    if (qty === 0) continue;
    if (!ing.active) {
      errors[id] = 'Ingredient is inactive';
      continue;
    }
    if (qty > ing.current_stock) errors[id] = `Available: ${ing.current_stock} ${ing.unit}`;
    let purchaseTiming: PurchaseTiming | undefined;
    let expectedRate: number | undefined;
    if (dateOk) {
      const baseProbe = resolveHistoricalUsageRate(ing, date, transactions, null, qty);
      const chosenTiming = purchaseTimings[id] || null;
      if (baseProbe.status === 'needs_timing') {
        timingPrompts.push({
          ingredientId: id,
          name: ing.name,
          unit: ing.unit,
          quantity: qty,
          beforePurchaseRate: baseProbe.beforePurchaseRate,
          afterPurchaseRate: baseProbe.afterPurchaseRate,
          beforePurchaseAvailable: baseProbe.beforePurchaseAvailable,
          sameDayPurchaseQty: baseProbe.sameDayPurchaseQty,
        });
      }
      const rateRes = chosenTiming
        ? resolveHistoricalUsageRate(ing, date, transactions, chosenTiming, qty)
        : baseProbe;
      const hasSameDayBeforeSaved =
        chosenTiming === 'after_purchase' &&
        transactions.some(
          (t) =>
            t.txn_type === 'usage' &&
            t.ingredient_id === id &&
            t.usage_date === date &&
            t.purchase_timing === 'before_purchase',
        );
      if (hasSameDayBeforeSaved) {
        if (!errors[id]) {
          errors[id] = `Combined daily usage for ${ing.name} on ${date} spans a rate change (Before-purchase usage already saved today). Flagged for review.`;
        }
      } else if (rateRes.status === 'flagged' || rateRes.status === 'needs_timing') {
        if (!errors[id]) errors[id] = rateRes.reason;
      } else {
        expectedRate = rateRes.rate;
        purchaseTiming =
          chosenTiming === 'before_purchase' || chosenTiming === 'after_purchase'
            ? chosenTiming
            : undefined;
        cost += Math.round(qty * rateRes.rate * 100) / 100;
      }
    }
    items.push({
      ingredientId: id,
      quantity: qty,
      ...(purchaseTiming ? { purchaseTiming } : {}),
      ...(expectedRate != null ? { expectedRate } : {}),
    });
  }
  const existingCount = transactions.filter(
    (t) => t.txn_type === 'usage' && t.usage_date === date && (!meal || t.meal_type === meal),
  ).length;
  const hasDraftInput =
    Object.values(drafts).some((d) => Boolean(d?.major?.trim() || d?.minor?.trim())) ||
    Boolean(remarks.trim());

  useEffect(() => {
    setUnsavedDraft('log-usage', hasDraftInput ? 'Log Meal Usage' : null);
    return () => setUnsavedDraft('log-usage', null);
  }, [hasDraftInput, setUnsavedDraft]);

  const applyScan = (data: {
    usageDate?: string;
    mealType?: MealType | '';
    items: { ingredientId: string; quantity: string; unit: string }[];
  }) => {
    const result = scannedUsageToDrafts(data.items, activeIngredients);
    if (result.errors.length) {
      showToast(`Check the quantity or unit for: ${result.errors.join(', ')}`, true);
      return false;
    }
    if (
      Object.keys(drafts).length &&
      !window.confirm('Replace the quantities currently entered in this sheet with the scan?')
    )
      return false;
    setDrafts(result.drafts);
    setScannedIds(Object.keys(result.drafts));
    if (data.usageDate) {
      setDate(data.usageDate);
      setPurchaseTimings({});
    }
    setMeal(data.mealType || '');
    showToast(
      `Filled ${Object.keys(result.drafts).length} ingredient cells. Review the sheet before saving.`,
    );
    return true;
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!hasStockEditAccess || submittingRef.current) return;
    if (!date || date > localDate()) {
      showToast('Choose a valid usage date.', true);
      return;
    }
    if (Object.keys(errors).length) {
      showToast('Resolve the highlighted quantity or historical pricing issues before saving.', true);
      return;
    }
    if (!items.length) {
      showToast('Enter a quantity for at least one ingredient.', true);
      return;
    }
    if (
      existingCount &&
      !window.confirm(
        `Usage is already recorded for ${date}. Save this as additional usage? If this is the same paper sheet, cancel to avoid recording it twice.`,
      )
    )
      return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const success = await logUsageBatch({ items, usageDate: date, mealType: meal, remarks });
      if (success) {
        setDrafts({});
        setScannedIds([]);
        setPurchaseTimings({});
        setRemarks('');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="sheet-page-heading">
        <div>
          <p>MESS REGISTER · DAILY ISSUE SHEET</p>
          <h2>Log Meal Usage</h2>
          <span>Scan the daily sheet or enter quantities in the matching cells.</span>
        </div>
        <button className="sheet-button no-print" type="button" onClick={() => window.print()}>
          <Printer size={15} />
          Print
        </button>
      </div>
      <form onSubmit={save} className="space-y-4">
        <div className="sheet-toolbar no-print">
          <label>
            Date
            <input
              type="date"
              value={date}
              max={localDate()}
              required
              disabled={submitting}
              onChange={(e) => {
                setDate(e.target.value);
                setPurchaseTimings({});
              }}
            />
          </label>
          <label>
            Meal (optional)
            <select
              value={meal}
              disabled={submitting}
              onChange={(e) => setMeal(e.target.value as MealType | '')}
            >
              <option value="">Whole day / not specified</option>
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="dinner">Dinner</option>
            </select>
          </label>
          <label className="grow">
            Find ingredient
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="తెలుగు / English"
            />
          </label>
          <button
            className="sheet-button primary"
            type="button"
            disabled={!hasStockEditAccess || submitting}
            onClick={(e) => {
              setScanOrigin(getElementGenieOrigin(e.currentTarget));
              setScanOpen(true);
            }}
          >
            <Camera size={17} />
            Scan daily sheet
          </button>
        </div>
        {!hasStockEditAccess && <p className="sheet-notice">Your account has view-only access.</p>}
        {existingCount > 0 && (
          <p className="sheet-notice">
            This date already has {existingCount} usage entries. Saving adds to the daily total.
          </p>
        )}
        <SameDayTimingPanel
          prompts={timingPrompts}
          purchaseTimings={purchaseTimings}
          disabled={!hasStockEditAccess || submitting}
          onChange={(ingredientId, timing) =>
            setPurchaseTimings((prev) => {
              const next = { ...prev };
              if (!timing) delete next[ingredientId];
              else next[ingredientId] = timing;
              return next;
            })
          }
        />
        <IngredientSheet
          ingredients={ingredients}
          title="Daily Ingredient Usage"
          date={date}
          mode="entry"
          drafts={drafts}
          onQuantityChange={(id, value) => setDrafts((prev) => ({ ...prev, [id]: value }))}
          disabled={!hasStockEditAccess || submitting}
          errors={errors}
          highlightedIds={scannedIds}
          search={search}
          remarks={remarks}
          onRemarksChange={setRemarks}
        />
        <div className="sheet-save-bar no-print">
          <div>
            <strong>{items.length} ingredients entered</strong>
            <span>Estimated usage cost {formatMoney(cost)}</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="sheet-button"
              disabled={submitting}
              onClick={() => {
                if (window.confirm('Clear the quantities in this unsaved sheet?')) {
                  setDrafts({});
                  setScannedIds([]);
                  setPurchaseTimings({});
                  setRemarks('');
                }
              }}
            >
              <RotateCcw size={15} />
              Clear
            </button>
            <button
              type="submit"
              className="sheet-button primary"
              disabled={
                !hasStockEditAccess || submitting || !items.length || Object.keys(errors).length > 0
              }
            >
              <Save size={15} />
              {submitting ? 'Saving…' : 'Save Usage'}
            </button>
          </div>
        </div>
      </form>
      <ScanUsageModal
        isOpen={scanOpen}
        onClose={() => setScanOpen(false)}
        onApply={applyScan}
        ingredients={activeIngredients}
        origin={scanOrigin}
      />
    </div>
  );
}
