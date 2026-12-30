import { PRIORITIES, STATUSES, type Priority, type Status, type Task } from '../model/task';
import { addDays, dueDeadline, msBetween, startOfWeek, toDateKey } from './dates';
import { isDueThisWeek, isOverdue } from './filter';
import type { Range } from './periods';

export interface Span {
  ms: number;
  /** True while the span is still running (e.g. a task still waiting to be started). */
  ongoing: boolean;
}

export interface TaskStats {
  wait: Span;
  work: Span | null;
  overdueOriginalMs: number;
  overdueCurrentMs: number;
  dueChanges: number;
}

const overdueBy = (dueKey: string, endMs: number) => Math.max(0, endMs - dueDeadline(dueKey).getTime());

export function taskStats(task: Task, now: Date): TaskStats {
  const nowIso = now.toISOString();
  const wait: Span = task.startedAt
    ? { ms: msBetween(task.createdAt, task.startedAt), ongoing: false }
    : { ms: msBetween(task.createdAt, nowIso), ongoing: true };
  let work: Span | null = null;
  if (task.startedAt) {
    work = task.completedAt
      ? { ms: msBetween(task.startedAt, task.completedAt), ongoing: false }
      : { ms: msBetween(task.startedAt, nowIso), ongoing: true };
  }
  const end = new Date(task.completedAt ?? nowIso).getTime();
  return {
    wait,
    work,
    overdueOriginalMs: overdueBy(task.originalDueDate, end),
    overdueCurrentMs: overdueBy(task.dueDate, end),
    dueChanges: task.dueDateHistory.length,
  };
}

/** Time between two moments of one task; never negative, even for data with clock skew. */
export function durationMs(from: string, to: string): number {
  return Math.max(0, msBetween(from, to));
}

/**
 * Moved straight from To do to Done, so never in progress: moving a task to Done sets its start
 * to the same moment. Such a task has no wait or work time, and counting it as 0 would skew medians.
 */
