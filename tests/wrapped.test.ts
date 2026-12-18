import { describe, expect, it, vi } from 'vitest';
import { fitText, IMAGE_HEIGHT, IMAGE_WIDTH, renderWrappedImage } from '../src/io/wrappedImage';
import { finishedTasks } from '../src/logic/stats';
import { cardWall, longestStreak, shareFacts, wrapped, wrappedYears } from '../src/logic/wrapped';
import type { Task } from '../src/model/task';
import { makeTask } from './helpers';

const NOW = new Date(2026, 9, 15, 10);
const HOUR = 3_600_000;

/** A task finished at a local time, by default created ten and started two days before and due far ahead. */
function done(when: Date, over: Partial<Task> = {}): Task {
  const before = (hours: number) => new Date(when.getTime() - hours * HOUR).toISOString();
  return {
    ...makeTask(),
    status: 'done',
    createdAt: before(240),
    startedAt: before(48),
    completedAt: when.toISOString(),
    dueDate: '2030-01-01',
    originalDueDate: '2030-01-01',
    ...over,
  };
}
const change = { from: '2026-01-01', to: '2030-01-01', changedAt: '2026-01-01T00:00:00.000Z' };
/** `n` tasks finished at noon on Wednesdays, which earns no habit when they are late. */
const late = { dueDate: '2020-01-01', originalDueDate: '2020-01-01' };
const plain = (n: number, over: Partial<Task> = {}) =>
  Array.from({ length: n }, (_, i) => done(new Date(2026, 0, 7 + 7 * i, 12), { ...late, ...over }));
const days = (...keys: string[]) => new Map(keys.map((k) => [k, 1]));

