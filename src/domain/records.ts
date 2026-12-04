import type { Exercise, LocalDate, LoggedSet, Workout } from './model';

export interface WeightBest { weightKg: number; reps: number; date: LocalDate }
export interface SessionPoint { date: LocalDate; maxWeightKg: number; bestReps: number;
  /** Reps of the heaviest set of the session (ties: more reps); REPS_ONLY: the best reps. */
  repsAtMaxWeight: number }

const byDateThenStart = (a: Workout, b: Workout) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0;

const doneSetsOf = (w: Workout, ex: Exercise): LoggedSet[] =>
  w.sets.filter((s) => s.done && s.exerciseId === ex.id);

/** One entry per distinct weight (REPS_ONLY: a single entry with weight 0), heaviest first. */
export function bestsByWeight(ex: Exercise, workouts: Workout[]): WeightBest[] {
  const best = new Map<number, WeightBest>();
  for (const w of [...workouts].sort(byDateThenStart)) {
    for (const s of doneSetsOf(w, ex)) {
      const weight = ex.kind === 'REPS_ONLY' ? 0 : s.weightKg;
      if (weight === null) continue;
      const cur = best.get(weight);
      // strictly greater reps replaces, so the earliest workout wins ties
      if (!cur || s.reps > cur.reps) best.set(weight, { weightKg: weight, reps: s.reps, date: w.date });
    }
  }
  return [...best.values()].sort((a, b) => b.weightKg - a.weightKg);
}

export function isRecord(ex: Exercise, earlierSets: LoggedSet[], candidate: LoggedSet): boolean {
  const earlier = earlierSets.filter((s) => s.done);
  if (earlier.length === 0) return false;
  if (ex.kind === 'REPS_ONLY') return candidate.reps > Math.max(...earlier.map((s) => s.reps));
  const weight = candidate.weightKg;
  if (weight === null) return false;
  const withWeight = earlier.filter((s) => s.weightKg !== null);
  if (withWeight.length === 0) return false;
  if (weight > Math.max(...withWeight.map((s) => s.weightKg as number))) return true;
  const same = withWeight.filter((s) => s.weightKg === weight);
  return same.length > 0 && candidate.reps > Math.max(...same.map((s) => s.reps));
}

/**
 * One point per workout with at least one done set of the exercise, oldest first.
 * For WEIGHT_REPS, sets without a weight are skipped (deliberate improvement over the Kotlin
 * original, which treated a null weight as 0); a workout with only such sets yields no point.
 * For REPS_ONLY, maxWeightKg is 0 and repsAtMaxWeight is the best reps.
 */
export function sessionPoints(ex: Exercise, workouts: Workout[]): SessionPoint[] {
  const repsOnly = ex.kind === 'REPS_ONLY';
  const points: SessionPoint[] = [];
  for (const w of [...workouts].sort(byDateThenStart)) {
    const sets = doneSetsOf(w, ex).filter((s) => repsOnly || s.weightKg !== null);
    if (sets.length === 0) continue;
    const maxWeightKg = repsOnly ? 0 : Math.max(...sets.map((s) => s.weightKg as number));
    const bestReps = Math.max(...sets.map((s) => s.reps));
    points.push({
      date: w.date,
      maxWeightKg,
      bestReps,
      repsAtMaxWeight: repsOnly ? bestReps : Math.max(...sets.filter((s) => s.weightKg === maxWeightKg).map((s) => s.reps)),
    });
  }
  return points;
}

/**
 * Number of trailing sessions since the last one that made progress. A session is progress when its heaviest weight
 * rose, or the weight is equal to the best so far and the reps at that weight rose (REPS_ONLY: weight is always 0).
 */
export function sessionsWithoutProgress(points: Pick<SessionPoint, 'maxWeightKg' | 'repsAtMaxWeight'>[]): number {
  if (points.length < 2) return 0;
  let best = points[0];
  let lastIdx = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.maxWeightKg > best.maxWeightKg || (p.maxWeightKg === best.maxWeightKg && p.repsAtMaxWeight > best.repsAtMaxWeight)) {
      best = p; lastIdx = i;
    }
  }
  return points.length - 1 - lastIdx;
}

/** True when `candidate` beats `best` in the heaviest-set ordering (weight, then reps; REPS_ONLY: reps). False without a best. */
export function beatsBest(ex: Exercise, candidate: LoggedSet, best: WeightBest | null): boolean {
  if (best === null) return false;
  if (ex.kind === 'REPS_ONLY') return candidate.reps > best.reps;
  const w = candidate.weightKg;
  if (w === null) return false;
  return w > best.weightKg || (w === best.weightKg && candidate.reps > best.reps);
}
