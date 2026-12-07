import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sliders, AlertTriangle, Search, PackageMinus, PackagePlus, Scale } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { localDate, roundQuantity } from '../lib/dailySheet';
import { GenieDialogOverlay } from './GenieModal';

export function StockAdjustmentView() {
  const {
    ingredients,
    stockAdjustment,
    setUnsavedDraft,
    hasStockEditAccess,
  } = useApp();

  const todayStr = localDate();

  // Search & Selection State
  const [searchQuery, setSearchQuery] = useState('');
  const [ingredientId, setIngredientId] = useState<string>('');

  // Adjustment State
  const [adjMode, setAdjMode] = useState<'remove' | 'add' | 'set'>('remove');
  const [amountInput, setAmountInput] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const hasDraftInput = Boolean(
    ingredientId && (amountInput.trim() || reason.trim() || remarks.trim()),
  );

  useEffect(() => {
    setUnsavedDraft('stock-adjustment', hasDraftInput ? 'Stock Adjustment' : null);
    return () => setUnsavedDraft('stock-adjustment', null);
  }, [hasDraftInput, setUnsavedDraft]);

  const activeIngredients = ingredients.filter((i) => i.active);
  const filteredIngredients = activeIngredients.filter((i) =>
    i.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (i.name_telugu && i.name_telugu.includes(searchQuery)),
  );

  const selectedIng = ingredients.find((i) => i.ingredient_id === ingredientId);

  const parsedInput = parseFloat(amountInput);
  const inputValue = Number.isFinite(parsedInput) ? parsedInput : NaN;
  const currentStock = selectedIng ? selectedIng.current_stock : 0;

  let changeAmount = 0;
  let newTotalStock = currentStock;

  if (Number.isFinite(inputValue)) {
    if (adjMode === 'remove') {
      changeAmount = roundQuantity(-Math.abs(inputValue));
      newTotalStock = roundQuantity(currentStock + changeAmount);
    } else if (adjMode === 'add') {
      changeAmount = roundQuantity(Math.abs(inputValue));
      newTotalStock = roundQuantity(currentStock + changeAmount);
    } else if (adjMode === 'set') {
      changeAmount = roundQuantity(inputValue - currentStock);
      newTotalStock = roundQuantity(inputValue);
    }
  }

  const hasValidAmount =
    Number.isFinite(inputValue) &&
    (adjMode === 'set' ? inputValue >= 0 && changeAmount !== 0 : inputValue > 0) &&
    newTotalStock >= 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIng || !hasStockEditAccess || !hasValidAmount || !reason) return;
    setShowConfirmModal(true);
  };

  const handleConfirmedSave = async () => {
    setShowConfirmModal(false);
    setIsSubmitting(true);

    const fullNotes = remarks.trim() ? `${reason} - ${remarks.trim()}` : reason;
    const success = await stockAdjustment({
      ingredientId,
      quantityChange: changeAmount,
      usageDate: todayStr,
      reason: fullNotes,
    });

    setIsSubmitting(false);
    if (success) {
      setAmountInput('');
      setRemarks('');
      setReason('');
      setIngredientId('');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-6xl mx-auto space-y-6"
    >
      <div>
        <h2 className="text-2xl font-serif font-bold text-[#111815]">Stock Adjustment Workbench</h2>
        <p className="text-sm text-[#55605b] mt-1">
          Audit and directly stamp physical inventory corrections with an audit reason.
        </p>
      </div>

      {!hasStockEditAccess && (
        <p className="sheet-notice">Your account has view-only access.</p>
      )}

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Pane: Ingredient Selection */}
        <div className="w-full lg:w-1/3 flex flex-col h-[600px] bg-white border border-[#e4e1d8] rounded-xl overflow-hidden shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
          <div className="p-4 border-b border-[#e4e1d8] bg-[#f8f7f4]">
            <h3 className="text-xs font-bold text-[#111815] uppercase tracking-wider mb-3">1. Select Item</h3>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#55605b]" size={16} />
              <input
                type="text"
                placeholder="Search ingredients..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#d9d5cb] rounded-lg focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1 bg-[#f8f7f4]">
            {filteredIngredients.length === 0 ? (
              <p className="text-center text-xs text-[#55605b] p-4">No ingredients found.</p>
            ) : (
              filteredIngredients.map((ing) => (
                <button
                  key={ing.ingredient_id}
                  onClick={() => {
                    setIngredientId(ing.ingredient_id);
                    setAmountInput('');
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                    ingredientId === ing.ingredient_id
                      ? 'bg-[#163e2c] border-[#163e2c] text-white shadow-sm'
                      : 'bg-white border-transparent hover:border-[#e4e1d8] text-[#111815]'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-sm flex items-baseline flex-wrap gap-x-1">
                      <span>{ing.name}</span>
                      {ing.name_telugu && (
                        <span className={`text-xs ${ingredientId === ing.ingredient_id ? 'text-[#e7f1ec]' : 'text-[#55605b]'}`}>
                          ({ing.name_telugu})
                        </span>
                      )}
                    </span>
                    <span className={`text-xs font-mono-fig ${ingredientId === ing.ingredient_id ? 'text-[#e7f1ec]' : 'text-[#55605b]'}`}>
                      {ing.current_stock} {ing.unit}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Pane: Adjustment Ticket */}
        <div className="w-full lg:w-2/3">
          <AnimatePresence mode="wait">
            {!selectedIng ? (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="h-[600px] border-2 border-dashed border-[#e4e1d8] rounded-xl flex flex-col items-center justify-center text-[#55605b] bg-[#f8f7f4]/60"
              >
                <Sliders size={48} className="mb-4 opacity-20" />
                <p className="text-sm font-medium">Select an ingredient from the list to begin.</p>
              </motion.div>
            ) : (
              <motion.div
                key="form"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="bg-white border border-[#e4e1d8] rounded-xl shadow-[0_1px_3px_rgba(17,24,21,0.04)] overflow-hidden flex flex-col h-[600px]"
              >
                {/* Header */}
                <div className="p-5 border-b border-[#e4e1d8] bg-[#163e2c] text-white flex justify-between items-center">
                  <div>
                    <h3 className="text-lg font-serif font-bold flex items-baseline flex-wrap gap-x-1.5">
                      <span>{selectedIng.name}</span>
                      {selectedIng.name_telugu && (
                        <span className="text-sm font-sans font-normal text-[#e7f1ec]">
                          ({selectedIng.name_telugu})
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-[#e7f1ec] mt-1 tracking-wider uppercase">Adjustment Ticket</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase text-[#e7f1ec] mb-0.5">Current Recorded Stock</p>
                    <p className="text-xl font-mono-fig font-bold">{currentStock} {selectedIng.unit}</p>
                  </div>
                </div>

                {/* Form Content */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-8">
                  {/* Mode Selector */}
                  <div className="space-y-3">
                    <label className="text-xs font-bold text-[#111815] uppercase tracking-wider">2. Action Required</label>
                    <div className="grid grid-cols-3 gap-3">
                      <button
                        type="button"
                        onClick={() => setAdjMode('remove')}
                        className={`p-3 border rounded-lg flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                          adjMode === 'remove' ? 'bg-[#faeaea] border-[#942426] text-[#942426]' : 'bg-[#f8f7f4] border-[#e4e1d8] text-[#55605b] hover:border-[#111815]'
                        }`}
                      >
                        <PackageMinus size={20} />
                        <span className="text-xs font-semibold">Deduct Stock</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjMode('add')}
                        className={`p-3 border rounded-lg flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                          adjMode === 'add' ? 'bg-[#e7f1ec] border-[#163e2c] text-[#163e2c]' : 'bg-[#f8f7f4] border-[#e4e1d8] text-[#55605b] hover:border-[#111815]'
                        }`}
                      >
                        <PackagePlus size={20} />
                        <span className="text-xs font-semibold">Add Stock</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjMode('set')}
                        className={`p-3 border rounded-lg flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                          adjMode === 'set' ? 'bg-[#faf3e8] border-[#9e743a] text-[#9e743a]' : 'bg-[#f8f7f4] border-[#e4e1d8] text-[#55605b] hover:border-[#111815]'
                        }`}
                      >
                        <Scale size={20} />
                        <span className="text-xs font-semibold">Physical Count</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Amount Input */}
                    <div>
                      <label className="block text-xs font-bold text-[#111815] uppercase tracking-wider mb-2">
                        {adjMode === 'remove' && 'Amount to Deduct'}
                        {adjMode === 'add' && 'Amount to Add'}
                        {adjMode === 'set' && 'Actual Counted Stock'}
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.001"
                          required
                          min={adjMode === 'set' ? '0' : '0.001'}
                          placeholder="0.000"
                          value={amountInput}
                          onChange={(e) => setAmountInput(e.target.value)}
                          className="w-full pl-4 pr-12 py-3 text-lg font-mono-fig bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
                        />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#55605b]">
                          {selectedIng.unit}
                        </span>
                      </div>
                      {newTotalStock < 0 && (
                        <p className="text-xs text-[#942426] font-medium mt-1">
                          Cannot deduct more than available stock ({currentStock} {selectedIng.unit}).
                        </p>
                      )}
                    </div>

                    {/* Reason */}
                    <div>
                      <label className="block text-xs font-bold text-[#111815] uppercase tracking-wider mb-2">
                        Reason
                      </label>
                      <select
                        value={reason}
                        required
                        onChange={(e) => setReason(e.target.value)}
                        className="w-full px-3 py-3 text-sm bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors h-[50px]"
                      >
                        <option value="">Select reason...</option>
                        {adjMode === 'remove' && (
                          <>
                            <option value="Spoilage / Expired">Spoilage / Expired</option>
                            <option value="Spill / Accident">Spill / Accident</option>
                            <option value="Unrecorded Usage">Unrecorded Usage</option>
                            <option value="Returned to Vendor">Returned to Vendor</option>
                          </>
                        )}
                        {adjMode === 'add' && (
                          <>
                            <option value="Unrecorded Purchase">Unrecorded Purchase</option>
                            <option value="Found in Storage">Found in Storage</option>
                            <option value="Vendor Compensation">Vendor Compensation</option>
                          </>
                        )}
                        {adjMode === 'set' && (
                          <>
                            <option value="Inventory Correction (Audit)">Inventory Correction (Audit)</option>
                            <option value="Month-End Count">Month-End Count</option>
                          </>
                        )}
                        <option value="Other">Other</option>
                      </select>
                    </div>
                  </div>

                  {/* Remarks */}
                  <div>
                    <label className="block text-xs font-bold text-[#111815] uppercase tracking-wider mb-2">
                      Additional Notes (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Specific details, locations, or reference numbers..."
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      className="w-full px-3 py-3 text-sm bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
                    />
                  </div>

                  {/* Dynamic Preview Footer */}
                  <div className="mt-auto bg-[#f6f6f3] p-4 rounded-xl border border-[#e4e1d8] flex items-center justify-between">
                    <div className="flex gap-6 text-sm font-mono-fig">
                      <div>
                        <span className="block text-[10px] uppercase font-sans text-[#55605b] font-bold">Effect</span>
                        <span className={`font-semibold ${changeAmount < 0 ? 'text-[#942426]' : changeAmount > 0 ? 'text-[#163e2c]' : 'text-[#111815]'}`}>
                          {changeAmount > 0 ? '+' : ''}{changeAmount ? changeAmount.toFixed(3) : '0.000'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase font-sans text-[#55605b] font-bold">New Balance</span>
                        <span className={`font-bold ${newTotalStock < 0 ? 'text-[#942426]' : 'text-[#111815]'}`}>
                          {amountInput.trim() ? newTotalStock.toFixed(3) : currentStock.toFixed(3)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || !hasStockEditAccess || !hasValidAmount || !reason}
                      className="py-2.5 px-6 rounded-lg bg-[#163e2c] text-[#f7f9f7] font-semibold text-sm hover:bg-[#0f2c1f] active:scale-[0.98] transition-all shadow-sm disabled:opacity-50 disabled:active:scale-100 cursor-pointer"
                    >
                      Stamp Adjustment
                    </button>
                  </div>
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {showConfirmModal && selectedIng && (
          <GenieDialogOverlay
            key="stock-adj-confirm"
            ariaLabel="Stamp Ledger Confirmation"
            backdropClassName="p-4"
            panelClassName="bg-white border border-[#e4e1d8] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4"
            onClose={() => setShowConfirmModal(false)}
          >
            <div className="flex items-center gap-2 text-[#111815]">
              <AlertTriangle size={22} className="text-[#942426]" />
              <h3 className="font-serif text-xl font-bold">Stamp Ledger?</h3>
            </div>

            <p className="text-sm text-[#55605b] leading-relaxed">
              This will create a permanent stock adjustment record in the ledger and update physical stock immediately.
            </p>

            <div className="bg-[#f8f7f4] border border-[#e4e1d8] p-4 rounded-xl space-y-2 text-sm font-mono-fig text-[#111815]">
              <div className="flex justify-between border-b border-[#e4e1d8] pb-2">
                <span className="text-[#55605b] font-sans text-xs">Item</span>
                <span className="font-bold flex items-baseline flex-wrap gap-x-1">
                  <span>{selectedIng.name}</span>
                  {selectedIng.name_telugu && (
                    <span className="text-xs font-normal text-[#55605b]">({selectedIng.name_telugu})</span>
                  )}
                </span>
              </div>
              <div className="flex justify-between border-b border-[#e4e1d8] pb-2 pt-1">
                <span className="text-[#55605b] font-sans text-xs">Correction</span>
                <span className={changeAmount < 0 ? 'text-[#942426] font-bold' : 'text-[#163e2c] font-bold'}>
                  {changeAmount > 0 ? '+' : ''}{changeAmount} {selectedIng.unit}
                </span>
              </div>
              <div className="flex justify-between pt-1">
                <span className="text-[#55605b] font-sans text-xs">Final Stock</span>
                <span className="font-bold">{newTotalStock} {selectedIng.unit}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-4">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2.5 text-sm font-medium bg-white border border-[#e4e1d8] text-[#111815] rounded-lg hover:bg-[#f4f7f5] cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmedSave}
                className="px-4 py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer shadow-sm bg-[#942426] hover:bg-[#7e1c1f] transition-colors"
              >
                Confirm &amp; Stamp
              </button>
            </div>
          </GenieDialogOverlay>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
