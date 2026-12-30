import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Insights } from '../src/ui/insights/Insights';
import {
  BarList,
  BoxPlotList,
  columnPath,
  GroupedColumns,
  logTicks,
  NetLine,
  niceStep,
  ShareBar,
  signed,
} from '../src/ui/insights/charts';
import { monthLabels } from '../src/ui/insights/OverTime';
import { ringValues } from '../src/ui/insights/Radar';
import { calendarDay, CalendarView, fitLines, monthGrid, weekLines } from '../src/ui/calendar/CalendarView';
import { DataMenu } from '../src/ui/data/DataMenu';
import { serializeBackup } from '../src/io/backup';
import { changeDueDate } from '../src/model/task';
import { DAY_MS, HOUR_MS, humanDuration, MINUTE_MS } from '../src/logic/dates';
import { at, day, makeTask, NOW, walk } from './helpers';
import { media } from './setup';

const tasks = () => {
  let rescheduled = makeTask({
    id: 'r',
    title: 'Rescheduled',
    priority: 'high',
    categories: ['Work'],
    dueDate: day(-8),
    created: -12,
  });
  rescheduled = changeDueDate(rescheduled, day(-5), at(-9));
  rescheduled = walk(rescheduled, [
    ['doing', -8],
    ['done', -3],
  ]);
  return [
    makeTask({ id: 'a', title: 'Overdue invoice', priority: 'high', categories: ['Work', 'Home'], dueDate: day(-1) }),
    makeTask({ id: 'b', title: 'Next month', priority: 'low', dueDate: day(30) }),
    walk(makeTask({ id: 'c', title: 'In flight', priority: 'medium', dueDate: day(3), created: -3 }), [['doing', -1]]),
    rescheduled,
  ];
};

