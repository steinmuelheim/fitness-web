import { useMemo } from 'react';
import { useExercises, useWorkouts } from '../../app/useLiveData';
import { formatWeight } from '../../domain/dates';
import type { Exercise, LocalDate } from '../../domain/model';
import { sessionPoints, sessionsWithoutProgress } from '../../domain/records';

/** Number of sessions without progress from which the stagnation hint is shown. */
export const STAGNATION_THRESHOLD = 4;

/** At most one decimal, comma separated, e.g. "92,5" or "95". */
export const formatValue = (v: number): string => formatWeight(Math.round(v * 10) / 10);

/** dd.MM. with fixed digits. */
export const formatAxisDate = (d: LocalDate): string => {
  const [, m, day] = d.split('-');
  return `${day}.${m}.`;
};

/** One chart section: the series with its header values. */
export interface HistorySeries {
  key: 'weight' | 'reps';
  heading: string;
  unit: string;
  values: number[];
  latest: number | null;
  best: number | null;
  description: string;
}

export type HistoryView =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'notFound' }
  | {
      status: 'ready';
      exercise: Exercise;
      repsOnly: boolean;
      /** Weight (and reps of the heaviest set) per session; REPS_ONLY: only the reps series. */
      series: HistorySeries[];
      dates: LocalDate[];
      hasChart: boolean;
      /** Hints follow the weight series (REPS_ONLY: reps). */
      withoutProgress: number;
      stagnating: boolean;
      newBest: boolean;
    };

export function useExerciseHistory(exerciseId: string): HistoryView {
  const exercises = useExercises();
  const workouts = useWorkouts();
  const ex = exercises.data?.find(e => e.id === exerciseId);
  const wk = workouts.data;
  const points = useMemo(() => (ex && wk ? sessionPoints(ex, wk) : []), [ex, wk]);

  if (!exercises.ready || !workouts.ready || !exercises.data || !wk) {
    return exercises.error !== null || workouts.error !== null ? { status: 'error' } : { status: 'loading' };
  }
  if (!ex) return { status: 'notFound' };

  const repsOnly = ex.kind === 'REPS_ONLY';
  const hasChart = points.length >= 2;
  const make = (key: 'weight' | 'reps', heading: string, unit: string, label: string, values: number[]): HistorySeries => ({
    key, heading, unit, values,
    latest: values.length ? values[values.length - 1] : null,
    best: values.length ? Math.max(...values) : null,
    description: hasChart
      ? `Verlauf ${ex.name}, ${label}, ${values.length} Trainings, von ${formatValue(values[0])} bis ${formatValue(values[values.length - 1])} ${unit}`
      : '',
  });
  const reps = make('reps', 'Wiederholungen', 'Wdh.', repsOnly ? 'Wiederholungen' : 'Wiederholungen des schwersten Satzes',
    points.map(p => (repsOnly ? p.bestReps : p.repsAtMaxWeight)));
  const weight = repsOnly ? null : make('weight', 'Gewicht (kg)', 'kg', 'Gewicht', points.map(p => p.maxWeightKg));
  const driving = (weight ?? reps).values;
  const withoutProgress = sessionsWithoutProgress(driving);
  return {
    status: 'ready', exercise: ex, repsOnly,
    series: weight ? [weight, reps] : [reps],
    dates: points.map(p => p.date),
    hasChart, withoutProgress,
    stagnating: hasChart && withoutProgress >= STAGNATION_THRESHOLD,
    newBest: hasChart && withoutProgress === 0,
  };
}
