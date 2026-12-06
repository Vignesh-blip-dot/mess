import React, { useState } from 'react';
import { Plus, Printer, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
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
  const totalValue = ingredients.reduce((s, i) => s + i.current_stock * i.current_price, 0);
  const open = (ing: Ingredient) => {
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
            ? (item) => {
                setMissing(item);
                setNewUnit(defaultSheetUnit(item.key));
              }
            : undefined
        }
      />
      {selected && (
        <div
          className="sheet-modal no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Ingredient details"
        >
          <div className="sheet-modal-card">
            <div className="flex justify-between gap-4">
              <IngredientNameDisplay name={selected.name} nameTelugu={selected.name_telugu} />
              <button
                aria-label="Close ingredient details"
                disabled={saving}
                onClick={() => setSelected(null)}
              >
                <X size={20} />
              </button>
            </div>
            <p>
              Stock:{' '}
              <strong>
                {selected.current_stock} {selected.unit}
              </strong>{' '}
              · Unit cost: <strong>{formatMoney(selected.current_price)}</strong>
            </p>
            <h3>Packaging units</h3>
            {conversions.length === 0 && (
              <p className="text-sm text-[#59635e]">No packaging units added.</p>
            )}
            {conversions.map((c, i) => (
              <div key={c.id || c.unit_name} className="flex justify-between gap-3 text-sm">
                <span>
                  1 {c.unit_name} = {c.multiplier} {selected.unit}
                </span>
                {canManage && (
                  <button
                    disabled={saving}
                    aria-label={`Remove ${c.unit_name}`}
                    onClick={() => setConversions((prev) => prev.filter((_, n) => n !== i))}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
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
                <button
                  className="sheet-button primary"
                  disabled={saving}
                  onClick={saveConversions}
                >
                  {saving ? 'Saving…' : 'Save packaging units'}
                </button>
                <button
                  className="sheet-button"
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
              </>
            )}
          </div>
        </div>
      )}
      {missing && (
        <div
          className="sheet-modal no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Add sheet ingredient"
        >
          <div className="sheet-modal-card">
            <div className="flex justify-between">
              <h3>Add ingredient</h3>
              <button
                disabled={saving}
                aria-label="Close add ingredient"
                onClick={() => setMissing(null)}
              >
                <X size={20} />
              </button>
            </div>
            <IngredientNameDisplay name={missing.english} nameTelugu={missing.telugu} />
            <p>
              This item will start with zero stock. Record a purchase or stock adjustment to add its
              balance.
            </p>
            <label>
              Unit
              <select
                className="sheet-input"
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
            <button className="sheet-button primary" disabled={saving} onClick={addMissing}>
              {saving ? 'Adding…' : 'Add to stock list'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
