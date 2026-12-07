import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Plus, PackagePlus, ArrowLeft, Scale, Trash2, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { UnitConversion } from '../types';
import { IngredientNameDisplay } from '../lib/ingredientDisplay';

export function AddIngredientView() {
  const { addIngredient, setUnsavedDraft, showToast, navigateTo } = useApp();

  const [name, setName] = useState('');
  const [nameTelugu, setNameTelugu] = useState('');
  const [unit, setUnit] = useState('kg');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Secondary packaging units state
  const [conversions, setConversions] = useState<UnitConversion[]>([]);
  const [convName, setConvName] = useState('');
  const [convMult, setConvMult] = useState('');
  const hasDraftInput = Boolean(
    name.trim() || nameTelugu.trim() || conversions.length > 0 || convName.trim() || convMult.trim(),
  );

  useEffect(() => {
    setUnsavedDraft('add-ingredient', hasDraftInput ? 'Add Ingredient' : null);
    return () => setUnsavedDraft('add-ingredient', null);
  }, [hasDraftInput, setUnsavedDraft]);

  const handleAddConv = () => {
    const tName = convName.trim();
    const m = parseFloat(convMult);
    if (!tName || isNaN(m) || m <= 0) return;
    if (conversions.some((c) => c.unit_name.toLowerCase() === tName.toLowerCase())) {
      showToast('A unit with this name already exists', true);
      return;
    }
    setConversions((prev) => [
      ...prev,
      {
        id: `conv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        unit_name: tName,
        multiplier: m,
      },
    ]);
    setConvName('');
    setConvMult('');
  };

  const handleRemoveConv = (id: string, uName: string) => {
    setConversions((prev) => prev.filter((c) => (c.id ? c.id !== id : c.unit_name !== uName)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !nameTelugu.trim()) {
      showToast('Please enter both English and Telugu names', true);
      return;
    }
    if (!unit.trim()) {
      showToast('Please enter a measurement unit', true);
      return;
    }

    setIsSubmitting(true);
    const success = await addIngredient({
      name,
      name_telugu: nameTelugu.trim() || undefined,
      category: 'provisions',
      unit,
      tracks_usage: true,
      conversions,
    });

    setIsSubmitting(false);
    if (success) {
      setName('');
      setNameTelugu('');
      setConversions([]);
      setConvName('');
      setConvMult('');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25 }}
      className="max-w-2xl mx-auto space-y-6"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#e4e1d8] pb-4">
        <div>
          <span className="font-mono-fig text-[11px] uppercase tracking-widest text-[#163e2c] font-bold block mb-1">
            Master Registry &middot; Permanent Item
          </span>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#111815]">
            Add an Ingredient
          </h2>
          <p className="text-sm text-[#55605b] mt-1">
            Add an ingredient to the shared stock and daily usage sheet. Existing history is preserved.
          </p>
        </div>

        <button
          onClick={() => navigateTo('ingredients')}
          className="px-3.5 py-2 text-xs font-medium text-[#55605b] hover:text-[#111815] hover:bg-[#f4f7f5] border border-[#e4e1d8] bg-white rounded-lg flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
        >
          <ArrowLeft size={13} />
          <span>Back to List</span>
        </button>
      </div>

      {/* Main Card */}
      <div className="bg-white border border-[#e4e1d8] rounded-xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Name English */}
            <div>
              <label
                htmlFor="ing-name-en"
                className="block text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1.5"
              >
                Ingredient Name (English)
              </label>
              <input
                type="text"
                id="ing-name-en"
                required
                placeholder="e.g. Sona Masoori Rice / Kashmiri Chilli"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
              />
            </div>

            {/* Name Telugu */}
            <div>
              <label
                htmlFor="ing-name-te"
                className="block text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1.5"
              >
                Name (Telugu)
              </label>
              <input
                type="text"
                id="ing-name-te"
                required
                placeholder="e.g. బియ్యం / కారం పొడి"
                value={nameTelugu}
                onChange={(e) => setNameTelugu(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
              />
            </div>

            {name.trim() && (
              <div className="sm:col-span-2 px-3 py-2 bg-[#f4f7f5] border border-[#e4e1d8] rounded-lg text-xs flex items-center gap-2">
                <span className="text-[#55605b] font-semibold">Display Preview:</span>
                <IngredientNameDisplay name={name.trim()} nameTelugu={nameTelugu.trim()} />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Unit */}
            <div>
              <label
                htmlFor="ing-unit"
                className="block text-xs font-semibold text-[#55605b] uppercase tracking-wider mb-1.5"
              >
                Unit of Measure
              </label>
              <input
                type="text"
                id="ing-unit"
                required
                placeholder="kg, litre, bag, piece..."
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
              />
            </div>

          </div>

          {/* Secondary Packaging Units Configuration */}
          {(
            <div className="p-4 bg-[#f8f7f4] border border-[#e4e1d8] rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Scale size={14} className="text-[#163e2c]" />
                  <span className="text-xs font-bold text-[#111815] uppercase tracking-wider font-mono-fig">
                    Secondary Packaging Units (Optional)
                  </span>
                </div>
                <span className="text-[11px] text-[#55605b]">
                  Converts into base unit (<strong className="text-[#111815]">{unit || 'unit'}</strong>)
                </span>
              </div>

              {conversions.length > 0 && (
                <div className="space-y-1.5">
                  {conversions.map((c) => (
                    <div
                      key={c.id || c.unit_name}
                      className="flex items-center justify-between p-2.5 bg-white border border-[#e4e1d8] rounded-lg text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#111815]">{c.unit_name}</span>
                        <span className="font-mono-fig text-[11px] px-2 py-0.5 rounded-md bg-[#e7f1ec] text-[#163e2c] font-medium border border-[#163e2c]/20">
                          1 {c.unit_name} = {c.multiplier} {unit}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveConv(c.id, c.unit_name)}
                        className="text-[#942426] hover:bg-[#faeaea] p-1 rounded-md transition-colors cursor-pointer"
                        title="Remove unit"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <input
                    type="text"
                    placeholder={`Unit Name (e.g. 25 ${unit} Bag)`}
                    value={convName}
                    onChange={(e) => setConvName(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="any"
                    min="0.001"
                    placeholder={`Multiplier (${unit})`}
                    value={convMult}
                    onChange={(e) => setConvMult(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-[#d9d5cb] rounded-lg text-[#111815] font-mono-fig focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={handleAddConv}
                    disabled={!convName.trim() || !convMult || parseFloat(convMult) <= 0}
                    className="px-3 py-2 text-xs font-semibold rounded-lg bg-white border border-[#163e2c] text-[#163e2c] hover:bg-[#e7f1ec] transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    + Add
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="bg-[#f8f7f4] border border-[#e4e1d8] p-3.5 rounded-lg text-xs text-[#55605b]">
            <strong className="text-[#111815]">Note on register durability:</strong> New items start with 0.00 shelf stock and 0.00 unit price. When the first purchase is logged, the initial cost and stock balance will be established automatically.
          </div>

          <button
            type="submit"
            id="add-ing-submit-btn"
            disabled={isSubmitting}
            className="w-full py-2.5 px-4 rounded-lg bg-[#163e2c] text-[#f7f9f7] font-semibold text-sm hover:bg-[#0f2c1f] active:scale-[0.99] transition-all shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Plus size={16} />
            <span>{isSubmitting ? 'Registering...' : 'Add Ingredient to Register'}</span>
          </button>
        </form>
      </div>
    </motion.div>
  );
}