describe('Insights', () => {
  it('summarises flow, draws every chart, and lists tasks due this month', async () => {
    render(<Insights tasks={tasks()} now={NOW} />);
    expect(screen.getByRole('heading', { name: 'Insights' })).toBeInTheDocument();
    const longTerm = screen.getByRole('region', { name: 'Long-term statistics' });
    const overTime = screen.getByRole('region', { name: 'Over time' });
    expect(within(longTerm).queryByRole('button', { name: 'Today' })).toBeNull();
    expect(within(overTime).getAllByRole('heading', { level: 3 })).toHaveLength(6);
    const flow = within(longTerm).getByRole('region', { name: 'How work moves' });
    expect(within(flow).getByText('Median wait before starting').nextSibling).toHaveTextContent('3 days');
    expect(within(flow).getByText('Median time worked').nextSibling).toHaveTextContent('5 days');
    expect(within(flow).getByText('Finished late against the first due date').nextSibling).toHaveTextContent(
      /1 task, median/,
    );
    expect(within(flow).getByText('Finished late against the current due date').nextSibling).toHaveTextContent(
      /1 task, median/,
    );
    expect(within(flow).getByText('Rescheduled tasks').nextSibling).toHaveTextContent(
      '1 (1 due date changes in total)',
    );

    for (const title of [
      'Tasks by status',
      'Tasks by priority',
      'Tasks by category',
      'Time to complete by category',
      'Priority and status',
      'Completed and overdue per week',
      'Finished tasks per day',
      'Finished tasks by time of day',
      'Finished tasks by category',
      'Completed minus created',
    ])
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByLabelText('To do: 2 tasks (50%)')).toBeInTheDocument();
    expect(screen.getByLabelText('High: 2 tasks (50%)')).toBeInTheDocument();
    expect(within(longTerm).getByLabelText('Work: 2 tasks')).toBeInTheDocument();
    // Only the rescheduled task is done: started 8 days ago, finished 3 days ago.
    const completion = screen.getByRole('heading', { name: 'Time to complete by category' })
      .parentElement as HTMLElement;
    expect(
      within(completion).getByLabelText('Work: median 5 days, IQR 5 days to 5 days, whiskers 5 days to 5 days, 1 task'),
    ).toBeInTheDocument();
    expect(
      within(completion).getByRole('row', { name: 'Work 5 days 5 days to 5 days 5 days to 5 days 1' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('High, To do: 1 tasks')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Completed and overdue tasks per week' })).toBeInTheDocument();
    expect(screen.getAllByText('Show as table')).toHaveLength(10);

    const month = screen.getByRole('region', { name: 'Due in October 2026' });
    const rows = within(month).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('link').textContent)).toEqual([
      'Rescheduled',
      'Overdue invoice',
      'In flight',
    ]);
    expect(within(rows[1]).getByText('Overdue, Oct 14')).toHaveClass('is-overdue');
    expect(within(rows[1]).getByRole('link')).toHaveAttribute('href', '#/insights?task=a');
    expect(within(rows[2]).getByText('Medium')).toBeInTheDocument();
  });

  it('steps the due table through months and back to today', async () => {
    const user = userEvent.setup();
    render(<Insights tasks={tasks()} now={NOW} />);
    const links = (name: string) =>
      within(screen.getByRole('region', { name }))
        .queryAllByRole('link')
        .map((l) => l.textContent);
    expect(links('Due in October 2026')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(links('Due in November 2026')).toEqual(['Next month']);
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('region', { name: 'Due in September 2026' })).toHaveTextContent(
      'Nothing is due in September 2026.',
    );
    await user.click(
      within(screen.getByRole('region', { name: 'Due in September 2026' })).getByRole('button', { name: 'Today' }),
    );
    expect(links('Due in October 2026')).toHaveLength(3);
  });

  it('keeps the due table from shrinking while stepping through months', async () => {
    const user = userEvent.setup();
    render(<Insights tasks={tasks()} now={NOW} />);
    const section = screen.getByRole('region', { name: 'Due in October 2026' });
    expect(section.style.minHeight).toBe('');
    // jsdom has no layout, so stand in for the measured heights.
    Object.defineProperty(section, 'offsetHeight', { value: 400, configurable: true });
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(section.style.minHeight).toBe('400px');
    Object.defineProperty(section, 'offsetHeight', { value: 250, configurable: true });
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(section.style.minHeight).toBe('400px');
    Object.defineProperty(section, 'offsetHeight', { value: 600, configurable: true });
    await user.click(within(section).getByRole('button', { name: 'Today' }));
    expect(section.style.minHeight).toBe('600px');
  });

  it('shows time to complete in hours or minutes when tasks finish within a day', () => {
    const done = (category: string, hours: number) =>
      walk(makeTask({ categories: [category], created: -5 }), [
        ['doing', -1],
        ['done', -1 + hours / 24],
      ]);
    const card = () =>
      screen.getByRole('heading', { name: 'Time to complete by category' }).parentElement as HTMLElement;
    const ticks = () => [...card().querySelectorAll('.box-ticks span')].map((t) => t.textContent);

    const { rerender } = render(<Insights tasks={[1, 2, 3, 5, 8].map((h) => done('Work', h))} now={NOW} />);
    expect(ticks()).toEqual(['0', '2 h', '4 h', '6 h', '8 h']);
    expect(
      within(card()).getByLabelText('Work: median 3 h, IQR 2 h to 5 h, whiskers 1 h to 8 h, 5 tasks'),
    ).toBeInTheDocument();
    expect(within(card()).getByRole('row', { name: 'Work 3 h 2 h to 5 h 1 h to 8 h 5' })).toBeInTheDocument();

    rerender(<Insights tasks={[6, 12, 18, 30].map((m) => done('Quick', m / 60))} now={NOW} />);
    expect(ticks()).toEqual(['0', '10 min', '20 min', '30 min']);
    expect(
      within(card()).getByLabelText('Quick: median 15 min, IQR 11 min to 21 min, whiskers 6 min to 30 min, 4 tasks'),
    ).toBeInTheDocument();
  });

  it('handles an empty board', () => {
    render(<Insights tasks={[]} now={NOW} />);
    expect(screen.getAllByText('Not enough data yet')).toHaveLength(2);
    expect(screen.getAllByText('No tasks to show yet.')).toHaveLength(4);
    expect(screen.getByText('No completed tasks yet.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is due in October 2026.')).toBeInTheDocument();
    expect(screen.getAllByText('No tasks finished in the past year')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Previous 12 weeks' })).toBeDisabled();
    expect(screen.getAllByText(/^0 tasks$/)).toHaveLength(2);
  });

  it('shows "None" for tasks without priority and orders same-day tasks by title', () => {
    render(
      <Insights
        tasks={[
          makeTask({ title: 'Plain', dueDate: day(1) }),
          makeTask({ title: 'Earlier title', priority: 'low', dueDate: day(1) }),
        ]}
        now={NOW}
      />,
    );
    const month = screen.getByRole('region', { name: 'Due in October 2026' });
    expect(within(month).getByText('None')).toBeInTheDocument();
    expect(
      within(month)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Earlier title', 'Plain']);
  });
});

describe('Insights over time', () => {
  /** A task finished at a local time. */
  const doneAt = (when: Date, categories: string[] = []) => ({
    ...walk(makeTask({ categories, created: -500 }), [['done', 0]]),
    completedAt: when.toISOString(),
  });
  const card = (title: string) =>
    within(screen.getByRole('heading', { name: title }).closest('section') as HTMLElement);
  const finished = () => [
    doneAt(new Date(2025, 2, 4, 9, 30), ['Work']), // a Tuesday, more than a year ago
    doneAt(new Date(2025, 11, 1, 9, 30), ['Work', 'Home']), // a Monday
    doneAt(new Date(2026, 9, 12, 9, 10), ['Work']), // a Monday
    doneAt(new Date(2026, 9, 12, 9, 50), ['Errands']),
    doneAt(new Date(2026, 9, 15, 8, 0)), // today, a Thursday
  ];

  it('shades each day of the past year, or of one year', async () => {
    const user = userEvent.setup();
    render(<Insights tasks={finished()} now={NOW} />);
    const days = card('Finished tasks per day');
    expect(days.getByText('4 tasks finished in the past year')).toBeInTheDocument();
    expect(days.getAllByRole('img')).toHaveLength(365);
    expect(days.getByRole('img', { name: 'Mon, Oct 12: 2 tasks finished' })).toHaveClass('heat-2');
    expect(days.getByRole('img', { name: 'Mon, Dec 1, 2025: 1 task finished' })).toHaveClass('heat-1');
    expect(days.getByRole('img', { name: 'Tue, Oct 13: no tasks finished' })).toHaveClass('heat-0');
    // The table lists only days with finished tasks, newest first.
    expect(
      days
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent),
    ).toEqual(['Oct 151', 'Oct 122', 'Dec 1, 20251']);
    expect(days.queryByRole('button', { name: 'Previous year' })).toBeNull();

    await user.click(days.getByRole('button', { name: 'By year' }));
    expect(days.getByRole('button', { name: 'By year' })).toHaveAttribute('aria-pressed', 'true');
    expect(days.getByText('3 tasks finished in 2026')).toBeInTheDocument();
    // January 1 to today; the rest of the year is left blank.
    expect(days.getAllByRole('img')).toHaveLength(288);
    expect(days.getByRole('button', { name: 'Next year' })).toBeDisabled();
    expect(days.getByRole('button', { name: 'Today' })).toBeDisabled();

    await user.click(days.getByRole('button', { name: 'Previous year' }));
    expect(days.getByText('2 tasks finished in 2025')).toBeInTheDocument();
    expect(days.getAllByRole('img')).toHaveLength(365);
    expect(days.getByRole('button', { name: 'Previous year' })).toBeDisabled();
    await user.click(days.getByRole('button', { name: 'Today' }));
    expect(days.getByText('3 tasks finished in 2026')).toBeInTheDocument();
    await user.click(days.getByRole('button', { name: 'Past year' }));
    expect(days.getByText('4 tasks finished in the past year')).toBeInTheDocument();
    // The other charts keep their own period.
    expect(card('Finished tasks by time of day').getByText(/in the past year$/)).toBeInTheDocument();
  });

  it('moves between squares with the arrow keys from a single tab stop', () => {
    render(<Insights tasks={finished()} now={NOW} />);
    const days = card('Finished tasks per day');
    const stops = () => days.getAllByRole('img').filter((c) => c.getAttribute('tabindex') === '0');
    const today = days.getByRole('img', { name: 'Thu, Oct 15: 1 task finished' });
    expect(stops()).toEqual([today]);
    act(() => today.focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent('Thu, Oct 15: 1 task finished');
    const press = (key: string) => {
      act(() => void fireEvent.keyDown(document.activeElement as Element, { key }));
      return document.activeElement?.getAttribute('aria-label');
    };
    expect(press('ArrowUp')).toBe('Wed, Oct 14: no tasks finished');
    expect(press('ArrowLeft')).toBe('Wed, Oct 7: no tasks finished');
    expect(press('ArrowDown')).toBe('Thu, Oct 8: no tasks finished');
    expect(press('ArrowRight')).toBe('Thu, Oct 15: 1 task finished');
    // Nothing after today, and other keys do nothing.
    expect(press('ArrowRight')).toBe('Thu, Oct 15: 1 task finished');
    expect(press('a')).toBe('Thu, Oct 15: 1 task finished');
    press('ArrowUp');
    expect(stops()).toEqual([document.activeElement]);
  });

  it('adds up finished tasks by weekday and hour', async () => {
    const user = userEvent.setup();
    render(<Insights tasks={finished()} now={NOW} />);
    const hours = card('Finished tasks by time of day');
    expect(hours.getAllByRole('img')).toHaveLength(7 * 24);
    expect(hours.getByRole('img', { name: 'Mon, 09:00 to 10:00: 3 tasks finished' })).toBeInTheDocument();
    expect(hours.getByRole('img', { name: 'Thu, 08:00 to 09:00: 1 task finished' })).toBeInTheDocument();
    expect(hours.getByRole('img', { name: 'Sun, 23:00 to 24:00: no tasks finished' })).toBeInTheDocument();
    expect(hours.getByRole('row', { name: '09:00 3 0 0 0 0 0 0' })).toBeInTheDocument();
    await user.click(hours.getByRole('button', { name: 'By year' }));
    expect(hours.getByRole('img', { name: 'Mon, 09:00 to 10:00: 2 tasks finished' })).toBeInTheDocument();
  });

  it('labels the shades with the counts they stand for', () => {
    const at9 = (n: number, date: number) =>
      Array.from({ length: n }, () => doneAt(new Date(2026, 9, date, 9), ['Work']));
    render(<Insights tasks={[at9(2, 5), at9(4, 6), at9(5, 7), at9(8, 8)].flat()} now={NOW} />);
    const legend = card('Finished tasks per day').getByRole('list', { name: 'Tasks per square' });
    expect([...legend.children].map((li) => li.textContent)).toEqual(['0', '1–3', '4', '5', '6+']);
  });

  it('draws finished tasks by category and steps through months', async () => {
    const user = userEvent.setup();
    render(<Insights tasks={finished()} now={NOW} />);
    const radar = card('Finished tasks by category');
    const labels = () => [...document.querySelectorAll('.radar-label')].map((t) => t.textContent);
    expect(labels()).toEqual(['Errands 1', 'Home 1', 'Work 2', 'No category 1']);
    expect(radar.getByRole('img', { name: 'Work: 2 tasks finished' })).toBeInTheDocument();
    await user.click(radar.getByRole('button', { name: 'By month' }));
    expect(radar.getByText('3 tasks finished in October 2026')).toBeInTheDocument();
    // Categories without finished tasks keep their place but get no mark.
    expect(labels()).toEqual(['Errands 1', 'Home 0', 'Work 1', 'No category 1']);
    expect(radar.getAllByRole('img')).toHaveLength(3);
    await user.click(radar.getByRole('button', { name: 'Previous month' }));
    expect(radar.getByText('No tasks finished in September 2026')).toBeInTheDocument();
    expect(radar.queryAllByRole('img')).toHaveLength(0);
    await user.click(radar.getByRole('button', { name: 'Next month' }));
    expect(radar.getByRole('button', { name: 'Next month' })).toBeDisabled();
    await user.click(radar.getByRole('button', { name: 'By year' }));
    await user.click(radar.getByRole('button', { name: 'Previous year' }));
    expect(labels()).toEqual(['Errands 0', 'Home 1', 'Work 2', 'No category 0']);
  });

  it('falls back to bars when there are too few categories for a shape', () => {
    render(<Insights tasks={[doneAt(new Date(2026, 9, 1), ['Work', 'Home'])]} now={NOW} />);
    const radar = card('Finished tasks by category');
    expect(document.querySelector('.radar-svg')).toBeNull();
    expect(radar.getByLabelText('Home: 1 tasks')).toBeInTheDocument();
  });

  it('draws the 12 largest categories, shortens long names, and lists every one in the table', () => {
    const names = Array.from(
      { length: 13 },
      (_, i) => `Category number ${String.fromCharCode(65 + i)} with a long name`,
    );
    const when = new Date(2026, 9, 1);
    // Each twice except the first, which is left out of the drawing.
    render(<Insights tasks={[doneAt(when, names), doneAt(when, names.slice(1))]} now={NOW} />);
    const radar = card('Finished tasks by category');
    expect(radar.getByText(/Showing the 12 largest categories; 1 more in the table\.$/)).toBeInTheDocument();
    expect(radar.getAllByRole('img')).toHaveLength(12);
    expect(radar.getAllByRole('row')).toHaveLength(14);
    expect([...document.querySelectorAll('.radar-label')][3]).toHaveTextContent(/^Category.*… 2$/);
  });

  it('steps the weekly chart 12 weeks at a time, up to the current week', async () => {
    const user = userEvent.setup();
    render(<Insights tasks={[makeTask({ created: -100, dueDate: day(-95) })]} now={NOW} />);
    const weekly = card('Completed and overdue per week');
    const weeks = () =>
      weekly
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getByRole('rowheader').textContent);
    expect(weekly.getByText('Jul 27 to Oct 18')).toBeInTheDocument();
    expect(weekly.getByRole('button', { name: 'Next 12 weeks' })).toBeDisabled();
    expect(weekly.getByRole('button', { name: 'Today' })).toBeDisabled();
    await user.click(weekly.getByRole('button', { name: 'Previous 12 weeks' }));
    expect(weekly.getByText('May 4 to Jul 26')).toBeInTheDocument();
    expect(weeks()).toHaveLength(12);
    expect(weeks().at(-1)).toBe('Jul 20');
    // The only task was created in this window.
    expect(weekly.getByRole('button', { name: 'Previous 12 weeks' })).toBeDisabled();
    await user.click(weekly.getByRole('button', { name: 'Next 12 weeks' }));
    expect(weekly.getByText('Jul 27 to Oct 18')).toBeInTheDocument();
    await user.click(weekly.getByRole('button', { name: 'Previous 12 weeks' }));
    await user.click(weekly.getByRole('button', { name: 'Today' }));
    expect(weekly.getByText('Jul 27 to Oct 18')).toBeInTheDocument();
  });

  it('plots completed minus created over 7 days as a line around zero', async () => {
    const user = userEvent.setup();
    const list = [
      makeTask({ created: -400 }), // Sep 10, 2025
      makeTask({ created: -40 }), // Sep 5
      walk(makeTask({ created: -500 }), [['done', -20]]), // finished Sep 25
      makeTask({ created: -3 }), // Oct 12
      walk(makeTask({ created: -3 }), [['done', -1]]),
    ];
    render(<Insights tasks={list} now={NOW} />);
    const net = card('Completed minus created');
    const svg = () => net.getByRole('group', { name: /^Completed minus created over/ }) as unknown as SVGSVGElement;
    const xTicks = () => [...svg().querySelectorAll('.tick')].slice(3).map((t) => t.textContent);
    expect(net.getByText('Behind by 1 in the past year: 2 completed, 3 created')).toBeInTheDocument();
    expect(
      net.getByRole('group', { name: 'Completed minus created over 7 days, each day of the past year' }),
    ).toBeInTheDocument();
    expect(net.getByText('Ahead: more completed than created')).toBeInTheDocument();
    expect(svg().querySelectorAll('.net-area')).toHaveLength(2);
    expect(xTicks().slice(0, 2)).toEqual(['Nov', 'Dec']);
    // Only days with something created or completed, newest first.
    expect(
      net
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent),
    ).toEqual(['Oct 1401\u22121', 'Oct 1220\u22122', 'Sep 2501+1', 'Sep 510\u22121']);
    act(() => net.getByRole('img', { name: /^Completed minus created over/ }).focus());
    expect(net.getByRole('tooltip')).toHaveTextContent(
      'Thu, Oct 15: net \u22121 over the 7 days to here (1 completed, 2 created)',
    );

    await user.click(net.getByRole('button', { name: 'By month' }));
    expect(net.getByText('Behind by 1 in October 2026: 1 completed, 2 created')).toBeInTheDocument();
    expect(xTicks()).toEqual(['Oct 1', 'Oct 8', 'Oct 15', 'Oct 22', 'Oct 29']);
    await user.click(net.getByRole('button', { name: 'Previous month' }));
    expect(net.getByText('Even in September 2026: 1 completed, 1 created')).toBeInTheDocument();
    await user.click(net.getByRole('button', { name: 'Previous month' }));
    expect(net.getByText('No tasks created or completed in August 2026')).toBeInTheDocument();

    await user.click(net.getByRole('button', { name: 'By year' }));
    expect(net.getByText('Behind by 1 in 2026: 2 completed, 3 created')).toBeInTheDocument();
    expect(xTicks().slice(0, 3)).toEqual(['Jan', 'Feb', 'Mar']);
    await user.click(net.getByRole('button', { name: 'Previous year' }));
    expect(net.getByText('Behind by 2 in 2025: 0 completed, 2 created')).toBeInTheDocument();
    // The oldest task was created in 2025, 500 days ago.
    expect(net.getByRole('button', { name: 'Previous year' })).toBeDisabled();
  });

  it('says when a period is ahead or even', () => {
    const done = (created: number, finished: number) => walk(makeTask({ created }), [['done', finished]]);
    const { unmount } = render(<Insights tasks={[done(-500, -2)]} now={NOW} />);
    expect(
      card('Completed minus created').getByText('Ahead by 1 in the past year: 1 completed, 0 created'),
    ).toBeInTheDocument();
    act(() => {
      unmount();
    });
    render(<Insights tasks={[done(-5, -2)]} now={NOW} />);
    expect(
      card('Completed minus created').getByText('Even in the past year: 1 completed, 1 created'),
    ).toBeInTheDocument();
  });

  it('draws the net chart without any tasks', () => {
    render(<Insights tasks={[]} now={NOW} />);
    const net = card('Completed minus created');
    expect(net.getByText('No tasks created or completed in the past year')).toBeInTheDocument();
    expect(net.queryByRole('button', { name: 'Previous year' })).toBeNull();
  });

  it('names months over the week that holds the 1st', () => {
    const text = (from: Date, to: Date) => monthLabels(from, to).map((l) => `${l.col} ${l.text}`);
    expect(text(new Date(2026, 0, 1), new Date(2026, 3, 1))).toEqual(['0 Jan', '4 Feb', '8 Mar']);
    // A partial first month is named only if the next name leaves it room.
    expect(text(new Date(2025, 9, 20), new Date(2025, 11, 2))).toEqual(['1 Nov', '6 Dec']);
    expect(text(new Date(2025, 9, 6), new Date(2025, 10, 2))).toEqual(['0 Oct', '3 Nov']);
    expect(text(new Date(2025, 9, 6), new Date(2025, 9, 9))).toEqual(['0 Oct']);
  });

  it('puts spider graph rings at whole numbers', () => {
    expect(ringValues(0)).toEqual([1]);
    expect(ringValues(3)).toEqual([1, 2, 3]);
    expect(ringValues(5)).toEqual([2, 4, 6]);
    expect(ringValues(184)).toEqual([50, 100, 150, 200]);
  });
});

