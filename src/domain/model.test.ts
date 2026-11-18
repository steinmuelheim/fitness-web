import { describe, expect, it } from 'vitest';
import { EPOCH, GROUP_META, MUSCLE_GROUPS, SECTION_LABEL, defaultSettings } from './model';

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