export function skippedProgress(task: Task): boolean {
  return task.startedAt !== null && task.startedAt === task.completedAt;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface Summary {
  todo: number;
  doing: number;
  done: number;
  overdue: number;
  dueThisWeek: number;
  medianCompletionMs: number | null;
}

export function summarize(tasks: Task[], now: Date): Summary {
  const done = tasks.filter((t) => t.status === 'done' && t.completedAt);
  return {
    todo: tasks.filter((t) => t.status === 'todo').length,
    doing: tasks.filter((t) => t.status === 'doing').length,
    done: tasks.filter((t) => t.status === 'done').length,
    overdue: tasks.filter((t) => isOverdue(t, now)).length,
    dueThisWeek: tasks.filter((t) => isDueThisWeek(t, now)).length,
    medianCompletionMs: median(done.map((t) => durationMs(t.createdAt, t.completedAt as string))),
  };
}

export interface FlowSummary {
  medianWaitMs: number | null;
  medianWorkMs: number | null;
  lateVsOriginal: number;
  lateVsCurrent: number;
  medianLateOriginalMs: number | null;
  medianLateCurrentMs: number | null;
  rescheduledTasks: number;
  totalDueChanges: number;
}

/** Aggregates the per-task statistics over finished work (and every task for reschedules). */
export function flowSummary(tasks: Task[], now: Date): FlowSummary {
  const stats = tasks.map((t) => ({ t, s: taskStats(t, now) }));
  const started = stats.filter(({ t }) => t.startedAt && !skippedProgress(t));
  const finished = stats.filter(({ t }) => t.status === 'done' && t.startedAt && t.completedAt);
  const lateOrig = finished.filter(({ s }) => s.overdueOriginalMs > 0).map(({ s }) => s.overdueOriginalMs);
  const lateCur = finished.filter(({ s }) => s.overdueCurrentMs > 0).map(({ s }) => s.overdueCurrentMs);
  return {
    medianWaitMs: median(started.map(({ s }) => s.wait.ms)),
    medianWorkMs: median(finished.filter(({ t }) => !skippedProgress(t)).map(({ s }) => (s.work as Span).ms)),
    lateVsOriginal: lateOrig.length,
    lateVsCurrent: lateCur.length,
    medianLateOriginalMs: median(lateOrig),
    medianLateCurrentMs: median(lateCur),
    rescheduledTasks: stats.filter(({ s }) => s.dueChanges > 0).length,
    totalDueChanges: stats.reduce((sum, { s }) => sum + s.dueChanges, 0),
  };
}

// ---- Chart series -------------------------------------------------------

export type PriorityKey = Exclude<Priority, null> | 'none';
export const PRIORITY_KEYS: PriorityKey[] = [...PRIORITIES, 'none'];
const priorityKey = (p: Priority): PriorityKey => p ?? 'none';

export function statusCounts(tasks: Task[]): Record<Status, number> {
  const out = { todo: 0, doing: 0, done: 0 };
  for (const t of tasks) out[t.status]++;
  return out;
}

export function priorityCounts(tasks: Task[]): Record<PriorityKey, number> {
  const out = { high: 0, medium: 0, low: 0, none: 0 };
  for (const t of tasks) out[priorityKey(t.priority)]++;
  return out;
}

export const NO_CATEGORY = 'No category';

/** Count per category; a task with several categories counts once in each. Largest first. */
export function categoryCounts(tasks: Task[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const cats = t.categories.length ? t.categories : [NO_CATEGORY];
    for (const c of cats) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Linear-interpolated quantile `p` (0 to 1) of ascending `sorted` values. */
export function quantile(sorted: number[], p: number): number {
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

/** Five numbers for a box plot. Whiskers stop at the furthest values within 1.5 × IQR of the box. */
export interface BoxStats {
  low: number;
  q1: number;
  median: number;
  q3: number;
  high: number;
}

export function boxStats(values: number[]): BoxStats {
  const s = [...values].sort((a, b) => a - b);
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  const reach = 1.5 * (q3 - q1);
  // Interpolated quartiles can sit between data points, so the furthest value inside the fence may
  // fall short of the box edge. Clamping keeps the box inside its whiskers (and the chart's scale).
  return {
    low: Math.min(q1, s.find((v) => v >= q1 - reach) as number),
    q1,
    median: quantile(s, 0.5),
    q3,
    high: Math.max(q3, s.findLast((v) => v <= q3 + reach) as number),
  };
}

export interface CategoryCompletion {
  label: string;
  box: BoxStats;
  /** Finished tasks the box is drawn from. */
  count: number;
}

/**
 * Time from moving a task to In progress to finishing it, per category, over done tasks that were
 * in progress. A task with several categories counts once in each. Slowest median first.
 */
export function categoryCompletion(tasks: Task[]): CategoryCompletion[] {
  const spans = new Map<string, number[]>();
  for (const t of tasks) {
    if (t.status !== 'done' || !t.startedAt || !t.completedAt || skippedProgress(t)) continue;
    const ms = durationMs(t.startedAt, t.completedAt);
    for (const c of t.categories.length ? t.categories : [NO_CATEGORY]) {
      const list = spans.get(c);
      if (list) list.push(ms);
      else spans.set(c, [ms]);
    }
  }
  return [...spans]
    .map(([label, ms]) => ({ label, box: boxStats(ms), count: ms.length }))
    .sort((a, b) => b.box.median - a.box.median || a.label.localeCompare(b.label));
}

export function priorityByStatus(tasks: Task[]): Record<PriorityKey, Record<Status, number>> {
  const out = Object.fromEntries(
    PRIORITY_KEYS.map((p) => [p, Object.fromEntries(STATUSES.map((s) => [s, 0]))]),
  ) as Record<PriorityKey, Record<Status, number>>;
  for (const t of tasks) out[priorityKey(t.priority)][t.status]++;
  return out;
}

/** The due date that applied at a given moment, replaying the reschedule history. */
export function dueDateAt(task: Task, atMs: number): string {
  let due = task.originalDueDate;
  for (const c of task.dueDateHistory) if (new Date(c.changedAt).getTime() <= atMs) due = c.to;
  return due;
}

/** Whether the task counted as done at a given moment, replaying the status history. */
export function wasDoneAt(task: Task, atMs: number): boolean {
  let status: Status | null = null;
  for (const c of task.statusHistory) if (new Date(c.at).getTime() <= atMs) status = c.status;
  return status === 'done';
}

export interface WeekPoint {
  weekStart: string;
  done: number;
  overdue: number;
}

/**
 * For each of `weeks` weeks (Monday-based), ending `back` weeks before the current one: how many
 * tasks were completed that week, and how many open tasks were past their due date when the week
 * ended (or now, for the current week).
 */
export function weeklyDoneVsOverdue(tasks: Task[], now: Date, weeks = 12, back = 0): WeekPoint[] {
  // Parse every timestamp once; the week loop below then only compares numbers.
  const deadlines = new Map<string, number>();
  const deadlineMs = (key: string) => {
    let ms = deadlines.get(key);
    if (ms === undefined) deadlines.set(key, (ms = dueDeadline(key).getTime()));
    return ms;
  };
  const timelines = tasks.map((t) => ({
    createdMs: Date.parse(t.createdAt),
    completedMs: t.completedAt ? Date.parse(t.completedAt) : NaN,
    statuses: t.statusHistory.map((c) => [Date.parse(c.at), c.status === 'done'] as const),
    firstDeadline: deadlineMs(t.originalDueDate),
    reschedules: t.dueDateHistory.map((c) => [Date.parse(c.changedAt), deadlineMs(c.to)] as const),
  }));

  const lastWeek = addDays(startOfWeek(now), -7 * back);
  const points: WeekPoint[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(lastWeek, -7 * i);
    const startMs = start.getTime();
    const nextWeekMs = addDays(start, 7).getTime();
    const endMs = Math.min(nextWeekMs, now.getTime());
    let done = 0;
    let overdue = 0;
    for (const t of timelines) {
      if (t.completedMs >= startMs && t.completedMs < nextWeekMs) done++;
      if (t.createdMs > endMs) continue;
      let isDone = false;
      for (const [at, d] of t.statuses) if (at <= endMs) isDone = d;
      if (isDone) continue;
      let deadline = t.firstDeadline;
      for (const [at, ms] of t.reschedules) if (at <= endMs) deadline = ms;
      if (deadline <= endMs) overdue++;
    }
    points.push({ weekStart: toDateKey(start), done, overdue });
  }
  return points;
}

// ---- Finished tasks over time -------------------------------------------

/** A finished task with the moment it was moved to Done, parsed once. */
export interface Finished {
  task: Task;
  at: Date;
}

/** Done tasks with a completion time, earliest first. */
export function finishedTasks(tasks: Task[]): Finished[] {
  return tasks
    .filter((t) => t.status === 'done' && t.completedAt)
    .map((task) => ({ task, at: new Date(task.completedAt as string) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

export function finishedIn(finished: Finished[], { from, to }: Range): Finished[] {
  return finished.filter(({ at }) => at >= from && at < to);
}

/** Finished tasks per local date key; days without any are left out. */
export function finishedPerDay(finished: Finished[]): Map<string, number> {
  const days = new Map<string, number>();
  for (const { at } of finished) {
    const key = toDateKey(at);
    days.set(key, (days.get(key) ?? 0) + 1);
  }
  return days;
}

/** Finished tasks as `[weekday][hour]` in local time, Monday first. */
export function finishedByHour(finished: Finished[]): number[][] {
  const hours = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const { at } of finished) hours[(at.getDay() + 6) % 7][at.getHours()]++;
  return hours;
}

/** The highest count of heat map shades 1 to 3; anything above the last gets shade 4. */
export type HeatCuts = [number, number, number];

/**
 * Cut-offs at the quartiles of the non-zero counts, so one very busy day cannot wash out the
 * rest. Each is at least one above the last, so no shade stands for an empty range.
 */
export function heatCuts(counts: number[]): HeatCuts {
  const s = counts.filter((c) => c > 0).sort((a, b) => a - b);
  if (s.length === 0) return [1, 2, 3];
  const a = Math.floor(quantile(s, 0.25));
  const b = Math.max(a + 1, Math.floor(quantile(s, 0.5)));
  return [a, b, Math.max(b + 1, Math.floor(quantile(s, 0.75)))];
}

/** Shade 0 (empty) to 4 (busiest) for a count. */
export function heatLevel(count: number, cuts: HeatCuts): number {
  return count === 0 ? 0 : 1 + cuts.filter((c) => count > c).length;
}

/**
 * Categories of finished tasks in alphabetical order, "No category" last. `shown` keeps the `max`
 * largest of them. Taken from all finished tasks, the order stays the same whatever period is drawn.
 */
export function finishedCategories(finished: Finished[], max: number): { all: string[]; shown: string[] } {
  const largest = categoryCounts(finished.map((f) => f.task)).map((c) => c.label);
  const kept = new Set(largest.slice(0, max));
  const all = largest.sort((a, b) => Number(a === NO_CATEGORY) - Number(b === NO_CATEGORY) || a.localeCompare(b));
  return { all, shown: all.filter((c) => kept.has(c)) };
}

// ---- Created against completed ------------------------------------------

/** One day: tasks created and completed on it, and over the window of days that ends with it. */
export interface NetDay {
  day: string;
  created: number;
  completed: number;
  windowCreated: number;
  windowCompleted: number;
}

/**
 * Every local day of a range up to today, each with the tasks created and completed over the
 * `window` days up to and including it; the window reaches back before the range where it must.
 * Completed means moved to Done and still there, as everywhere else in Insights; deleted tasks
 * are gone.
 */
export function rollingFlow(tasks: Task[], { from, to }: Range, now: Date, window = 7): NetDay[] {
  const created = new Map<string, number>();
  const completed = new Map<string, number>();
  const count = (days: Map<string, number>, iso: string) => {
    const key = toDateKey(new Date(iso));
    days.set(key, (days.get(key) ?? 0) + 1);
  };
  for (const t of tasks) {
    count(created, t.createdAt);
    if (t.completedAt) count(completed, t.completedAt);
  }
  const start = addDays(from, 1 - window);
  const daily: { day: string; created: number; completed: number }[] = [];
  const days: NetDay[] = [];
  let windowCreated = 0;
  let windowCompleted = 0;
  for (let i = 0, d = start; d < to && d <= now; d = addDays(start, ++i)) {
    const day = toDateKey(d);
    const today = { day, created: created.get(day) ?? 0, completed: completed.get(day) ?? 0 };
    daily.push(today);
    windowCreated += today.created;
    windowCompleted += today.completed;
    if (i >= window) {
      windowCreated -= daily[i - window].created;
      windowCompleted -= daily[i - window].completed;
    }
    if (d >= from) days.push({ ...today, windowCreated, windowCompleted });
  }
  return days;
}
