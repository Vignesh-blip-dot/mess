import React, { useRef, useState } from 'react';
import { Printer, RotateCcw, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
import {
  aggregateDailyUsage,
  draftToQuantity,
  formatMoney,
  isValidDate,
  localDate,
  mergeDailyRemarks,
  quantityToDraft,
  roundQuantity,
  trackedSheetIngredients,
  withHistoricalIngredients,
  type QuantityDraft,
} from '../lib/dailySheet';
import type { MealType } from '../types';

export function DailyUsageView() {
  const { ingredients, transactions, hasStockEditAccess, updateDailyUsageBatch, showToast } = useApp();
  const [date, setDate] = useState(localDate());
  const [meal, setMeal] = useState<MealType | ''>('');
  const [search, setSearch] = useState('');
  const [dirty, setDirty] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, QuantityDraft>>({});
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const summary = aggregateDailyUsage(transactions, date, meal);
  const entries = transactions.filter(
    (t) => t.txn_type === 'usage' && t.usage_date === date && (!meal || t.meal_type === meal),
  );
  const savedRemarks = mergeDailyRemarks(entries);
  const allIngredients = withHistoricalIngredients(ingredients, entries);
  const tracked = trackedSheetIngredients(allIngredients);

  const savedDrafts: Record<string, QuantityDraft> = {};
  for (const ing of tracked) {
    const qty = summary.quantities[ing.ingredient_id];
    if (qty > 0) savedDrafts[ing.ingredient_id] = quantityToDraft(qty, ing.unit);
  }
  const activeDrafts = dirty ? drafts : savedDrafts;
  const activeRemarks = dirty ? remarks : savedRemarks;

  const errors: Record<string, string> = {};
  const items: { ingredientId: string; quantity: number }[] = [];
  let editedCost = 0;

  if (hasStockEditAccess) {
    for (const ing of tracked) {
      const draft = activeDrafts[ing.ingredient_id];
      if (!draft || (!draft.major.trim() && !draft.minor.trim())) continue;
      const oldUsed = summary.quantities[ing.ingredient_id] || 0;
      const maxAvailable = roundQuantity(ing.current_stock + oldUsed);
      const qty = draftToQuantity(draft, ing.unit);
      if (qty == null || qty < 0) {
        errors[ing.ingredient_id] = 'Enter a non-negative valid number';
      } else if (!ing.active && qty > oldUsed) {
        errors[ing.ingredient_id] = 'Inactive item cannot add usage';
      } else if (qty > oldUsed && qty > maxAvailable) {
        errors[ing.ingredient_id] = `Max available: ${maxAvailable} ${ing.unit}`;
      } else if (qty > 0) {
        items.push({ ingredientId: ing.ingredient_id, quantity: qty });
        editedCost += qty * ing.current_price;
      }
    }
  }

  const mealTaggedTypes = [...new Set(entries.map((e) => e.meal_type).filter(Boolean))];
  const clearDirty = () => {
    setDirty(false);
    setDrafts({});
    setRemarks('');
  };
  const switchDate = (next: string) => {
    if (next === date) return;
    if (dirty && !window.confirm('Discard unsaved edits on this daily usage sheet?')) return;
    setDate(next);
    clearDirty();
  };
  const switchMeal = (next: MealType | '') => {
    if (next === meal) return;
    if (dirty && !window.confirm('Discard unsaved edits on this daily usage sheet?')) return;
    setMeal(next);
    clearDirty();
  };
  const handleQuantityChange = (id: string, value: QuantityDraft) => {
    if (submitting) return;
    const base = dirty ? drafts : savedDrafts;
    setDrafts({ ...base, [id]: value });
    if (!dirty) {
      setRemarks(savedRemarks);
      setDirty(true);
    }
  };
  const handleRemarksChange = (value: string) => {
    if (submitting) return;
    if (!dirty) {
      setDrafts(savedDrafts);
      setDirty(true);
    }
    setRemarks(value);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !hasStockEditAccess) return;
    if (!isValidDate(date) || date > localDate()) {
      showToast('Select a valid date not in the future.', true);
      return;
    }
    if (Object.keys(errors).length) {
      showToast('Fix highlighted quantity errors before saving.', true);
      return;
    }
    if (
      !meal &&
      mealTaggedTypes.length > 0 &&
      !window.confirm(
        `This date has entries tagged by meal (${mealTaggedTypes.join(', ')}). Saving in "All meals" mode replaces them as whole-day entries. Continue?`,
      )
    ) {
      return;
    }
    if (
      entries.length > 0 &&
      items.length === 0 &&
      !window.confirm(
        `All usage quantities for ${date}${meal ? ` (${meal})` : ''} are cleared. Remove all saved usage entries for this selection?`,
      )
    ) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const success = await updateDailyUsageBatch({
        items,
        usageDate: date,
        mealType: meal,
        remarks: activeRemarks,
      });
      if (success) clearDirty();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="sheet-page-heading">
        <div>
          <p>MESS REGISTER · DAILY RECORD</p>
          <h2>Daily Stock Usage</h2>
          <span>
            {hasStockEditAccess
              ? 'View or edit daily usage directly on the sheet, even after saving from Log Meal Usage.'
              : 'Every ingredient in its usual position. Multiple entries are totalled for the day.'}
          </span>
        </div>
        <button type="button" className="sheet-button no-print" onClick={() => window.print()}>
          <Printer size={15} />
          Print Sheet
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
              disabled={submitting}
              onChange={(e) => switchDate(e.target.value)}
            />
          </label>
          <label>
            Meal
            <select
              value={meal}
              disabled={submitting}
              onChange={(e) => switchMeal(e.target.value as MealType | '')}
            >
              <option value="">All meals / whole day</option>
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
            type="button"
            className="sheet-button"
            disabled={submitting}
            onClick={() => switchDate(localDate())}
          >
            Today
          </button>
          <button
            type="button"
            className="sheet-button"
            disabled={submitting}
            onClick={() => switchDate(localDate(new Date(Date.now() - 86400000)))}
          >
            Yesterday
          </button>
        </div>
        {!hasStockEditAccess && <p className="sheet-notice">Your account has view-only access.</p>}
        {!summary.count && !dirty && (
          <p className="sheet-notice">
            No usage recorded for this date{meal ? ' and meal' : ''}.
            {hasStockEditAccess ? ' Enter quantities below to save usage.' : ''}
          </p>
        )}
        {hasStockEditAccess && !meal && mealTaggedTypes.length > 0 && (
          <p className="sheet-notice">
            Includes meal-specific entries ({mealTaggedTypes.join(', ')}). Select a specific meal
            above to edit one meal without merging into whole-day totals.
          </p>
        )}
        <IngredientSheet
          ingredients={allIngredients}
          title={meal ? `${meal[0].toUpperCase() + meal.slice(1)} Usage` : 'Daily Stock Usage'}
          date={date}
          mode={hasStockEditAccess ? 'entry' : 'usage'}
          quantities={summary.quantities}
          drafts={hasStockEditAccess ? activeDrafts : undefined}
          onQuantityChange={hasStockEditAccess ? handleQuantityChange : undefined}
          disabled={!hasStockEditAccess || submitting}
          errors={errors}
          search={search}
          remarks={activeRemarks}
          onRemarksChange={hasStockEditAccess ? handleRemarksChange : undefined}
        />
        <div className="sheet-total">
          <span>
            {summary.count} saved entries ·{' '}
            {hasStockEditAccess ? items.length : Object.keys(summary.quantities).length} ingredients
            used{dirty ? ' (unsaved edits)' : ''}
          </span>
          <strong>
            Usage cost {formatMoney(hasStockEditAccess && dirty ? editedCost : summary.cost)}
          </strong>
        </div>
        {hasStockEditAccess && (
          <div className="sheet-save-bar no-print">
            <div>
              <strong>
                {items.length} ingredients {dirty ? 'in edited sheet' : 'saved'}
              </strong>
              <span>
                {dirty
                  ? `Updated usage cost ${formatMoney(editedCost)}`
                  : 'Edit any cell or remark above, then save changes'}
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="sheet-button"
                disabled={submitting || !dirty}
                onClick={() => {
                  if (window.confirm('Discard unsaved edits and restore saved quantities?')) {
                    clearDirty();
                  }
                }}
              >
                <RotateCcw size={15} />
                Reset
              </button>
              <button
                type="submit"
                className="sheet-button primary"
                disabled={
                  submitting ||
                  !dirty ||
                  Object.keys(errors).length > 0 ||
                  (!items.length && !entries.length)
                }
              >
                <Save size={15} />
                {submitting ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
