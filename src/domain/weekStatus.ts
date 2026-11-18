import type { Exercise, LocalDate, MuscleGroup, Settings, Workout } from './model';
import { MUSCLE_GROUPS } from './model';
import { addDays, weekStart } from './dates';
import { doneSetsOn, trainedDays } from './counting';

export type CardState =
  | { kind: 'done' }
  | { kind: 'inProgress'; setsToday: number; needed: number }
  | { kind: 'pause'; resumeOn: LocalDate }
  | { kind: 'open' };

export interface GroupCard {
  group: MuscleGroup;
  daysThisWeek: number;
  goal: number;
  state: CardState;
}

/** Priority: done > inProgress > pause > open. All nine groups, in MUSCLE_GROUPS order. */
export function weekCards(
  today: LocalDate,
  workouts: Workout[],
  exercises: Map<string, Exercise>,
  settings: Settings,
): GroupCard[] {
  const trained = trainedDays(workouts, exercises, settings.minSetsPerDay);
  const setsToday = doneSetsOn(today, workouts, exercises);
  const monday = weekStart(today);
  const needed = settings.minSetsPerDay;
  return MUSCLE_GROUPS.map((group) => {
    const { goalPerWeek: goal, minPauseDays } = settings.groups[group];
    // ISO dates compare lexicographically
    const days = [...(trained.get(group) ?? [])].filter((d) => d <= today);
    const daysThisWeek = days.filter((d) => d >= monday).length;
    const todaySets = setsToday.get(group) ?? 0;
    const last = days.reduce<LocalDate | null>((m, d) => (m === null || d > m ? d : m), null);
    const resumeOn = last === null ? null : addDays(last, minPauseDays + 1);
    let state: CardState;
    if (daysThisWeek >= goal) state = { kind: 'done' };
    else if (todaySets >= 1 && todaySets < needed) state = { kind: 'inProgress', setsToday: todaySets, needed };
    else if (resumeOn !== null && today < resumeOn) state = { kind: 'pause', resumeOn };
    else state = { kind: 'open' };
    return { group, daysThisWeek, goal, state };
  });
}
