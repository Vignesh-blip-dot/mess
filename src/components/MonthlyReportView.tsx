import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  FileText,
  Printer,
  Download,
  CheckCircle,
  AlertCircle,
  Calendar,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DailyExpenditureSummary } from '../types';
import { IngredientNameDisplay } from '../lib/ingredientDisplay';
import { IngredientSheet } from './IngredientSheet';
import {
  localDate,
  withHistoricalIngredients,
  monthlySheetQuantities,
  resolveTransactionDate,
} from '../lib/dailySheet';
import { downloadMonthlyConsumptionWorkbook } from '../lib/monthlyConsumptionExport';

export function MonthlyReportView() {
  const { ingredients, transactions, dailySummaries, finalizeMonth, hasStockEditAccess, profile, showToast } =
    useApp();

  const now = new Date();
  const currentMonthStr = localDate().slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthStr);
  const [sheetMetric, setSheetMetric] = useState<
    'opening' | 'purchased' | 'used' | 'adjusted' | 'closing'
  >('used');
  const [isFinalized, setIsFinalized] = useState(false);
  const [finalizedInfo, setFinalizedInfo] = useState<{ date: string; user: string } | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const [year, month] = selectedMonth.split('-').map(Number);
  const monthStart = `${selectedMonth}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const monthEnd = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;

  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  // Filter transactions for this month using IST date resolution
  const flaggedDateTxns = transactions.filter((t) => resolveTransactionDate(t).flagged);
  const monthTxns = transactions.filter((t) => {
    const { date: d, flagged } = resolveTransactionDate(t);
    return !flagged && Boolean(d) && d >= monthStart && d <= monthEnd;
  });

  // Daily rows in this month
  const dailyRows: DailyExpenditureSummary[] = (
    Object.values(dailySummaries) as DailyExpenditureSummary[]
  )
    .filter((s) => s.usage_date >= monthStart && s.usage_date <= monthEnd)
    .sort((a, b) => a.usage_date.localeCompare(b.usage_date));

  // Aggregate by ingredient
  interface IngredientMonthLine {
    id: string;
    name: string;
    name_telugu?: string | null;
    unit: string;
    purchasedQty: number;
    purchasedCost: number;
    usedQty: number;
    usedCost: number;
    adjustQty: number;
  }

  const perIngredient: Record<string, IngredientMonthLine> = {};

  monthTxns.forEach((t) => {
    const id = t.ingredient_id;
    if (!perIngredient[id]) {
      const ing = ingredients.find((i) => i.ingredient_id === id);
      perIngredient[id] = {
        id,
        name: ing?.name || t.ingredients?.name || 'Unknown',
        name_telugu: ing?.name_telugu || t.ingredients?.name_telugu || null,
        unit: ing?.unit || t.ingredients?.unit || 'kg',
        purchasedQty: 0,
        purchasedCost: 0,
        usedQty: 0,
        usedCost: 0,
        adjustQty: 0,
      };
    }

    const row = perIngredient[id];

    if (t.txn_type === 'purchase') {
      row.purchasedQty += Number(t.quantity);
      row.purchasedCost += Number(t.total_cost || 0);
    } else if (t.txn_type === 'usage') {
      row.usedQty += Math.abs(Number(t.quantity));
      row.usedCost += Number(t.total_cost || 0);
    } else if (t.txn_type === 'adjustment') {
      row.adjustQty += Number(t.quantity);
    }
  });

  const ingredientRows = Object.values(perIngredient);
  const totalPurchaseCost = monthTxns
    .filter((t) => t.txn_type === 'purchase')
    .reduce((s, t) => s + Number(t.total_cost || 0), 0);
  const totalUsageCost = ingredientRows.reduce((s, r) => s + r.usedCost, 0);
  // Historical price-only receipts were booked as a daily expense, not stock.
  const legacyExpense = monthTxns
    .filter((t) => t.txn_type === 'purchase' && Number(t.quantity) === 0)
    .reduce((s, t) => s + Number(t.total_cost || 0), 0);
  const totalExpenditure = totalUsageCost + legacyExpense;
  const sheetIngredients = withHistoricalIngredients(ingredients, monthTxns);
  const quantities = monthlySheetQuantities(ingredients, transactions, monthStart, monthEnd);
  const metricLabels = {
    opening: 'Opening Stock',
    purchased: 'Purchased Quantities',
    used: 'Ingredient Usage',
    adjusted: 'Stock Adjustments',
    closing: 'Closing Stock',
  };

  const totalPersonDays = dailyRows.reduce((s, r) => s + (r.total_people || 0), 0);
  const avgCostPerHead = totalPersonDays > 0 ? totalExpenditure / totalPersonDays : null;

  // Month adjustments
  const monthAdjustments = monthTxns.filter((t) => t.txn_type === 'adjustment');

  const handleFinalize = async () => {
    const success = await finalizeMonth(selectedMonth);
    if (success) {
      setIsFinalized(true);
      setFinalizedInfo({
        date: new Date().toLocaleDateString('en-IN'),
        user: profile?.name || 'Mess Incharge',
      });
    }
  };

  const handleDownloadExcel = async () => {
    if (isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      const { filename, report } = await downloadMonthlyConsumptionWorkbook(
        ingredients,
        transactions,
        selectedMonth,
      );
      if (report.flaggedTransactions.length > 0) {
        showToast(
          `Exported ${filename} (${report.flaggedTransactions.length} usage row(s) flagged with missing/invalid dates were excluded).`,
          true,
        );
      } else {
        showToast(`Exported ${filename}`);
      }
    } catch (error: any) {
      showToast(error?.message || 'Could not generate Excel workbook.', true);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const formatCurrency = (n: number | null | undefined) => {
    if (n === null || n === undefined) return '—';
    return `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatQty = (n: number, unit: string) => {
    return `${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${unit}`;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#e4e1d8] pb-4 no-print">
        <div>
          <span className="font-mono-fig text-[11px] uppercase tracking-widest text-[#163e2c] font-bold block mb-1">
            Mess Committee &middot; Official Audit Statement
          </span>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#111815]">
            Monthly Report
          </h2>
          <p className="text-sm text-[#55605b] mt-1">
            Ingredient usage, purchases, day-wise headcount, and per-head mess charge.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            id="download-excel-btn"
            onClick={handleDownloadExcel}
            disabled={isExportingExcel}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-white border border-[#163e2c]/30 text-[#163e2c] hover:bg-[#e7f1ec] transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download size={14} />
            <span>{isExportingExcel ? 'Exporting…' : 'Download Excel (.xlsx)'}</span>
          </button>
          <button
            onClick={() => window.print()}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-white border border-[#e4e1d8] text-[#111815] hover:bg-[#f4f7f5] transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Printer size={14} />
            <span>Print / Save PDF</span>
          </button>
          {hasStockEditAccess && (
            <button
              id="finalize-report-btn"
              onClick={handleFinalize}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg text-[#f7f9f7] transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer ${
                isFinalized ? 'bg-[#163e2c] hover:bg-[#0f2c1f]' : 'bg-[#942426] hover:bg-[#7d1e20]'
              }`}
            >
              <Lock size={13} />
              <span>{isFinalized ? 'Re-Finalize Month' : 'Finalize This Month'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Month Selector Bar (No Print) */}
      <div className="bg-white border border-[#e4e1d8] rounded-xl p-4 flex items-center justify-between no-print shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <div className="flex items-center gap-2">
          <Calendar size={18} className="text-[#163e2c]" />
          <span className="text-xs font-semibold text-[#111815]">Choose Ledger Month:</span>
        </div>
        <input
          type="month"
          id="report-month-input"
          value={selectedMonth}
          max={currentMonthStr}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className="px-3 py-1.5 text-xs font-mono-fig bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
        />
      </div>

      {flaggedDateTxns.length > 0 && (
        <div
          id="flagged-date-banner"
          className="no-print bg-[#fef8e8] border border-[#e3c36e] rounded-xl px-4 py-3 text-xs text-[#7c5508] flex items-start gap-2.5"
        >
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#b7791f]" />
          <div>
            <span className="font-bold">
              {flaggedDateTxns.length} ledger transaction(s) flagged with missing or invalid dates:
            </span>{' '}
            excluded from monthly & Excel totals instead of guessing today&apos;s date (
            {flaggedDateTxns
              .slice(0, 3)
              .map(
                (t) =>
                  `${t.ingredients?.name || t.ingredient_id}: ${t.date_issue_reason || 'unreliable date'}`,
              )
              .join('; ')}
            {flaggedDateTxns.length > 3 ? ` …and ${flaggedDateTxns.length - 3} more` : ''}).
          </div>
        </div>
      )}

      {/* Summary Page (Styled for print and screen) */}
      <div className="report-page bg-white border border-[#e4e1d8] rounded-xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(17,24,21,0.04)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#e4e1d8] pb-3">
          <div>
            <span className="font-mono-fig text-xs font-bold uppercase tracking-widest text-[#163e2c]">
              {monthLabel}
            </span>
            <h3 className="font-serif text-xl font-bold text-[#111815]">
              Mess Expenditure Summary
            </h3>
          </div>

          <div>
            {isFinalized ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#e7f1ec] text-[#163e2c] border border-[#163e2c]/25">
                <CheckCircle size={13} />
                <span>
                  Finalized on {finalizedInfo?.date} by {finalizedInfo?.user}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#faeaea] text-[#942426] border border-[#942426]/25">
                <AlertCircle size={13} />
                <span>Draft — Not Yet Finalized</span>
              </span>
            )}
          </div>
        </div>

        {/* 5 Big Stat Boxes */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-1">
          <div className="bg-[#f8f7f4] border border-[#e4e1d8] p-3 rounded-lg">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">
              Purchase Spend
            </span>
            <span className="font-mono-fig text-lg font-bold text-[#111815] block">
              {formatCurrency(totalPurchaseCost)}
            </span>
          </div>

          <div className="bg-[#f8f7f4] border border-[#e4e1d8] p-3 rounded-lg">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">Usage Cost</span>
            <span className="font-mono-fig text-lg font-bold text-[#111815] block">
              {formatCurrency(totalUsageCost)}
            </span>
          </div>

          <div className="bg-[#f8f7f4] border border-[#e4e1d8] p-3 rounded-lg">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">
              Total Expenditure
            </span>
            <span className="font-mono-fig text-lg font-bold text-[#163e2c] block">
              {formatCurrency(totalExpenditure)}
            </span>
          </div>

          <div className="bg-[#f8f7f4] border border-[#e4e1d8] p-3 rounded-lg">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">Person-Days</span>
            <span className="font-mono-fig text-lg font-bold text-[#111815] block">
              {totalPersonDays || '—'}
            </span>
          </div>

          <div className="bg-[#e7f1ec] border border-[#163e2c]/25 p-3 rounded-lg col-span-2 sm:col-span-1">
            <span className="text-[11px] text-[#163e2c] block font-bold mb-1 uppercase tracking-wide">
              Avg Cost Per Head
            </span>
            <span className="font-mono-fig text-lg font-bold text-[#163e2c] block">
              {avgCostPerHead != null ? formatCurrency(avgCostPerHead) : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Daily Breakdown Table */}
      <div className="report-page bg-white border border-[#e4e1d8] rounded-xl p-5 shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <h3 className="font-serif text-base font-bold text-[#111815] mb-3 pb-2 border-b border-[#e4e1d8]">
          Daily Attendance &amp; Cost Breakdown ({monthLabel})
        </h3>
        {dailyRows.length === 0 ? (
          <div className="text-center py-8 text-xs text-[#55605b]">
            No daily headcount or expenditure entries logged in {monthLabel}.
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#f6f6f3] border-y border-[#e4e1d8] font-bold text-[#55605b] uppercase tracking-wider">
                  <th className="py-2.5 px-2.5">Date</th>
                  <th className="py-2.5 px-2.5 text-right">Expenditure</th>
                  <th className="py-2.5 px-2.5 text-right">Students</th>
                  <th className="py-2.5 px-2.5 text-right">Guests</th>
                  <th className="py-2.5 px-2.5 text-right">Total Diners</th>
                  <th className="py-2.5 px-2.5 text-right">Cost / Head</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4e1d8] font-mono-fig">
                {dailyRows.map((r) => (
                  <tr key={r.usage_date} className="hover:bg-[#163e2c]/5 transition-colors">
                    <td className="py-2 px-2.5 text-[#55605b]">{r.usage_date}</td>
                    <td className="py-2 px-2.5 text-right font-semibold text-[#111815]">
                      {formatCurrency(r.total_expenditure)}
                    </td>
                    <td className="py-2 px-2.5 text-right">{r.student_count ?? '—'}</td>
                    <td className="py-2 px-2.5 text-right">{r.guest_count ?? '—'}</td>
                    <td className="py-2 px-2.5 text-right font-medium">{r.total_people ?? '—'}</td>
                    <td className="py-2 px-2.5 text-right font-bold text-[#163e2c]">
                      {r.cost_per_head != null ? formatCurrency(r.cost_per_head) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="sheet-toolbar no-print">
        <label>
          Quantity sheet
          <select
            aria-label="Quantity sheet"
            value={sheetMetric}
            onChange={(e) => setSheetMetric(e.target.value as typeof sheetMetric)}
          >
            {Object.entries(metricLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <IngredientSheet
        ingredients={sheetIngredients}
        title={`Monthly ${metricLabels[sheetMetric]}`}
        quantityLabel={metricLabels[sheetMetric]}
        date={monthLabel}
        quantities={quantities[sheetMetric]}
      />
      <div className="report-page bg-white border border-[#e4e1d8] rounded-xl p-5 shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <h3 className="font-serif text-base font-bold text-[#111815] mb-3 pb-2 border-b border-[#e4e1d8]">Ingredient costs</h3>
        {legacyExpense > 0 && (
          <p className="sheet-notice mb-3">
            Includes {formatCurrency(legacyExpense)} in historical purchases whose quantities were
            not recorded.
          </p>
        )}
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="bg-[#f6f6f3] border-y border-[#e4e1d8] text-xs font-bold text-[#55605b] uppercase tracking-wider">
                <th className="py-2.5 px-3">Ingredient</th>
                <th className="py-2.5 px-3 text-right">Purchase cost</th>
                <th className="py-2.5 px-3 text-right">Usage cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e1d8] font-mono-fig">
              {ingredientRows.map((r) => (
                <tr key={r.id} className="hover:bg-[#163e2c]/5 transition-colors">
                  <td className="py-2.5 px-3 font-sans">
                    <IngredientNameDisplay name={r.name} nameTelugu={r.name_telugu} />
                  </td>
                  <td className="py-2.5 px-3 text-right">{formatCurrency(r.purchasedCost)}</td>
                  <td className="py-2.5 px-3 text-right">{formatCurrency(r.usedCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjustments in this month */}
      <div className="report-page bg-white border border-[#e4e1d8] rounded-xl p-5 shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <h3 className="font-serif text-base font-bold text-[#111815] mb-3 pb-2 border-b border-[#e4e1d8]">
          Corrections &amp; Adjustments This Month
        </h3>
        {monthAdjustments.length === 0 ? (
          <div className="text-center py-6 text-xs text-[#55605b]">
            No inventory adjustments recorded in {monthLabel}.
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#f6f6f3] border-y border-[#e4e1d8] font-bold text-[#55605b] uppercase tracking-wider">
                  <th className="py-2.5 px-2.5">Date</th>
                  <th className="py-2.5 px-2.5">Ingredient</th>
                  <th className="py-2.5 px-2.5 text-right">Adjustment Qty</th>
                  <th className="py-2.5 px-2.5">Reason &amp; Stamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4e1d8] font-mono-fig">
                {monthAdjustments.map((a) => (
                  <tr key={a.id} className="hover:bg-[#163e2c]/5 transition-colors">
                    <td className="py-2 px-2.5 text-[#55605b]">{a.usage_date}</td>
                    <td className="py-2 px-2.5 font-sans font-medium text-[#111815]">
                      <IngredientNameDisplay
                        name={a.ingredients?.name}
                        nameTelugu={
                          a.ingredients?.name_telugu ||
                          ingredients.find((i) => i.ingredient_id === a.ingredient_id)?.name_telugu
                        }
                      />
                    </td>
                    <td className="py-2 px-2.5 text-right font-bold text-[#942426]">
                      {a.quantity > 0 ? `+${a.quantity}` : a.quantity} {a.ingredients?.unit}
                    </td>
                    <td className="py-2 px-2.5 font-sans">
                      <span className="ledger-stamp mr-1.5">ADJUSTMENT</span>
                      <span className="text-[#111815]">{a.reason}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </motion.div>
  );
}
