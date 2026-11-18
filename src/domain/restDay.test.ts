import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import type { LocalDate } from './model';
import { restStatus } from './restDay';

// Week: Mon 2026-11-09 .. Sun 2026-11-15
const mon: LocalDate = '2026-11-09';
const day = (n: number) => addDays(mon, n);
const range = (a: number, b: number) => new Set(Array.from({ length: b - a + 1 }, (_, i) => day(a + i)));

describe('restStatus', () => {
  it('monday nothing trained: zero rest, not at risk', () => {
    expect(restStatus(mon, new Set(), 1)).toEqual({ restDays: 0, required: 1, atRisk: false });
  });
  it('trained Mon-Sat, today Sunday untrained: at risk', () => {
    const s = restStatus(day(6), range(0, 5), 1);
    expect(s.restDays).toBe(0);
    expect(s.atRisk).toBe(true);
  });
  it('rest day already had: ok', () => {
    const s = restStatus(day(4), new Set([day(0), day(2), day(3)]), 1);
    expect(s.restDays).toBe(1);
    expect(s.atRisk).toBe(false);
  });
  it('trained every day so far, Thursday: not at risk', () => {
    const s = restStatus(day(3), range(0, 3), 1);
    expect(s.restDays).toBe(0);
    expect(s.atRisk).toBe(false);
  });
  it('required 0 never at risk', () => {
    expect(restStatus(day(6), range(0, 5), 0).atRisk).toBe(false);
  });
  it('trained on Sunday without rest day: week failed, not at risk', () => {
    const s = restStatus(day(6), range(0, 6), 1);
    expect(s.restDays).toBe(0);
    expect(s.atRisk).toBe(false);
  });
  it('today Saturday trained, Sunday still possible: at risk', () => {
    expect(restStatus(day(5), range(0, 5), 1).atRisk).toBe(true);
  });
  it('today untrained mid-week counts as potential', () => {
    expect(restStatus(day(4), range(0, 3), 1).atRisk).toBe(false);
  });
  it('prior week training ignored', () => {
    const s = restStatus(day(2), new Set([addDays(mon, -1), addDays(mon, -2)]), 1);
    expect(s.restDays).toBe(2);
  });
  it('required 2: at risk when remaining potential equals missing rest days', () => {
    // Mon-Fri trained, today Sat untrained: restDays 0, potential Sat+Sun = 2 <= 2
    const s = restStatus(day(5), range(0, 4), 2);
    expect(s).toEqual({ restDays: 0, required: 2, atRisk: true });
    // one rest day already had, today Sun trained: potential 0 -> failed, not at risk
    expect(restStatus(day(6), new Set([day(0), day(1), day(2), day(3), day(4), day(6)]), 2).atRisk).toBe(false);
    // Thursday, nothing trained: restDays 3 >= 2 -> fine
    expect(restStatus(day(3), new Set(), 2).atRisk).toBe(false);
  });
  it('future-dated entries are ignored', () => {
    const s = restStatus(day(2), new Set([day(3), day(4), day(5)]), 1);
    expect(s.restDays).toBe(2);
    expect(s.atRisk).toBe(false);
    // Sat untrained, Sun (future) trained: Sat+Sun both count as potential (2 <= 2)
    expect(restStatus(day(5), new Set([day(0), day(1), day(2), day(3), day(4), day(6)]), 2).atRisk).toBe(true);
  });
  it('next-week entries are ignored', () => {
    expect(restStatus(day(2), new Set([day(7), day(8)]), 1).restDays).toBe(2);
  });
});
