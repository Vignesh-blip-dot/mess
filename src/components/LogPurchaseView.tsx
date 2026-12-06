import { trackedSheetIngredients } from '../lib/dailySheet';
import React, { useRef, useState } from 'react';
import { Camera, RotateCcw, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
import { ScanBillModal } from './ScanBillModal';
import { IngredientNameDisplay } from '../lib/ingredientDisplay';
import {
  draftToQuantity,
  formatMoney,
  isValidDate,
  localDate,
  parseQuantity,
  scannedUsageToDrafts,
  type QuantityDraft,
} from '../lib/dailySheet';

export function LogPurchaseView() {
  const { ingredients: allIngredients, logPurchaseBatch, hasStockEditAccess, showToast } = useApp();
  const ingredients = trackedSheetIngredients(allIngredients);
  const [date, setDate] = useState(localDate());
  const [vendor, setVendor] = useState('');
  const [drafts, setDrafts] = useState<Record<string, QuantityDraft>>({});
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [scannedIds, setScannedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const active = ingredients.filter((i) => i.active);
  const errors: Record<string, string> = {};
  const items = Object.entries(drafts).flatMap(([id, draft]) => {
    const ing = ingredients.find((i) => i.ingredient_id === id);
    if (!ing) {
      errors[id] = 'Ingredient no longer available';
      return [];
    }
    const quantity = draftToQuantity(draft as QuantityDraft, ing.unit);
    if (quantity == null) {
      errors[id] = 'Check quantity (g/ml: 0–999)';
      return [];
    }
    if (!quantity) return [];
    if (!ing.active) errors[id] = 'Ingredient is inactive';
    return [{ ingredientId: id, quantity, totalCost: parseQuantity(costs[id]) }];
  });
  const total = items.reduce((sum, item) => sum + (item.totalCost || 0), 0);
  const applyScan = (data: {
    vendor?: string;
    usageDate?: string;
    items: { ingredientId: string; quantity: string; unit: string; totalCost: string }[];
  }) => {
    const result = scannedUsageToDrafts(data.items, active);
    if (result.errors.length) {
      showToast(`Check quantity or unit for: ${result.errors.join(', ')}`, true);
      return false;
    }
    const nextCosts: Record<string, string> = {};
    for (const item of data.items) {
      const cost = parseQuantity(item.totalCost);
      if (cost == null) {
        showToast('Correct every scanned line cost before applying.', true);
        return false;
      }
      nextCosts[item.ingredientId] = String(
        Math.round((Number(nextCosts[item.ingredientId] || 0) + cost) * 100) / 100,
      );
    }
    if (
      Object.keys(drafts).length &&
      !window.confirm('Replace this unsaved purchase sheet with the scanned bill?')
    )
      return false;
    setDrafts(result.drafts);
    setCosts(nextCosts);
    setScannedIds(Object.keys(result.drafts));
    if (data.vendor) setVendor(data.vendor);
    if (data.usageDate) setDate(data.usageDate);
    showToast('Bill quantities filled. Review quantities and costs before saving.');
    return true;
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current || !hasStockEditAccess) return;
    if (!isValidDate(date) || date > localDate()) {
      showToast('Choose a valid purchase date.', true);
      return;
    }
    if (!items.length || Object.keys(errors).length || items.some((i) => i.totalCost == null)) {
      showToast('Enter quantities and a total cost for every selected ingredient.', true);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      if (
        await logPurchaseBatch({
          items: items.map((i) => ({ ...i, totalCost: i.totalCost! })),
          usageDate: date,
          vendor,
        })
      ) {
        setDrafts({});
        setCosts({});
        setScannedIds([]);
        setVendor('');
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  return (
    <div className="space-y-5">
      <div className="sheet-page-heading">
        <div>
          <p>MESS REGISTER · STOCK RECEIPTS</p>
          <h2>Log Purchase</h2>
          <span>
            Enter received quantities in the sheet, then add each ingredient’s total bill amount.
          </span>
        </div>
      </div>
      <form className="space-y-4" onSubmit={save}>
        <div className="sheet-toolbar">
          <label>
            Date
            <input
              type="date"
              required
              max={localDate()}
              value={date}
              disabled={saving}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label className="grow">
            Vendor
            <input
              value={vendor}
              disabled={saving}
              onChange={(e) => setVendor(e.target.value)}
              placeholder="Vendor name (optional)"
            />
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
            disabled={saving || !hasStockEditAccess}
            onClick={() => setScanOpen(true)}
          >
            <Camera size={16} />
            Scan bill
          </button>
        </div>
        <IngredientSheet
          ingredients={ingredients}
          title="Purchase Quantity Sheet"
          quantityLabel="Quantity received"
          mode="entry"
          date={date}
          drafts={drafts}
          onQuantityChange={(id, value) => setDrafts((prev) => ({ ...prev, [id]: value }))}
          disabled={saving || !hasStockEditAccess}
          errors={errors}
          highlightedIds={scannedIds}
          search={search}
        />
        {items.length > 0 && (
          <section className="rounded border border-[#e5e0d5] bg-white p-4 space-y-3">
            <h3 className="font-semibold">Bill amounts · including tax</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => {
                const ing = ingredients.find((i) => i.ingredient_id === item.ingredientId)!;
                return (
                  <label
                    key={item.ingredientId}
                    className="flex items-center justify-between gap-3 border-b border-[#e5e0d5] pb-2"
                  >
                    <IngredientNameDisplay name={ing.name} nameTelugu={ing.name_telugu} />
                    <input
                      className="sheet-input w-28"
                      aria-label={`${ing.name} total cost`}
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="₹ amount"
                      disabled={saving}
                      value={costs[item.ingredientId] ?? ''}
                      onChange={(e) =>
                        setCosts((prev) => ({ ...prev, [item.ingredientId]: e.target.value }))
                      }
                    />
                  </label>
                );
              })}
            </div>
          </section>
        )}
        <div className="sheet-save-bar">
          <div>
            <strong>{items.length} ingredients received</strong>
            <span>Total bill {formatMoney(total)}</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="sheet-button"
              disabled={saving}
              onClick={() => {
                if (window.confirm('Clear the quantities and costs in this unsaved sheet?')) {
                  setDrafts({});
                  setCosts({});
                  setScannedIds([]);
                }
              }}
            >
              <RotateCcw size={15} />
              Clear
            </button>
            <button
              className="sheet-button primary"
              disabled={
                saving || !hasStockEditAccess || !items.length || !!Object.keys(errors).length
              }
            >
              <Save size={16} />
              {saving ? 'Saving…' : 'Save Purchase'}
            </button>
          </div>
        </div>
      </form>
      <ScanBillModal
        isOpen={scanOpen}
        onClose={() => setScanOpen(false)}
        ingredients={active}
        onApply={applyScan}
      />
    </div>
  );
}
