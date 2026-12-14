import type { Ingredient } from '../types';
import type { PurchaseTiming, TimingChoices } from '../lib/dailySheet';

export function DeliveryTiming({ rows, values, onChange, disabled }: {
  rows: Ingredient[];
  values: TimingChoices;
  onChange: (next: TimingChoices) => void;
  disabled: boolean;
}) {
  if (!rows.length) return null;
  return (
    <fieldset disabled={disabled} className="space-y-2 rounded-lg border p-3">
      <legend className="font-semibold">When was the stock used?</legend>
      <p className="text-sm">The delivery changed the rate. Choose when each ingredient was used.</p>
      {rows.map(({ingredient_id: id, name}) => (
        <label key={id} className="flex flex-wrap items-center justify-between gap-2">
          {name}
          <select required className="rounded border p-2" value={values[id] ?? ''}
            onChange={e => onChange({...values, [id]: (e.target.value || undefined) as PurchaseTiming | undefined})}>
            <option value="">Choose timing</option>
            <option value="before_purchase">Before delivery</option>
            <option value="after_purchase">After delivery</option>
          </select>
        </label>
      ))}
    </fieldset>
  );
}
