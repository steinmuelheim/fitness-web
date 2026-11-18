import type { Exercise, LocalDate, MuscleGroup, Workout } from './model';

/** Done sets per muscle group on `day`; sets of all workouts of that date are pooled. Groups without sets are omitted. */
export function doneSetsOn(
  day: LocalDate,
  workouts: Workout[],
  exercises: Map<string, Exercise>,
): Map<MuscleGroup, number> {
  const counts = new Map<MuscleGroup, number>();
  for (const w of workouts) {
    if (w.date !== day) continue;
    for (const s of w.sets) {
      if (!s.done) continue;
      const group = exercises.get(s.exerciseId)?.group;
      if (group === undefined) continue;
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
  }
  return counts;
}

/** Days on which a group counts as trained: >= minSets done sets pooled per date, or a quick entry naming the group. */
export function trainedDays(
  workouts: Workout[],
  exercises: Map<string, Exercise>,
  minSets: number,
): Map<MuscleGroup, Set<LocalDate>> {
  const result = new Map<MuscleGroup, Set<LocalDate>>();
  const mark = (group: MuscleGroup, day: LocalDate) => {
    let days = result.get(group);
    if (!days) result.set(group, (days = new Set()));
    days.add(day);
  };
  for (const w of workouts) w.quick?.groups.forEach((g) => mark(g, w.date));
  for (const day of new Set(workouts.map((w) => w.date))) {
    for (const [group, count] of doneSetsOn(day, workouts, exercises)) {
      if (count >= minSets) mark(group, day);
    }
  }
  return result;
}

/** Days with any training: a done set of any exercise (even unknown) or a quick entry with >= 1 group. */
export function anyTrainingDays(workouts: Workout[]): Set<LocalDate> {
  const days = new Set<LocalDate>();
  for (const w of workouts) {
    if (w.sets.some((s) => s.done) || (w.quick?.groups.length ?? 0) > 0) days.add(w.date);
  }
  return days;
}
