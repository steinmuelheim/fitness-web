import type { IsoInstant, LocalDate, LoggedSet, Workout } from '../../domain/model';

/** Initial values of a new set: the given set from last time, else the previous set of this session, else empty. */
export function prefill(lastTimeSet: LoggedSet | null, previousSetInSession: LoggedSet | null): { weightKg: number | null; reps: number } {
  const src = lastTimeSet ?? previousSetInSession;
  return src ? { weightKg: src.weightKg, reps: src.reps } : { weightKg: null, reps: 0 };
}

const isBefore = (w: { date: LocalDate; startedAt: IsoInstant }, b: { date: LocalDate; startedAt: IsoInstant }) =>
  w.date < b.date || (w.date === b.date && w.startedAt < b.startedAt);

/** Later by (date, startedAt); id as a deterministic tie-breaker. */
const isLater = (a: Workout, b: Workout) =>
  a.date !== b.date ? a.date > b.date : a.startedAt !== b.startedAt ? a.startedAt > b.startedAt : a.id > b.id;

/**
 * Done sets of the exercise from the most recent FINISHED workout (by date, then start) that has any.
 * The running workout never counts. With `before`, only workouts strictly before it by (date, startedAt).
 */
export function lastTimeSets(
  exerciseId: string,
  workouts: Workout[],
  before?: { date: LocalDate; startedAt: IsoInstant },
): LoggedSet[] {
  let best: Workout | null = null;
  for (const w of workouts) {
    if (w.finishedAt === null || w.finishedAt === undefined) continue;
    if (before && !isBefore(w, before)) continue;
    if (!w.sets.some(s => s.done && s.exerciseId === exerciseId)) continue;
    if (best === null || isLater(w, best)) best = w;
  }
  return best ? best.sets.filter(s => s.done && s.exerciseId === exerciseId) : [];
}

const WEIGHT_PATTERN = /^\d{1,4}([.,]\d{0,2})?$/;
const REPS_PATTERN = /^\d{1,3}$/;

/** Input filter for the weight field: digits, at most one ',' or '.', ≤ 2 decimals, ≤ 4 integer digits; '' allowed. */
export function acceptWeightText(text: string): boolean {
  return text === '' || WEIGHT_PATTERN.test(text);
}

/** Weight from accepted text ('82,5', '82.5', '82,' → 82); null for empty or malformed text. */
export function parseWeight(text: string): number | null {
  if (!WEIGHT_PATTERN.test(text)) return null;
  const n = Number(text.replace(',', '.').replace(/\.$/, ''));
  return Number.isFinite(n) ? n : null;
}

/** Input filter for the reps field: digits only, at most 3; '' allowed. */
export function acceptRepsText(text: string): boolean {
  return text === '' || REPS_PATTERN.test(text);
}

/** Reps from accepted text; null for empty or malformed text. */
export function parseReps(text: string): number | null {
  return REPS_PATTERN.test(text) ? Number(text) : null;
}
