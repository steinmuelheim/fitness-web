import { describe, expect, it } from 'vitest';
import { addDays, dayDiff, formatDate, formatShortDate, formatWeight, parseDate, todayLocal, weekdayShort, weekStart } from './dates';

describe('dates', () => {
  it('weekStart_isMonday', () => {
    expect(weekStart('2026-11-11')).toBe('2026-11-09');
    expect(weekStart('2026-11-15')).toBe('2026-11-09'); // Sunday
    expect(weekStart('2026-11-09')).toBe('2026-11-09');
    expect(weekStart('2026-11-16')).toBe('2026-11-16');
  });

  it('addDays_crossesMonthAndDst', () => {
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-11-11', -11)).toBe('2026-10-31');
    expect(addDays('2026-11-11', 0)).toBe('2026-11-11');
  });

  it('addDays handles year boundary and leap day', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('dayDiff is b - a and DST-safe', () => {
    expect(dayDiff('2026-11-09', '2026-11-11')).toBe(2);
    expect(dayDiff('2026-11-11', '2026-11-09')).toBe(-2);
    expect(dayDiff('2026-11-11', '2026-11-11')).toBe(0);
    expect(dayDiff('2026-03-28', '2026-03-30')).toBe(2); // Berlin spring forward
    expect(dayDiff('2026-10-24', '2026-10-26')).toBe(2); // Berlin fall back
    expect(dayDiff('2026-03-07', '2026-03-09')).toBe(2); // New York spring forward
    expect(dayDiff('2026-10-31', '2026-11-02')).toBe(2); // New York fall back
    expect(dayDiff('2026-12-31', '2027-01-01')).toBe(1);
    expect(dayDiff('2026-01-01', '2027-01-01')).toBe(365);
    expect(dayDiff('2028-01-01', '2029-01-01')).toBe(366);
  });

  it('parseDate/formatDate roundtrip in local time', () => {
    const dt = parseDate('2026-11-04');
    expect(dt.getFullYear()).toBe(2026);
    expect(dt.getMonth()).toBe(10);
    expect(dt.getDate()).toBe(4);
    expect(formatDate(dt)).toBe('2026-11-04');
    expect(formatDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('todayLocal uses local components', () => {
    expect(todayLocal(new Date(2026, 10, 18, 0, 5))).toBe('2026-11-18');
    expect(todayLocal(new Date(2026, 10, 18, 23, 59, 59))).toBe('2026-11-18');
    expect(todayLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('weekdayShort is fixed German', () => {
    expect(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'].map(weekdayShort))
      .toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
  });

  it('formatShortDate_fixedGerman', () => {
    expect(formatShortDate('2026-11-04')).toBe('Mi 04.11.2026');
    expect(formatShortDate('2026-11-11')).toBe('Mi 11.11.2026');
  });

  it('formatWeight_commaNoTrailingZero', () => {
    expect(formatWeight(82.5)).toBe('82,5');
    expect(formatWeight(80)).toBe('80');
    expect(formatWeight(0)).toBe('0');
    expect(formatWeight(80.25)).toBe('80,25');
  });
});
