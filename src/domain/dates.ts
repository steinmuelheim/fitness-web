import type { LocalDate } from './model';

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const; // index = Date.getDay()
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Local-midnight Date for a YYYY-MM-DD string (no UTC parsing). */
export function parseDate(d: LocalDate): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
}

export function formatDate(dt: Date): LocalDate {
  return `${pad(dt.getFullYear(), 4)}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

export function addDays(d: LocalDate, n: number): LocalDate {
  const dt = parseDate(d);
  dt.setDate(dt.getDate() + n);
  return formatDate(dt);
}

/** Monday of the week containing d. */
export function weekStart(d: LocalDate): LocalDate {
  const dow = parseDate(d).getDay();
  return addDays(d, -((dow + 6) % 7));
}

/** b - a in whole days; computed on UTC day numbers of the calendar components, so DST-safe. */
export function dayDiff(a: LocalDate, b: LocalDate): number {
  const num = (d: LocalDate) => {
    const [y, m, day] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, day) / 86_400_000;
  };
  return num(b) - num(a);
}

export function todayLocal(now: Date = new Date()): LocalDate {
  return formatDate(now);
}

export function weekdayShort(d: LocalDate): string {
  return WEEKDAYS[parseDate(d).getDay()];
}

export function formatShortDate(d: LocalDate): string {
  const [y, m, day] = d.split('-');
  return `${weekdayShort(d)} ${day}.${m}.${y}`;
}

export function formatWeight(kg: number): string {
  return String(kg).replace('.', ',');
}
