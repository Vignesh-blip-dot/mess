import React, { useMemo, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
import { IngredientNameDisplay } from '../lib/ingredientDisplay';
import { formatMoney, roundQuantity, withHistoricalIngredients } from '../lib/dailySheet';
import type { StockTransaction } from '../types';

export function PurchasesView() {
  const { ingredients, transactions, navigateTo, hasStockEditAccess } = useApp();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [vendor, setVendor] = useState('');
  const [openBatches, setOpenBatches] = useState<Record<string, boolean>>({});
  const purchases = transactions.filter((t) => t.txn_type === 'purchase');
  const filtered = purchases
    .filter((t) => {
      const ing = ingredients.find((i) => i.ingredient_id === t.ingredient_id);
      const query =
        `${ing?.name || t.ingredients?.name || ''} ${ing?.name_telugu || t.ingredients?.name_telugu || ''} ${t.vendor || ''} ${t.created_by_name || ''}`.toLowerCase();
      return (
        (!from || t.usage_date >= from) &&
        (!to || t.usage_date <= to) &&
        (!vendor || t.vendor === vendor) &&
        query.includes(search.toLowerCase().trim())
      );
    })
    .sort(
      (a, b) =>
        b.usage_date.localeCompare(a.usage_date) || b.created_at.localeCompare(a.created_at),
    );
  const allIngredients = withHistoricalIngredients(ingredients, filtered);
  const quantities: Record<string, number> = {};
  filtered.forEach((t) => {
    quantities[t.ingredient_id] = roundQuantity((quantities[t.ingredient_id] || 0) + t.quantity);
  });
  const total = filtered.reduce((s, t) => s + t.total_cost, 0);
  const batches = useMemo(() => {
    const result = new Map<string, StockTransaction[]>();
    for (const t of filtered) {
      const key = `${t.usage_date}|${t.vendor || ''}|${t.created_by}|${t.created_at}`;
      result.set(key, [...(result.get(key) || []), t]);
    }
    return [...result.entries()];
  }, [filtered]);
  const exportCsv = () => {
    const cell = (value: unknown) => {
      let text = String(value ?? '');
      if (/^[=+@-]/.test(text)) text = `'${text}`;
      return `"${text.replaceAll('"', '""')}"`;
    };
    const rows = [
      [
        'Date',
        'Telugu name',
        'English name',
        'Quantity',
        'Unit',
        'Total cost',
        'Vendor',
        'Recorded by',
      ],
      ...filtered.map((t) => {
        const ing = allIngredients.find((i) => i.ingredient_id === t.ingredient_id)!;
        return [
          t.usage_date,
          ing.name_telugu,
          ing.name,
          t.quantity,
          ing.unit,
          t.total_cost,
          t.vendor,
          t.created_by_name,
        ];
      }),
    ];
    const url = URL.createObjectURL(
      new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mess-purchases.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="space-y-5">
      <div className="sheet-page-heading">
        <div>
          <p>MESS REGISTER · PURCHASE HISTORY</p>
          <h2>Purchases</h2>
          <span>All ingredient receipts in one register.</span>
        </div>
        <div className="flex flex-wrap gap-2 no-print">
          <button className="sheet-button" onClick={exportCsv}>
            <Download size={15} />
            Export CSV
          </button>
          <button className="sheet-button" onClick={() => window.print()}>
            <Printer size={15} />
            Print
          </button>
          {hasStockEditAccess && (
            <button className="sheet-button primary" onClick={() => navigateTo('log-purchase')}>
              <Plus size={15} />
              Log purchase
            </button>
          )}
        </div>
      </div>
      <div className="sheet-toolbar no-print">
        <label>
          From
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          Vendor
          <select value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">All vendors</option>
            {[...new Set(purchases.map((t) => t.vendor).filter(Boolean))].sort().map((v) => (
              <option key={v!} value={v!}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Search
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ingredient, vendor or staff"
          />
        </label>
        <button
          className="sheet-button"
          onClick={() => {
            setFrom('');
            setTo('');
            setSearch('');
            setVendor('');
          }}
        >
          Clear filters
        </button>
      </div>
      <div className="sheet-stats">
        <span>
          <strong>{filtered.length}</strong> purchase entries
        </span>
        <span>
          Total spent <strong>{formatMoney(total)}</strong>
        </span>
      </div>
      <IngredientSheet
        ingredients={allIngredients}
        title="Purchased Quantities"
        quantityLabel="Quantity received"
        date={from || to ? `${from || 'Start'} — ${to || 'Present'}` : 'All dates'}
        quantities={quantities}
        search={search}
      />
      <section className="space-y-3">
        <h3 className="font-semibold">Bills and purchase entries</h3>
        {!filtered.length && <p className="sheet-notice">No purchases match these filters.</p>}
        {batches.map(([key, items]) => {
          const first = items[0],
            batchQty: Record<string, number> = {};
          items.forEach((t) => {
            batchQty[t.ingredient_id] = roundQuantity(
              (batchQty[t.ingredient_id] || 0) + t.quantity,
            );
          });
          return (
            <details key={key} className="rounded border border-[#e5e0d5] bg-white p-4"
              onToggle={event => {
                const open = event.currentTarget.open;
                setOpenBatches(previous => previous[key] === open ? previous : { ...previous, [key]: open });
              }}>
              <summary className="cursor-pointer font-semibold text-sm">
                {first.usage_date} · {first.vendor || 'Vendor not recorded'} · {items.length} items
                · {formatMoney(items.reduce((s, t) => s + t.total_cost, 0))}
                <span className="ml-2 text-xs font-normal">{first.created_by_name || ''}</span>
              </summary>
              {openBatches[key] && (
                <div className="mt-4 space-y-4">
                  <IngredientSheet
                    ingredients={allIngredients}
                    title="Bill Quantities"
                    quantityLabel="Quantity received"
                    date={first.usage_date}
                    quantities={batchQty}
                  />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((t) => {
                      const ing = allIngredients.find((i) => i.ingredient_id === t.ingredient_id)!;
                      return (
                        <div
                          key={t.id}
                          className="flex items-center justify-between gap-3 border-b border-[#e5e0d5] pb-2"
                        >
                          <IngredientNameDisplay name={ing.name} nameTelugu={ing.name_telugu} />
                          <div className="text-right text-sm">
                            {formatMoney(t.total_cost)}
                            {t.quantity === 0 && (
                              <small className="block">Quantity not recorded</small>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </details>
          );
        })}
      </section>
    </div>
  );
}
