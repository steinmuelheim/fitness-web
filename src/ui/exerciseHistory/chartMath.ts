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

/** Three ticks: lo, middle, hi; rounded to one decimal, or finer only if that is needed to keep them distinct. */
export function yAxisTicks(lo: number, hi: number): number[] {
  const raw = [lo, (lo + hi) / 2, hi];
  for (const decimals of [1, 2, 3, 4, 6, 9]) {
    const t = raw.map((v) => roundTo(v, decimals));
    if (t[0] < t[1] && t[1] < t[2]) return t;
  }
  return raw.map((v) => (v === 0 ? 0 : v));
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
