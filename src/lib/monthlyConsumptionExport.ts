import type ExcelJS from 'exceljs';
import type { Ingredient, StockTransaction } from '../types';
import {
  matchSheetItem,
  resolveTransactionDate,
  roundQuantity,
  SHEET_ITEMS,
  toBaseQuantity,
  trackedSheetIngredients,
  UNTRACKED_SHEET_KEYS,
  withHistoricalIngredients,
} from './dailySheet';

export interface MonthlyConsumptionRow {
  key: string;
  ingredientId: string;
  teluguName: string;
  englishName: string;
  unit: string;
  dailyQuantities: Record<string, number>;
  totalUsed: number;
  totalCost: number;
}

export interface MonthlyConsumptionReport {
  month: string;
  monthLabel: string;
  days: string[];
  dayHeaders: string[];
  rows: MonthlyConsumptionRow[];
  grandTotalCost: number;
  flaggedTransactions: StockTransaction[];
}

const SHEET_ORDER = new Map(SHEET_ITEMS.map((item, idx) => [item.key, idx]));

/**
 * Resolves a transaction's effective calendar date in Asia/Kolkata (IST),
 * returning `''` when the row has no reliable date.
 */
export function transactionUsageDateIST(txn: StockTransaction): string {
  return resolveTransactionDate(txn).date;
}

/**
 * Converts a saved usage transaction quantity into the row's canonical display unit
 * using the app's existing unit conversions (`toBaseQuantity`).
 */
export function usageQuantityInDisplayUnit(
  txn: StockTransaction,
  targetIngredient: Ingredient,
): number {
  const rawQty = Math.abs(Number(txn.quantity) || 0);
  if (rawQty > 0) {
    const sourceUnit = (txn.ingredients?.unit || targetIngredient.unit).trim();
    if (sourceUnit.toLowerCase() === targetIngredient.unit.trim().toLowerCase()) {
      return roundQuantity(rawQty);
    }
    const converted = toBaseQuantity(rawQty, sourceUnit, targetIngredient);
    return converted != null ? roundQuantity(converted) : roundQuantity(rawQty);
  }
  if (txn.entered_quantity != null && txn.entered_unit) {
    const converted = toBaseQuantity(
      Math.abs(Number(txn.entered_quantity) || 0),
      txn.entered_unit,
      targetIngredient,
    );
    return converted != null ? roundQuantity(converted) : 0;
  }
  return 0;
}

export function exportMonthlyConsumptionFilename(monthStr: string, dayCount: number): string {
  const [year, month] = monthStr.split('-').map(Number);
  const shortMonth = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-US', {
    month: 'short',
    timeZone: 'UTC',
  });
  return `${shortMonth}_${year}_Mess_Consumption_${dayCount}_Days.xlsx`;
}

