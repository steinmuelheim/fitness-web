import { describe, expect, it } from 'vitest';
import type { LoggedSet, Workout } from '../../domain/model';
import {
  acceptRepsText, acceptWeightText, lastTimeLine, lastTimeSets, parseReps, parseWeight, prefill,
} from './prefill';

const set = (id: string, ex: string, w: number | null, reps: number, done = true): LoggedSet =>
  ({ id, exerciseId: ex, weightKg: w, reps, done });
const T = (h: number) => `2026-11-10T${String(h).padStart(2, '0')}:00:00.000Z`;
const wo = (id: string, date: string, startedAt: string, sets: LoggedSet[], finished = true): Workout => ({
  id, date, startedAt, finishedAt: finished ? startedAt : null,
  exerciseOrder: [...new Set(sets.map(s => s.exerciseId))], sets, quick: null, updatedAt: startedAt,
});

describe('prefill', () => {
  it('prefill_prefersPreviousSetInSession', () => {
    expect(prefill(set('a', 'b', 82.5, 4), set('b', 'b', 80, 5))).toEqual({ weightKg: 82.5, reps: 4 });
    expect(prefill(set('c', 'b', 80, 5, false), null)).toEqual({ weightKg: 80, reps: 5 });
  });

  it('prefill_fallsBackToLastTime', () => {
    expect(prefill(null, set('b', 'b', 80, 5))).toEqual({ weightKg: 80, reps: 5 });
    expect(prefill(null, null)).toEqual({ weightKg: null, reps: 0 });
  });

  it('lastTimeSets_usesMostRecentFinishedWithSets_excludesRunning', () => {
    const ws = [
      wo('w1', '2026-11-01', T(10), [set('a', 'bench', 70, 8)]),
      wo('w2', '2026-11-08', T(10), [set('b', 'bench', 80, 5), set('c', 'bench', 80, 4, false)]),
      wo('w2b', '2026-11-08', T(9), [set('b2', 'bench', 99, 1)]), // same day, earlier start
      wo('w3', '2026-11-10', T(10), [set('d', 'dips', null, 20), set('d2', 'bench', 1, 1, false)]),
      wo('run', '2026-11-12', T(10), [set('r', 'bench', 100, 1)], false),
    ];
    expect(lastTimeSets('bench', ws).map(s => s.id)).toEqual(['b']);
    expect(lastTimeSets('dips', ws).map(s => s.id)).toEqual(['d']);
    expect(lastTimeSets('nothing', ws)).toEqual([]);
    // order of the input list is irrelevant
    expect(lastTimeSets('bench', [...ws].reverse()).map(s => s.id)).toEqual(['b']);
  });

  it('lastTimeSets_before_onlyEarlierWorkouts', () => {
    const ws = [
      wo('w1', '2026-11-01', T(10), [set('a', 'bench', 70, 8)]),
      wo('w2', '2026-11-08', T(9), [set('b', 'bench', 80, 5)]),
      wo('edited', '2026-11-08', T(10), [set('e', 'bench', 90, 5)]),
      wo('w3', '2026-11-08', T(11), [set('c', 'bench', 85, 5)]),
      wo('w4', '2026-11-10', T(8), [set('d', 'bench', 95, 5)]),
    ];
    expect(lastTimeSets('bench', ws, { date: '2026-11-08', startedAt: T(10) }).map(s => s.id)).toEqual(['b']);
    expect(lastTimeSets('bench', ws, { date: '2026-11-01', startedAt: T(10) })).toEqual([]);
  });

  it('lastTimeLine_formats', () => {
    const sets = [set('a', 'b', 80, 5), set('b', 'b', 80, 5), set('c', 'b', 82.5, 4)];
    expect(lastTimeLine(sets, 'WEIGHT_REPS')).toBe('80 kg × 5 · 80 × 5 · 82,5 × 4');
    expect(lastTimeLine([set('x', 'd', null, 25), set('y', 'd', null, 22), set('z', 'd', null, 20)], 'REPS_ONLY'))
      .toBe('25 · 22 · 20 Wdh.');
    expect(lastTimeLine([], 'WEIGHT_REPS')).toBe('Noch kein Training');
    expect(lastTimeLine([], 'REPS_ONLY')).toBe('Noch kein Training');
    expect(lastTimeLine([set('n', 'b', null, 5)], 'WEIGHT_REPS')).toBe('– kg × 5');
  });

  it('lastTimeLine_showsDoneSetsOnly', () => {
    const ws = [
      wo('old', '2026-11-05', T(10), [
        set('a', 'bench', 80, 5), set('b', 'bench', 80, 5), set('c', 'bench', 82.5, 4), set('d', 'bench', 90, 1, false),
        set('e', 'dips', null, 25), set('f', 'dips', null, 22), set('g', 'dips', null, 20),
      ]),
      wo('run', '2026-11-12', T(10), [], false),
    ];
    expect(lastTimeLine(lastTimeSets('bench', ws), 'WEIGHT_REPS')).toBe('80 kg × 5 · 80 × 5 · 82,5 × 4');
    expect(lastTimeLine(lastTimeSets('dips', ws), 'REPS_ONLY')).toBe('25 · 22 · 20 Wdh.');
  });

  it('acceptWeightText_rules', () => {
    for (const t of ['', '8', '82', '82,', '82.', '82,5', '82.5', '82.25', '0,5', '1234']) {
      expect(acceptWeightText(t), t).toBe(true);
    }
    for (const t of ['1.2.3', '.', ',', '.5', '82,555', '1,2,3', '12345', 'a', '8a', '8 0', '-5', '1.,2', ' 8']) {
      expect(acceptWeightText(t), t).toBe(false);
    }
  });

  it('parseWeight_commaAndDot', () => {
    expect(parseWeight('82,5')).toBe(82.5);
    expect(parseWeight('82.5')).toBe(82.5);
    expect(parseWeight('82')).toBe(82);
    expect(parseWeight('82,')).toBe(82);
    expect(parseWeight('0,25')).toBe(0.25);
    expect(parseWeight('')).toBeNull();
    expect(parseWeight('.')).toBeNull();
    expect(parseWeight(',')).toBeNull();
    expect(parseWeight('1.2.3')).toBeNull();
    expect(parseWeight('abc')).toBeNull();
  });

  it('parseReps_rules', () => {
    for (const t of ['', '0', '5', '12', '999']) expect(acceptRepsText(t), t).toBe(true);
    for (const t of ['1000', '1,5', '1.5', '-1', 'a', ' 5']) expect(acceptRepsText(t), t).toBe(false);
    expect(parseReps('12')).toBe(12);
    expect(parseReps('007')).toBe(7);
    expect(parseReps('0')).toBe(0);
    expect(parseReps('')).toBeNull();
    expect(parseReps('1000')).toBeNull();
    expect(parseReps('x')).toBeNull();
  });
});
