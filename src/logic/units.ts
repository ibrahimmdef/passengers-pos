// ─────────────────────────────────────────────────────────────
// UNITS for ingredients: g, ml, pcs
// Stored as whole numbers in the base unit; shown in a friendly way.
// ─────────────────────────────────────────────────────────────

export type Unit = 'g' | 'ml' | 'pcs';

export const UNITS: { id: Unit; label: string }[] = [
  { id: 'g', label: 'grams (g)' },
  { id: 'ml', label: 'millilitres (ml)' },
  { id: 'pcs', label: 'pieces (pcs)' },
];

export function isUnit(value: string): value is Unit {
  return value === 'g' || value === 'ml' || value === 'pcs';
}

/**
 * Friendly quantity:
 *   2400 g  → "2.4 kg"     350 g → "350 g"
 *   1500 ml → "1.5 L"      12 pcs → "12 pcs"
 */
export function formatQty(qty: number, unit: Unit): string {
  const sign = qty < 0 ? '−' : '';
  const n = Math.abs(qty);
  if (unit === 'g' && n >= 1000) return `${sign}${trim(n / 1000)} kg`;
  if (unit === 'ml' && n >= 1000) return `${sign}${trim(n / 1000)} L`;
  return `${sign}${n.toLocaleString('en-US')} ${unit}`;
}

/** 2.40 → "2.4", 3.00 → "3" */
function trim(value: number): string {
  return value.toFixed(2).replace(/\.?0+$/, '');
}
