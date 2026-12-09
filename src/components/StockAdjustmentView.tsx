import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sliders, Search, PackageMinus, PackagePlus, Scale } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { roundQuantity } from '../lib/dailySheet';
import { getSupabase } from '../lib/supabase';

export function StockAdjustmentView() {
  const { ingredients } = useApp();

  // Search & Selection State
  const [searchQuery, setSearchQuery] = useState('');
  const [ingredientId, setIngredientId] = useState<string>('');

  // Adjustment State
  const [adjMode, setAdjMode] = useState<'remove' | 'add' | 'set'>('remove');
  const [amountInput, setAmountInput] = useState<string>('');
  const [balance, setBalance] = useState<{ id: string; stock: number | null } | null>(null);
  const [checkCount, setCheckCount] = useState(0);

  useEffect(() => {
    if (!ingredientId) return;
    let active = true;
    setBalance(null);
    (async () => {
      try {
        const { data, error } = await getSupabase().from('ingredient_current_stock')
          .select('current_stock').eq('ingredient_id', ingredientId).single();
        if (active) setBalance({ id: ingredientId, stock: !error && data && data.current_stock != null && Number.isFinite(Number(data.current_stock)) ? Number(data.current_stock) : null });
      } catch { if (active) setBalance({ id: ingredientId, stock: null }); }
    })();
    return () => { active = false; };
  }, [ingredientId, checkCount]);

  const activeIngredients = ingredients.filter((i) => i.active);
  const filteredIngredients = activeIngredients.filter((i) =>
    i.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (i.name_telugu && i.name_telugu.includes(searchQuery)),
  );

  const selectedIng = ingredients.find((i) => i.ingredient_id === ingredientId);

  const parsedInput = parseFloat(amountInput);
  const inputValue = Number.isFinite(parsedInput) ? parsedInput : NaN;
  const currentStock = balance?.id === ingredientId ? balance.stock ?? 0 : 0;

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

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-6xl mx-auto space-y-6"
    >
      <div>
        <h2 className="text-2xl font-serif font-bold text-[#111815]">Stock Adjustment Workbench</h2>
        <p className="text-sm text-[#55605b] mt-1">
          Preview how an inventory correction would affect the stock balance.
        </p>
      </div>

      <p className="sheet-notice">Preview only. This calculator does not change the stock register.</p>

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Pane: Ingredient Selection */}
        <div className="w-full lg:w-1/3 flex flex-col h-[600px] bg-white border border-[#e4e1d8] rounded-xl overflow-hidden shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
          <div className="p-4 border-b border-[#e4e1d8] bg-[#f5f4ef]">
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

          <div className="flex-1 overflow-y-auto p-2 space-y-1 bg-[#f5f4ef]">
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

                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Pane: Stock Preview */}
        <div className="w-full lg:w-2/3">
          <AnimatePresence mode="wait">
            {!selectedIng ? (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="h-[600px] border-2 border-dashed border-[#e4e1d8] rounded-xl flex flex-col items-center justify-center text-[#55605b] bg-[#f5f4ef]/60"
              >
                <Sliders size={48} className="mb-4 opacity-20" />
                <p className="text-sm font-medium">Select an ingredient from the list to begin.</p>
              </motion.div>
            ) : balance?.id !== ingredientId || balance.stock === null ? (
              <div className="p-5 text-sm text-[#55605b]" role="status">
                {balance?.id === ingredientId
                  ? <>Could not verify the current stock. <button type="button" className="underline" onClick={() => setCheckCount((n) => n + 1)}>Retry</button></>
                  : 'Checking current stock…'}
              </div>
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
                    <p className="text-xs text-[#e7f1ec] mt-1 tracking-wider uppercase">Stock Preview</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase text-[#e7f1ec] mb-0.5">Current Recorded Stock</p>
                    <p className="text-xl font-mono-fig font-bold">{currentStock} {selectedIng.unit}</p>
                  </div>
                </div>

                {/* Form Content */}
                <form onSubmit={(event) => event.preventDefault()} className="flex-1 overflow-y-auto p-6 space-y-8">
                  {/* Mode Selector */}
                  <div className="space-y-3">
                    <label className="text-xs font-bold text-[#111815] uppercase tracking-wider">2. Action Required</label>
                    <div className="grid grid-cols-3 gap-3">
                      <button
                        type="button"
                        onClick={() => setAdjMode('remove')}
                        className={`p-3 border rounded-lg flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                          adjMode === 'remove' ? 'bg-[#faeaea] border-[#a43b36] text-[#a43b36]' : 'bg-[#f5f4ef] border-[#e4e1d8] text-[#55605b] hover:border-[#111815]'
                        }`}
                      >
                        <PackageMinus size={20} />
                        <span className="text-xs font-semibold">Deduct Stock</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjMode('add')}
                        className={`p-3 border rounded-lg flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                          adjMode === 'add' ? 'bg-[#e7f1ec] border-[#163e2c] text-[#163e2c]' : 'bg-[#f5f4ef] border-[#e4e1d8] text-[#55605b] hover:border-[#111815]'
                        }`}
                      >
                        <PackagePlus size={20} />
                        <span className="text-xs font-semibold">Add Stock</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjMode('set')}
                        className={`p-3 border rounded-lg flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                          adjMode === 'set' ? 'bg-[#faf3e8] border-[#a0753a] text-[#a0753a]' : 'bg-[#f5f4ef] border-[#e4e1d8] text-[#55605b] hover:border-[#111815]'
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

                  </div>

                  {/* Dynamic Preview Footer */}
                  <div className="mt-auto bg-[#fcfbf7] p-4 rounded-xl border border-[#e4e1d8] flex items-center justify-between">
                    <div className="flex gap-6 text-sm font-mono-fig">
                      <div>
                        <span className="block text-[10px] uppercase font-sans text-[#55605b] font-bold">Effect</span>
                        <span className={`font-semibold ${changeAmount < 0 ? 'text-[#a43b36]' : changeAmount > 0 ? 'text-[#163e2c]' : 'text-[#111815]'}`}>
                          {changeAmount > 0 ? '+' : ''}{changeAmount ? changeAmount.toFixed(3) : '0.000'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase font-sans text-[#55605b] font-bold">New Balance</span>
                        <span className={`font-bold ${newTotalStock < 0 ? 'text-[#a43b36]' : 'text-[#111815]'}`}>
                          {amountInput.trim() ? newTotalStock.toFixed(3) : currentStock.toFixed(3)}
                        </span>
                      </div>
                    </div>
                  </div>
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

    </motion.div>
  );
}
