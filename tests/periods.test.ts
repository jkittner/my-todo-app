import { describe, expect, it } from 'vitest';
import { toDateKey } from '../src/logic/dates';
import {
  currentPeriod,
  hasEarlier,
  hasLater,
  periodLabel,
  periodRange,
  shiftPeriod,
  type Period,
} from '../src/logic/periods';
import { NOW } from './helpers';

const keys = (period: Period, now = NOW) => {
  const { from, to } = periodRange(period, now);
  return [toDateKey(from), toDateKey(to)];
};

describe('periods', () => {
  it('covers the 365 days ending today', () => {
    expect(keys({ kind: 'past' })).toEqual(['2025-10-16', '2026-10-16']);
    // The window has 365 days even when it contains a leap day.
    expect(keys({ kind: 'past' }, new Date(2028, 11, 31, 23, 59))).toEqual(['2028-01-02', '2029-01-01']);
  });

  it('covers whole calendar years and months', () => {
    expect(keys({ kind: 'year', year: 2024 })).toEqual(['2024-01-01', '2025-01-01']);
    expect(keys({ kind: 'month', year: 2026, month: 11 })).toEqual(['2026-12-01', '2027-01-01']);
  });

  it('starts at the period that contains today', () => {
    expect(currentPeriod('past', NOW)).toEqual({ kind: 'past' });
    expect(currentPeriod('year', NOW)).toEqual({ kind: 'year', year: 2026 });
    expect(currentPeriod('month', NOW)).toEqual({ kind: 'month', year: 2026, month: 9 });
  });

  it('steps through years and months, across the new year', () => {
    expect(shiftPeriod({ kind: 'year', year: 2026 }, -1)).toEqual({ kind: 'year', year: 2025 });
    expect(shiftPeriod({ kind: 'month', year: 2026, month: 0 }, -1)).toEqual({ kind: 'month', year: 2025, month: 11 });
    expect(shiftPeriod({ kind: 'month', year: 2025, month: 11 }, 1)).toEqual({ kind: 'month', year: 2026, month: 0 });
  });

  it('knows whether there is anything earlier or later', () => {
    const range = periodRange({ kind: 'year', year: 2026 }, NOW);
    expect(hasEarlier(range, null)).toBe(false);
    expect(hasEarlier(range, new Date(2026, 0, 1))).toBe(false);
    expect(hasEarlier(range, new Date(2025, 11, 31, 23, 59))).toBe(true);
    expect(hasLater(range, NOW)).toBe(false);
    expect(hasLater(periodRange({ kind: 'year', year: 2025 }, NOW), NOW)).toBe(true);
  });

  it('names periods', () => {
    expect(periodLabel({ kind: 'past' })).toBe('the past year');
    expect(periodLabel({ kind: 'year', year: 2025 })).toBe('2025');
    expect(periodLabel({ kind: 'month', year: 2026, month: 2 })).toBe('March 2026');
  });
});
