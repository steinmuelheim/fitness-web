import { describe, expect, it } from 'vitest';
import { EPOCH, GROUP_META, MUSCLE_GROUPS, SECTION_LABEL, defaultSettings, newestRunning, type Workout } from './model';

describe('model', () => {
  it('defaultSettings_haveSpecValues', () => {
    const s = defaultSettings();
    expect(Object.keys(s.groups)).toHaveLength(9);
    for (const g of MUSCLE_GROUPS) expect(s.groups[g]).toEqual({ goalPerWeek: 2, minPauseDays: 1 });
    expect(s.minSetsPerDay).toBe(3);
    expect(s.minRestDaysPerWeek).toBe(1);
    expect(s.updatedAt).toBe(EPOCH);
    expect(EPOCH).toBe('1970-01-01T00:00:00.000Z');
  });

  it('defaultSettings returns independent objects', () => {
    const a = defaultSettings();
    a.groups.CHEST.goalPerWeek = 5;
    expect(defaultSettings().groups.CHEST.goalPerWeek).toBe(2);
  });

  it('group order and labels', () => {
    expect([...MUSCLE_GROUPS]).toEqual(['CHEST', 'SHOULDER', 'TRICEPS', 'BACK', 'BICEPS', 'NECK', 'LEGS', 'CALVES', 'ABS']);
    expect(MUSCLE_GROUPS.map((g) => GROUP_META[g].label)).toEqual(
      ['Brust', 'Schulter', 'Trizeps', 'Rücken', 'Bizeps', 'Nacken', 'Beine', 'Waden', 'Bauch']);
  });

  it('sections_matchSpec', () => {
    const sec = (s: string) => MUSCLE_GROUPS.filter((g) => GROUP_META[g].section === s);
    expect(sec('PUSH')).toEqual(['CHEST', 'SHOULDER', 'TRICEPS']);
    expect(sec('PULL')).toEqual(['BACK', 'BICEPS', 'NECK']);
    expect(sec('LEGS_CORE')).toEqual(['LEGS', 'CALVES', 'ABS']);
    expect(SECTION_LABEL).toEqual({ PUSH: 'Push', PULL: 'Pull', LEGS_CORE: 'Beine & Core' });
  });
});

describe('newestRunning', () => {
  const w = (id: string, startedAt: string, finishedAt: string | null = null): Workout =>
    ({ id, date: startedAt.slice(0, 10), startedAt, finishedAt, exerciseOrder: [], sets: [], quick: null, updatedAt: startedAt });
  it('newestRunning_latestStartThenSmallestId_ignoresFinished', () => {
    const a = w('a', '2026-11-10T10:00:00.000Z');
    const b = w('b', '2026-11-11T10:00:00.000Z');
    const fin = w('f', '2026-11-12T10:00:00.000Z', '2026-11-12T11:00:00.000Z');
    expect(newestRunning([a, b, fin])).toBe(b);
    expect(newestRunning([b, a])).toBe(b);
    const b2 = w('a2', '2026-11-11T10:00:00.000Z');
    expect(newestRunning([b, b2])).toBe(b2);
    expect(newestRunning([b2, b])).toBe(b2);
    expect(newestRunning([fin])).toBeNull();
  });
});
