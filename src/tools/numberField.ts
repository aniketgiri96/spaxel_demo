/** Pure helpers behind the precise numeric fields: typed entry, modifier-scaled stepping and drag scrubbing. */

export interface StepMods {
  readonly shift: boolean;
  readonly alt: boolean;
}

const SHIFT_FACTOR = 0.1;
const ALT_FACTOR = 0.01;
const NUMBER_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const UNIT_SUFFIX = /\s*(mm|µm|m|%)$/i;

/** Parses user-typed text such as "216.35", "-12,5 mm" or "40%". Returns null when it is not a finite number. */
export function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(',', '.').replace(UNIT_SUFFIX, '').trim();
  if (!NUMBER_PATTERN.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Step size after modifiers: Shift is ten times finer, Alt a hundred times finer. */
export function stepFor(base: number, mods: StepMods): number {
  if (mods.alt) return base * ALT_FACTOR;
  if (mods.shift) return base * SHIFT_FACTOR;
  return base;
}

export interface FieldRange {
  readonly min: number;
  readonly max: number;
  readonly decimals: number;
}

export function clampToStep(value: number, range: FieldRange): number {
  const clamped = Math.min(range.max, Math.max(range.min, value));
  const scale = 10 ** range.decimals;
  return Math.round(clamped * scale) / scale;
}

/** Value while dragging a field label horizontally: one (modifier-scaled) step per pixel. */
export function scrubValue(start: number, deltaPx: number, step: number, mods: StepMods): number {
  return start + deltaPx * stepFor(step, mods);
}

/** Decimal places needed to display a value that moves in `step` increments. */
export function decimalsFor(step: number): number {
  if (step >= 1) return 0;
  return Math.ceil(-Math.log10(step) - 1e-9);
}
