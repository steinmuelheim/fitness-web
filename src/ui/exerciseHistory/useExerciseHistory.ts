import { useMemo, useState } from 'react';
import { useExercises, useWorkouts } from '../../app/useLiveData';
import { formatWeight } from '../../domain/dates';
import type { Exercise, LocalDate } from '../../domain/model';
import { sessionPoints, sessionsWithoutProgress } from '../../domain/records';

export type Metric = 'E1RM' | 'WEIGHT';

/** Number of sessions without progress from which the stagnation hint is shown. */
export const STAGNATION_THRESHOLD = 4;

/** At most one decimal, comma separated, e.g. "92,5" or "95". */
export const formatValue = (v: number): string => formatWeight(Math.round(v * 10) / 10);

/** dd.MM. with fixed digits. */
export const formatAxisDate = (d: LocalDate): string => {
  const [, m, day] = d.split('-');
  return `${day}.${m}.`;
};

export type HistoryView =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'notFound' }
  | {
      status: 'ready';
      exercise: Exercise;
      repsOnly: boolean;
      metric: Metric;
      setMetric: (m: Metric) => void;
      metricLabel: string;
      unit: string;
      values: number[];
      dates: LocalDate[];
      latest: number | null;
      best: number | null;
      hasChart: boolean;
      withoutProgress: number;
      stagnating: boolean;
      newBest: boolean;
      description: string;
    };

export function metricLabel(repsOnly: boolean, metric: Metric): string {
  return repsOnly ? 'Wiederholungen' : metric === 'WEIGHT' ? 'Höchstes Gewicht' : 'Geschätztes Maximum';
}

export function useExerciseHistory(exerciseId: string): HistoryView {
  const exercises = useExercises();
  const workouts = useWorkouts();
  const [metric, setMetric] = useState<Metric>('E1RM');
  const ex = exercises.data?.find(e => e.id === exerciseId);
  const wk = workouts.data;
  const points = useMemo(() => (ex && wk ? sessionPoints(ex, wk) : []), [ex, wk]);

  if (!exercises.ready || !workouts.ready || !exercises.data || !wk) {
    return exercises.error !== null || workouts.error !== null ? { status: 'error' } : { status: 'loading' };
  }
  if (!ex) return { status: 'notFound' };

  const repsOnly = ex.kind === 'REPS_ONLY';
  // the one series that drives chart, header values and hints
  const values = points.map(p => (repsOnly ? p.bestReps : metric === 'WEIGHT' ? p.maxWeightKg : p.estimatedMax));
  const unit = repsOnly ? 'Wdh.' : 'kg';
  const label = metricLabel(repsOnly, metric);
  const hasChart = values.length >= 2;
  const withoutProgress = sessionsWithoutProgress(values);
  return {
    status: 'ready', exercise: ex, repsOnly, metric, setMetric, metricLabel: label, unit, values,
    dates: points.map(p => p.date),
    latest: values.length ? values[values.length - 1] : null,
    best: values.length ? Math.max(...values) : null,
    hasChart, withoutProgress,
    stagnating: hasChart && withoutProgress >= STAGNATION_THRESHOLD,
    newBest: hasChart && withoutProgress === 0,
    description: hasChart
      ? `Verlauf ${ex.name}, ${label}, ${values.length} Trainings, von ${formatValue(values[0])} bis ${formatValue(values[values.length - 1])} ${unit}`
      : '',
  };
}
