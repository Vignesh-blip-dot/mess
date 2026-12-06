import React from 'react';
import { Ingredient } from '../types';

/**
 * Returns a formatted text string like "కందిపప్పు (Toor Dal)" or "Toor Dal" if no Telugu name.
 */
export function formatIngredientName(name?: string | null, nameTelugu?: string | null): string {
  const safeName = (name || '').trim();
  const safeTelugu = (nameTelugu || '').trim();
  if (!safeName && !safeTelugu) return '';
  if (!safeTelugu) return safeName;
  if (!safeName) return safeTelugu;
  // If the name already includes the Telugu name, don't duplicate
  if (safeName.includes(safeTelugu)) return safeName;
  return `${safeTelugu} (${safeName})`;
}

/**
 * Resolves an ingredient by ID and returns "Telugu (English)" or just the fallback.
 */
export function getIngredientFullName(
  ingredientId: string,
  ingredientsList: Ingredient[],
  fallbackName?: string,
): string {
  const found = ingredientsList.find(
    (i) => i.ingredient_id === ingredientId || String((i as any).id) === ingredientId,
  );
  if (found) {
    return formatIngredientName(found.name, found.name_telugu);
  }
  return fallbackName || ingredientId;
}

/**
 * Resolves Telugu name for a given ingredient ID
 */
export function getIngredientTeluguName(
  ingredientId: string,
  ingredientsList: Ingredient[],
): string | null {
  const found = ingredientsList.find(
    (i) => i.ingredient_id === ingredientId || String((i as any).id) === ingredientId,
  );
  return found?.name_telugu?.trim() || null;
}

/**
 * Rich React component to display Telugu name above the English name
 */
export function IngredientNameDisplay({
  name,
  nameTelugu,
  className = '',
  englishClassName = 'text-xs font-normal text-[#59635e]',
  teluguClassName = 'font-semibold text-[#193d2c]',
}: {
  name?: string | null;
  nameTelugu?: string | null;
  className?: string;
  englishClassName?: string;
  teluguClassName?: string;
}) {
  const safeName = (name || '').trim();
  const safeTelugu = (nameTelugu || '').trim();

  if (!safeName && !safeTelugu) return null;

  return (
    <span className={`inline-flex flex-col items-start ${className}`}>
      <span lang="te" className={teluguClassName}>
        {safeTelugu || 'తెలుగు పేరు లేదు'}
      </span>
      {safeName && <span className={englishClassName}>({safeName})</span>}
    </span>
  );
}
