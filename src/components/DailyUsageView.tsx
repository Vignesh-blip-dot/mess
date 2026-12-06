import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientSheet } from './IngredientSheet';
import {
  aggregateDailyUsage,
  formatMoney,
  localDate,
  mergeDailyRemarks,
  monthlySheetQuantities,
  trackedSheetIngredients,
  withHistoricalIngredients,
} from '../lib/dailySheet';

export function DailyUsageView() {
  const { ingredients, transactions } = useApp();
  const [date, setDate] = useState(localDate());
  const [meal, setMeal] = useState('');
  const summary = aggregateDailyUsage(transactions, date, meal);
  const entries = transactions.filter(
    (t) => t.txn_type === 'usage' && t.usage_date === date && (!meal || t.meal_type === meal),
  );
  const remarks = mergeDailyRemarks(entries);
  const allIngredients = withHistoricalIngredients(ingredients, entries);
  return (
    <div className="space-y-5">
      <div className="sheet-page-heading">
        <div>
          <p>MESS REGISTER · DAILY RECORD</p>
          <h2>Daily Stock Usage</h2>
          <span>
            Every ingredient in its usual position. Multiple entries are totalled for the day.
          </span>
        </div>
        <button className="sheet-button no-print" onClick={() => window.print()}>
          <Printer size={15} />
          Print Sheet
        </button>
      </div>
      <div className="sheet-toolbar no-print">
        <label>
          Date
          <input
            type="date"
            value={date}
            max={localDate()}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          Meal
          <select value={meal} onChange={(e) => setMeal(e.target.value)}>
            <option value="">All meals / whole day</option>
            <option value="breakfast">Breakfast</option>
            <option value="lunch">Lunch</option>
            <option value="dinner">Dinner</option>
          </select>
        </label>
        <button className="sheet-button" onClick={() => setDate(localDate())}>
          Today
        </button>
        <button
          className="sheet-button"
          onClick={() => setDate(localDate(new Date(Date.now() - 86400000)))}
        >
          Yesterday
        </button>
      </div>
      {!summary.count && (
        <p className="sheet-notice">No usage recorded for this date{meal ? ' and meal' : ''}.</p>
      )}
      <IngredientSheet
        ingredients={allIngredients}
        title={meal ? `${meal[0].toUpperCase() + meal.slice(1)} Usage` : 'Daily Stock Usage'}
        date={date}
        quantities={summary.quantities}
        remarks={remarks}
      />
      <div className="sheet-total">
        <span>
          {summary.count} entries · {Object.keys(summary.quantities).length} ingredients used
        </span>
        <strong>Usage cost {formatMoney(summary.cost)}</strong>
      </div>
    </div>
  );
}