describe('year in review', () => {
  it('lists years with finished tasks, latest first', () => {
    const tasks = [done(new Date(2024, 5, 1)), done(new Date(2026, 5, 1)), done(new Date(2026, 6, 1)), makeTask()];
    expect(wrappedYears(finishedTasks(tasks))).toEqual([2026, 2024]);
    expect(wrappedYears([])).toEqual([]);
  });

  it('counts tasks in the local year they were finished in', () => {
    const tasks = [
      done(new Date(2025, 11, 31, 23, 59)),
      done(new Date(2026, 0, 1, 0, 0)),
      done(new Date(2026, 11, 31, 23, 59)),
      done(new Date(2027, 0, 1, 0, 0)),
    ];
    const w = wrapped(tasks, 2026, new Date(2027, 0, 1))!;
    expect(w.finished).toBe(2);
    expect(w.days).toBe(2);
    expect(w.running).toBe(false);
    expect(wrapped(tasks, 2026, new Date(2026, 11, 31, 23, 59))!.running).toBe(true);
    expect(wrapped(tasks, 2023, NOW)).toBeNull();
    expect(wrapped([makeTask()], 2026, NOW)).toBeNull();
  });

  it('finds the busiest day and month, the earliest on a tie', () => {
    const w = wrapped(
      [new Date(2026, 4, 5), new Date(2026, 2, 3), new Date(2026, 2, 2)].map((d) => done(d)),
      2026,
      NOW,
    )!;
    expect(w.bestDay).toEqual({ key: '2026-03-02', count: 1 });
    expect(w.bestMonth).toBe(2);
    expect(w.months).toEqual([0, 0, 2, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('lets weekends off pass in a streak, but no weekday', () => {
    expect(longestStreak(days())).toBe(0);
    // Thursday, Friday, then Monday and Tuesday.
    expect(longestStreak(days('2026-10-08', '2026-10-09', '2026-10-12', '2026-10-13'))).toBe(4);
    // A finished Saturday counts; the free Sunday does not matter.
    expect(longestStreak(days('2026-10-09', '2026-10-10', '2026-10-12'))).toBe(3);
    expect(longestStreak(days('2026-10-05', '2026-10-06', '2026-10-08'))).toBe(2);
    expect(longestStreak(days('2026-10-09', '2026-10-13'))).toBe(1);
  });

  it('names a favourite day and hour only with enough tasks', () => {
    expect(wrapped(plain(9), 2026, NOW)!).toMatchObject({ rhythm: null, habit: null });
    const { rhythm } = wrapped(plain(10), 2026, NOW)!;
    expect(rhythm).toMatchObject({ hour: 12, weekday: 2 });
    expect(rhythm!.hours[12]).toBe(10);
  });

  it('ranks categories and tags, leaving out tasks without any', () => {
    const tasks = [
      ...plain(3),
      ...plain(2, { categories: ['Work'], tags: ['a', 'b'] }),
      ...plain(1, { categories: ['Home'], tags: ['b'] }),
    ];
    expect(wrapped(tasks, 2026, NOW)!.topics).toEqual({
      categories: [
        { label: 'Work', count: 2 },
        { label: 'Home', count: 1 },
      ],
      tags: [
        { label: 'b', count: 3 },
        { label: 'a', count: 2 },
      ],
    });
    expect(wrapped(plain(2), 2026, NOW)!.topics).toBeNull();
    const many = plain(1, { tags: ['a', 'b', 'c', 'd', 'e', 'f'] });
    expect(wrapped(many, 2026, NOW)!.topics).toMatchObject({ categories: [], tags: { length: 5 } });
  });

  it('fills the hall of fame', () => {
    const when = new Date(2026, 5, 1, 12);
    const ago = (h: number) => new Date(when.getTime() - h * HOUR).toISOString();
    const tasks = [
      done(when, { title: 'Old', createdAt: ago(500), startedAt: ago(90) }),
      done(when, { title: 'Quick', startedAt: ago(1), dueDateHistory: [change] }),
      done(when, { title: 'Skipped', startedAt: when.toISOString() }),
      done(when, { title: 'Moved', dueDateHistory: [change, change] }),
    ];
    expect(wrapped(tasks, 2026, NOW)!.fame).toEqual({
      longest: { title: 'Old', value: 500 * HOUR },
      fastest: { title: 'Quick', value: HOUR },
      moved: { title: 'Moved', value: 2 },
    });
    // Added straight to Done: nothing to tell.
    const at = when.toISOString();
    expect(wrapped([done(when, { createdAt: at, startedAt: at })], 2026, NOW)!.fame).toBeNull();
    expect(wrapped([done(when, { startedAt: null })], 2026, NOW)!.fame).toMatchObject({ fastest: null, moved: null });
  });

  describe('haunting', () => {
    type Step = [Task['status'], Date];
    const iso = (d: Date) => d.toISOString();
    /** A task with the given status history, due far ahead unless told otherwise. */
    const ghost = (title: string, steps: Step[], over: Partial<Task> = {}): Task => {
      const [status, last] = steps.at(-1)!;
      return {
        ...makeTask({ title }),
        status,
        createdAt: iso(steps[0][1]),
        completedAt: status === 'done' ? iso(last) : null,
        dueDate: '2030-01-01',
        originalDueDate: '2030-01-01',
        statusHistory: steps.map(([s, at]) => ({ status: s, at: iso(at) })),
        ...over,
      };
    };
    const jan = (day: number, hour = 12, minute = 0) => new Date(2026, 0, day, hour, minute);
    const moves = (n: number, at = jan(2)) => Array.from({ length: n }, () => ({ ...change, changedAt: iso(at) }));
    /** The ghost of 2026; one harmless finished task makes sure there is a year to look at. */
    const haunted = (tasks: Task[], now = NOW) => wrapped([done(jan(20)), ...tasks], 2026, now)!.haunted;
    const open: Step[] = [['todo', jan(1)]];

    it('needs fourteen points', () => {
      expect(haunted([])).toBeNull();
      expect(haunted([ghost('Late', open, { originalDueDate: '2026-10-02' })])).toBeNull();
      expect(haunted([ghost('Later', open, { originalDueDate: '2026-10-01' })])).toEqual({
        title: 'Later',
        overdueDays: 14,
        moves: 0,
        returns: 0,
        finishedOn: null,
      });
      expect(haunted([ghost('Moved', open, { dueDateHistory: moves(1) })])).toBeNull();
      expect(haunted([ghost('Moved', open, { dueDateHistory: moves(2) })])).toMatchObject({ moves: 2, overdueDays: 0 });
    });

    it('counts tasks that were reopened or sent back', () => {
      const back: Step[] = [
        ['todo', jan(1)],
        ['doing', jan(2)],
        ['todo', jan(3)],
        ['done', jan(4)],
        ['doing', jan(5)],
        ['done', jan(6)],
        ['todo', jan(7)],
      ];
      expect(haunted([ghost('Back', back)])).toMatchObject({ returns: 3, finishedOn: null });
      expect(haunted([ghost('Forward', back.slice(0, 2))])).toBeNull();
    });

    it('takes a quick move back for a slip', () => {
      const slip = (minute: number): Step[] => [
        ['todo', jan(1)],
        ['done', jan(2, 12, 0)],
        ['todo', jan(2, 12, minute)],
      ];
      expect(haunted([ghost('Slip', slip(4))])).toBeNull();
      expect(haunted([ghost('Real', slip(5))])).toMatchObject({ returns: 1 });
    });

    it('adds everything up, open or finished', () => {
      const overdue = ghost('Overdue', open, { originalDueDate: '2026-09-15' }); // 30 days
      const mixed: Step[] = [
        ['todo', jan(1)],
        ['doing', jan(2)],
        ['todo', jan(3)],
        ['done', jan(13)],
      ];
      const both = ghost('Both', mixed, { originalDueDate: '2026-01-03', dueDateHistory: moves(1) }); // 10 + 7 + 14
      expect(haunted([overdue, both])).toEqual({
        title: 'Both',
        overdueDays: 10,
        moves: 1,
        returns: 1,
        finishedOn: '2026-01-13',
      });
      expect(haunted([both, overdue])!.title).toBe('Both');
      expect(haunted([{ ...both, dueDateHistory: [] }, overdue])!.title).toBe('Overdue');
    });

    it('prefers the older task on a tie', () => {
      const old = ghost('Old', [['todo', jan(1)]], { dueDateHistory: moves(2) });
      const young = ghost('Young', [['todo', jan(2)]], { dueDateHistory: moves(2) });
      expect(haunted([old, young])!.title).toBe('Old');
      expect(haunted([young, old])!.title).toBe('Old');
    });

    it('looks at a past year as it was when it ended', () => {
      const later = new Date(2027, 5, 1);
      const feb = new Date(2027, 1, 1);
      const due = { originalDueDate: '2026-12-01' };
      const ended = (steps: Step[], over: Partial<Task> = due) => haunted([ghost('G', steps, over)], later);
      // Open at the end of the year, finished or rescheduled only afterwards.
      const finishedLater = { title: 'G', overdueDays: 30, moves: 0, returns: 0, finishedOn: null };
      expect(ended([...open, ['done', feb]])).toEqual(finishedLater);
      expect(ended(open, { ...due, dueDateHistory: moves(3, feb) })).toEqual(finishedLater);
      // Finished in the year and reopened afterwards.
      const reopened: Step[] = [...open, ['done', new Date(2026, 11, 20)], ['todo', feb]];
      expect(ended(reopened)).toMatchObject({ overdueDays: 19, returns: 0, finishedOn: '2026-12-20' });
      expect(ended([...reopened, ['done', new Date(2027, 2, 1)]])).toMatchObject({ finishedOn: '2026-12-20' });
      // Finished before the year, or created after it.
      const before: Step[] = [
        ['todo', new Date(2025, 0, 1)],
        ['done', new Date(2025, 5, 1)],
      ];
      expect(ended(before, { originalDueDate: '2025-01-01' })).toBeNull();
      expect(ended([['todo', feb]], { originalDueDate: '2026-01-01' })).toBeNull();
    });
  });

  it('measures deadlines against the first and the final due date', () => {
    const when = new Date(2026, 5, 1, 12);
    const tasks = [
      done(when),
      done(when, { originalDueDate: '2026-05-01', dueDateHistory: [change, change] }),
      done(when, { originalDueDate: '2026-05-01', dueDate: '2026-05-31', dueDateHistory: [change] }),
      done(when, { originalDueDate: '2026-06-01', dueDate: '2026-06-01' }),
    ];
    expect(wrapped(tasks, 2026, NOW)!.deadlines).toEqual({ first: 0.5, final: 0.75, changes: 3, movedTasks: 2 });
  });

  describe('habit', () => {
    const at = (hour: number, day = 7, over: Partial<Task> = {}) =>
      Array.from({ length: 10 }, (_, i) => done(new Date(2026, 0, day + 7 * i, hour), { ...late, ...over }));
    const habit = (tasks: Task[]) => wrapped(tasks, 2026, NOW)!.habit!;

    it.each([
      ['Early bird', at(5)],
      ['Early bird', at(9)],
      ['Night owl', at(20)],
      ['Night owl', at(4)],
      ['Weekend warrior', at(12, 3)],
      ['Weekend warrior', at(12, 4)],
      ['Negotiator', at(12, 7, { dueDateHistory: [change] })],
      ['Planner', at(12, 7, { originalDueDate: '2030-01-01' })],
      ['All-rounder', at(10)],
    ])('%s', (name, tasks) => expect(habit(tasks).name).toBe(name));

    it('Deadline surfer, on the due date or the day before', () => {
      const tasks = plain(10).map((t, i) => {
        const due = new Date(t.completedAt!);
        due.setDate(due.getDate() + (i % 2));
        return {
          ...t,
          dueDate: `2026-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`,
        };
      });
      expect(habit(tasks)).toEqual({
        name: 'Deadline surfer',
        phrase: 'a deadline surfer',
        reason: '100% of your tasks were done on the due date or the day before.',
      });
    });

    it('picks the one furthest above its threshold', () => {
      // 40% early (1.14 times its threshold) against 60% at night (2 times).
      expect(habit([...at(6).slice(0, 4), ...at(22).slice(0, 6)])).toMatchObject({
        name: 'Night owl',
        reason: '60% of your tasks were done between 20:00 and 05:00.',
      });
      // 100% early (2.86 times) is not beaten by 100% rescheduled (2.5 times).
      expect(habit(at(6, 7, { dueDateHistory: [change] })).name).toBe('Early bird');
    });
  });

  describe('last year', () => {
    const tasks = [
      done(new Date(2025, 2, 3, 12), { createdAt: new Date(2024, 5, 1).toISOString(), ...late }),
      done(new Date(2025, 9, 15, 23)),
      done(new Date(2025, 9, 16, 0)),
      done(new Date(2026, 2, 3, 12)),
    ];

    it('compares a running year with the same days', () => {
      expect(wrapped(tasks, 2026, NOW)!.lastYear).toMatchObject({
        finished: { before: 2, now: 1 },
        onTime: { before: 0.5, now: 1 },
        medianMs: { now: 240 * HOUR },
        boardStart: null,
      });
    });

    it('compares a finished year in full', () => {
      expect(wrapped(tasks, 2026, new Date(2027, 3, 1))!.lastYear!.finished.before).toBe(3);
    });

    it('is left out without tasks in that span', () => {
      expect(wrapped(tasks.slice(2), 2026, NOW)!.lastYear).toBeNull();
      expect(wrapped(tasks, 2025, NOW)!.lastYear).toBeNull();
    });

    it('says when the board only started in that year', () => {
      const started = tasks.slice(1).map((t, i) => ({ ...t, createdAt: new Date(2025, 8, 20 - i).toISOString() }));
      expect(wrapped(started, 2026, NOW)!.lastYear!.boardStart).toBe('2025-09-18');
    });
  });

  it('lays out one card per task within the given space', () => {
    for (const n of [1, 7, 240, 5000]) {
      const cards = cardWall(n, 1000, 320);
      expect(cards).toHaveLength(n);
      expect(Math.max(...cards.map((c) => c.x + c.w))).toBeLessThanOrEqual(1000);
      expect(Math.max(...cards.map((c) => c.y + c.h))).toBeLessThanOrEqual(320);
    }
  });
});

describe('year in review image', () => {
  /** A canvas whose text is 10px wide per character. */
  function stubCanvas(blob: Blob | null = new Blob(['png'])) {
    const ctx = {
      fillRect: vi.fn(),
      fillText: vi.fn(),
      measureText: (t: string) => ({ width: t.length * 10 }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb) {
      expect([this.width, this.height]).toEqual([IMAGE_WIDTH, IMAGE_HEIGHT]);
      cb(blob);
    });
    const load = vi.fn(async () => []);
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
    return { load, texts: () => ctx.fillText.mock.calls.map((c) => c[0] as string) };
  }

  it('draws figures and categories but never a task title', async () => {
    const canvas = stubCanvas();
    const long = 'A category with a really long name';
    const tasks = plain(10, { title: 'Secret plan', categories: [long], tags: ['private tag'] });
    const blob = await renderWrappedImage(shareFacts(wrapped(tasks, 2026, NOW)!));
    expect(blob).toBeInstanceOf(Blob);
    expect(canvas.texts()).toEqual([
      'My 2026 so far',
      '10',
      'tasks finished on 10 days',
      'Busiest day',
      '1 task on Jan 7',
      'Longest streak',
      '1 day',
      'Finished on time',
      '0%',
      'Type',
      'All-rounder',
      'A category with a really long…',
      '10',
    ]);
    expect(canvas.load).toHaveBeenCalledWith(expect.stringContaining('Public Sans'), expect.stringContaining(long));
  });

  it('leaves out what a small year has no data for', async () => {
    const canvas = stubCanvas();
    await renderWrappedImage(shareFacts(wrapped(plain(1), 2026, new Date(2027, 0, 1))!));
    expect(canvas.texts().slice(0, 3)).toEqual(['My 2026', '1', 'task finished on 1 day']);
    expect(canvas.texts()).not.toContain('Type');
    expect(canvas.texts()).toHaveLength(9);
  });

  it('returns null without canvas support', async () => {
    const facts = shareFacts(wrapped(plain(1), 2026, NOW)!);
    stubCanvas(null);
    expect(await renderWrappedImage(facts)).toBeNull();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(await renderWrappedImage(facts)).toBeNull();
  });

  it('shortens text to the space it has', () => {
    const ctx = { measureText: (t: string) => ({ width: t.length * 10 }) } as unknown as CanvasRenderingContext2D;
    expect(fitText(ctx, 'Short', 50)).toBe('Short');
    expect(fitText(ctx, 'Side project', 60)).toBe('Side…');
    expect(fitText(ctx, 'Work', 0)).toBe('W…');
  });
});
