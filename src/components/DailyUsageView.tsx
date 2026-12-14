import { DeliveryTiming } from './DeliveryTiming';
import type { TimingChoices } from '../lib/dailySheet';
import React, { useEffect, useRef, useState } from 'react';
import { Printer, RotateCcw, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
import {
  aggregateDailyUsage,
  conflictingUsageDrafts,
  evaluateDailyUsageEdit,
  formatMoney,
  getEffectiveDailyRemarks,
  isValidDate,
  localDate,
  quantityToDraft,
  trackedSheetIngredients,
  withHistoricalIngredients,
  type QuantityDraft,
} from '../lib/dailySheet';
import type { MealType } from '../types';

export function DailyUsageView() {
  const {
    ingredients,
    transactions,
    dailySheetRemarks,
    hasStockEditAccess,
    updateDailyUsageBatch,
    saveDailyRemarks,
    setUnsavedDraft,
    showToast,
  } = useApp();
  const [timings, setTimings] = useState<TimingChoices>({});
  const [date, setDate] = useState(localDate());
  const [meal, setMeal] = useState<MealType | ''>('');
  const [search, setSearch] = useState('');
  const [editedDrafts, setEditedDrafts] = useState<Record<string, QuantityDraft> | null>(null);
  const [originalQuantities, setOriginalQuantities] = useState<Record<string, number>>({});
  const [editedRemarks, setEditedRemarks] = useState<string | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [submitting, setSubmitting] = useState<'quantities' | 'remarks' | null>(null);
  const submittingRef = useRef(false);

  const summary = aggregateDailyUsage(transactions, date, meal);
  const entries = transactions.filter(
    (t) => t.txn_type === 'usage' && t.usage_date === date && (!meal || t.meal_type === meal),
  );
  const savedRemarks = getEffectiveDailyRemarks(date, entries, dailySheetRemarks);
  const allIngredients = withHistoricalIngredients(ingredients, entries);
  const tracked = trackedSheetIngredients(allIngredients);

  const savedDrafts: Record<string, QuantityDraft> = {};
  for (const ing of tracked) {
    const qty = summary.quantities[ing.ingredient_id];
    if (qty > 0) savedDrafts[ing.ingredient_id] = quantityToDraft(qty, ing.unit);
  }
  const activeDrafts = { ...savedDrafts, ...editedDrafts };
  const activeRemarks = editedRemarks ?? savedRemarks;

  const evaluation = hasStockEditAccess
    ? evaluateDailyUsageEdit(
        tracked,
        activeDrafts,
        { ...summary.quantities, ...originalQuantities },
        entries,
        transactions,
        date, timings,
      )
    : {
        changes: [], timingRequired: [],
        items: Object.entries(summary.quantities)
          .filter(([, qty]) => qty > 0)
          .map(([ingredientId, quantity]) => ({ ingredientId, quantity })),
        hasQuantityChanges: false,
        totalCost: summary.cost,
        errors: {} as Record<string, string>,
        flaggedItems: [] as { ingredientId: string; name: string; reason: string }[],
      };

  const errors = { ...evaluation.errors };
  const conflicts = conflictingUsageDrafts(originalQuantities, summary.quantities);
  for (const id of conflicts) {
    errors[id] = 'Saved quantity changed while you were editing. Review the latest quantity.';
  }
  const hasError = Object.keys(errors).length > 0;
  const hasQuantityEdits = evaluation.hasQuantityChanges || hasError;
  const hasRemarkEdits = editedRemarks !== null && editedRemarks !== savedRemarks;
  const hasUnsavedChanges = hasQuantityEdits || hasRemarkEdits || Boolean(correctionReason.trim());

  useEffect(() => {
    setUnsavedDraft('daily-usage', hasUnsavedChanges ? 'Daily Stock Usage' : null);
    return () => setUnsavedDraft('daily-usage', null);
  }, [hasUnsavedChanges, setUnsavedDraft]);
  const displayedCost =
    hasStockEditAccess && evaluation.hasQuantityChanges ? evaluation.totalCost : summary.cost;
  const displayedCount = hasStockEditAccess
    ? evaluation.items.length
    : Object.keys(summary.quantities).length;

  const mealTaggedTypes = [...new Set(entries.map((e) => e.meal_type).filter(Boolean))];
  const clearDirty = () => {
    setOriginalQuantities({}); setTimings({}); setEditedDrafts(null);
    setEditedRemarks(null);
    setCorrectionReason('');
  };
  const switchDate = (next: string) => {
    if (next === date) return;
    if ((hasQuantityEdits || hasRemarkEdits) && !window.confirm('Discard unsaved edits on this daily usage sheet?'))
      return;
    setDate(next);
    clearDirty();
  };
  const switchMeal = (next: MealType | '') => {
    if (next === meal) return;
    if ((hasQuantityEdits || hasRemarkEdits) && !window.confirm('Discard unsaved edits on this daily usage sheet?'))
      return;
    setMeal(next);
    clearDirty();
  };
  const handleQuantityChange = (id: string, value: QuantityDraft) => {
    if (submitting) return;
    setOriginalQuantities(prev => id in prev ? prev : { ...prev, [id]: summary.quantities[id] ?? 0 });
    setEditedDrafts(prev => ({ ...prev, [id]: value }));
  };
  const handleRemarksChange = (value: string) => {
    if (submitting) return;
    setEditedRemarks(value);
  };

  const handleSaveRemarks = async () => {
    if (submittingRef.current || !hasStockEditAccess || !hasRemarkEdits) return;
    if (!isValidDate(date) || date > localDate()) {
      showToast('Select a valid date not in the future.', true);
      return;
    }
    submittingRef.current = true;
    setSubmitting('remarks');
    try {
      const success = await saveDailyRemarks({
        usageDate: date,
        remarks: activeRemarks,
      });
      if (success) setEditedRemarks(null);
    } finally {
      submittingRef.current = false;
      setSubmitting(null);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !hasStockEditAccess) return;
    if (!isValidDate(date) || date > localDate()) {
      showToast('Select a valid date not in the future.', true);
      return;
    }
    if (hasError) {
      showToast(
        evaluation.flaggedItems.length
          ? 'Review flagged historical pricing issues before saving quantity changes.'
          : 'Fix highlighted quantity errors before saving.',
        true,
      );
      return;
    }
    if (!evaluation.hasQuantityChanges) {
      showToast(
        hasRemarkEdits
          ? 'No quantity changes to save. Use Save Remarks to update plain-text notes.'
          : 'No quantity changes to save.',
        true,
      );
      return;
    }
    if (
      !meal &&
      mealTaggedTypes.length > 0 &&
      !window.confirm(
        `This date has entries tagged by meal (${mealTaggedTypes.join(', ')}). Saving in "All meals" mode combines meal entries only for ingredients you change. Continue?`,
      )
    ) {
      return;
    }
    if (
      entries.length > 0 &&
      evaluation.items.length === 0 &&
      !window.confirm(
        `All usage quantities for ${date}${meal ? ` (${meal})` : ''} are cleared. Remove the cleared quantities?`,
      )
    ) {
      return;
    }
    submittingRef.current = true;
    setSubmitting('quantities');
    try {
      const success = await updateDailyUsageBatch({
        items: evaluation.changes,
        usageDate: date,
        mealType: meal,
        reason: correctionReason.trim() || undefined,
      });
      if (success) {
        setOriginalQuantities({}); setTimings({}); setEditedDrafts(null);
        setCorrectionReason('');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(null);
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
              disabled={Boolean(submitting)}
              onChange={(e) => switchDate(e.target.value)}
            />
          </label>
          <label>
            Meal
            <select
              value={meal}
              disabled={Boolean(submitting)}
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
            disabled={Boolean(submitting)}
            onClick={() => switchDate(localDate())}
          >
            Today
          </button>
          <button
            type="button"
            className="sheet-button"
            disabled={Boolean(submitting)}
            onClick={() => switchDate(localDate(new Date(Date.now() - 86400000)))}
          >
            Yesterday
          </button>
        </div>
        {!hasStockEditAccess && <p className="sheet-notice">Your account has view-only access.</p>}
        {!summary.count && !hasUnsavedChanges && (
          <p className="sheet-notice">
            No usage recorded for this date{meal ? ' and meal' : ''}.
            {hasStockEditAccess ? ' Enter quantities below to save usage, or add a remark note.' : ''}
          </p>
        )}
        {hasStockEditAccess && !meal && mealTaggedTypes.length > 0 && (
          <p className="sheet-notice">
            Includes meal-specific entries ({mealTaggedTypes.join(', ')}). Select a specific meal
            above to edit one meal without merging into whole-day totals.
          </p>
        )}
        {hasStockEditAccess && evaluation.flaggedItems.length > 0 && (
          <div className="sheet-notice" role="alert">
            <strong>Flagged for review — original rate could not be confirmed:</strong>{' '}
            {evaluation.flaggedItems.map((item) => `${item.name}: ${item.reason}`).join(' · ')}
          </div>
        )}
        {conflicts.map(id => (
          <div role="alert" className="sheet-notice" key={id}>
            {tracked.find(ing => ing.ingredient_id === id)?.name ?? id} changed from {originalQuantities[id]} to {summary.quantities[id] ?? 0}.
            {' '}<button type="button" onClick={() => {
              setOriginalQuantities(prev => { const next = {...prev}; delete next[id]; return next; });
              setEditedDrafts(prev => { const next = {...prev}; delete next[id]; return next; });
              setTimings(prev => { const next = {...prev}; delete next[id]; return next; });
            }}>Discard this draft and review saved quantity</button>
          </div>
        ))}
        <DeliveryTiming rows={evaluation.timingRequired} values={timings} onChange={setTimings} disabled={!!submitting} />
        <IngredientSheet
          ingredients={allIngredients}
          title={meal ? `${meal[0].toUpperCase() + meal.slice(1)} Usage` : 'Daily Stock Usage'}
          date={date}
          mode={hasStockEditAccess ? 'entry' : 'usage'}
          quantities={summary.quantities}
          drafts={hasStockEditAccess ? activeDrafts : undefined}
          onQuantityChange={hasStockEditAccess ? handleQuantityChange : undefined}
          disabled={!hasStockEditAccess || Boolean(submitting)}
          errors={errors}
          search={search}
          remarks={activeRemarks}
          onRemarksChange={hasStockEditAccess ? handleRemarksChange : undefined}
        />
        <div className="sheet-total">
          <span>
            {summary.count} saved entries · {displayedCount} ingredients used
            {hasQuantityEdits
              ? ' (unsaved quantity edits)'
              : hasRemarkEdits
                ? ' (unsaved remark)'
                : ''}
          </span>
          <strong>Usage cost {formatMoney(displayedCost)}</strong>
        </div>
        {hasStockEditAccess && (
          <div className="sheet-save-bar no-print">
            <div className="space-y-1">
              <strong>
                {displayedCount} ingredients {evaluation.hasQuantityChanges ? 'in edited sheet' : 'saved'}
              </strong>
              <span>
                {evaluation.flaggedItems.length > 0
                  ? 'Resolve flagged historical rates before saving quantities'
                  : evaluation.hasQuantityChanges
                    ? `Updated usage cost ${formatMoney(evaluation.totalCost)} (using recorded rates)`
                    : hasRemarkEdits
                      ? 'Remarks are plain text — click Save Remarks to update notes only'
                      : 'Edit quantities for Save Changes, or edit Remarks and click Save Remarks'}
              </span>
              {evaluation.hasQuantityChanges && (
                <label className="mt-2 flex flex-col gap-1 text-xs text-[#4b5550]">
                  <span>Correction reason (optional, logged to audit)</span>
                  <input
                    type="text"
                    value={correctionReason}
                    disabled={Boolean(submitting)}
                    onChange={(e) => setCorrectionReason(e.target.value)}
                    placeholder="Why is this quantity being corrected?"
                    className="w-full sm:w-80 rounded border border-[#d6d1c4] bg-white px-2.5 py-1 text-xs text-[#111815]"
                  />
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="sheet-button"
                disabled={Boolean(submitting) || !hasRemarkEdits}
                onClick={handleSaveRemarks}
              >
                <Save size={15} />
                {submitting === 'remarks' ? 'Saving Remarks…' : 'Save Remarks'}
              </button>
              <button
                type="button"
                className="sheet-button"
                disabled={Boolean(submitting) || !hasUnsavedChanges}
                onClick={() => {
                  if (
                    window.confirm('Discard unsaved edits and restore saved quantities and remarks?')
                  ) {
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
                  Boolean(submitting) ||
                  !hasQuantityEdits ||
                  hasError ||
                  (!evaluation.items.length && !entries.length)
                }
              >
                <Save size={15} />
                {submitting === 'quantities' ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
