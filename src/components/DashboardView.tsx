import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Calendar,
  IndianRupee,
  Users,
  AlertTriangle,
  ArrowRight,
  TrendingDown,
  ShoppingBag,
  History,
  Database,
  Receipt,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IngredientNameDisplay } from '../lib/ingredientDisplay';
import { IngredientSheet } from './IngredientSheet';
import {
  aggregateDailyUsage,
  localDate,
  parseTimestampIST,
  resolveTransactionDate,
  withHistoricalIngredients,
} from '../lib/dailySheet';

export function DashboardView() {
  const {
    ingredients,
    transactions,
    dailySummaries,
    navigateTo,
    hasStockEditAccess,
    setDatabaseModalOpen,
    credentialSource,
    profile,
  } = useApp();

  const todayStr = localDate();
  const yesterdayStr = localDate(new Date(Date.now() - 86400000));

  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const dayUsage = aggregateDailyUsage(transactions,selectedDate);
  const sheetIngredients = withHistoricalIngredients(ingredients,transactions.filter(t => t.txn_type === 'usage' && resolveTransactionDate(t).date === selectedDate));

  // Stock values
  const stockValue = ingredients.reduce((sum, i) => sum + (i.current_stock * i.current_price || 0), 0);
  const activeCount = ingredients.filter(i => i.active).length;

  const zeroStockCount = ingredients.filter((i) => i.active && i.current_stock <= 0).length;

  // Selected date summary
  const daySummary = dailySummaries[selectedDate] || {
    usage_date: selectedDate,
    total_expenditure: 0,
    student_count: null,
    guest_count: null,
    total_people: null,
    cost_per_head: null,
  };

  // Recent 15 entries, excluding hidden tracking markers
  const recentEntries = transactions
    .filter(t => !(t.reason?.startsWith('ADJ_REQ:') || t.reason?.startsWith('ADJ_RES:')))
    .slice(0, 15);

  const formatCurrency = (n: number | null | undefined) => {
    if (n === null || n === undefined) return '—';
    return `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#e0ddd3] pb-4">
        <div>
          <span className="font-mono-fig text-[11px] uppercase tracking-widest text-[#163e2c] font-bold block mb-1">
            Overview &middot; Executive Ledger
          </span>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#111815]">
            Dashboard
          </h2>
          <p className="text-sm text-[#55605b] mt-1 max-w-xl">
            Live stock valuation, daily student expenditure, and the active audit trail across the register.
          </p>
        </div>

        {hasStockEditAccess && (
          <div className="flex items-center gap-2">
            <button
              id="dash-quick-purchase-btn"
              onClick={() => navigateTo('log-purchase')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#163e2c] text-[#ffffff] hover:bg-[#0f2c1f] active:scale-[0.99] transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <ShoppingBag size={14} />
              <span>+ Purchase</span>
            </button>
            <button
              id="dash-quick-usage-btn"
              onClick={() => navigateTo('log-usage')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-white border border-[#d4d9d4] text-[#111815] hover:bg-[#f5f8f6] active:scale-[0.99] transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <TrendingDown size={14} className="text-[#942426]" />
              <span>- Log Usage</span>
            </button>
          </div>
        )}
      </div>

      {/* Database Connection Notice Banner - Admin Only */}
      {profile?.role === 'admin' && credentialSource === 'fallback' && (
        <div className="p-3.5 bg-[#faf3e8] border border-[#e7d5b8] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#111815]">
          <div className="flex items-start gap-2">
            <Database size={15} className="text-[#9a6e32] shrink-0 mt-0.5" />
            <div>
              <strong>Using Default Fallback Database:</strong> The app is not yet pointed to your own Supabase database. If you have created tables in Supabase, click below to connect and fetch your real records.
            </div>
          </div>
          <button
            onClick={() => setDatabaseModalOpen(true)}
            className="px-3.5 py-2 bg-[#163e2c] text-[#f7f9f7] rounded-lg font-semibold hover:bg-[#0f2c1f] transition-colors shrink-0 cursor-pointer text-xs"
          >
            Configure Supabase Connection
          </button>
        </div>
      )}

      {/* Daily Expenditure & Headcount Summary */}
      <div className="bg-white border border-[#e4e1d8] rounded-xl p-5 shadow-[0_1px_4px_rgba(17,24,21,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-[#ece9e1]">
          <div className="flex items-center gap-2">
            <Calendar size={18} className="text-[#163e2c]" />
            <h3 className="font-serif text-base font-bold text-[#111815]">
              Daily Expenditure &amp; Cost Per Head
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedDate(todayStr)}
              className={`px-3 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                selectedDate === todayStr
                  ? 'bg-[#163e2c] text-[#ffffff] border-[#163e2c] font-semibold'
                  : 'bg-white border-[#d9dcd6] text-[#111815] hover:bg-[#f5f8f6]'
              }`}
            >
              Today
            </button>
            <button
              onClick={() => setSelectedDate(yesterdayStr)}
              className={`px-3 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                selectedDate === yesterdayStr
                  ? 'bg-[#163e2c] text-[#ffffff] border-[#163e2c] font-semibold'
                  : 'bg-white border-[#d9dcd6] text-[#111815] hover:bg-[#f5f8f6]'
              }`}
            >
              Yesterday
            </button>
            <input
              type="date"
              id="dash-date-picker"
              value={selectedDate}
              max={todayStr}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono-fig bg-[#fcfcfb] border border-[#d4d9d4] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15"
            />
          </div>
        </div>

        {/* 5 Headcount & Cost metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-[#fafaf8] border border-[#e6e3da] rounded-lg p-3.5">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">
              Total Expenditure
            </span>
            <span className="font-mono-fig text-xl font-bold text-[#111815] block">
              {formatCurrency(daySummary.total_expenditure)}
            </span>
          </div>

          <div className="bg-[#fafaf8] border border-[#e6e3da] rounded-lg p-3.5">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">
              Students Ate
            </span>
            <span className="font-mono-fig text-xl font-semibold text-[#111815] block">
              {daySummary.student_count ?? '—'}
            </span>
          </div>

          <div className="bg-[#fafaf8] border border-[#e6e3da] rounded-lg p-3.5">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">
              Guests Ate
            </span>
            <span className="font-mono-fig text-xl font-semibold text-[#111815] block">
              {daySummary.guest_count ?? '—'}
            </span>
          </div>

          <div className="bg-[#fafaf8] border border-[#e6e3da] rounded-lg p-3.5">
            <span className="text-[11px] text-[#55605b] block font-medium mb-1">
              Total People
            </span>
            <span className="font-mono-fig text-xl font-semibold text-[#111815] block">
              {daySummary.total_people ?? '—'}
            </span>
          </div>

          <div className="bg-[#e7f1ec] border border-[#b9d6c6] rounded-lg p-3.5 col-span-2 sm:col-span-1">
            <span className="text-[11px] text-[#163e2c] block font-bold mb-1 uppercase tracking-wide">
              Cost Per Head
            </span>
            <span className="font-mono-fig text-xl font-bold text-[#163e2c] block">
              {daySummary.cost_per_head != null ? formatCurrency(daySummary.cost_per_head) : '—'}
            </span>
          </div>
        </div>

        {daySummary.total_people == null && (
          <div className="mt-3.5 flex items-center justify-between text-xs text-[#55605b] bg-[#fafaf8] px-3.5 py-2.5 rounded-lg border border-[#e6e3da]">
            <span>
              No headcount entered for {selectedDate} yet. Cost per head calculates once attendance is recorded.
            </span>
            <button
              onClick={() => navigateTo('headcount')}
              className="text-[#163e2c] font-bold hover:underline shrink-0 ml-2 cursor-pointer"
            >
              Enter Headcount &rarr;
            </button>
          </div>
        )}
      </div>

      {/* Three Stock Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          onClick={() => navigateTo('ingredients')}
          className="bg-white border border-[#e4e1d8] rounded-xl p-4.5 cursor-pointer hover:border-[#163e2c]/45 transition-all shadow-[0_1px_4px_rgba(17,24,21,0.04)] hover:shadow-[0_6px_18px_rgba(17,24,21,0.06)] hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[#55605b] font-semibold">Total Stock Value</span>
            <div className="w-7 h-7 rounded-lg bg-[#e7f1ec] text-[#163e2c] flex items-center justify-center">
              <IndianRupee size={14} />
            </div>
          </div>
          <div className="font-mono-fig text-2xl font-bold text-[#111815]">
            {formatCurrency(stockValue)}
          </div>
          <span className="text-[11.5px] text-[#55605b] mt-1 block">
            All ingredients · weighted average price
          </span>
        </div>

        <div
          onClick={() => navigateTo('ingredients')}
          className="bg-white border border-[#e4e1d8] rounded-xl p-4.5 cursor-pointer hover:border-[#163e2c]/45 transition-all shadow-[0_1px_4px_rgba(17,24,21,0.04)] hover:shadow-[0_6px_18px_rgba(17,24,21,0.06)] hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[#55605b] font-semibold">Active Ingredients</span>
            <div className="w-7 h-7 rounded-lg bg-[#e7f1ec] text-[#163e2c] flex items-center justify-center">
              <ShoppingBag size={14} />
            </div>
          </div>
          <div className="font-mono-fig text-2xl font-bold text-[#111815]">
            {activeCount}
          </div>
          <span className="text-[11.5px] text-[#55605b] mt-1 block">
            One shared ingredient sheet
          </span>
        </div>
        <div
          onClick={() => navigateTo('ingredients')}
          className="bg-white border border-[#e4e1d8] rounded-xl p-4.5 cursor-pointer hover:border-[#163e2c]/45 transition-all shadow-[0_1px_4px_rgba(17,24,21,0.04)] hover:shadow-[0_6px_18px_rgba(17,24,21,0.06)] hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[#55605b] font-semibold">Ingredients at Zero Stock</span>
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                zeroStockCount > 0 ? 'bg-[#faeaea] text-[#942426]' : 'bg-[#e7f1ec] text-[#163e2c]'
              }`}
            >
              <AlertTriangle size={14} />
            </div>
          </div>
          <div className="font-mono-fig text-2xl font-bold text-[#111815]">
            {zeroStockCount}
          </div>
          <span className="text-[11.5px] text-[#55605b] mt-1 block">
            {zeroStockCount > 0 ? 'Urgent restocking needed for mess kitchen' : 'All staple ingredients in stock'}
          </span>
        </div>
      </div>

      <IngredientSheet ingredients={sheetIngredients} title="Daily Ingredient Usage" date={selectedDate} quantities={dayUsage.quantities}/>

      {/* Recent Entries Ledger Table */}
      <div className="bg-white border border-[#e4e1d8] rounded-xl p-5 shadow-[0_1px_4px_rgba(17,24,21,0.04)]">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#ece9e1]">
          <div className="flex items-center gap-2">
            <History size={16} className="text-[#163e2c]" />
            <h3 className="font-serif text-base font-bold text-[#111815]">
              Recent Register Entries (Across All Dates)
            </h3>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => navigateTo('purchases')}
              className="text-xs text-[#163e2c] font-semibold hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Receipt size={12} />
              <span>Purchase Register</span>
            </button>
            <span className="text-[#d4d9d4]">&middot;</span>
            <button
              onClick={() => navigateTo('daily-usage')}
              className="text-xs text-[#163e2c] font-semibold hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Daily Breakdown</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        {recentEntries.length === 0 ? (
          <div className="text-center py-10 text-[#55605b] text-sm font-medium">
            No entries recorded in the register yet.
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#f6f6f3] border-y border-[#e4e1d8] text-[11px] font-bold uppercase tracking-wider text-[#55605b]">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Ingredient</th>
                  <th className="py-2.5 px-3">By</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3 text-right">Total Cost</th>
                  <th className="py-2.5 px-3">Note / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e0d5]">
                {recentEntries.map((t) => {
                  const isAdj = t.txn_type === 'adjustment';
                  const isUsage = t.txn_type === 'usage';
                  const isPurchase = t.txn_type === 'purchase';

                  // Prioritize usage_date (the actual date the purchase/usage was made in IST)
                  const resolvedDate = resolveTransactionDate(t);
                  const rawTxnDate = resolvedDate.date;
                  const dateParts = rawTxnDate ? rawTxnDate.split('-') : [];
                  const dateFormatted = resolvedDate.flagged
                    ? 'Flagged Date'
                    : dateParts.length === 3
                      ? new Date(Number(dateParts[0]), Number(dateParts[1]) - 1, Number(dateParts[2])).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })
                      : '—';

                  // Check if logged date (in IST) differs from the purchase/usage date
                  const rawLoggedDate = parseTimestampIST(t.created_at) || '';
                  const loggedParts = rawLoggedDate ? rawLoggedDate.split('-') : [];
                  const loggedFormatted = loggedParts.length === 3
                    ? new Date(Number(loggedParts[0]), Number(loggedParts[1]) - 1, Number(loggedParts[2])).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                      })
                    : '';
                  const isBackdated = rawLoggedDate && rawTxnDate && rawLoggedDate !== rawTxnDate;

                  return (
                    <tr
                      key={t.id}
                      className="hover:bg-[#193d2c]/5 transition-colors font-mono-fig text-[#131715]"
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap text-[#131715]">
                        <div
                          className={`font-semibold text-xs ${
                            resolvedDate.flagged ? 'text-[#942426]' : 'text-[#131715]'
                          }`}
                          title={resolvedDate.reason || undefined}
                        >
                          {dateFormatted}
                        </div>
                        {isBackdated && (
                          <div className="text-[10px] text-[#8b948f] font-sans" title={`Logged into system on ${loggedFormatted}`}>
                            Logged: {loggedFormatted}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-sans font-medium whitespace-nowrap">
                        <IngredientNameDisplay
                          name={t.ingredients?.name}
                          nameTelugu={
                            t.ingredients?.name_telugu ||
                            ingredients.find((i) => i.ingredient_id === t.ingredient_id)?.name_telugu
                          }
                        />
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[12px] text-[#59635e]">
                        {t.created_by_name || 'Staff User'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {isAdj && <span className="ledger-stamp">Adjusted</span>}
                        {isUsage && (
                          <span className="inline-block px-2 py-0.5 rounded text-[11px] bg-[#faeaea] text-[#942426] font-semibold font-sans">
                            Usage
                          </span>
                        )}
                        {isPurchase && (
                          <span className="inline-block px-2 py-0.5 rounded text-[11px] bg-[#e6f0ea] text-[#193d2c] font-semibold font-sans">
                            Purchase
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-semibold">
                        {formatCurrency(t.total_cost)}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-[#59635e] font-sans max-w-xs truncate">
                        {t.meal_type
                          ? `${t.meal_type.toUpperCase()}`
                          : t.vendor
                          ? `Vendor: ${t.vendor}`
                          : t.reason || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </motion.div>
  );
}
