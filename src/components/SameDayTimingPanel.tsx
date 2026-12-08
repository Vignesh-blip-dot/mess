import React from 'react';
import { formatMoney, type TimingPromptItem } from '../lib/dailySheet';
import type { PurchaseTimingInput } from '../types';

interface SameDayTimingPanelProps {
  prompts: TimingPromptItem[];
  purchaseTimings: Record<string, PurchaseTimingInput>;
  disabled?: boolean;
  onChange: (ingredientId: string, timing: PurchaseTimingInput | '') => void;
}

export function SameDayTimingPanel({
  prompts,
  purchaseTimings,
  disabled = false,
  onChange,
}: SameDayTimingPanelProps) {
  if (!prompts.length) return null;

  return (
    <div
      id="same-day-timing-panel"
      className="sheet-notice space-y-2.5"
      role="region"
      aria-label="Same-day purchase timing"
    >
      <div>
        <strong>Same-day purchase timing required:</strong> A purchase changed the weighted-average
        rate on this date. Confirm whether each ingredient below was used before or after the
        purchase.
      </div>
      <div className="space-y-2">
        {prompts.map((prompt) => {
          const selected = purchaseTimings[prompt.ingredientId] || '';
          return (
            <div
              key={prompt.ingredientId}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#d6d1c4] bg-white px-3 py-2 text-xs text-[#111815]"
            >
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {prompt.name} ({prompt.quantity} {prompt.unit})
                  {prompt.isExistingUntimed ? ' · saved earlier without timing' : ''}
                </div>
                <div className="text-[#4b5550]">
                  Before purchase: {formatMoney(prompt.beforePurchaseRate)}/{prompt.unit}
                  {' · '}Max pre-delivery stock: {prompt.beforePurchaseAvailable} {prompt.unit}
                  {' · '}After purchase ({prompt.sameDayPurchaseQty} {prompt.unit} added):{' '}
                  {formatMoney(prompt.afterPurchaseRate)}/{prompt.unit}
                </div>
              </div>
              <label className="flex flex-col gap-1 font-medium text-[#111815]">
                <span className="sr-only">Purchase timing for {prompt.name}</span>
                <select
                  aria-label={`Purchase timing for ${prompt.name}`}
                  value={selected}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange(prompt.ingredientId, e.target.value as PurchaseTimingInput | '')
                  }
                  className="rounded border border-[#b8b1a0] bg-white px-2.5 py-1.5 text-xs text-[#111815]"
                >
                  <option value="">Choose timing…</option>
                  <option value="before_purchase">
                    Before purchase ({formatMoney(prompt.beforePurchaseRate)}/{prompt.unit})
                  </option>
                  <option value="after_purchase">
                    After purchase ({formatMoney(prompt.afterPurchaseRate)}/{prompt.unit})
                  </option>
                  <option value="spans_rate_change">
                    Spans rate change (flag for review)
                  </option>
                </select>
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}