export function buildMonthlyConsumptionData(
  ingredients: Ingredient[],
  transactions: StockTransaction[],
  monthStr: string,
): MonthlyConsumptionReport {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) {
    throw new Error(`Invalid report month "${monthStr}". Expected YYYY-MM.`);
  }
  const [year, month] = monthStr.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthStart = `${monthStr}-01`;
  const monthEnd = `${monthStr}-${String(lastDay).padStart(2, '0')}`;
  const shortMonth = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-US', {
    month: 'short',
    timeZone: 'UTC',
  });
  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const days = Array.from({ length: lastDay }, (_, i) => {
    return `${monthStr}-${String(i + 1).padStart(2, '0')}`;
  });
  const dayHeaders = Array.from({ length: lastDay }, (_, i) => {
    return `${String(i + 1).padStart(2, '0')} ${shortMonth}`;
  });

  // Include only actual `usage` entries with a reliable IST date inside the selected month.
  const flaggedTransactions: StockTransaction[] = [];
  const monthUsageTxns = transactions.filter((txn) => {
    if (txn.txn_type !== 'usage') return false;
    const resolved = resolveTransactionDate(txn);
    if (resolved.flagged || !resolved.date) {
      flaggedTransactions.push(txn);
      return false;
    }
    return resolved.date >= monthStart && resolved.date <= monthEnd;
  });

  const allIngredients = withHistoricalIngredients(ingredients, monthUsageTxns);
  const trackedBindings = trackedSheetIngredients(allIngredients)
    .map((ing) => {
      const slot = matchSheetItem(ing);
      return slot ? { slot, ing, order: SHEET_ORDER.get(slot.key) ?? Number.MAX_SAFE_INTEGER } : null;
    })
    .filter(
      (pair): pair is { slot: NonNullable<ReturnType<typeof matchSheetItem>>; ing: Ingredient; order: number } =>
        Boolean(pair && !UNTRACKED_SHEET_KEYS.has(pair.slot.key)),
    )
    .sort((a, b) => a.order - b.order);

  // Map every tracked ingredient variant ID (primary or legacy duplicate) onto its canonical sheet key.
  const rowByKey = new Map<string, MonthlyConsumptionRow>();
  const targetIngByKey = new Map<string, Ingredient>();
  for (const { slot, ing } of trackedBindings) {
    targetIngByKey.set(slot.key, ing);
    rowByKey.set(slot.key, {
      key: slot.key,
      ingredientId: ing.ingredient_id,
      teluguName: (ing.name_telugu || slot.telugu || '').trim(),
      englishName: (ing.name || slot.english).trim(),
      unit: ing.unit.trim(),
      dailyQuantities: {},
      totalUsed: 0,
      totalCost: 0,
    });
  }

  const keyByIngredientId = new Map<string, string>();
  for (const ing of allIngredients) {
    const slot = matchSheetItem(ing);
    if (slot && !UNTRACKED_SHEET_KEYS.has(slot.key) && rowByKey.has(slot.key)) {
      keyByIngredientId.set(ing.ingredient_id, slot.key);
    }
  }

  for (const txn of monthUsageTxns) {
    const key = keyByIngredientId.get(txn.ingredient_id);
    if (!key) continue;
    const row = rowByKey.get(key)!;
    const targetIng = targetIngByKey.get(key)!;
    const usageDate = transactionUsageDateIST(txn);
    const qty = usageQuantityInDisplayUnit(txn, targetIng);
    const cost = Number(txn.total_cost) || 0;

    if (qty > 0) {
      row.dailyQuantities[usageDate] = roundQuantity((row.dailyQuantities[usageDate] || 0) + qty);
      row.totalUsed = roundQuantity(
        Object.values(row.dailyQuantities).reduce((sum, v) => sum + v, 0),
      );
    }
    row.totalCost = Math.round((row.totalCost + cost) * 100) / 100;
  }

  const rows = trackedBindings.map(({ slot }) => rowByKey.get(slot.key)!);
  const grandTotalCost =
    Math.round(rows.reduce((sum, row) => sum + row.totalCost, 0) * 100) / 100;

  return {
    month: monthStr,
    monthLabel,
    days,
    dayHeaders,
    rows,
    grandTotalCost,
    flaggedTransactions,
  };
}

function applyHeaderRowStyle(row: ExcelJS.Row, colCount: number) {
  row.height = 24;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF163E2C' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: col <= 3 ? 'left' : 'right',
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF163E2C' } },
      bottom: { style: 'thin', color: { argb: 'FF163E2C' } },
      left: { style: 'thin', color: { argb: 'FF2B5C46' } },
      right: { style: 'thin', color: { argb: 'FF2B5C46' } },
    };
  }
}

function applyDataRowBorder(row: ExcelJS.Row, colCount: number, isEven: boolean) {
  row.height = 20;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    if (isEven) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFAFAF8' },
      };
    }
    cell.border = {
      top: { style: 'hair', color: { argb: 'FFE4E1D8' } },
      bottom: { style: 'thin', color: { argb: 'FFE4E1D8' } },
      left: { style: 'hair', color: { argb: 'FFE4E1D8' } },
      right: { style: 'hair', color: { argb: 'FFE4E1D8' } },
    };
  }
}

