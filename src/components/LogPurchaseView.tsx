import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { PlusCircle, Trash2, Plus, Sparkles, ScanText, RotateCcw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { SearchableIngredientSelect } from './SearchableIngredientSelect';
import { ScanBillModal } from './ScanBillModal';
import { getElementGenieOrigin, type GenieOrigin } from './GenieModal';
import {
  ingredientUnits,
  isValidDate,
  localDate,
  toBaseQuantity,
  trackedSheetIngredients,
} from '../lib/dailySheet';

interface PurchaseRow {
  id: string;
  ingredientId: string;
  quantity: string;
  unit: string;
  totalCost: string;
}

const createEmptyRow = (): PurchaseRow => ({
  id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  ingredientId: '',
  quantity: '',
  unit: '',
  totalCost: '',
});

export function LogPurchaseView() {
  const {
    ingredients: allIngredients,
    logPurchaseBatch,
    setUnsavedDraft,
    hasStockEditAccess,
    accessLevel,
    showToast,
  } = useApp();

  const groceryIngredients = trackedSheetIngredients(allIngredients).filter((i) => i.active);
  const todayStr = localDate();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [usageDate, setUsageDate] = useState(todayStr);
  const [vendor, setVendor] = useState('');
  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [scanOrigin, setScanOrigin] = useState<GenieOrigin | null>(null);
  const [rows, setRows] = useState<PurchaseRow[]>([createEmptyRow()]);

  const hasUnsavedInput =
    rows.some((r) => r.ingredientId || r.quantity.trim() || r.totalCost.trim()) ||
    Boolean(vendor.trim());

  useEffect(() => {
    setUnsavedDraft('log-purchase', hasUnsavedInput ? 'Log a Purchase' : null);
    return () => setUnsavedDraft('log-purchase', null);
  }, [hasUnsavedInput, setUnsavedDraft]);

  const handleApplyScannedBill = (data: {
    vendor?: string;
    usageDate?: string;
    items: {
      ingredientId: string;
      quantity: string;
      unit: string;
      totalCost: string;
    }[];
  }) => {
    if (
      hasUnsavedInput &&
      !window.confirm('Replace this unsaved purchase form with the scanned bill?')
    ) {
      return false;
    }

    if (data.vendor) {
      setVendor(data.vendor);
    }
    if (data.usageDate && isValidDate(data.usageDate) && data.usageDate <= todayStr) {
      setUsageDate(data.usageDate);
    }
    if (data.items.length > 0) {
      const mappedRows: PurchaseRow[] = data.items.map((it, idx) => ({
        id: `ocr-${idx}-${Date.now()}`,
        ingredientId: it.ingredientId,
        quantity: it.quantity,
        unit: it.unit,
        totalCost: it.totalCost,
      }));
      setRows(mappedRows);
      showToast(`Loaded ${mappedRows.length} line items from bill. Please review.`);
    }
    return true;
  };

  const addRow = () => {
    setRows((prev) => [...prev, createEmptyRow()]);
  };

  const removeRow = (id: string) => {
    if (rows.length > 1) {
      setRows((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const updateRow = (id: string, field: keyof PurchaseRow, value: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (field === 'ingredientId') {
          const selected = groceryIngredients.find((i) => i.ingredient_id === value);
          return {
            ...r,
            ingredientId: value,
            unit: selected ? selected.unit : '',
          };
        }
        return { ...r, [field]: value };
      }),
    );
  };

  const handleClear = () => {
    if (
      !hasUnsavedInput ||
      window.confirm('Clear all entered items in this unsaved purchase form?')
    ) {
      setRows([createEmptyRow()]);
      setVendor('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !hasStockEditAccess) return;

    if (!isValidDate(usageDate) || usageDate > localDate()) {
      showToast('Please select a valid purchase date.', true);
      return;
    }

    const itemsToLog = [];
    for (const row of rows) {
      if (!row.ingredientId) {
        showToast('Please select an ingredient for all rows', true);
        return;
      }
      const ing = groceryIngredients.find((i) => i.ingredient_id === row.ingredientId);
      if (!ing) {
        showToast('Selected ingredient is missing or inactive.', true);
        return;
      }

      const qtyNum = Number(row.quantity);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        showToast(`Quantity is required for ${ing.name}`, true);
        return;
      }

      const effectiveUnit = row.unit || ing.unit;
      const baseQty = toBaseQuantity(qtyNum, effectiveUnit, ing);
      if (baseQty == null || baseQty <= 0) {
        showToast(`Choose a convertible unit for ${ing.name}`, true);
        return;
      }

      const costNum = Number(row.totalCost);
      if (row.totalCost.trim() === '' || !Number.isFinite(costNum) || costNum < 0) {
        showToast(`Please enter a valid total cost for ${ing.name}`, true);
        return;
      }

      const isPackaging = effectiveUnit.trim().toLowerCase() !== ing.unit.trim().toLowerCase();
      itemsToLog.push({
        ingredientId: row.ingredientId,
        quantity: baseQty,
        totalCost: Math.round(costNum * 100) / 100,
        enteredQuantity: isPackaging ? qtyNum : null,
        enteredUnit: isPackaging ? effectiveUnit : null,
      });
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const success = await logPurchaseBatch({
        items: itemsToLog,
        usageDate,
        vendor: vendor.trim() || undefined,
      });
      if (success) {
        setRows([createEmptyRow()]);
        setVendor('');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const dateHint =
    accessLevel === 'grace'
      ? "You're in your 15-day grace window — entries logged here will be recorded with grace-period audit markings."
      : 'Defaults to today. Coordinators can backdate within their designated duty month.';

  const grandTotal = rows.reduce((acc, row) => acc + (parseFloat(row.totalCost) || 0), 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25 }}
      className="max-w-4xl mx-auto space-y-6"
    >
      {/* Page Header */}
      <div className="border-b border-[#e4e1d8] pb-4">
        <span className="font-mono-fig text-[11px] uppercase tracking-widest text-[#163e2c] font-bold block mb-1">
          Stock Receiving &middot; Physical Ledger
        </span>
        <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#111815]">
          Log Bulk Purchases
        </h2>
        <p className="text-sm text-[#55605b] mt-1">
          Record batch ingredient purchases with automatic unit conversion to base stock.
        </p>
      </div>

      {!hasStockEditAccess && (
        <p className="sheet-notice">Your account has view-only access.</p>
      )}

      {/* Main Card */}
      <div className="bg-white border border-[#e4e1d8] rounded-xl p-4 sm:p-6 shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <form id="purchase-form" onSubmit={handleSubmit} className="space-y-6">
          {/* Top Form Row: Date and Vendor */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-5 border-b border-[#e4e1d8]">
            <div>
              <label
                htmlFor="purchase-date"
                className="block text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1.5"
              >
                Date of Purchase
              </label>
              <input
                type="date"
                id="purchase-date"
                value={usageDate}
                max={todayStr}
                required
                disabled={isSubmitting}
                onChange={(e) => setUsageDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="purchase-vendor"
                className="block text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1.5"
              >
                Vendor (Optional)
              </label>
              <input
                type="text"
                id="purchase-vendor"
                placeholder="e.g. Sri Venkateswara Rice Mill / Wholesale Traders"
                value={vendor}
                disabled={isSubmitting}
                onChange={(e) => setVendor(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
              />
            </div>
          </div>

          <div className="space-y-4">
            {/* OCR Bill Scan Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-[#f8f7f4] border border-[#e4e1d8] rounded-xl">
              <div className="flex items-start sm:items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[#e7f1ec] text-[#163e2c] shrink-0 mt-0.5 sm:mt-0">
                  <ScanText size={18} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className="text-xs font-bold text-[#111815]">
                      Auto-Fill from Bill / Invoice (Gemini AI OCR)
                    </span>
                    <span className="text-[10px] font-mono-fig px-1.5 py-0.5 rounded-md bg-[#e7f1ec] text-[#163e2c] font-semibold border border-[#163e2c]/20">
                      Bill OCR
                    </span>
                  </div>
                  <p className="text-[11px] text-[#55605b] mt-0.5">
                    Upload photo or PDF of your wholesale invoice. AI will extract items, quantities, and units for review.
                  </p>
                </div>
              </div>
              <button
                type="button"
                id="scan-purchase-bill-btn"
                disabled={isSubmitting || !hasStockEditAccess}
                onClick={(e) => {
                  setScanOrigin(getElementGenieOrigin(e.currentTarget));
                  setIsScanModalOpen(true);
                }}
                className="w-full sm:w-auto justify-center px-4 py-2.5 sm:py-2 text-xs font-semibold rounded-lg bg-[#163e2c] text-[#f7f9f7] hover:bg-[#0f2c1f] transition-all flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0 touch-manipulation disabled:opacity-40"
              >
                <Sparkles size={14} className="text-[#a3e635]" />
                <span>Scan Bill / Auto-Fill</span>
              </button>
            </div>

            <div className="hidden sm:grid grid-cols-12 gap-3 px-2">
              <div className="col-span-5 text-[11px] font-semibold text-[#55605b] uppercase tracking-wider">
                Ingredient
              </div>
              <div className="col-span-4 text-[11px] font-semibold text-[#55605b] uppercase tracking-wider">
                Quantity &amp; Unit
              </div>
              <div className="col-span-2 text-[11px] font-semibold text-[#55605b] uppercase tracking-wider">
                Total Cost (₹)
              </div>
              <div className="col-span-1"></div>
            </div>

            {rows.map((row, idx) => {
              const selectedIng = groceryIngredients.find((i) => i.ingredient_id === row.ingredientId);
              const unitOptions = selectedIng
                ? Array.from(new Set([...ingredientUnits(selectedIng), ...(row.unit ? [row.unit] : [])]))
                : [];
              const activeUnit = row.unit || (selectedIng ? selectedIng.unit : '');
              const enteredQtyNum = Number(row.quantity);
              const calculatedBaseQty =
                selectedIng && Number.isFinite(enteredQtyNum) && enteredQtyNum > 0
                  ? toBaseQuantity(enteredQtyNum, activeUnit, selectedIng)
                  : null;
              const isConverted =
                selectedIng &&
                calculatedBaseQty !== null &&
                activeUnit.trim().toLowerCase() !== selectedIng.unit.trim().toLowerCase();
              const costNum = Number(row.totalCost);
              const calculatedBaseRate =
                calculatedBaseQty && calculatedBaseQty > 0 && Number.isFinite(costNum) && costNum > 0
                  ? (costNum / calculatedBaseQty).toFixed(2)
                  : null;

              return (
                <div
                  key={row.id}
                  data-purchase-row={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start bg-[#f8f7f4] sm:bg-transparent p-3.5 sm:p-0 border sm:border-0 border-[#e4e1d8] rounded-xl sm:rounded-none relative group"
                >
                  <div className="sm:col-span-5">
                    <label className="block sm:hidden text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1">
                      Ingredient
                    </label>
                    <SearchableIngredientSelect
                      id={`purchase-ing-${idx}`}
                      ingredients={groceryIngredients}
                      value={row.ingredientId}
                      required
                      placeholder="Search ingredient (rice, dal, oil, Telugu...)"
                      onChange={(id) => updateRow(row.id, 'ingredientId', id)}
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block sm:hidden text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1">
                      Quantity &amp; Unit
                    </label>
                    <div className="flex gap-2">
                      <div className="flex-1 relative">
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          required
                          disabled={isSubmitting}
                          aria-label={`Row ${idx + 1} quantity`}
                          placeholder={selectedIng ? 'e.g. 2' : 'Qty'}
                          value={row.quantity}
                          onChange={(e) => updateRow(row.id, 'quantity', e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono-fig bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
                        />
                      </div>

                      <div className="w-28 sm:w-36">
                        <select
                          aria-label={`Row ${idx + 1} unit`}
                          value={activeUnit}
                          disabled={isSubmitting || !selectedIng}
                          onChange={(e) => updateRow(row.id, 'unit', e.target.value)}
                          className="w-full px-2 py-2 text-xs bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors font-medium"
                        >
                          {selectedIng ? (
                            unitOptions.map((u) => {
                              const conv = selectedIng.conversions?.find((c) => c.unit_name === u);
                              return (
                                <option key={u} value={u}>
                                  {u === selectedIng.unit
                                    ? `${u} (Base)`
                                    : conv
                                      ? `${u} (×${conv.multiplier})`
                                      : u}
                                </option>
                              );
                            })
                          ) : (
                            <option value="">Unit</option>
                          )}
                        </select>
                      </div>
                    </div>

                    {selectedIng && isConverted && calculatedBaseQty !== null && (
                      <div className="mt-1 flex items-center justify-between text-[11px] font-mono-fig text-[#163e2c] bg-[#e7f1ec] px-2.5 py-0.5 rounded-md border border-[#163e2c]/20">
                        <span>
                          = <strong>{calculatedBaseQty} {selectedIng.unit}</strong> stock
                        </span>
                        {calculatedBaseRate && (
                          <span className="text-[#55605b] text-[10px]">
                            ₹{calculatedBaseRate}/{selectedIng.unit}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block sm:hidden text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1">
                      Total Cost (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      disabled={isSubmitting}
                      aria-label={`Row ${idx + 1} total cost`}
                      placeholder="e.g. 2400"
                      value={row.totalCost}
                      onChange={(e) => updateRow(row.id, 'totalCost', e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-fig bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
                    />
                  </div>

                  <div className="sm:col-span-1 flex justify-end sm:pt-1">
                    {rows.length > 1 && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => removeRow(row.id)}
                        className="p-2 sm:p-1.5 text-[#8b948f] hover:text-[#942426] hover:bg-[#faeaea] rounded-lg transition-colors cursor-pointer touch-manipulation"
                        title="Remove row"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pt-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={addRow}
                  className="flex-1 sm:flex-none justify-center px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-[#163e2c] bg-[#e7f1ec] hover:bg-[#d8e8e0] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <Plus size={14} /> Add Another Ingredient
                </button>
                {hasUnsavedInput && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleClear}
                    className="justify-center px-3 py-2 sm:py-1.5 text-xs font-semibold text-[#55605b] bg-[#f6f6f3] hover:bg-[#eceae2] border border-[#e4e1d8] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer touch-manipulation"
                  >
                    <RotateCcw size={13} /> Clear
                  </button>
                )}
              </div>

              <div className="text-right flex items-center justify-between sm:justify-end">
                <span className="text-xs text-[#55605b] uppercase tracking-wider font-semibold mr-3">
                  Total Bill:
                </span>
                <span className="font-mono-fig text-xl font-bold text-[#163e2c]">
                  ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>

          {/* Form Actions */}
          <div className="pt-4 border-t border-[#e4e1d8]">
            <p className="text-[12px] text-[#55605b] italic mb-3">{dateHint}</p>
            <button
              type="submit"
              id="purchase-submit-btn"
              disabled={isSubmitting || !hasStockEditAccess}
              className="w-full py-3.5 sm:py-3 px-4 rounded-lg bg-[#163e2c] text-[#f7f9f7] font-semibold text-sm hover:bg-[#0f2c1f] active:scale-[0.99] transition-all shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer touch-manipulation"
            >
              <PlusCircle size={16} />
              <span>{isSubmitting ? 'Saving Purchase...' : 'Save Purchase'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* OCR Scan Bill Modal */}
      <ScanBillModal
        isOpen={isScanModalOpen}
        onClose={() => setIsScanModalOpen(false)}
        onApply={handleApplyScannedBill}
        ingredients={groceryIngredients}
        origin={scanOrigin}
      />
    </motion.div>
  );
}
