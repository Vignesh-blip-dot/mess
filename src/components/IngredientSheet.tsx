import React from 'react';
import type { Ingredient } from '../types';
import { getElementGenieOrigin, type GenieOrigin } from './GenieModal';
import {
  buildSheetRows,
  UNTRACKED_SHEET_KEYS,
  EMPTY_QUANTITY,
  quantityToDraft,
  unitParts,
  type QuantityDraft,
  type SheetSlot,
} from '../lib/dailySheet';

interface Props {
  ingredients: Ingredient[];
  title: string;
  quantityLabel?: string;
  date?: string;
  mode?: 'usage' | 'stock' | 'entry';
  quantities?: Record<string, number>;
  drafts?: Record<string, QuantityDraft>;
  onQuantityChange?: (id: string, value: QuantityDraft) => void;
  onIngredientClick?: (ingredient: Ingredient, origin?: GenieOrigin | null) => void;
  onMissingIngredient?: (item: SheetSlot, origin?: GenieOrigin | null) => void;
  disabled?: boolean;
  errors?: Record<string, string>;
  highlightedIds?: string[];
  search?: string;
  remarks?: string;
  onRemarksChange?: (value: string) => void;
}

export function IngredientSheet({
  ingredients,
  title,
  quantityLabel,
  date,
  mode = 'usage',
  quantities = {},
  drafts = {},
  onQuantityChange,
  onIngredientClick,
  onMissingIngredient,
  disabled,
  errors = {},
  highlightedIds = [],
  search = '',
  remarks = '',
  onRemarksChange,
}: Props) {
  const rows = buildSheetRows(ingredients);
  const query = search.trim().toLowerCase();
  return (
    <section className="ingredient-sheet" aria-label={title}>
      <h3 className="sr-only">{title}</h3>
      <div className="sheet-heading"><strong>MESS ISSUED DEMANDS FOR COMMODITIES</strong><span className="sheet-copy">HOSTEL COPY</span></div>
      <div className="sheet-form-meta"><span>MESS __________</span><span>No. __________</span><span>Date: {date || '__________'}</span></div>
      <div
        className="sheet-scroll"
        tabIndex={0}
        role="region"
        aria-label={`${title} — scrollable ingredient table`}
      >
        <table className="sheet-table">
          <caption className="sr-only">
            Three ingredient blocks in the order of the printed daily sheet. Telugu names are
            followed by English names in brackets.
          </caption>
          <colgroup>
            {[0, 1, 2].map((n) => (
              <React.Fragment key={n}>
                <col className="sheet-name-col" />
                <col className="sheet-major-col" />
                <col className="sheet-minor-col" />
              </React.Fragment>
            ))}
            <col className="sheet-remarks-col" />
          </colgroup>
          <thead>
            <tr>
              {[0, 1, 2].map((n) => (
                <React.Fragment key={n}>
                  <th rowSpan={2} scope="col">
                    No. of Article
                  </th>
                  <th colSpan={2} scope="colgroup">
                    Quantity
                  </th>
                </React.Fragment>
              ))}
              <th rowSpan={2} scope="col">
                Remarks
              </th>
            </tr>
            <tr>
              {[0, 1, 2].map((n) => (
                <React.Fragment key={n}>
                  <th scope="col">Kgs.</th>
                  <th scope="col">gms.</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {[0, 1, 2].map((col) => {
                  const slot = row[col];
                  if (!slot) return <td key={`empty-${col}`} colSpan={3} />;
                  const ing = slot.ingredient;
                  const untracked = UNTRACKED_SHEET_KEYS.has(slot.key);
                  const id = ing?.ingredient_id;
                  const units = unitParts(ing?.unit || 'kg');
                  const quantity = id
                    ? mode === 'stock'
                      ? ing!.current_stock
                      : quantities[id]
                    : undefined;
                  const shown =
                    quantity != null
                      ? quantityToDraft(Math.abs(quantity), ing?.unit || 'kg')
                      : EMPTY_QUANTITY;
                  const value = id ? drafts[id] || EMPTY_QUANTITY : EMPTY_QUANTITY;
                  const matched =
                    !query ||
                    `${slot.telugu} ${slot.english} ${ing?.name || ''} ${ing?.name_telugu || ''}`
                      .toLowerCase()
                      .includes(query);
                  const cellClass = `${!matched ? 'sheet-dimmed' : ''} ${id && errors[id] ? 'sheet-error' : ''} ${id && highlightedIds.includes(id) ? 'sheet-scanned' : ''}`;
                  const canEdit =
                    mode === 'entry' &&
                    (ing?.active || (id != null && Number(quantities[id]) > 0)) &&
                    !disabled;
                  return (
                    <React.Fragment key={slot.slotId}>
                      <td className={`sheet-ingredient ${cellClass}`}>
                        <button
                          type="button"
                          disabled={untracked || (ing ? !onIngredientClick : !onMissingIngredient)}
                          onClick={(e) => {
                            const origin = getElementGenieOrigin(e.currentTarget);
                            if (ing) {
                              onIngredientClick?.(ing, origin);
                            } else {
                              onMissingIngredient?.(slot, origin);
                            }
                          }}
                          className="sheet-name"
                          title={ing?.name}
                        >
                          <span lang="te">
                            {slot.telugu || ing?.name_telugu || 'తెలుగు పేరు లేదు'}
                          </span>
                          <small>({slot.english})</small>
                        </button>
                        {ing && !ing.active && (
                          <small className="sheet-unavailable">Inactive</small>
                        )}
                        {id && errors[id] && (
                          <small id={`${slot.slotId}-error`} className="sheet-cell-error">
                            {errors[id]}
                          </small>
                        )}
                      </td>
                      <td className={`sheet-quantity ${cellClass}`} colSpan={units.minor ? 1 : 2}>
                        {mode === 'entry' ? (
                          <input
                            aria-label={`${slot.english} ${units.major}`}
                            aria-invalid={!!(id && errors[id])}
                            aria-describedby={id && errors[id] ? `${slot.slotId}-error` : undefined}
                            data-ingredient-id={id}
                            data-part="major"
                            inputMode="decimal"
                            type="text"
                            autoComplete="off"
                            disabled={!canEdit}
                            value={value.major}
                            onChange={(e) =>
                              id && onQuantityChange?.(id, { ...value, major: e.target.value })
                            }
                            placeholder=""
                          />
                        ) : (
                          <span>
                            {quantity == null ? '' : `${quantity < 0 ? '−' : ''}${shown.major}`}
                          </span>
                        )}
                        {ing && (units.major !== 'kg' || mode === 'entry') && (
                          <small>{units.major}</small>
                        )}
                      </td>
                      {units.minor && (
                        <td className={`sheet-quantity sheet-minor ${cellClass}`}>
                          {mode === 'entry' ? (
                            <input
                              aria-label={`${slot.english} ${units.minor}`}
                              aria-invalid={!!(id && errors[id])}
                              data-ingredient-id={id}
                              data-part="minor"
                              inputMode="numeric"
                              type="text"
                              autoComplete="off"
                              disabled={!canEdit}
                              value={value.minor}
                              onChange={(e) =>
                                id && onQuantityChange?.(id, { ...value, minor: e.target.value })
                              }
                              placeholder=""
                            />
                          ) : (
                            <span>{quantity == null ? '' : shown.minor}</span>
                          )}
                          {mode === 'entry' && ing && <small>{units.minor}</small>}
                        </td>
                      )}
                    </React.Fragment>
                  );
                })}
                <td className="sheet-remarks">
                  {onRemarksChange ? <input aria-label={`Sheet remarks row ${rowIndex+1}`} value={remarks.split('\n')[rowIndex] || ''} disabled={disabled} onChange={e => {const lines=remarks.split('\n');while(lines.length<=rowIndex)lines.push('');lines[rowIndex]=e.target.value;onRemarksChange(lines.join('\n'));}}/> : <span>{remarks.split('\n')[rowIndex] || ''}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="sheet-footer">
        <span>Signature of Mess Representative</span>

      </footer>
    </section>
  );
}
