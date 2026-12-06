import React from 'react';
import type { Ingredient } from '../types';
import {
  buildSheetRows,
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
  onIngredientClick?: (ingredient: Ingredient) => void;
  onMissingIngredient?: (item: SheetSlot) => void;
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
      <div className="sheet-heading">
        <div>
          <p>MESS ISSUED DEMANDS FOR COMMODITIES</p>
          <h3>{title}</h3>
        </div>
        <span>{date || 'Current balance'}</span>
      </div>
      <p className="sheet-scroll-hint no-print">
        Swipe sideways to see the complete sheet. Quantities use each ingredient’s unit.
      </p>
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
                    పదార్థం<span>Ingredient</span>
                  </th>
                  <th colSpan={2} scope="colgroup">
                    {quantityLabel ||
                      (mode === 'stock'
                        ? 'Available stock'
                        : mode === 'entry'
                          ? 'Quantity to use'
                          : 'Quantity used')}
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
                  <th scope="col">kg / L / unit</th>
                  <th scope="col">g / ml</th>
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
                  const canEdit = mode === 'entry' && ing?.active && !disabled;
                  return (
                    <React.Fragment key={slot.slotId}>
                      <td className={`sheet-ingredient ${cellClass}`}>
                        <button
                          type="button"
                          disabled={!ing || !onIngredientClick}
                          onClick={() => ing && onIngredientClick?.(ing)}
                          className="sheet-name"
                          title={ing?.name}
                        >
                          <span lang="te">
                            {slot.telugu || ing?.name_telugu || 'తెలుగు పేరు లేదు'}
                          </span>
                          <small>({slot.english})</small>
                        </button>
                        {!ing &&
                          (onMissingIngredient ? (
                            <button
                              className="sheet-add no-print"
                              type="button"
                              onClick={() => onMissingIngredient(slot)}
                            >
                              + Add ingredient
                            </button>
                          ) : (
                            <small className="sheet-unavailable no-print">Not registered</small>
                          ))}
                        {col === 2 && slot.key === 'cumin' && (
                          <small className="sheet-unavailable">
                            Same ingredient as first block
                          </small>
                        )}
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
                            placeholder={ing ? '—' : ''}
                          />
                        ) : (
                          <span>
                            {quantity == null ? '—' : `${quantity < 0 ? '−' : ''}${shown.major}`}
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
                              placeholder={ing ? '—' : ''}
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
                {rowIndex === 0 && (
                  <td rowSpan={rows.length} className="sheet-remarks">
                    {onRemarksChange ? (
                      <textarea
                        aria-label="Sheet remarks"
                        placeholder="Extra items or notes…"
                        value={remarks}
                        disabled={disabled}
                        onChange={(e) => onRemarksChange(e.target.value)}
                      />
                    ) : (
                      <div>{remarks || '—'}</div>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="sheet-footer">
        <span>Signature of Mess Representative</span>
        <span>________________________</span>
      </footer>
    </section>
  );
}
