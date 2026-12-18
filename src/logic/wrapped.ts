import type { Task } from '../model/task';
import { addDays, msBetween, parseDateKey, toDateKey } from './dates';
import { periodRange, type Range } from './periods';
import {
  categoryCounts,
  durationMs,
  finishedByHour,
  finishedIn,
  finishedPerDay,
  finishedTasks,
  median,
  NO_CATEGORY,
  skippedProgress,
  taskStats,
  type Finished,
} from './stats';

/** Below this many finished tasks, habits such as a favourite hour would be chance. */
export const MIN_FOR_HABITS = 10;
const TOP_TOPICS = 5;

export interface Count {
  label: string;
  count: number;
}

export interface Habit {
  name: string;
  /** The name as it reads in "You are …". */
  phrase: string;
  /** The figure that earned it. */
  reason: string;
}

export interface FameEntry {
  title: string;
  /** A duration in milliseconds, or the number of reschedules. */
  value: number;
}

export interface Change {
  before: number;
  now: number;
}

export interface LastYear {
  finished: Change;
  /** Share finished by the final due date, 0 to 1. */
  onTime: Change;
  /** Median time from creating to finishing a task. */
  medianMs: Change;
  /** Date key of the first task, when the board only started during the span compared with. */
  boardStart: string | null;
}

export interface Wrapped {
  year: number;
  /** The year is not over yet. */
  running: boolean;
  finished: number;
  /** Days with at least one finished task. */
  days: number;
  bestDay: { key: string; count: number };
  /** Finished tasks per month, January first. */
  months: number[];
  bestMonth: number;
  streak: number;
  /** `weekday` is 0 for Monday. */
  rhythm: { hours: number[]; hour: number; weekday: number } | null;
  topics: { categories: Count[]; tags: Count[] } | null;
  fame: { longest: FameEntry | null; fastest: FameEntry | null; moved: FameEntry | null } | null;
  /** Shares from 0 to 1, against the first and the final due date. */
  deadlines: { first: number; final: number; changes: number; movedTasks: number };
  habit: Habit | null;
  lastYear: LastYear | null;
}

/** What the saved image may show. It has no field for task titles, so they cannot end up in it. */
export interface ShareFacts {
  year: number;
  running: boolean;
  finished: number;
  days: number;
  bestDay: { key: string; count: number };
  streak: number;
  onTime: number;
  habit: string | null;
  categories: Count[];
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
/** Index of the highest value; the first one on a tie. */
const peak = (values: number[]) => values.indexOf(Math.max(...values));
export const percent = (share: number) => `${Math.round(share * 100)}%`;

/** Years with finished tasks, latest first. */
export function wrappedYears(finished: Finished[]): number[] {
  return [...new Set(finished.map(({ at }) => at.getFullYear()))].reverse();
}

/**
 * The longest run of days with a finished task. Saturdays and Sundays without one are skipped:
 * they neither count nor end the run. `perDay` is in date order.
 */
export function longestStreak(perDay: Map<string, number>): number {
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const key of perDay.keys()) {
    let gap = previous === null ? key : toDateKey(addDays(parseDateKey(previous), 1));
    while (gap < key && [0, 6].includes(parseDateKey(gap).getDay())) gap = toDateKey(addDays(parseDateKey(gap), 1));
    run = gap === key ? run + 1 : 1;
    best = Math.max(best, run);
    previous = key;
  }
  return best;
}

function topTags(tasks: Task[]): Count[] {
  return categoryCounts(tasks.filter((t) => t.tags.length).map((t) => ({ ...t, categories: t.tags })));
}

/** The task with the highest `value` above zero; the one finished first on a tie. */
function top(tasks: Task[], value: (t: Task) => number): FameEntry | null {
  let best: FameEntry | null = null;
  for (const t of tasks) {
    const v = value(t);
    if (v > (best?.value ?? 0)) best = { title: t.title, value: v };
  }
  return best;
}

function hallOfFame(tasks: Task[]): Wrapped['fame'] {
  const longest = top(tasks, (t) => durationMs(t.createdAt, t.completedAt as string));
  const moved = top(tasks, (t) => t.dueDateHistory.length);
  let fastest: FameEntry | null = null;
  for (const t of tasks) {
    if (!t.startedAt || skippedProgress(t)) continue;
    const value = durationMs(t.startedAt, t.completedAt as string);
    if (!fastest || value < fastest.value) fastest = { title: t.title, value };
  }
  return longest || moved || fastest ? { longest, fastest, moved } : null;
}

interface HabitRule extends Omit<Habit, 'reason'> {
  matches: (f: Finished) => boolean;
  /** Share of finished tasks from which the habit counts. */
  from: number;
  /** Follows the share: "41% of your tasks …". */
  tail: string;
}

const HABITS: HabitRule[] = [
  {
    name: 'Early bird',
    phrase: 'an early bird',
    from: 0.35,
    matches: ({ at }) => at.getHours() >= 5 && at.getHours() < 10,
    tail: 'were done between 05:00 and 10:00.',
  },
  {
    name: 'Night owl',
    phrase: 'a night owl',
    from: 0.3,
    matches: ({ at }) => at.getHours() >= 20 || at.getHours() < 5,
    tail: 'were done between 20:00 and 05:00.',
  },
  {
    name: 'Weekend warrior',
    phrase: 'a weekend warrior',
    from: 0.4,
    matches: ({ at }) => [0, 6].includes(at.getDay()),
    tail: 'were done on a Saturday or Sunday.',
  },
  {
    name: 'Deadline surfer',
    phrase: 'a deadline surfer',
    from: 0.4,
    matches: ({ task, at }) => [toDateKey(at), toDateKey(addDays(at, 1))].includes(task.dueDate),
    tail: 'were done on the due date or the day before.',
  },
  {
    name: 'Negotiator',
    phrase: 'a negotiator',
    from: 0.4,
    matches: ({ task }) => task.dueDateHistory.length > 0,
    tail: 'got a new due date along the way.',
  },
  {
    name: 'Planner',
    phrase: 'a planner',
    from: 0.85,
    matches: ({ task, at }) => toDateKey(at) <= task.originalDueDate,
    tail: 'were done by the very first due date.',
  },
];

