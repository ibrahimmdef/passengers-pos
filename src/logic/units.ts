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

// ── Ingredient cost: stored per 1000 base units, shown per kg / L / piece ──

/** "per kg", "per L", "per piece" */
export function costUnitLabel(unit: Unit): string {
  return unit === 'g' ? 'per kg' : unit === 'ml' ? 'per L' : 'per piece';
}

/** Stored cost (qepik per 1000 units) → qepik per kg / L / piece, as shown to people */
export function costForDisplay(costPer1000: number, unit: Unit): number {
  return unit === 'pcs' ? Math.round(costPer1000 / 1000) : costPer1000;
}

/** What people type (qepik per kg / L / piece) → stored cost (qepik per 1000 units) */
export function costFromInput(qepik: number, unit: Unit): number {
  return unit === 'pcs' ? qepik * 1000 : qepik;
}
