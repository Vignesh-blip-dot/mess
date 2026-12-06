# Daily ingredient sheet

The usage, stock, daily totals, purchase-entry, dashboard and monthly report screens share the hostel's three-block paper layout. Each label shows Telugu first and English in parentheses underneath. The application no longer divides ingredients by category. Existing categories remain in the database solely for compatibility; no ingredients or history are deleted.

The sheet contains 70 slots and 69 distinct ingredients because cumin appears twice and `Ragi Flour` (`రాగి పిండి`) appears at the end of the third column, with `Chilli Sauce` (`చిల్లీ సాస్`) replacing `Capsicum Sauce`. Both cumin cells bind to one ingredient ID, so typing in either cell updates both and saving deducts the ingredient once. A scan containing two separately written cumin quantities sums those quantities. No extra dynamic rows are appended. Only sheet ingredients are available for new entries. Tasting salt, onions, potatoes, Dalda, the printed Black Pepper row (`బ్లాక్ పెప్పర్`), Harmoni atta and sago remain visible but untracked with blank quantity cells. The separate whole-pepper (`మిరియాలు`) row remains tracked. Standard packaging units (`bag` for Rice, Tamarind, Salt, Crystal Salt, and Dried Red Chillies; `tin` for Cooking Oil; `bottle` for Tomato Sauce and Chilli Sauce) render directly in the sheet cells without gram/ml sub-columns. Existing IDs and balances are preserved. If a sheet ingredient has no matching database entry, the stock screen lets an editor click the ingredient name to register that slot; it starts at zero stock. Off-sheet or excluded OCR items cannot fill or save a quantity; they require explicit removal in scan review.

## Before deploying

1. Apply **[daily_sheet_migration.sql](../scripts/sql/daily_sheet_migration.sql)** in the existing project's Supabase SQL Editor. This is the only new migration required; do not rerun seed/reset scripts. It widens stock and transaction quantities to three decimals, adds packaging metadata when absent, and creates the atomic `record_mess_batch` RPC and its retry receipts.
2. The migration supports both the committed `supabase_schema.sql` layout and the live dynamic-stock schema (`ingredient_current_stock` / `daily_expenditure_summary` views, `audit_log` + `audit_log_trigger`, and `ingredients_before_update`). It stops transactionally if unknown stock-transaction triggers or incompatible view dependencies exist. This migration has been verified in an isolated PostgreSQL engine against both schemas, **not applied to the live database**.
3. Preview the branch, verify the ingredient mapping and bilingual labels against the mess's current master list, and add any missing sheet ingredients from **Ingredients & Stock**. Existing nonstandard units are preserved; kg/g, L/ml, and count units display appropriately. Confirm that sufficient stock is entered before logging usage.
4. Review the scanned quantities and uncertain readings, then choose **Apply to Usage Form** and **Save Usage**. Applying OCR only fills an unsaved sheet. A date with existing entries prompts before recording additional usage.
5. Merge/deploy after checking the preview and the migration. The branch has not been merged into the production branch.

A save updates the ledger, balances, audit log and summary in one database transaction. The server checks the authenticated role, coordinator duty dates, active ingredients and available stock. Repeated ingredient rows are combined. A retry of the same unconfirmed sheet reuses its request ID. Failed saves preserve the editable form. Historical price-only purchases remain visible and count as expenses; new purchases record quantity and cost for every ingredient. Existing legacy authorization policies and other mutations have not been comprehensively redesigned in this UI change.

## Verification

- `npm ci`
- `npm run lint`
- `npm test` — table mappings, arithmetic, unit conversions, calendar dates, OCR adapter, save errors/retries, and the actual SQL migration with rollback and role checks in PGlite.
- `npx playwright install chromium` then `npm run test:ui` — builds the app and exercises desktop/mobile views, OCR-to-table fill, failed save/retry, purchases, history, monthly reports, and printing. All Supabase and Gemini requests use isolated fixtures; no production service is contacted. `CHROMIUM_PATH` can select an existing Chromium binary. Screenshots/PDF go to `/tmp/mess-sheet-browser` by default (`UI_OUTPUT_DIR` overrides this).

Live Gemini recognition accuracy on the physical sheet requires a configured API key and an actual scan. Automated OCR checks verify parsing and the complete autofill path using controlled responses, including `5+14`, `300 g`, unreadable quantities and extra remarks items.

The Purchase Register history screen provides a unified grocery purchase history with grouped/individual views, vendor and date filters, invoice details and print/export controls (with no category split or perishable tracking). The daily-sheet layout remains on the other quantity screens.
