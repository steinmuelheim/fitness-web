import { describe, expect, it } from 'vitest';
import type { Exercise, LoggedSet, Workout } from './model';
import { beatsBest, bestsByWeight, isRecord, sessionPoints, sessionsWithoutProgress } from './records';

const T = '2026-01-01T00:00:00.000Z';
const bench: Exercise = { id: 'bench', name: 'Bankdrücken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T };
const pullups: Exercise = { id: 'pu', name: 'Klimmzüge', group: 'BACK', kind: 'REPS_ONLY', archived: false, updatedAt: T };
let n = 0;
const set = (weightKg: number | null, reps: number, done = true, exerciseId = 'bench'): LoggedSet =>
  ({ id: `s${n++}`, exerciseId, weightKg, reps, done });
const workout = (date: string, sets: LoggedSet[], startedAt = T): Workout => ({
  id: `w${n++}`, date, startedAt, finishedAt: null, exerciseOrder: [], sets, quick: null, updatedAt: T,
});

describe('isRecord', () => {
  it('first ever set is not a record', () => expect(isRecord(bench, [], set(80, 5))).toBe(false));
  it('heavier than ever', () => expect(isRecord(bench, [set(80, 5)], set(85, 1))).toBe(true));
  it('more reps at known weight', () => expect(isRecord(bench, [set(80, 5)], set(80, 6))).toBe(true));
  it('same reps same weight', () => expect(isRecord(bench, [set(80, 5)], set(80, 5))).toBe(false));
  it('lighter weight fewer reps', () => expect(isRecord(bench, [set(80, 5)], set(70, 4))).toBe(false));
  it('lighter weight with more reps at unseen weight is not a record', () =>
    expect(isRecord(bench, [set(80, 5)], set(70, 9))).toBe(false));
  it('reps only: higher reps', () => {
    const earlier = [set(null, 10, true, 'pu')];
    expect(isRecord(pullups, earlier, set(null, 11, true, 'pu'))).toBe(true);
    expect(isRecord(pullups, earlier, set(null, 10, true, 'pu'))).toBe(false);
  });
  it('null weight candidate on weighted exercise is never a record', () =>
    expect(isRecord(bench, [set(80, 5)], set(null, 50))).toBe(false));
  it('undone earlier sets are ignored', () =>
    expect(isRecord(bench, [set(100, 5, false)], set(80, 5))).toBe(false));
  it('handles 82.5', () => {
    expect(isRecord(bench, [set(82.5, 5)], set(82.5, 6))).toBe(true);
    expect(isRecord(bench, [set(80, 5)], set(82.5, 1))).toBe(true);
    expect(isRecord(bench, [set(82.5, 5)], set(82.5, 5))).toBe(false);
  });
});

describe('bestsByWeight', () => {
  it('ignores undone sets and other exercises; quick entries contribute nothing', () => {
    const w = workout('2026-01-01', [set(80, 5), set(100, 5, false), set(80, 3, true, 'other')]);
    const quick: Workout = { ...workout('2026-01-02', []), quick: { groups: ['CHEST'], note: null } };
    expect(bestsByWeight(bench, [w, quick])).toEqual([{ weightKg: 80, reps: 5, date: '2026-01-01' }]);
    expect(sessionPoints(bench, [w, quick])).toHaveLength(1);
  });
  it('deleting the record set makes best fall back', () => {
    const heavy = set(85, 1);
    const w1 = workout('2026-01-01', [set(80, 5)]);
    const w2 = workout('2026-01-08', [heavy]);
    expect(bestsByWeight(bench, [w1, w2])[0].weightKg).toBe(85);
    const w2b = { ...w2, sets: w2.sets.filter((s) => s !== heavy) };
    expect(bestsByWeight(bench, [w1, w2b])[0]).toEqual({ weightKg: 80, reps: 5, date: '2026-01-01' });
  });
  it('reps only: one entry, earliest date wins ties', () => {
    const w1 = workout('2026-01-01', [set(null, 8, true, 'pu')]);
    const w2 = workout('2026-01-05', [set(null, 12, true, 'pu')]);
    const w3 = workout('2026-01-09', [set(null, 12, true, 'pu')]);
    expect(bestsByWeight(pullups, [w3, w1, w2])).toEqual([{ weightKg: 0, reps: 12, date: '2026-01-05' }]);
    expect(bestsByWeight(pullups, [])).toEqual([]);
  });
  it('multiple weights sorted descending, including 82.5', () => {
    const w = workout('2026-01-01', [set(60, 10), set(82.5, 3), set(80, 5), set(80, 7)]);
    expect(bestsByWeight(bench, [w])).toEqual([
      { weightKg: 82.5, reps: 3, date: '2026-01-01' },
      { weightKg: 80, reps: 7, date: '2026-01-01' },
      { weightKg: 60, reps: 10, date: '2026-01-01' },
    ]);
  });
  it('same date tie broken by startedAt', () => {
    const late = workout('2026-01-01', [set(80, 5)], '2026-01-01T18:00:00.000Z');
    const early = workout('2026-01-01', [set(80, 5)], '2026-01-01T08:00:00.000Z');
    const other = workout('2026-01-02', [set(80, 5)]);
    expect(bestsByWeight(bench, [other, late, early])).toEqual([{ weightKg: 80, reps: 5, date: '2026-01-01' }]);
    // a higher-rep set in the later same-day workout still wins
    const later = workout('2026-01-01', [set(80, 6)], '2026-01-01T19:00:00.000Z');
    expect(bestsByWeight(bench, [later, early])[0].reps).toBe(6);
  });
  it('null-weight sets are skipped for weighted exercises', () => {
    const w = workout('2026-01-01', [set(null, 20), set(80, 5)]);
    expect(bestsByWeight(bench, [w])).toEqual([{ weightKg: 80, reps: 5, date: '2026-01-01' }]);
  });
});

describe('sessionPoints', () => {
  it('sorted and aggregated', () => {
    const w2 = workout('2026-01-08', [set(80, 5), set(60, 10)]);
    const w1 = workout('2026-01-01', [set(70, 8)]);
    const empty = workout('2026-01-04', [set(50, 5, true, 'other')]);
    const pts = sessionPoints(bench, [w2, empty, w1]);
    expect(pts.map((p) => p.date)).toEqual(['2026-01-01', '2026-01-08']);
    expect(pts[1].maxWeightKg).toBe(80);
    expect(pts[1].bestReps).toBe(10);
    const ro = sessionPoints(pullups, [workout('2026-01-01', [set(null, 9, true, 'pu')])]);
    expect(ro).toEqual([{ date: '2026-01-01', maxWeightKg: 0, bestReps: 9, repsAtMaxWeight: 9 }]);
  });
  it('repsAtMaxWeight: reps of the heaviest set, ties -> more reps', () => {
    const w = workout('2026-01-01', [set(80, 5), set(80, 7), set(60, 15), set(null, 30)]);
    expect(sessionPoints(bench, [w])[0].repsAtMaxWeight).toBe(7);
    expect(sessionPoints(bench, [w])[0].bestReps).toBe(15);
    expect(sessionPoints(bench, [workout('2026-01-01', [set(85, 2), set(80, 9)])])[0].repsAtMaxWeight).toBe(2);
  });
  it('same date ordered by startedAt', () => {
    const a = workout('2026-01-01', [set(70, 5)], '2026-01-01T18:00:00.000Z');
    const b = workout('2026-01-01', [set(90, 5)], '2026-01-01T08:00:00.000Z');
    expect(sessionPoints(bench, [a, b]).map((p) => p.maxWeightKg)).toEqual([90, 70]);
  });
  it('null-weight sets skipped for weighted exercises (not treated as 0)', () => {
    const only = workout('2026-01-01', [set(null, 20)]);
    expect(sessionPoints(bench, [only])).toEqual([]);
    const mixed = workout('2026-01-02', [set(null, 30), set(82.5, 4)]);
    const [p] = sessionPoints(bench, [mixed]);
    expect(p.maxWeightKg).toBe(82.5);
    expect(p.bestReps).toBe(4);
  });
});

const pt = (maxWeightKg: number, repsAtMaxWeight: number) => ({ maxWeightKg, repsAtMaxWeight });
describe('sessionsWithoutProgress', () => {
  it('counts trailing sessions without higher weight or more reps at equal weight', () => {
    expect(sessionsWithoutProgress([pt(100, 5), pt(102, 5), pt(102, 5), pt(101, 9), pt(100, 9), pt(99, 9)])).toBe(4);
    expect(sessionsWithoutProgress([pt(100, 5), pt(105, 1)])).toBe(0);
    expect(sessionsWithoutProgress([])).toBe(0);
    expect(sessionsWithoutProgress([pt(100, 5)])).toBe(0);
  });
  it('more reps at the same weight is progress', () => {
    expect(sessionsWithoutProgress([3, 4, 5, 6, 7, 8].map(r => pt(100, r)))).toBe(0);
    expect(sessionsWithoutProgress([pt(100, 8), pt(100, 8), pt(100, 7)])).toBe(2);
  });
  it('reps only (weight 0)', () => {
    expect(sessionsWithoutProgress([pt(0, 10), pt(0, 12), pt(0, 11)])).toBe(1);
  });
});

describe('beatsBest', () => {
  const best = { weightKg: 100, reps: 5, date: '2026-01-01' };
  it('weight kinds: heavier or equal weight with more reps', () => {
    expect(beatsBest(bench, set(105, 1), best)).toBe(true);
    expect(beatsBest(bench, set(100, 6), best)).toBe(true);
    expect(beatsBest(bench, set(100, 5), best)).toBe(false);
    expect(beatsBest(bench, set(60, 10), best)).toBe(false);
    expect(beatsBest(bench, set(null, 10), best)).toBe(false);
  });
  it('reps only and no best', () => {
    expect(beatsBest(pullups, set(null, 11, true, 'pu'), { weightKg: 0, reps: 10, date: 'x' })).toBe(true);
    expect(beatsBest(pullups, set(null, 10, true, 'pu'), { weightKg: 0, reps: 10, date: 'x' })).toBe(false);
    expect(beatsBest(bench, set(100, 5), null)).toBe(false);
  });
});
