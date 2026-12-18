import { addDays } from './dates';

/** A calendar year or month that can be stepped through. */
export type StepPeriod = { kind: 'year'; year: number } | { kind: 'month'; year: number; month: number };
/** What a chart covers: the moving past year, or one calendar year or month. */
export type Period = { kind: 'past' } | StepPeriod;
export type PeriodKind = Period['kind'];

/** Days from `from` up to, but not including, `to` (both local midnights). */
export interface Range {
  from: Date;
  to: Date;
}

export const PAST_DAYS = 365;

/** The period of the given kind that contains `now`. */
export function currentPeriod(kind: PeriodKind, now: Date): Period {
  if (kind === 'past') return { kind };
  if (kind === 'year') return { kind, year: now.getFullYear() };
  return { kind, year: now.getFullYear(), month: now.getMonth() };
}

/** The days a period covers; the past year is the 365 days ending today. */
export function periodRange(period: Period, now: Date): Range {
  if (period.kind === 'past') {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return { from: addDays(tomorrow, -PAST_DAYS), to: tomorrow };
  }
  if (period.kind === 'year') return { from: new Date(period.year, 0, 1), to: new Date(period.year + 1, 0, 1) };
  return { from: new Date(period.year, period.month, 1), to: new Date(period.year, period.month + 1, 1) };
}

export function shiftPeriod(period: StepPeriod, n: number): StepPeriod {
  if (period.kind === 'year') return { kind: 'year', year: period.year + n };
  const d = new Date(period.year, period.month + n, 1);
  return { kind: 'month', year: d.getFullYear(), month: d.getMonth() };
}

/** Whether anything from `first` (the earliest moment with data) on lies before the range. */
export const hasEarlier = (range: Range, first: Date | null) => first !== null && first < range.from;

/** Whether the range ends before today, so there is a later one to step to. */
export const hasLater = (range: Range, now: Date) => range.to <= now;

/** "the past year", "2025" or "March 2026". */
export function periodLabel(period: Period): string {
  if (period.kind === 'past') return 'the past year';
  if (period.kind === 'year') return String(period.year);
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(
    new Date(period.year, period.month, 1),
  );
}
