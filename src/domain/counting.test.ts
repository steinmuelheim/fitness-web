import { describe, expect, it } from 'vitest';
import type { Exercise, LocalDate, LoggedSet, MuscleGroup, QuickEntry, Workout } from './model';
import { addDays } from './dates';
import { anyTrainingDays, doneSetsOn, trainedDays } from './counting';

const T = '2026-11-04T10:00:00.000Z';
const ex = (id: string, group: MuscleGroup, archived = false): Exercise =>
  ({ id, name: id, group, kind: 'WEIGHT_REPS', archived, updatedAt: T });
const exercises = new Map<string, Exercise>(
  [ex('bench', 'CHEST'), ex('fly', 'CHEST'), ex('row', 'BACK'), ex('old', 'CHEST', true)].map((e) => [e.id, e]),
);
const d4: LocalDate = '2026-11-04';

let n = 0;
const set = (exerciseId: string, done = true): LoggedSet => ({ id: `s${n++}`, exerciseId, weightKg: 50, reps: 8, done });
const workout = (
  id: string, date: LocalDate, sets: LoggedSet[],
  opts: { quick?: QuickEntry | null; startedAt?: string; finishedAt?: string | null } = {},
): Workout => ({
  id, date, startedAt: opts.startedAt ?? T,
  finishedAt: opts.finishedAt === undefined ? '2026-11-04T11:00:00.000Z' : opts.finishedAt,
  exerciseOrder: [...new Set(sets.map((s) => s.exerciseId))], sets, quick: opts.quick ?? null, updatedAt: T,
});
const has = (m: Map<MuscleGroup, Set<LocalDate>>, g: MuscleGroup, d: LocalDate) => m.get(g)?.has(d) ?? false;

describe('counting', () => {
  it('twoWorkoutsSameDay_poolSets', () => {
    const w1 = workout('a', d4, [set('bench'), set('bench')]);
    const w2 = workout('b', d4, [set('bench'), set('bench')]);
    expect(has(trainedDays([w1, w2], exercises, 3), 'CHEST', d4)).toBe(true);
  });

  it('undoneSets_dontCount', () => {
    const w = workout('a', d4, [set('bench'), set('bench'), set('bench', false)]);
    expect(has(trainedDays([w], exercises, 3), 'CHEST', d4)).toBe(false);
  });

  it('exerciseGroupDecidesCount', () => {
    const w = workout('a', d4, [set('bench'), set('fly'), set('row'), set('row'), set('row')]);
    const result = trainedDays([w], exercises, 3);
    expect(has(result, 'CHEST', d4)).toBe(false);
    expect(has(result, 'BACK', d4)).toBe(true);
    expect(doneSetsOn(d4, [w], exercises)).toEqual(new Map([['CHEST', 2], ['BACK', 3]]));
    const w2 = workout('b', d4, [set('bench'), set('fly'), set('bench')]);
    expect(has(trainedDays([w2], exercises, 3), 'CHEST', d4)).toBe(true);
  });

  it('quickEntry_countsRegardlessOfSets', () => {
    const w = workout('q', d4, [], { quick: { groups: ['LEGS', 'ABS'], note: null } });
    const result = trainedDays([w], exercises, 3);
    expect(has(result, 'LEGS', d4)).toBe(true);
    expect(has(result, 'ABS', d4)).toBe(true);
    expect(doneSetsOn(d4, [w], exercises).size).toBe(0);
  });

  it('workoutAcrossMidnight_belongsToStartDate', () => {
    const w = workout('m', d4, [set('bench'), set('bench'), set('bench')], {
      startedAt: '2026-11-04T23:30:00.000Z', finishedAt: '2026-11-05T00:20:00.000Z',
    });
    expect(trainedDays([w], exercises, 3).get('CHEST')).toEqual(new Set([d4]));
    expect(doneSetsOn(addDays(d4, 1), [w], exercises).size).toBe(0);
  });

  it('archivedExerciseStillCounts', () => {
    const w = workout('a', d4, [set('old'), set('old'), set('old')]);
    expect(has(trainedDays([w], exercises, 3), 'CHEST', d4)).toBe(true);
  });

  it('runningWorkoutCounts_unknownExerciseIgnored', () => {
    const w = workout('r', d4, [set('bench'), set('bench'), set('bench'), set('ghost')], { finishedAt: null });
    expect(doneSetsOn(d4, [w], exercises)).toEqual(new Map([['CHEST', 3]]));
    expect(has(trainedDays([w], exercises, 3), 'CHEST', d4)).toBe(true);
  });
});

describe('anyTrainingDays', () => {
  const mon = '2026-11-09', tue = '2026-11-10', wed = '2026-11-11';
  const quick = (id: string, date: LocalDate, ...groups: MuscleGroup[]) => workout(id, date, [], { quick: { groups, note: null } });

  it('restDays_dayWithTwoSetsOfTwoGroupsIsATrainingDay', () => {
    const w = workout('w', mon, [set('bench'), set('bench'), set('row'), set('row')]);
    expect(anyTrainingDays([w])).toEqual(new Set([mon]));
    expect(trainedDays([w], exercises, 3).size).toBe(0);
  });

  it('restDays_dayWithOnlyUntickedSetIsNotATrainingDay', () => {
    const ws = [
      workout('w1', mon, [set('bench')]),
      workout('w2', tue, [set('bench', false), set('bench', false), set('bench', false)]),
      workout('w3', wed, [set('bench')]),
    ];
    expect(anyTrainingDays(ws)).toEqual(new Set([mon, wed]));
  });

  it('restDays_quickEntryDayIsATrainingDay', () => {
    const ws = [quick('q1', mon, 'CHEST'), quick('q2', tue, 'LEGS'), quick('q3', wed, 'BACK', 'ABS')];
    expect(anyTrainingDays(ws)).toEqual(new Set([mon, tue, wed]));
  });

  it('restDays_quickEntryWithoutGroupsDoesNotCount', () => {
    expect(anyTrainingDays([quick('q', mon)]).size).toBe(0);
  });

  it('restDays_unknownExerciseWithDoneSetStillCountsAsTraining', () => {
    const ws = [mon, tue, wed].map((d, i) => workout(`w${i}`, d, [set('ghost')]));
    expect(anyTrainingDays(ws)).toEqual(new Set([mon, tue, wed]));
  });

  it('restDays_runningWorkoutWithDoneSetCounts', () => {
    const ws = [workout('w1', mon, [set('bench')]), workout('w2', tue, [set('bench')], { finishedAt: null })];
    expect(anyTrainingDays(ws)).toEqual(new Set([mon, tue]));
  });
});