const box = (low: number, q1: number, median: number, q3: number, high: number) => ({
  low: low * DAY_MS,
  q1: q1 * DAY_MS,
  median: median * DAY_MS,
  q3: q3 * DAY_MS,
  high: high * DAY_MS,
});

describe('chart parts', () => {
  const data = [
    { key: 'a', label: 'Alpha', value: 3, color: 'red' },
    { key: 'b', label: 'Beta', value: 0, color: 'blue' },
  ];

  it('shows a tooltip on hover and focus', () => {
    render(<ShareBar data={data} unit="items" />);
    const seg = screen.getByLabelText('Alpha: 3 items (100%)');
    expect(screen.queryByLabelText('Beta: 0 items (0%)')).toBeNull();
    fireEvent.pointerEnter(seg);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Alpha: 3 items (100%)');
    fireEvent.pointerLeave(seg);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(seg);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.blur(seg);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('renders bar lists with a custom unit', () => {
    render(<BarList data={data} unit="items" />);
    expect(screen.getByLabelText('Alpha: 3 items')).toHaveStyle({ width: '100%' });
  });

  it('draws box plots on a shared scale from zero', () => {
    const { container } = render(
      <BoxPlotList
        format={humanDuration}
        logFloor={MINUTE_MS}
        rows={[
          { key: 'a', label: 'Alpha', count: 5, box: box(1, 2, 3, 4, 8) },
          { key: 'b', label: 'Beta', count: 1, box: box(0.5, 0.5, 0.5, 0.5, 0.5) },
        ]}
      />,
    );
    // Whiskers run from 1 to 8 days: steps of 2 days from 0 to 8.
    const alpha = screen.getByLabelText(
      'Alpha: median 3 days, IQR 2 days to 4 days, whiskers 1 day to 8 days, 5 tasks',
    );
    expect(alpha.querySelector('.box-whisker')).toHaveStyle({ left: '12.5%', width: '87.5%' });
    expect(alpha.querySelector('.box')).toHaveStyle({ left: '25%', width: '25%' });
    expect(alpha.querySelector('.box-median')).toHaveStyle({ left: '37.5%' });
    expect(
      screen.getByLabelText('Beta: median 12 h, IQR 12 h to 12 h, whiskers 12 h to 12 h, 1 task'),
    ).toBeInTheDocument();
    expect(screen.getByText('3 days')).toHaveClass('bar-value');
    expect([...container.querySelectorAll('.box-ticks span')].map((t) => t.textContent)).toEqual([
      '0',
      '2 days',
      '4 days',
      '6 days',
      '8 days',
    ]);
  });

  it('fits box plot scales to the lowest and highest whisker shown', () => {
    const scale = (...boxes: [low: number, high: number][]) => {
      const rows = boxes.map(([low, high], i) => ({
        key: `r${i}`,
        label: `R${i}`,
        count: 1,
        box: { low: low * DAY_MS, q1: low * DAY_MS, median: low * DAY_MS, q3: high * DAY_MS, high: high * DAY_MS },
      }));
      const { container, unmount } = render(<BoxPlotList format={humanDuration} logFloor={MINUTE_MS} rows={rows} />);
      const ticks = [...container.querySelectorAll('.box-ticks span')].map((t) => t.textContent);
      const whisker = container.querySelector('.box-whisker') as HTMLElement;
      const place = [parseFloat(whisker.style.left), parseFloat(whisker.style.width)];
      act(() => {
        unmount();
      });
      return { ticks, place };
    };
    // Starts below the lowest whisker, not at zero: 12 to 35 days in steps of a week.
    const { ticks, place } = scale([12, 33], [15, 20]);
    expect(ticks).toEqual(['7 days', '14 days', '21 days', '28 days', '35 days']);
    expect(place[0]).toBeCloseTo((5 / 28) * 100);
    expect(place[1]).toBeCloseTo((21 / 28) * 100);
    // From zero, in steps of two months.
    expect(scale([0, 170]).ticks).toEqual(['0', '2 months', '4 months', '6 months']);
    // Small ranges get hour steps.
    expect(scale([0.25, 0.9]).ticks).toEqual(['4 h', '8 h', '12 h', '16 h', '20 h', '1 day']);
    // All values equal: a step around the value, or a minute step at zero.
    expect(scale([9, 9]).ticks).toEqual(['9 days', '12 days']);
    expect(scale([0, 0]).ticks).toEqual(['0', '1 min']);
  });

  it('switches box plots between a linear and a log scale', () => {
    const rows = [
      { key: 'a', label: 'Alpha', count: 5, box: box(1, 2, 3, 4, 8) },
      {
        key: 'b',
        label: 'Beta',
        count: 1,
        box: { low: 30_000, q1: 0.1 * DAY_MS, median: 0.5 * DAY_MS, q3: 0.5 * DAY_MS, high: 0.5 * DAY_MS },
      },
    ];
    const { container } = render(<BoxPlotList format={humanDuration} logFloor={MINUTE_MS} rows={rows} />);
    const ticks = () => [...container.querySelectorAll('.box-ticks span')].map((t) => t.textContent);
    const alpha = () => screen.getByLabelText(/^Alpha:/);
    const beta = () => screen.getByLabelText(/^Beta:/);
    expect(screen.getByRole('button', { name: 'Linear' })).toHaveAttribute('aria-pressed', 'true');
    expect(ticks()).toEqual(['0', '2 days', '4 days', '6 days', '8 days']);

    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(screen.getByRole('button', { name: 'Log' })).toHaveAttribute('aria-pressed', 'true');
    // The floor is the left edge, labelled 0; then round durations at least a decade apart.
    expect(ticks()).toEqual(['0', '10 min', '2 h', '1 day', '14 days']);
    // Each position is its log distance from the floor, as a share of the whole scale.
    const end = Math.log10((14 * DAY_MS) / MINUTE_MS);
    const pos = (ms: number) => (Math.log10(ms / MINUTE_MS) / end) * 100;
    const whisker = alpha().querySelector('.box-whisker') as HTMLElement;
    expect(parseFloat(whisker.style.left)).toBeCloseTo(pos(DAY_MS));
    expect(parseFloat(whisker.style.width)).toBeCloseTo(pos(8 * DAY_MS) - pos(DAY_MS));
    const boxEl = alpha().querySelector('.box') as HTMLElement;
    expect(parseFloat(boxEl.style.left)).toBeCloseTo(pos(2 * DAY_MS));
    // Values below the floor are drawn at the floor.
    expect((beta().querySelector('.box-whisker') as HTMLElement).style.left).toBe('0%');

    fireEvent.click(screen.getByRole('button', { name: 'Linear' }));
    expect(ticks()).toEqual(['0', '2 days', '4 days', '6 days', '8 days']);
    expect((alpha().querySelector('.box-whisker') as HTMLElement).style.left).toBe('12.5%');
  });

  it('picks log ticks at round durations at least a decade apart', () => {
    expect(logTicks(MINUTE_MS, 8 * DAY_MS)).toEqual([MINUTE_MS, 10 * MINUTE_MS, 2 * HOUR_MS, DAY_MS, 14 * DAY_MS]);
    // The tick before the end is dropped when it would sit too close to it.
    expect(logTicks(MINUTE_MS, 40 * MINUTE_MS)).toEqual([MINUTE_MS, HOUR_MS]);
    expect(logTicks(MINUTE_MS, 2 * MINUTE_MS)).toEqual([MINUTE_MS, 2 * MINUTE_MS]);
  });

  it('picks round steps', () => {
    expect([0.03, 1, 1.5, 3, 7, 12].map(niceStep)).toEqual([0.05, 1, 2, 5, 10, 20]);
  });

  it('signs net counts with a real minus sign', () => {
    expect([signed(3), signed(0), signed(-2)]).toEqual(['+3', '0', '\u22122']);
  });

  describe('net line', () => {
    const draw = (values: number[], days = values.length, xLabels: { i: number; text: string }[] = []) =>
      render(<NetLine label="Net" values={values} days={days} xLabels={xLabels} describe={(i) => `Day ${i + 1}`} />);

    it('puts the zero line in the middle and shades above and below it', () => {
      // 596px for 4 days: 149px each, points at their middles. The last day is still to come.
      const { container } = draw([2, -3, 0], 4);
      expect([...container.querySelectorAll('.tick')].map((t) => t.textContent)).toEqual(['+4', '0', '\u22124']);
      // 204px tall from 10 to 214: zero at 112, 25.5px a task.
      expect(container.querySelector('.zero')).toHaveAttribute('y1', '112');
      expect(container.querySelector('.net-line')).toHaveAttribute('d', 'M110.5,61L259.5,188.5L408.5,112');
      const [ahead, behind] = [...container.querySelectorAll('.net-area')];
      expect(ahead).toHaveAttribute('d', 'M110.5,112L110.5,61L259.5,188.5L408.5,112L408.5,112Z');
      expect(behind).toHaveAttribute('d', ahead.getAttribute('d'));
      // Each copy shows only its own side of zero.
      const clipOf = (el: Element) =>
        container.querySelector(`[id="${(el.getAttribute('clip-path') as string).slice(5, -1)}"] rect`);
      expect(clipOf(ahead)).toHaveAttribute('height', '112');
      expect(clipOf(behind)).toHaveAttribute('y', '112');
    });

    it('leaves out x labels that would run into the one before', () => {
      const { container } = draw(new Array(100).fill(1), 100, [
        { i: 0, text: 'Jan' },
        { i: 2, text: 'Feb' },
        { i: 10, text: 'Mar' },
      ]);
      expect([...container.querySelectorAll('.tick')].slice(3).map((t) => t.textContent)).toEqual(['Jan', 'Mar']);
    });

    it('reads one day at a time by pointer or keyboard', () => {
      const { container } = draw([1, -1, 0, 2], 8);
      const hit = screen.getByRole('img', { name: 'Net. Use the arrow keys to read each day.' });
      vi.spyOn(hit, 'getBoundingClientRect').mockReturnValue({ left: 36, width: 800 } as DOMRect);
      fireEvent.pointerMove(hit, { clientX: 36 + 150 });
      expect(screen.getByRole('tooltip')).toHaveTextContent('Day 2');
      // 596px for 8 days: day 2's middle at 36 + 1.5 × 74.5.
      expect(container.querySelector('.crosshair')).toHaveAttribute('x1', '147.75');
      expect(container.querySelector('.net-dot')).toBeInTheDocument();
      // Past the last day so far, it stays on that day.
      fireEvent.pointerMove(hit, { clientX: 36 + 700 });
      expect(screen.getByRole('tooltip')).toHaveTextContent('Day 4');
      fireEvent.pointerMove(hit, { clientX: 36 + 10 });
      // Focus after the pointer keeps the day it points at.
      fireEvent.focus(hit);
      expect(hit).toHaveAccessibleName('Day 1');
      fireEvent.keyDown(hit, { key: 'ArrowLeft' });
      expect(hit).toHaveAccessibleName('Day 1');
      fireEvent.keyDown(hit, { key: 'ArrowRight' });
      expect(hit).toHaveAccessibleName('Day 2');
      fireEvent.keyDown(hit, { key: 'End' });
      expect(hit).toHaveAccessibleName('Day 4');
      fireEvent.keyDown(hit, { key: 'Home' });
      expect(hit).toHaveAccessibleName('Day 1');
      fireEvent.keyDown(hit, { key: 'a' });
      expect(hit).toHaveAccessibleName('Day 1');
      // With the pointer gone, keys start again from the last day.
      fireEvent.pointerLeave(hit);
      expect(screen.queryByRole('tooltip')).toBeNull();
      fireEvent.keyDown(hit, { key: 'ArrowLeft' });
      expect(hit).toHaveAccessibleName('Day 3');
      fireEvent.blur(hit);
      expect(screen.queryByRole('tooltip')).toBeNull();
      fireEvent.focus(hit);
      expect(screen.getByRole('tooltip')).toHaveTextContent('Day 4');
    });
  });

  it('says when there is nothing to draw box plots from', () => {
    render(<BoxPlotList format={String} rows={[]} logFloor={MINUTE_MS} />);
    expect(screen.getByText('No completed tasks yet.')).toBeInTheDocument();
  });

  it('scales column charts to the measured width', () => {
    let callback: ResizeObserverCallback = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          callback = cb;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const groups = (v: number) => [
      { key: 'w1', label: 'W1', title: 'Week 1', values: [{ key: 'd', label: 'Done', value: v, color: 'red' }] },
      { key: 'w2', label: 'W2', title: 'Week 2', values: [{ key: 'd', label: 'Done', value: 0, color: 'red' }] },
    ];
    const { container, rerender, unmount } = render(<GroupedColumns groups={groups(7)} />);
    const svg = container.querySelector('svg') as SVGSVGElement;
    expect(svg).toHaveAttribute('width', '640');
    act(() => {
      callback([{ contentRect: { width: 100 } } as ResizeObserverEntry], {} as ResizeObserver);
    });
    expect(svg).toHaveAttribute('width', '280');
    // Ticks round up to a clean maximum.
    expect([...svg.querySelectorAll('.tick')].slice(0, 3).map((t) => t.textContent)).toEqual(['0', '5', '10']);
    rerender(<GroupedColumns groups={groups(17)} />);
    expect(svg.querySelectorAll('.tick')[2].textContent).toBe('20');
    rerender(<GroupedColumns groups={groups(40)} />);
    expect(svg.querySelectorAll('.tick')[2].textContent).toBe('50');
    rerender(<GroupedColumns groups={groups(80)} />);
    expect(svg.querySelectorAll('.tick')[2].textContent).toBe('100');
    expect(screen.getByLabelText('Week 1: 80 done')).toBeInTheDocument();
    expect(screen.queryByLabelText('Week 2: 0 done')).toBeNull();
    act(() => {
      unmount();
    });
    expect(disconnect).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('labels every other week on narrow charts and handles no groups', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      key: `w${i}`,
      label: `W${i}`,
      title: `Week ${i}`,
      values: [{ key: 'd', label: 'Done', value: 1, color: 'red' }],
    }));
    const { container, unmount } = render(<GroupedColumns groups={many} />);
    const labels = [...container.querySelectorAll('.tick')].slice(3).map((t) => t.textContent);
    expect(labels).toEqual(['W1', 'W3', 'W5', 'W7', 'W9', 'W11']);
    unmount();
    render(<GroupedColumns groups={[]} />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('draws columns with a rounded top', () => {
    expect(columnPath(0, 100, 10, 20)).toBe('M0,100v-16q0,-4 4,-4h2q4,0 4,4v16z');
    expect(columnPath(0, 100, 10, 2)).toBe('M0,100v0q0,-2 2,-2h6q2,0 2,2v0z');
  });
});

describe('CalendarView', () => {
  const calTasks = () => [
    makeTask({ id: 'h', title: 'Pay rent', priority: 'high', dueDate: day(-1) }),
    makeTask({ id: 'm', title: 'Medium thing', priority: 'medium', dueDate: day(5) }),
    makeTask({ id: 'n', title: 'Plain thing', dueDate: day(5) }),
    walk(makeTask({ id: 'd', title: 'Done thing', priority: 'low', dueDate: day(5) }), [['done', 0]]),
    makeTask({ id: 'l', title: 'Low thing', priority: 'low', dueDate: day(5) }),
    makeTask({ id: 'x', title: 'Next month', dueDate: day(30) }),
    makeTask({ id: 'x2', title: 'Another next month', dueDate: day(30) }),
  ];

  /** jsdom puts the grid at the top of the page, so the window height is the room it fills. */
  const windowHeight = (px: number) => vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(px);

  it('fits chip lines into the grid height', () => {
    // 31px weekdays, 8px frame, 6 × 36px day chrome, 23px per line.
    expect(fitLines(255 + 12 * 23)).toBe(12);
    expect(fitLines(255 + 12 * 23 - 1)).toBe(11);
    expect(fitLines(100)).toBe(0);
  });

  it('shares lines between weeks within bounds', () => {
    // Even share 3.5: rows get 2 to 7 lines. The quiet week is satisfied, the busy one is capped.
    expect(weekLines([0, 4, 20, 0, 0, 0], 21)).toEqual([2, 4, 7, 2, 2, 2]);
    // Plenty of room: quiet weeks still keep half an even share.
    expect(weekLines([1, 1, 1, 1, 1, 1], 60)).toEqual([5, 5, 5, 5, 5, 5]);
    // Spare lines go to the week with the fewest so far; ties go to the earlier week.
    expect(weekLines([5, 5, 0, 0, 0, 0], 13)).toEqual([3, 2, 2, 2, 2, 2]);
    expect(weekLines([5, 5, 0, 0, 0, 0], 14)).toEqual([3, 3, 2, 2, 2, 2]);
    // No room at all: every week still shows one chip and a "more" link.
    expect(weekLines([9, 9, 9, 9, 9, 9], 0)).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it('builds a 6-week grid starting on Monday', () => {
    const grid = monthGrid(new Date(2026, 9, 1));
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual(new Date(2026, 8, 28));
  });

  it('places tasks on their due day and links to them', async () => {
    // 13 lines: two for each week, and the spare one for the busy week of October 19.
    windowHeight(24 + 255 + 13 * 23);
    const user = userEvent.setup();
    const onExportCalendar = vi.fn();
    const onExportTasks = vi.fn();
    render(
      <CalendarView tasks={calTasks()} now={NOW} onExportCalendar={onExportCalendar} onExportTasks={onExportTasks} />,
    );
    expect(screen.getByRole('heading', { name: 'October 2026' })).toBeInTheDocument();
    const rent = screen.getByRole('link', { name: 'Pay rent (High priority, overdue)' });
    expect(rent).toHaveAttribute('href', '#/calendar?task=h');
    expect(rent.closest('[role=gridcell]')).toHaveAccessibleName('Wednesday, October 14');
    const today = screen.getByRole('gridcell', { name: 'Thursday, October 15' });
    expect(today).toHaveClass('is-today');

    const grid = screen.getByRole('grid');
    const rows = (...px: number[]) => `auto ${px.map((p) => `minmax(${p}px, 1fr)`).join(' ')}`;
    expect(grid).toHaveStyle({ height: `${255 + 13 * 23}px` });
    expect(grid.style.gridTemplateRows).toBe(rows(82, 82, 82, 105, 82, 82));

    const busy = screen.getByRole('gridcell', { name: 'Tuesday, October 20' });
    expect(
      within(busy)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Medium thing', 'Low thing']);
    await user.click(within(busy).getByRole('button', { name: '2 more' }));
    expect(within(busy).getByRole('link', { name: 'Done thing (Low priority, done)' })).toHaveClass('is-done');
    // The open day's week grows to fit every task and the "Show fewer" link.
    expect(grid.style.gridTemplateRows).toBe(rows(82, 82, 82, 151, 82, 82));
    expect(grid).toHaveStyle({ height: `${31 + 8 + 5 * 82 + 151}px` });
    await user.click(within(busy).getByRole('button', { name: 'Show fewer' }));
    expect(within(busy).getAllByRole('link')).toHaveLength(2);
    expect(within(busy).getByRole('link', { name: 'Low thing (Low priority)' })).toBeInTheDocument();

    // A taller window fits the whole day.
    windowHeight(768);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(within(busy).getAllByRole('link')).toHaveLength(4);
    expect(within(busy).queryByRole('button')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Export calendar (.ics)' }));
    expect(onExportCalendar).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Export tasks for Thunderbird (.ics)' }));
    expect(onExportTasks).toHaveBeenCalled();
  });

  it('stops following the window size when it closes', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(
      <CalendarView tasks={calTasks()} now={NOW} onExportCalendar={vi.fn()} onExportTasks={vi.fn()} />,
    );
    act(() => {
      unmount();
    });
    expect(remove).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('moves between months', async () => {
    const user = userEvent.setup();
    render(<CalendarView tasks={calTasks()} now={NOW} onExportCalendar={vi.fn()} onExportTasks={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: 'Saturday, October 31' })).toHaveClass('is-outside');
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'September 2026' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('heading', { name: 'October 2026' })).toBeInTheDocument();
  });

  it('shows an agenda list on small screens', async () => {
    media.matches = (q) => q.includes('640');
    const user = userEvent.setup();
    render(<CalendarView tasks={calTasks()} now={NOW} onExportCalendar={vi.fn()} onExportTasks={vi.fn()} />);
    expect(screen.queryByRole('grid')).toBeNull();
    const days = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(days).toEqual(['Wednesday, October 14', 'Tuesday, October 20']);
    expect(screen.getAllByRole('link')).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('Nothing is due this month.')).toBeInTheDocument();
  });

  it('marks today in the agenda', () => {
    media.matches = () => true;
    render(
      <CalendarView
        tasks={[makeTask({ title: 'Today', dueDate: day(0) })]}
        now={NOW}
        onExportCalendar={vi.fn()}
        onExportTasks={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Thursday, October 15' }).closest('li')).toHaveClass('is-today');
  });

  describe('completed view', () => {
    const finished = () => [
      // Due later, but finished two days ago (Oct 13).
      walk(makeTask({ id: 'early', title: 'Finished early', priority: 'high', dueDate: day(10) }), [['done', -2]]),
      // Overdue when it was finished on Oct 13 too, a few hours before the one above; no overdue styling in this view.
      walk(makeTask({ id: 'late', title: 'Finished late', dueDate: day(-5) }), [['done', -2.25]]),
      // Finished last month.
      walk(makeTask({ id: 'sept', title: 'September work', dueDate: day(-30) }), [['done', -25]]),
      // Reopened after being done: no completion date any more.
      walk(makeTask({ id: 'reopened', title: 'Reopened', dueDate: day(1) }), [
        ['done', -3],
        ['doing', -1],
      ]),
      makeTask({ id: 'open', title: 'Still open', dueDate: day(2) }),
    ];

    it('places only finished tasks, on the day they were completed', () => {
      const [early, , sept, reopened, open] = finished();
      expect(calendarDay(early, 'completed')).toBe(day(-2));
      expect(calendarDay(early, 'due')).toBe(day(10));
      expect(calendarDay(sept, 'completed')).toBe(day(-25));
      expect(calendarDay(reopened, 'completed')).toBeNull();
      expect(calendarDay(open, 'completed')).toBeNull();
      expect(calendarDay({ ...early, completedAt: null }, 'completed')).toBeNull();
    });

    it('switches between due dates (the default) and completed tasks', async () => {
      const user = userEvent.setup();
      render(<CalendarView tasks={finished()} now={NOW} onExportCalendar={vi.fn()} onExportTasks={vi.fn()} />);
      const due = screen.getByRole('button', { name: 'Due dates' });
      const completed = screen.getByRole('button', { name: 'Completed' });
      expect(due).toHaveAttribute('aria-pressed', 'true');
      expect(completed).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('grid', { name: 'October 2026, due dates' })).toBeInTheDocument();
      expect(screen.getByText('4 tasks due this month')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Finished late (done)' })).toHaveClass('is-done');

      await user.click(completed);
      expect(completed).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('grid', { name: 'October 2026, completed tasks' })).toBeInTheDocument();
      expect(screen.getByText('2 tasks completed this month')).toBeInTheDocument();
      expect(screen.getByText(/on the day they were moved to Done/)).toBeInTheDocument();
      const day13 = screen.getByRole('gridcell', { name: 'Tuesday, October 13' });
      expect(
        within(day13)
          .getAllByRole('link')
          .map((l) => l.textContent),
      ).toEqual(['Finished late', 'Finished early']);
      const late = within(day13).getByRole('link', { name: 'Finished late' });
      expect(late).not.toHaveClass('is-done');
      expect(late).not.toHaveClass('is-overdue');
      expect(late).toHaveAttribute('href', '#/calendar?task=late');
      expect(within(day13).getByRole('link', { name: 'Finished early (High priority)' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Reopened|Still open/ })).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Previous month' }));
      expect(screen.getByText('1 task completed this month')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'September work' })).toBeInTheDocument();

      await user.click(due);
      expect(screen.getByRole('grid', { name: 'September 2026, due dates' })).toBeInTheDocument();
      expect(screen.getByText('1 task due this month')).toBeInTheDocument();
    });

    it('orders a day by completion time, then by title for simultaneous completions', async () => {
      const user = userEvent.setup();
      const tasks = [
        walk(makeTask({ title: 'Zebra', priority: 'high' }), [['done', -1]]),
        walk(makeTask({ title: 'Beta' }), [['done', -1]]),
        walk(makeTask({ title: 'Alpha' }), [['done', -1]]),
        walk(makeTask({ title: 'First' }), [['done', -1.25]]),
      ];
      render(<CalendarView tasks={tasks} now={NOW} onExportCalendar={vi.fn()} onExportTasks={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: 'Completed' }));
      const day14 = screen.getByRole('gridcell', { name: 'Wednesday, October 14' });
      expect(
        within(day14)
          .getAllByRole('link')
          .map((l) => l.textContent),
      ).toEqual(['First', 'Alpha', 'Beta', 'Zebra']);
    });

    it('shows an empty completed month in the agenda', async () => {
      media.matches = () => true;
      const user = userEvent.setup();
      render(<CalendarView tasks={finished()} now={NOW} onExportCalendar={vi.fn()} onExportTasks={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: 'Completed' }));
      expect(screen.getByRole('heading', { name: 'Tuesday, October 13' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Next month' }));
      expect(screen.getByText('Nothing was completed this month.')).toBeInTheDocument();
      expect(screen.getByText('0 tasks completed this month')).toBeInTheDocument();
    });
  });
});

describe('DataMenu', () => {
  function setup(taskCount = 2) {
    const props = {
      taskCount,
      onBackup: vi.fn(),
      onExportTasks: vi.fn(),
      onExportCalendar: vi.fn(),
      onRestore: vi.fn(),
      onError: vi.fn(),
      onFolderBackup: vi.fn(),
      folderBackupOn: false,
    };
    render(<DataMenu {...props} />);
    return props;
  }
  const backupFile = (n: number) =>
    new File(
      [
        serializeBackup(
          { tasks: Array.from({ length: n }, (_, i) => makeTask({ id: `b${i}` })), tags: [], categories: [] },
          NOW,
        ),
      ],
      'backup.json',
      {
        type: 'application/json',
      },
    );

  it('opens, runs actions, and closes', async () => {
    const user = userEvent.setup();
    const p = setup();
    const toggle = screen.getByRole('button', { name: 'Data' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/saved only in this browser/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back up tasks (.json)' }));
    expect(p.onBackup).toHaveBeenCalled();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Export tasks for Thunderbird (.ics)' }));
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Export calendar (.ics)' }));
    expect(p.onExportTasks).toHaveBeenCalled();
    expect(p.onExportCalendar).toHaveBeenCalled();
  });

  it('closes on Escape and outside clicks', async () => {
    const user = userEvent.setup();
    setup();
    const toggle = screen.getByRole('button', { name: 'Data' });
    await user.click(toggle);
    await user.keyboard('a');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    await user.click(screen.getByText(/saved only/));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // The outside-click listener attaches after paint.
    await vi.waitFor(() => {
      fireEvent.mouseDown(document.body);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });
  });

  it('restores a backup by replacing or merging', async () => {
    const user = userEvent.setup();
    const p = setup(1);
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    await user.click(screen.getByRole('button', { name: 'Data' }));
    await user.click(screen.getByRole('button', { name: 'Restore from backup' }));
    expect(click).toHaveBeenCalled();
    const input = screen.getByTestId('restore-input') as HTMLInputElement;

    await user.upload(input, backupFile(3));
    const dialog = await screen.findByRole('dialog', { name: 'Restore from backup' });
    expect(dialog).toHaveTextContent('The backup holds 3 tasks. This board has 1.');
    await user.click(within(dialog).getByRole('button', { name: 'Replace tasks' }));
    expect(p.onRestore).toHaveBeenLastCalledWith(expect.objectContaining({ tasks: expect.any(Array) }), 'replace');
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.upload(input, backupFile(1));
    const again = await screen.findByRole('dialog');
    expect(again).toHaveTextContent('The backup holds 1 task.');
    await user.click(within(again).getByRole('button', { name: 'Merge tasks' }));
    expect(p.onRestore).toHaveBeenLastCalledWith(expect.anything(), 'merge');

    await user.upload(input, backupFile(1));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.upload(input, backupFile(1));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(p.onRestore).toHaveBeenCalledTimes(2);
  });

  it('reports files that are not backups', async () => {
    const p = setup();
    const input = screen.getByTestId('restore-input') as HTMLInputElement;
    await userEvent.upload(input, new File(['nope'], 'x.json', { type: 'application/json' }));
    await vi.waitFor(() => expect(p.onError).toHaveBeenCalledWith(expect.stringMatching(/not valid JSON/)));
    fireEvent.change(input, { target: { files: [] } });
    expect(p.onError).toHaveBeenCalledTimes(1);
  });
});
