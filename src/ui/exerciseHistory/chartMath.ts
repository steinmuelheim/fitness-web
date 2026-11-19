export interface ChartPadding { l: number; r: number; t: number; b: number }
export interface Point { x: number; y: number }

/** y range shown by the chart: min/max with 5 % padding (flat series: at least 1). Never below 0, always hi > lo. */
export function yAxisRange(values: number[]): { lo: number; hi: number } {
  if (values.length === 0) return { lo: 0, hi: 1 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = max === min ? Math.max(Math.abs(min) * 0.05, 1) : (max - min) * 0.05;
  const lo = Math.max(0, min - pad);
  const hi = Math.max(max + pad, lo + 1e-9);
  return { lo, hi };
}

const roundTo = (v: number, decimals: number) => {
  const f = 10 ** decimals;
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r; // normalises -0
};

const STEP_MULTIPLIERS = [1, 2, 2.5, 5];
const EPS = 1e-9;
const clean = (v: number) => { const r = Math.round(v * 1e9) / 1e9; return r === 0 ? 0 : r; };

/**
 * Three or four "nice" multiples of the SMALLEST step in {1,2,2.5,5}x10^k that has 3-4 multiples inside [lo, hi],
 * or null if no step does (e.g. 98.5-131.5 kg: step 10 gives 100/110/120/130).
 */
function niceTicks(lo: number, hi: number, integerOnly: boolean): number[] | null {
  for (let k = -6; k <= 9; k++) {
    for (const m of STEP_MULTIPLIERS) {
      const s = m * 10 ** k;
      if (integerOnly && (!Number.isInteger(clean(s)) || s < 1)) continue;
      const first = Math.ceil(lo / s - EPS);
      const last = Math.floor(hi / s + EPS);
      const count = last - first + 1;
      if (count < 3 || count > 4) continue; // steps ascend: the first step with 3-4 multiples is the finest one
      return Array.from({ length: count }, (_, i) => clean((first + i) * s));
    }
  }
  return null;
}

function fallbackTicks(lo: number, hi: number, integerOnly: boolean): number[] {
  const raw = [lo, (lo + hi) / 2, hi];
  if (integerOnly) {
    const t = [Math.ceil(lo - EPS), Math.round(raw[1]), Math.floor(hi + EPS)].map((v) => clean(Math.max(0, v)));
    if (t[0] < t[1] && t[1] < t[2]) return t;
    const base = Math.max(0, Math.floor(lo));
    return [base, base + 1, base + 2];
  }
  for (const decimals of [1, 2, 3, 4, 6, 9]) {
    const t = raw.map((v) => roundTo(v, decimals));
    if (t[0] < t[1] && t[1] < t[2]) return t;
  }
  return raw.map((v) => (v === 0 ? 0 : v));
}

/**
 * Three or four distinct, strictly increasing ticks: nice multiples of {1,2,2.5,5}x10^k inside [lo, hi]
 * (integers only for `integerOnly`); if no step yields 3-4 of them, three ticks lo/mid/hi rounded (1 decimal,
 * finer if needed).
 */
export function yAxisTicks(lo: number, hi: number, opts: { integerOnly?: boolean } = {}): number[] {
  const integerOnly = opts.integerOnly === true;
  return niceTicks(lo, hi, integerOnly) ?? fallbackTicks(lo, hi, integerOnly);
}

/** SVG y of a value inside the range, clamped to the plot area (so rounded ticks never leave it). */
export function yPosition(value: number, lo: number, hi: number, height: number, padding: ChartPadding): number {
  const plotH = height - padding.t - padding.b;
  const f = hi > lo ? (value - lo) / (hi - lo) : 0.5;
  return padding.t + plotH * (1 - Math.min(1, Math.max(0, f)));
}

/** Pixel positions: x evenly spaced by index across the plot width (a single point centered), y inverted for SVG. */
export function chartCoordinates(values: number[], width: number, height: number, padding: ChartPadding): Point[] {
  if (values.length === 0) return [];
  const { lo, hi } = yAxisRange(values);
  const plotW = width - padding.l - padding.r;
  return values.map((v, i) => ({
    x: values.length === 1 ? padding.l + plotW / 2 : padding.l + (plotW * i) / (values.length - 1),
    y: yPosition(v, lo, hi, height, padding),
  }));
}
