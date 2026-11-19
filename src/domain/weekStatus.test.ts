import { describe, expect, it } from 'vitest';
import type { Exercise, GroupSettings, LocalDate, MuscleGroup, Settings, Workout } from './model';
import { MUSCLE_GROUPS, defaultSettings } from './model';
import { weekStart } from './dates';
import { weekCards } from './weekStatus';

const T = '2026-11-04T10:00:00.000Z';
const exercises = new Map<string, Exercise>([
  ['bench', { id: 'bench', name: 'Bankdrücken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T }],
]);

const quick = (day: LocalDate, ...groups: MuscleGroup[]): Workout => ({
  id: `q${day}`, date: day, startedAt: T, finishedAt: T, exerciseOrder: [], sets: [],
  quick: { groups, note: null }, updatedAt: T,
});
const setsWorkout = (day: LocalDate, count: number): Workout => ({
  id: `w${day}`, date: day, startedAt: T, finishedAt: null, exerciseOrder: ['bench'],
  sets: Array.from({ length: count }, (_, i) => ({ id: `s${day}${i}`, exerciseId: 'bench', weightKg: 50, reps: 8, done: true })),
  quick: null, updatedAt: T,
});
const withChest = (patch: Partial<GroupSettings>): Settings => {
  const s = defaultSettings();
  s.groups.CHEST = { ...s.groups.CHEST, ...patch };
  return s;
};
const chest = (today: LocalDate, workouts: Workout[], settings: Settings = defaultSettings()) =>
  weekCards(today, workouts, exercises, settings).find((c) => c.group === 'CHEST')!;

describe('weekCards', () => {
  it('weekStart_isMonday', () => {
    expect(weekStart('2026-11-11')).toBe('2026-11-09');
    expect(weekStart('2026-11-15')).toBe('2026-11-09');
  });

  it('goalReached_isDone', () => {
    const card = chest('2026-11-12', [quick('2026-11-09', 'CHEST'), quick('2026-11-10', 'CHEST')]);
    expect(card.daysThisWeek).toBe(2);
    expect(card.goal).toBe(2);
    expect(card.state).toEqual({ kind: 'done' });
  });

  it('todayTwoOfThreeSets_inProgress', () => {
    expect(chest('2026-11-11', [setsWorkout('2026-11-11', 2)]).state)
      .toEqual({ kind: 'inProgress', setsToday: 2, needed: 3 });
  });

  it('trainedYesterday_pauseUntilThursday', () => {
    const w = [quick('2026-11-10', 'CHEST')];
    expect(chest('2026-11-11', w).state).toEqual({ kind: 'pause', resumeOn: '2026-11-12' });
    expect(chest('2026-11-12', w).state).toEqual({ kind: 'open' });
  });

  it('pauseCrossesWeekBoundary', () => {
    const w = [quick('2026-11-15', 'CHEST')];
    const monday = chest('2026-11-16', w);
    expect(monday.daysThisWeek).toBe(0);
    expect(monday.state).toEqual({ kind: 'pause', resumeOn: '2026-11-17' });
    expect(chest('2026-11-17', w).state).toEqual({ kind: 'open' });
  });

  it('doneBeatsPause', () => {
    const card = chest('2026-11-11', [quick('2026-11-09', 'CHEST'), quick('2026-11-10', 'CHEST')]);
    expect(card.state).toEqual({ kind: 'done' });
  });

  it('noTraining_open', () => {
    const cards = weekCards('2026-11-11', [], exercises, defaultSettings());
    expect(cards.map((c) => c.group)).toEqual([...MUSCLE_GROUPS]);
    expect(cards.every((c) => c.state.kind === 'open' && c.daysThisWeek === 0)).toBe(true);
  });

  it('goalZero_isDone', () => {
    const card = chest('2026-11-11', [], withChest({ goalPerWeek: 0 }));
    expect(card.state).toEqual({ kind: 'done' });
    expect(card.daysThisWeek).toBe(0);
  });

  it('inProgressBeatsPause_withPriorDayTraining', () => {
    const card = chest('2026-11-11', [quick('2026-11-10', 'CHEST'), setsWorkout('2026-11-11', 1)]);
    expect(card.daysThisWeek).toBe(1);
    expect(card.state).toEqual({ kind: 'inProgress', setsToday: 1, needed: 3 });
  });

  it('minPauseZero_resumesNextDay', () => {
    const s = withChest({ minPauseDays: 0 });
    const w = [quick('2026-11-10', 'CHEST')];
    expect(chest('2026-11-10', w, s).state).toEqual({ kind: 'pause', resumeOn: '2026-11-11' });
    expect(chest('2026-11-11', w, s).state).toEqual({ kind: 'open' });
  });

  it('futureDatedWorkouts_ignored', () => {
    const card = chest('2026-11-11', [quick('2026-11-12', 'CHEST'), quick('2026-11-13', 'CHEST')]);
    expect(card.daysThisWeek).toBe(0);
    expect(card.state).toEqual({ kind: 'open' });
  });

  it('trainedToday_pausesUntilDayAfterNext', () => {
    const card = chest('2026-11-11', [quick('2026-11-11', 'CHEST')]);
    expect(card.daysThisWeek).toBe(1);
    expect(card.state).toEqual({ kind: 'pause', resumeOn: '2026-11-13' });
  });

  it('allNineGroupsReturnedInOrder', () => {
    const cards = weekCards('2026-11-11', [quick('2026-11-10', 'BACK')], exercises, defaultSettings());
    expect(cards).toHaveLength(9);
    expect(cards.map((c) => c.group)).toEqual([...MUSCLE_GROUPS]);
  });

  it('inProgress_boundary_neededVsNeededMinusOne_customMinSets', () => {
    const settings = { ...defaultSettings(), minSetsPerDay: 5 };
    const today = '2026-11-12';
    expect(chest(today, [setsWorkout(today, 1)], settings).state).toEqual({ kind: 'inProgress', setsToday: 1, needed: 5 });
    expect(chest(today, [setsWorkout(today, 4)], settings).state).toEqual({ kind: 'inProgress', setsToday: 4, needed: 5 });
    // exactly `needed` sets: the day counts as trained, no longer "in progress" (pause starts)
    const atNeeded = chest(today, [setsWorkout(today, 5)], settings);
    expect(atNeeded.state.kind).toBe('pause');
    expect(atNeeded.daysThisWeek).toBe(1);
    expect(chest(today, [], settings).state).toEqual({ kind: 'open' });
    // default minSetsPerDay 3: 2 in progress, 3 not
    expect(chest(today, [setsWorkout(today, 2)]).state).toEqual({ kind: 'inProgress', setsToday: 2, needed: 3 });
    expect(chest(today, [setsWorkout(today, 3)]).state.kind).toBe('pause');
  });
});