/** The habit furthest above its threshold, relative to that threshold. */
function habitOf(finished: Finished[]): Habit {
  let best: { rule: HabitRule; share: number } | null = null;
  for (const rule of HABITS) {
    const share = finished.filter(rule.matches).length / finished.length;
    if (share >= rule.from && (!best || share / rule.from > best.share / best.rule.from)) best = { rule, share };
  }
  if (!best)
    return {
      name: 'All-rounder',
      phrase: 'an all-rounder',
      reason: 'Early or late, weekday or weekend: no single habit stands out.',
    };
  const { name, phrase, tail } = best.rule;
  return { name, phrase, reason: `${percent(best.share)} of your tasks ${tail}` };
}

function deadlines(tasks: Task[], now: Date): Wrapped['deadlines'] {
  const stats = tasks.map((t) => taskStats(t, now));
  const share = (late: (s: (typeof stats)[number]) => number) =>
    stats.filter((s) => late(s) === 0).length / stats.length;
  return {
    first: share((s) => s.overdueOriginalMs),
    final: share((s) => s.overdueCurrentMs),
    changes: sum(stats.map((s) => s.dueChanges)),
    movedTasks: stats.filter((s) => s.dueChanges > 0).length,
  };
}

const medianAge = (tasks: Task[]) =>
  median(tasks.map((t) => durationMs(t.createdAt, t.completedAt as string))) as number;

/** Compares with the year before; a running year only with the same days of it. */
function compare(all: Task[], finished: Finished[], shown: Task[], year: number, now: Date, running: boolean) {
  const range: Range = periodRange({ kind: 'year', year: year - 1 }, now);
  if (running) range.to = new Date(year - 1, now.getMonth(), now.getDate() + 1);
  const before = finishedIn(finished, range).map((f) => f.task);
  if (before.length === 0) return null;
  const first = all.reduce((min, t) => (msBetween(t.createdAt, min) > 0 ? t.createdAt : min), all[0].createdAt);
  return {
    finished: { before: before.length, now: shown.length },
    onTime: { before: deadlines(before, now).final, now: deadlines(shown, now).final },
    medianMs: { before: medianAge(before), now: medianAge(shown) },
    boardStart: new Date(first) >= addDays(range.from, 1) ? toDateKey(new Date(first)) : null,
  };
}

/** The year in review, or null when nothing was finished in it. */
export function wrapped(tasks: Task[], year: number, now: Date): Wrapped | null {
  const all = finishedTasks(tasks);
  const finished = finishedIn(all, periodRange({ kind: 'year', year }, now));
  if (finished.length === 0) return null;
  const done = finished.map((f) => f.task);
  const running = now < new Date(year + 1, 0, 1);

  const perDay = finishedPerDay(finished);
  const dayCounts = [...perDay.values()];
  const best = peak(dayCounts);
  const months = new Array<number>(12).fill(0);
  for (const { at } of finished) months[at.getMonth()]++;

  const byHour = finishedByHour(finished);
  const hours = byHour[0].map((_, h) => sum(byHour.map((d) => d[h])));
  const habits = finished.length >= MIN_FOR_HABITS;

  const categories = categoryCounts(done).filter((c) => c.label !== NO_CATEGORY);
  const tags = topTags(done);

  return {
    year,
    running,
    finished: finished.length,
    days: perDay.size,
    bestDay: { key: [...perDay.keys()][best], count: dayCounts[best] },
    months,
    bestMonth: peak(months),
    streak: longestStreak(perDay),
    rhythm: habits ? { hours, hour: peak(hours), weekday: peak(byHour.map(sum)) } : null,
    topics:
      categories.length || tags.length
        ? { categories: categories.slice(0, TOP_TOPICS), tags: tags.slice(0, TOP_TOPICS) }
        : null,
    fame: hallOfFame(done),
    deadlines: deadlines(done, now),
    habit: habits ? habitOf(finished) : null,
    lastYear: compare(tasks, all, done, year, now, running),
  };
}

export function shareFacts(w: Wrapped): ShareFacts {
  return {
    year: w.year,
    running: w.running,
    finished: w.finished,
    days: w.days,
    bestDay: w.bestDay,
    streak: w.streak,
    onTime: w.deadlines.final,
    habit: w.habit?.name ?? null,
    categories: w.topics?.categories.slice(0, 3) ?? [],
  };
}

const CARD_RATIO = 0.7;
const MAX_PITCH = 72;

/**
 * Lays out `n` small cards, row by row, as large as fits into `width` × `height`.
 * `pitch` is the distance between cards; each is 80% of it wide.
 */
export function cardWall(n: number, width: number, height: number) {
  let pitch = MAX_PITCH;
  const columns = () => Math.floor(width / pitch);
  while (columns() * Math.floor(height / (pitch * CARD_RATIO)) < n) pitch *= 0.97;
  const cols = columns();
  return Array.from({ length: n }, (_, i) => ({
    x: (i % cols) * pitch,
    y: Math.floor(i / cols) * pitch * CARD_RATIO,
    w: pitch * 0.8,
    h: pitch * CARD_RATIO * 0.74,
  }));
}