export async function createMonthlyConsumptionWorkbook(
  report: MonthlyConsumptionReport,
): Promise<ExcelJS.Workbook> {
  const ExcelMod = await import('exceljs');
  const ExcelConstructor =
    (ExcelMod as any).default?.Workbook ? (ExcelMod as any).default : ExcelMod;
  const workbook: ExcelJS.Workbook = new ExcelConstructor.Workbook();
  workbook.creator = 'Mess Register';
  workbook.created = new Date();

  const qtyFmt = '#,##0.###';
  const currencyFmt = '"₹"#,##0.00';

  // 1. Daily Consumption tab
  const dailySheet = workbook.addWorksheet('Daily Consumption', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }],
  });
  const dailyHeader = [
    'Telugu Name',
    'English Name',
    'Unit',
    ...report.dayHeaders,
    'Total Used',
    'Total Usage Cost (₹)',
  ];
  const dailyHeaderRow = dailySheet.addRow(dailyHeader);
  applyHeaderRowStyle(dailyHeaderRow, dailyHeader.length);

  report.rows.forEach((row, idx) => {
    const dayValues: Array<number | null> = report.days.map((d) =>
      row.dailyQuantities[d] > 0 ? row.dailyQuantities[d] : null,
    );
    const excelRow = dailySheet.addRow([
      row.teluguName,
      row.englishName,
      row.unit,
      ...dayValues,
      row.totalUsed,
      row.totalCost,
    ]);
    applyDataRowBorder(excelRow, dailyHeader.length, idx % 2 === 1);
    excelRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    excelRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
    excelRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    for (let c = 4; c <= 3 + report.days.length; c++) {
      const cell = excelRow.getCell(c);
      cell.numFmt = qtyFmt;
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
    }
    const totalUsedCell = excelRow.getCell(4 + report.days.length);
    totalUsedCell.numFmt = qtyFmt;
    totalUsedCell.font = { bold: true };
    totalUsedCell.alignment = { vertical: 'middle', horizontal: 'right' };

    const totalCostCell = excelRow.getCell(5 + report.days.length);
    totalCostCell.numFmt = currencyFmt;
    totalCostCell.font = { bold: true };
    totalCostCell.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  dailySheet.getColumn(1).width = 24;
  dailySheet.getColumn(2).width = 28;
  dailySheet.getColumn(3).width = 10;
  for (let c = 4; c <= 3 + report.days.length; c++) {
    dailySheet.getColumn(c).width = 9;
  }
  dailySheet.getColumn(4 + report.days.length).width = 13;
  dailySheet.getColumn(5 + report.days.length).width = 20;

  // 2. Summary tab
  const summarySheet = workbook.addWorksheet('Summary', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const summaryHeader = [
    'Telugu Name',
    'English Name',
    'Unit',
    'Total Used',
    'Total Usage Cost (₹)',
  ];
  const summaryHeaderRow = summarySheet.addRow(summaryHeader);
  applyHeaderRowStyle(summaryHeaderRow, summaryHeader.length);
  summaryHeaderRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };

  report.rows.forEach((row, idx) => {
    const excelRow = summarySheet.addRow([
      row.teluguName,
      row.englishName,
      row.unit,
      row.totalUsed,
      row.totalCost,
    ]);
    applyDataRowBorder(excelRow, summaryHeader.length, idx % 2 === 1);
    excelRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
    excelRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
    excelRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    const qtyCell = excelRow.getCell(4);
    qtyCell.numFmt = qtyFmt;
    qtyCell.alignment = { vertical: 'middle', horizontal: 'right' };
    const costCell = excelRow.getCell(5);
    costCell.numFmt = currencyFmt;
    costCell.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  // Grand total row: cost only (never add quantities across mixed units/ingredients).
  const grandTotalRow = summarySheet.addRow([
    '',
    'Grand Total',
    '',
    null,
    report.grandTotalCost,
  ]);
  grandTotalRow.height = 24;
  for (let col = 1; col <= summaryHeader.length; col++) {
    const cell = grandTotalRow.getCell(col);
    cell.font = { bold: true, size: 10.5, color: { argb: 'FF163E2C' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE7F1EC' },
    };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF163E2C' } },
      bottom: { style: 'double', color: { argb: 'FF163E2C' } },
      left: { style: 'hair', color: { argb: 'FFCDE0D6' } },
      right: { style: 'hair', color: { argb: 'FFCDE0D6' } },
    };
  }
  grandTotalRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
  grandTotalRow.getCell(5).numFmt = currencyFmt;
  grandTotalRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };

  summarySheet.getColumn(1).width = 24;
  summarySheet.getColumn(2).width = 28;
  summarySheet.getColumn(3).width = 10;
  summarySheet.getColumn(4).width = 14;
  summarySheet.getColumn(5).width = 22;

  return workbook;
}

export async function createMonthlyConsumptionWorkbookBuffer(
  ingredients: Ingredient[],
  transactions: StockTransaction[],
  monthStr: string,
): Promise<{ buffer: Uint8Array; filename: string; report: MonthlyConsumptionReport }> {
  const report = buildMonthlyConsumptionData(ingredients, transactions, monthStr);
  const workbook = await createMonthlyConsumptionWorkbook(report);
  const raw = await workbook.xlsx.writeBuffer();
  const buffer = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
  return {
    buffer,
    filename: exportMonthlyConsumptionFilename(monthStr, report.days.length),
    report,
  };
}

export async function downloadMonthlyConsumptionWorkbook(
  ingredients: Ingredient[],
  transactions: StockTransaction[],
  monthStr: string,
): Promise<{ filename: string; report: MonthlyConsumptionReport }> {
  const { buffer, filename, report } = await createMonthlyConsumptionWorkbookBuffer(
    ingredients,
    transactions,
    monthStr,
  );
  const blob = new Blob([buffer as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, report };
}
