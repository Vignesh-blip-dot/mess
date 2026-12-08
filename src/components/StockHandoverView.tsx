import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, ArrowLeftRight, Calendar, Eye, Info, Lock, Search, ServerCrash } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { localDate } from '../lib/dailySheet';
import {
  buildMonthlyStockHandover,
  formatHandoverQuantity,
} from '../lib/stockHandover';

/**
 * Strictly read-only monthly Stock Handover register showing confirmed start-of-month
 * Total Handover (previous month's Leftover + stock newly issued for the month) and
 * month-end Leftover per tracked daily-sheet ingredient.
 */
export function StockHandoverView() {
  const { ingredients, stockHandovers, stockHandoverState } = useApp();
  const [selectedMonth, setSelectedMonth] = useState<string>(() => localDate().slice(0, 7));
  const [searchQuery, setSearchQuery] = useState<string>('');

  const isSourceDegraded =
    stockHandoverState.status === 'unavailable' ||
    stockHandoverState.status === 'denied' ||
    stockHandoverState.status === 'error';

  // Never render stale handover quantities when the source is unavailable, denied, or failed.
  const effectiveHandoverRecords = isSourceDegraded ? [] : stockHandovers;

  const summary = useMemo(
    () => buildMonthlyStockHandover(ingredients, effectiveHandoverRecords, selectedMonth),
    [ingredients, effectiveHandoverRecords, selectedMonth],
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary.rows;
    return summary.rows.filter(
      (r) =>
        r.englishName.toLowerCase().includes(q) ||
        r.teluguName.toLowerCase().includes(q),
    );
  }, [summary.rows, searchQuery]);

  const sourceAlertTitle =
    stockHandoverState.status === 'unavailable'
      ? 'Stock Handover source unavailable (table missing)'
      : stockHandoverState.status === 'denied'
        ? 'Access denied to confirmed Stock Handover records'
        : 'Failed to load Stock Handover records';

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#e4e1d8] pb-4">
        <div>
          <span className="font-mono-fig text-[11px] uppercase tracking-widest text-[#163e2c] font-bold block mb-1">
            Coordinator Custody Ledger &middot; Read-Only
          </span>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#111815] flex items-center gap-2.5">
            <ArrowLeftRight size={24} className="text-[#163e2c]" />
            <span>Stock Handover</span>
          </h2>
          <p className="text-sm text-[#55605b] mt-1">
            Confirmed month-start Total Handover and month-end Leftover across tracked daily-sheet ingredients.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#e7f1ec] text-[#163e2c] border border-[#cde0d6] self-start sm:self-auto">
          <Eye size={13} />
          <span>View-Only</span>
        </span>
      </div>

      {/* Month Selector & Search */}
      <div className="bg-white border border-[#e4e1d8] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <div className="flex items-center gap-2">
          <Calendar size={18} className="text-[#163e2c]" />
          <label htmlFor="handover-month-input" className="text-xs font-semibold text-[#111815]">
            Choose Handover Month:
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8b948f]" />
            <input
              type="text"
              id="handover-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tracked item..."
              aria-label="Search tracked ingredient"
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors w-48"
            />
          </div>

          <input
            type="month"
            id="handover-month-input"
            aria-label="Choose Handover Month"
            value={selectedMonth}
            onChange={(e) => {
              if (/^\d{4}-\d{2}$/.test(e.target.value)) {
                setSelectedMonth(e.target.value);
              }
            }}
            className="px-3 py-1.5 text-xs font-mono-fig bg-white border border-[#d9d5cb] rounded-lg text-[#111815] focus:outline-none focus:border-[#163e2c] focus:ring-2 focus:ring-[#163e2c]/15 transition-colors"
          />
        </div>
      </div>

      {/* Source Status / Missing Data / Flagged Conflicts Disclosure */}
      {isSourceDegraded ? (
        <div
          id="handover-source-alert"
          data-handover-status={stockHandoverState.status}
          className="bg-[#faeaea] border border-[#942426]/30 rounded-xl p-4 text-xs text-[#6e1a1c] flex items-start gap-3"
        >
          {stockHandoverState.status === 'denied' ? (
            <Lock size={18} className="shrink-0 mt-0.5 text-[#942426]" />
          ) : stockHandoverState.status === 'error' ? (
            <ServerCrash size={18} className="shrink-0 mt-0.5 text-[#942426]" />
          ) : (
            <AlertTriangle size={18} className="shrink-0 mt-0.5 text-[#942426]" />
          )}
          <div className="space-y-1">
            <p className="font-semibold text-[13px] text-[#6e1a1c]">{sourceAlertTitle}</p>
            <p>{stockHandoverState.message}</p>
            <p className="text-[11px] text-[#7c3032]">
              Previous figures have been cleared so stale data is not displayed, and values remain{' '}
              <strong>Not recorded</strong> until a verified read succeeds.
            </p>
          </div>
        </div>
      ) : (
        <>
          {summary.flaggedCount > 0 && (
            <div
              id="handover-flagged-banner"
              className="bg-[#faeaea] border border-[#942426]/30 rounded-xl p-4 text-xs text-[#6e1a1c] flex items-start gap-3"
            >
              <AlertTriangle size={18} className="shrink-0 mt-0.5 text-[#942426]" />
              <div className="space-y-1">
                <p className="font-semibold text-[13px] text-[#6e1a1c]">
                  {summary.flaggedCount} ingredient(s) flagged for conflicting records or unknown units in {summary.monthLabel}
                </p>
                <p>
                  Conflicting confirmed records or incompatible units are withheld and marked{' '}
                  <strong>Flagged</strong> instead of silently picking a value or relabeling units.
                </p>
              </div>
            </div>
          )}

          {!summary.hasAnyConfirmedData ? (
            <div
              id="handover-missing-notice"
              data-handover-status={stockHandoverState.status}
              className="bg-[#fef8e8] border border-[#e3c36e] rounded-xl p-4 text-xs text-[#7c5508] flex items-start gap-3"
            >
              <Info size={18} className="shrink-0 mt-0.5 text-[#b7791f]" />
              <div className="space-y-1.5">
                <p className="font-semibold text-[13px] text-[#5e3f04]">
                  No confirmed Stock Handover records available for {summary.monthLabel}
                </p>
                <ul className="list-disc pl-4 space-y-1 text-[#7c5508]">
                  {summary.missingSourceDetails.map((detail, idx) => (
                    <li key={idx}>{detail}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-[#8d6714]">
                  Missing or unconfirmed values stay marked as <strong>Not recorded</strong> — this screen never estimates Leftover from current stock, treats missing values as zero, or adds an entry form.
                </p>
              </div>
            </div>
          ) : (
            <div
              id="handover-status-summary"
              data-handover-status={stockHandoverState.status}
              className="bg-white border border-[#e4e1d8] rounded-xl px-4 py-3 text-xs text-[#55605b] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-[0_1px_3px_rgba(17,24,21,0.04)]"
            >
              <div>
                Showing <strong className="text-[#111815]">{summary.monthLabel}</strong>:{' '}
                <span className="font-mono-fig font-semibold text-[#163e2c]">
                  {summary.confirmedTotalCount}/{summary.rows.length}
                </span>{' '}
                Total Handover confirmed &middot;{' '}
                <span className="font-mono-fig font-semibold text-[#163e2c]">
                  {summary.confirmedLeftoverCount}/{summary.rows.length}
                </span>{' '}
                Leftover confirmed
                {summary.unconfirmedRecordCount > 0 && (
                  <span className="text-[#8d6714]">
                    {' '}
                    &middot; {summary.unconfirmedRecordCount} unconfirmed record(s) ignored
                  </span>
                )}
              </div>
              {summary.missingSourceDetails.length > 0 && (
                <span className="text-[11px] text-[#942426] font-medium">
                  Unrecorded items remain marked &ldquo;Not recorded&rdquo;.
                </span>
              )}
            </div>
          )}
        </>
      )}

      {/* Read-Only Handover Table */}
      <div className="bg-white border border-[#e4e1d8] rounded-xl overflow-hidden shadow-[0_1px_3px_rgba(17,24,21,0.04)]">
        <div className="px-5 py-3.5 border-b border-[#e4e1d8] bg-[#fafaf8] flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h3 className="font-serif text-base font-bold text-[#111815]">
            {summary.monthLabel} — Daily-Sheet Tracked Ingredients ({visibleRows.length})
          </h3>
          <span className="text-[11px] text-[#55605b]">
            Total Handover = Previous month ({summary.previousMonth}) Leftover + Newly issued for {summary.month}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table id="stock-handover-table" className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#e4e1d8] text-[#55605b] uppercase tracking-wider text-[10px] font-bold bg-[#f8f7f4]">
                <th className="py-2.5 px-4">Telugu Name</th>
                <th className="py-2.5 px-4">English Name</th>
                <th className="py-2.5 px-4 text-center">Unit</th>
                <th className="py-2.5 px-4 text-right">Total Handover</th>
                <th className="py-2.5 px-4 text-right">Leftover</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4e1d8]">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#55605b]">
                    No tracked daily-sheet ingredients match &ldquo;{searchQuery}&rdquo;.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const hasTotal = row.totalHandover !== null;
                  const hasLeftover = row.leftover !== null;
                  const isLeftoverFlagged =
                    !hasLeftover &&
                    (row.issues.some((msg) => msg.includes(`(${summary.month})`) && msg.includes('Leftover')) ||
                      row.issues.some((msg) => msg.includes(`for ${summary.month}`)));

                  let breakdownText: string | null = null;
                  if (row.totalSource === 'calculated_split') {
                    breakdownText = `${formatHandoverQuantity(row.previousLeftover, row.unit)} prev. leftover + ${formatHandoverQuantity(row.newlyIssued, row.unit)} newly issued`;
                  } else if (row.issues.length > 0) {
                    breakdownText = row.issues.join(' · ');
                  } else if (row.previousLeftover !== null || row.newlyIssued !== null) {
                    breakdownText = `Prev. leftover: ${formatHandoverQuantity(row.previousLeftover, row.unit)} · Newly issued: ${formatHandoverQuantity(row.newlyIssued, row.unit)}`;
                  }

                  return (
                    <tr
                      key={row.key}
                      data-handover-key={row.key}
                      className="hover:bg-[#163e2c]/5 transition-colors"
                    >
                      <td className="py-2.5 px-4 text-[#111815] font-medium">
                        {row.teluguName || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#111815] font-semibold">
                        {row.englishName}
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono-fig text-[#55605b]">
                        {row.unit}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-fig">
                        {hasTotal ? (
                          <div>
                            <span className="font-bold text-[#163e2c]">
                              {formatHandoverQuantity(row.totalHandover, row.unit)}
                            </span>
                            {breakdownText && (
                              <span className="block font-sans text-[10px] text-[#55605b]">
                                {breakdownText}
                              </span>
                            )}
                          </div>
                        ) : row.totalSource === 'flagged' ? (
                          <div>
                            <span className="inline-block font-sans px-2 py-0.5 rounded bg-[#faeaea] text-[#942426] border border-[#942426]/25 text-[11px] font-semibold">
                              Flagged
                            </span>
                            {breakdownText && (
                              <span className="block font-sans text-[10px] text-[#942426] mt-0.5">
                                {breakdownText}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span className="inline-block font-sans px-2 py-0.5 rounded bg-[#f3f2ed] text-[#55605b] text-[11px] font-medium">
                              Not recorded
                            </span>
                            {breakdownText && (
                              <span className="block font-sans text-[10px] text-[#8b948f] mt-0.5">
                                {breakdownText}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-fig">
                        {hasLeftover ? (
                          <span className="font-bold text-[#111815]">
                            {formatHandoverQuantity(row.leftover, row.unit)}
                          </span>
                        ) : isLeftoverFlagged ? (
                          <span className="inline-block font-sans px-2 py-0.5 rounded bg-[#faeaea] text-[#942426] border border-[#942426]/25 text-[11px] font-semibold">
                            Flagged
                          </span>
                        ) : (
                          <span className="inline-block font-sans px-2 py-0.5 rounded bg-[#f3f2ed] text-[#55605b] text-[11px] font-medium">
                            Not recorded
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
