import { useMemo } from 'react';
import { useExercises, useWorkouts } from '../../app/useLiveData';
import { MUSCLE_GROUPS, type Exercise, type MuscleGroup, type Workout } from '../../domain/model';

export interface WorkoutRow {
  id: string;
  date: string;
  isQuick: boolean;
  /** Quick entries only: the note or "Training erledigt". */
  note: string | null;
  /** Groups in MUSCLE_GROUPS order (normal workouts: groups with done sets). */
  groups: MuscleGroup[];
  /** Normal workouts: number of done sets. */
  setCount: number;
}

const inOrder = (present: Set<MuscleGroup>) => MUSCLE_GROUPS.filter(g => present.has(g));

/** Finished workouts only, newest first (date, then startedAt). Unknown exercise ids are ignored. */
export function buildRows(workouts: Workout[], exercises: Exercise[]): WorkoutRow[] {
  const byId = new Map(exercises.map(e => [e.id, e]));
  return workouts
    .filter(w => w.finishedAt !== null && w.finishedAt !== undefined)
    .sort((a, b) => (a.date === b.date ? (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0) : a.date < b.date ? 1 : -1))
    .map(w => {
      const done = w.sets.filter(s => s.done);
      const q = w.quick;
      const groups = q
        ? inOrder(new Set(q.groups))
        : inOrder(new Set(done.flatMap(s => { const g = byId.get(s.exerciseId)?.group; return g ? [g] : []; })));
      return {
        id: w.id, date: w.date, isQuick: q !== null && q !== undefined,
        note: q ? (q.note?.trim() ? q.note : 'Training erledigt') : null,
        groups, setCount: done.length,
      };
    });
}

/** null until workouts and exercises have loaded. */
export function useWorkoutList(): { rows: WorkoutRow[] | null; error: boolean } {
  const workouts = useWorkouts();
  const exercises = useExercises();
  const w = workouts.data, e = exercises.data;
  const rows = useMemo(
    () => (workouts.ready && exercises.ready && w && e ? buildRows([...w], e) : null),
    [w, e, workouts.ready, exercises.ready],
  );
  return { rows, error: workouts.error !== null || exercises.error !== null };
}
