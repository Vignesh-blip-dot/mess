import React, { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Plus, Printer, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
import { GenieDialogOverlay, type GenieOrigin } from './GenieModal';
import { IngredientNameDisplay } from '../lib/ingredientDisplay';
import { defaultSheetUnit, formatMoney, trackedSheetIngredients, type SheetSlot } from '../lib/dailySheet';
import type { Ingredient, UnitConversion } from '../types';

export function IngredientsView() {
  const {
    ingredients: allIngredients,
    hasFullEditAccess,
    hasStockEditAccess,
    toggleIngredientActive,
    updateIngredientConversions,
    addIngredient,
    navigateTo,
  } = useApp();
  const ingredients = trackedSheetIngredients(allIngredients);
  const canManage = hasFullEditAccess || hasStockEditAccess;
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Ingredient | null>(null);
  const [conversions, setConversions] = useState<UnitConversion[]>([]);
  const [unitName, setUnitName] = useState('');
  const [multiplier, setMultiplier] = useState('');
  const [saving, setSaving] = useState(false);
  const [missing, setMissing] = useState<SheetSlot | null>(null);
  const [newUnit, setNewUnit] = useState('kg');
  const [modalOrigin, setModalOrigin] = useState<GenieOrigin | null>(null);
  const totalValue = ingredients.reduce((s, i) => s + i.current_stock * i.current_price, 0);
  const open = (ing: Ingredient, origin?: GenieOrigin | null) => {
    setModalOrigin(origin ?? null);
    setSelected(ing);
    setConversions(ing.conversions || []);
    setUnitName('');
    setMultiplier('');
  };
  const saveConversions = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      if (await updateIngredientConversions(selected.ingredient_id, conversions)) setSelected(null);
    } finally {
      setSaving(false);
    }
  };
  const addMissing = async () => {
    if (!missing || saving) return;
    setSaving(true);
    try {
      if (
        await addIngredient({
          name: missing.english,
          name_telugu: missing.telugu,
          category: 'provisions',
          unit: newUnit,
          tracks_usage: true,
          conversions: [],
        })
      )
        setMissing(null);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-5">
      <div className="sheet-page-heading">
        <div>
          <p>MESS REGISTER · STORE ROOM</p>
          <h2>Ingredients &amp; Stock</h2>
          <span>Available stock in the same layout as your daily issue sheet.</span>
        </div>
        <div className="flex gap-2 no-print">
          <button className="sheet-button" onClick={() => window.print()}>
            <Printer size={15} />
            Print
          </button>

        </div>
      </div>
      <div className="sheet-toolbar no-print">
        <label className="grow">
          Find ingredient
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="తెలుగు / English"
          />
        </label>
        <div className="sheet-stat">
          <span>Stock value</span>
          <strong>{formatMoney(totalValue)}</strong>
        </div>
        <div className="sheet-stat">
          <span>Active ingredients</span>
          <strong>{ingredients.filter((i) => i.active).length}</strong>
        </div>
      </div>
      <IngredientSheet
        ingredients={ingredients}
        title="Ingredients & Stock"
        mode="stock"
        search={search}
        onIngredientClick={open}
        onMissingIngredient={
          canManage
            ? (item, origin) => {
                setModalOrigin(origin ?? null);
                setMissing(item);
                setNewUnit(defaultSheetUnit(item.key));
              }
            : undefined
        }
      />
      <AnimatePresence>
        {selected && (
          <GenieDialogOverlay
            key={`ing-${selected.ingredient_id}`}
            origin={modalOrigin}
            ariaLabel="Ingredient details"
            zIndexClassName="z-[60]"
            panelClassName="sheet-modal-card"
            onClose={() => !saving && setSelected(null)}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#ece9e1] pb-3">
              <div className="text-base">
                <IngredientNameDisplay name={selected.name} nameTelugu={selected.name_telugu} />
              </div>
              <button
                aria-label="Close ingredient details"
                disabled={saving}
                onClick={() => setSelected(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#55605b] hover:text-[#111815] hover:bg-[#f4f7f5] transition-colors cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>
            <p className="bg-[#f8f7f4] border border-[#e4e1d8] rounded-lg px-3.5 py-2.5 text-sm text-[#111815]">
              Stock:{' '}
              <strong className="font-mono-fig">
                {selected.current_stock} {selected.unit}
              </strong>{' '}
              · Unit cost: <strong className="font-mono-fig">{formatMoney(selected.current_price)}</strong>
            </p>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#55605b]">
              Packaging units
            </h3>
            {conversions.length === 0 && (
              <p className="text-sm text-[#55605b]">No packaging units added.</p>
            )}
            <div className="space-y-1.5">
              {conversions.map((c, i) => (
                <div
                  key={c.id || c.unit_name}
                  className="flex items-center justify-between gap-3 text-sm bg-[#fafaf8] border border-[#e4e1d8] rounded-lg px-3 py-2"
                >
                  <span className="font-mono-fig text-xs font-medium text-[#111815]">
                    1 {c.unit_name} = {c.multiplier} {selected.unit}
                  </span>
                  {canManage && (
                    <button
                      disabled={saving}
                      aria-label={`Remove ${c.unit_name}`}
                      onClick={() => setConversions((prev) => prev.filter((_, n) => n !== i))}
                      className="text-xs font-semibold text-[#942426] hover:bg-[#faeaea] px-2 py-1 rounded-md transition-colors cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
            {canManage && (
              <>
                <div className="sheet-toolbar">
                  <label>
                    Unit name
                    <input
                      value={unitName}
                      onChange={(e) => setUnitName(e.target.value)}
                      placeholder="25 kg Bag"
                    />
                  </label>
                  <label>
                    Quantity in {selected.unit}
                    <input
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={multiplier}
                      onChange={(e) => setMultiplier(e.target.value)}
                    />
                  </label>
                  <button
                    className="sheet-button"
                    disabled={
                      saving ||
                      !unitName.trim() ||
                      !Number.isFinite(Number(multiplier)) ||
                      Number(multiplier) <= 0
                    }
                    onClick={() => {
                      if (
                        conversions.some(
                          (c) => c.unit_name.toLowerCase() === unitName.trim().toLowerCase(),
                        )
                      )
                        return;
                      setConversions((prev) => [
                        ...prev,
                        {
                          id: crypto.randomUUID(),
                          unit_name: unitName.trim(),
                          multiplier: Number(multiplier),
                        },
                      ]);
                      setUnitName('');
                      setMultiplier('');
                    }}
                  >
                    Add unit
                  </button>
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    className="sheet-button primary w-full justify-center"
                    disabled={saving}
                    onClick={saveConversions}
                  >
                    {saving ? 'Saving…' : 'Save packaging units'}
                  </button>
                  <button
                    className="sheet-button w-full justify-center"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        if (await toggleIngredientActive(selected.ingredient_id)) setSelected(null);
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    {selected.active ? 'Mark inactive' : 'Reactivate ingredient'}
                  </button>
                </div>
              </>
            )}
          </GenieDialogOverlay>
        )}
        {missing && (
          <GenieDialogOverlay
            key={`missing-${missing.key}`}
            origin={modalOrigin}
            ariaLabel="Add sheet ingredient"
            zIndexClassName="z-[60]"
            panelClassName="sheet-modal-card"
            onClose={() => !saving && setMissing(null)}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#ece9e1] pb-3">
              <h3 className="text-lg font-bold text-[#111815]">Add ingredient</h3>
              <button
                disabled={saving}
                aria-label="Close add ingredient"
                onClick={() => setMissing(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#55605b] hover:text-[#111815] hover:bg-[#f4f7f5] transition-colors cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>
            <div className="text-base">
              <IngredientNameDisplay name={missing.english} nameTelugu={missing.telugu} />
            </div>
            <p>
              This item will start with zero stock. Record a purchase or stock adjustment to add its balance.
            </p>
            <label className="text-xs font-bold uppercase tracking-wider text-[#55605b] flex flex-col gap-1.5">
              Unit
              <select
                className="sheet-input font-sans text-sm font-medium text-[#111815]"
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
              >
                <option value="kg">Kilograms (kg)</option>
                <option value="litre">Litres</option>
                <option value="bag">Bags</option>
                <option value="tin">Tins</option>
                <option value="bottle">Bottles</option>
                <option value="piece">Pieces</option>
              </select>
            </label>
            <button className="sheet-button primary w-full justify-center" disabled={saving} onClick={addMissing}>
              {saving ? 'Adding…' : 'Add to stock list'}
            </button>
          </GenieDialogOverlay>
        )}
      </AnimatePresence>
    </div>
  );
}
