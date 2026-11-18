import { useMemo } from 'react';
import { useToday } from '../../app/useToday';
import { useExercises, useSettings, useWorkouts } from '../../app/useLiveData';
import { computeHomeState, type HomeState } from './homeState';

/** null until workouts, exercises and settings have all loaded. Recomputes when the date changes. */
export function useHomeState(nowFn?: () => Date): HomeState | null {
  const today = useToday(nowFn);
  const workouts = useWorkouts();
  const exercises = useExercises();
  const settings = useSettings();
  const w = workouts.data, e = exercises.data, s = settings.data;
  return useMemo(
    () => (workouts.ready && exercises.ready && settings.ready && w && e && s ? computeHomeState(today, w, e, s) : null),
    [today, w, e, s, workouts.ready, exercises.ready, settings.ready],
  );
}
