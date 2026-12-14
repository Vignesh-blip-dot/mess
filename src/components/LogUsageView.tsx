import { DeliveryTiming } from './DeliveryTiming';
import type { TimingChoices } from '../lib/dailySheet';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Save, RotateCcw, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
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
} from '../lib/dailySheet';
import type { MealType } from '../types';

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
  const [timings, setTimings] = useState<TimingChoices>({});
  const [date, setDate] = useState(localDate());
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
  const timingRequired: typeof ingredients = [];
  const items: import('../lib/stockBatch').BatchItem[] = [];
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
    if (dateOk) {
      const preview = resolveHistoricalUsageRate(ing, date, transactions);
      const needsTiming = preview.status === 'flagged' && preview.needsTiming;
      if (needsTiming) timingRequired.push(ing);
      const purchaseTiming = needsTiming ? timings[id] : undefined;
      const rateRes = purchaseTiming ? resolveHistoricalUsageRate(ing,date,transactions,purchaseTiming) : preview;
      if (rateRes.status === 'flagged') {
        if (!errors[id]) errors[id] = rateRes.reason;
      } else {
        items.push({ingredientId:id,quantity:qty,expectedRate:rateRes.rate,purchaseTiming});
        cost += Math.round(qty * rateRes.rate * 100) / 100;
      }
    }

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
    setTimings({}); setDrafts(result.drafts);
    setScannedIds(Object.keys(result.drafts));
    if (data.usageDate) setDate(data.usageDate);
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
        setTimings({}); setDrafts({});
        setScannedIds([]);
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
              onChange={(e) => {setTimings({});setDate(e.target.value)}}
            />
          </label>
          <label>
            Meal (optional)
            <select
              value={meal}
              disabled={submitting}
              onChange={(e) => {setTimings({});setMeal(e.target.value as MealType | '')}}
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
        <DeliveryTiming rows={timingRequired} values={timings} onChange={setTimings} disabled={!!submitting} />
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
                  setTimings({}); setDrafts({});
                  setScannedIds([]);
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
