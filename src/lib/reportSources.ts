export function missingReportSources(
  ingredients: { id: string }[] | null,
  balances: { ingredient_id?: string; id?: string; current_stock: unknown }[] | null,
  ledgerLoaded: boolean,
  summariesLoaded: boolean,
): string[] {
  const missing = [];
  if (!ingredients) missing.push('ingredient list');
  const validIds = new Set(balances?.filter(row =>
    row.current_stock != null && Number.isFinite(Number(row.current_stock)),
  ).map(row => row.ingredient_id ?? row.id));
  if (!balances || ingredients?.some(row => !validIds.has(row.id))) missing.push('stock balances');
  if (!ledgerLoaded) missing.push('transaction ledger');
  if (!summariesLoaded) missing.push('daily expenditure');
  return missing;
}
