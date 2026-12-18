import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '../src/io/download';
import { renderWrappedImage } from '../src/io/wrappedImage';
import type { Task } from '../src/model/task';
import { emptyDb } from '../src/store/storage';
import { App } from '../src/ui/App';
import { makeTask, NOW } from './helpers';

vi.mock('../src/io/download', async (orig) => ({
  ...(await orig<typeof import('../src/io/download')>()),
  downloadBlob: vi.fn(),
}));
vi.mock('../src/io/wrappedImage', () => ({ renderWrappedImage: vi.fn() }));

const DAY = 86_400_000;
function done(when: Date, over: Partial<Task> = {}): Task {
  const before = (days: number) => new Date(when.getTime() - days * DAY).toISOString();
  return {
    ...makeTask(),
    status: 'done',
    createdAt: before(10),
    startedAt: before(2),
    completedAt: when.toISOString(),
    dueDate: '2030-01-01',
    originalDueDate: '2030-01-01',
    ...over,
  };
}
const moved = { from: '2026-01-01', to: '2030-01-01', changedAt: '2026-01-01T00:00:00.000Z' };
const many = (n: number, year = 2026, over: Partial<Task> = {}) =>
  Array.from({ length: n }, (_, i) => done(new Date(year, 0, 7 + 7 * i, 12), over));

/** Opens the app and waits for the route to settle. */
async function open(tasks: Task[], hash = '#/wrapped') {
  location.hash = hash;
  await act(async () => {
    render(<App load={() => ({ db: { ...emptyDb(), tasks } })} save={() => true} />);
  });
  return userEvent.setup();
}
const title = () => screen.getByRole('dialog').querySelector('h3')!.textContent;
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
/** Goes through every card and returns the headings. */
function allTitles() {
  const titles = [title()];
  while (screen.queryByRole('button', { name: 'Next' })) {
    next();
    titles.push(title());
  }
  return titles;
}
const goTo = (text: string) => {
  while (!title()!.includes(text)) next();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(downloadBlob).mockClear();
});

describe('year in review', () => {
  it('opens from Insights and returns there', async () => {
    const user = await open([...many(3), ...many(2, 2025)], '#/insights');
    const strip = within(screen.getByRole('group', { name: 'Your year in tasks' }));
    expect(strip.getAllByRole('link').map((a) => a.textContent)).toEqual(['Your 2026 in tasks', '2025']);
    const link = strip.getByRole('link', { name: 'Your 2025 in tasks' });
    await user.click(link);
    const dialog = await screen.findByRole('dialog', { name: 'Your 2025 in tasks' });
    expect(title()).toBe('Your 2025');
    expect(within(dialog).getByRole('heading', { level: 3 })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Insights' })).toHaveAttribute('aria-current', 'page');
    await vi.waitFor(() => expect(document.title).toBe('Your year, Todo board'));
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(location.hash).toBe('#/insights');
    await vi.waitFor(() => expect(link).toHaveFocus());
  });

  it('is not offered before anything is finished', async () => {
    const user = await open([makeTask()], '#/insights');
    expect(screen.queryByRole('group', { name: 'Your year in tasks' })).toBeNull();
    await act(async () => {
      location.hash = '#/wrapped';
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(title()).toBe('Nothing finished yet');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(location.hash).toBe('#/insights'));
  });

  it('shows the latest year when the one asked for has nothing', async () => {
    await open(many(2), '#/wrapped?year=1999');
    expect(title()).toBe('Your 2026 so far');
  });

  it('tells the whole story of a full year', async () => {
    await open([
      ...many(12, 2026, { categories: ['Work'], tags: ['errand'], dueDateHistory: [moved] }),
      ...many(10, 2025, { createdAt: new Date(2025, 0, 5).toISOString() }),
    ]);
    expect(allTitles()).toEqual([
      'Your 2026 so far',
      'You finished 12 tasks on 12 days',
      'January was your busiest month',
      'Wednesday is your day, 12:00 is your hour',
      'Work came up most often',
      'Your hall of fame',
      'You finished 100% on time',
      'You are a negotiator',
      'You finished 2 tasks more than at this point in 2025',
      'Your 2026 so far, all in one',
    ]);
    const summary = within(screen.getByRole('dialog'));
    expect(summary.getByText('Work')).toBeInTheDocument();
    expect(summary.getByText('Negotiator')).toBeInTheDocument();
  });

  it('leaves out cards without enough data', async () => {
    await open(many(1, 2025));
    expect(allTitles()).toEqual([
      'Your 2025',
      'You finished 1 task on 1 day',
      'January was your busiest month',
      'Your hall of fame',
      'You finished 100% on time',
      'Your 2025, all in one',
    ]);
    expect(screen.getByText(/The image shows figures, but no task titles/)).toBeInTheDocument();
  });

  it('describes bars and rankings in words', async () => {
    await open(many(10, 2026, { tags: ['errand'] }));
    goTo('busiest month');
    const months = within(screen.getByRole('list', { name: 'Finished tasks per month' }));
    expect(months.getAllByRole('listitem')).toHaveLength(12);
    expect(months.getByText('January: 4 tasks')).toBeInTheDocument();
    goTo('your hour');
    expect(screen.getByText('12:00 to 13:00: 10 tasks')).toBeInTheDocument();
    goTo('errand came up');
    expect(screen.queryByText('Top categories')).toBeNull();
    expect(screen.getByText('Top tags')).toBeInTheDocument();
  });

  it('names the tasks in the hall of fame', async () => {
    await open([
      done(new Date(2026, 3, 1), { title: 'Once moved', dueDateHistory: [moved] }),
      done(new Date(2026, 3, 2), { title: 'Slow one', createdAt: new Date(2026, 0, 1).toISOString() }),
    ]);
    goTo('hall of fame');
    expect(screen.getByText('Slow one')).toBeInTheDocument();
    expect(screen.getByText('moved once')).toBeInTheDocument();
    next();
    expect(screen.getByText('Once')).toBeInTheDocument();
  });

  it('names the task that haunted you', async () => {
    const ghost = { ...makeTask({ title: 'Renew passport', created: -100 }), originalDueDate: '2026-09-15' };
    await open([...many(1), { ...ghost, dueDateHistory: [moved, moved, moved] }]);
    expect(allTitles().slice(3, 6)).toEqual([
      'Your hall of fame',
      'You were haunted by Renew passport',
      'You finished 100% on time',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Past its first due date').nextSibling).toHaveTextContent('30 days');
    expect(dialog.getByText('Due date moved').nextSibling).toHaveTextContent('3 times');
    expect(dialog.queryByText('Came back')).toBeNull();
    expect(dialog.getByText('It is still out there.')).toBeInTheDocument();
  });

  it('says how the haunting ended', async () => {
    const at = (month: number, day: number) => new Date(2026, month, day, 12).toISOString();
    const back = done(new Date(2026, 6, 3), {
      title: 'Boomerang',
      statusHistory: [
        { status: 'todo', at: at(0, 1) },
        { status: 'doing', at: at(0, 2) },
        { status: 'todo', at: at(0, 3) },
        { status: 'done', at: new Date(2026, 6, 3).toISOString() },
      ],
    });
    await open([back]);
    goTo('haunted');
    expect(title()).toBe('You were haunted by Boomerang');
    expect(screen.getByText('Came back').nextSibling).toHaveTextContent('Once');
    expect(screen.queryByText('Past its first due date')).toBeNull();
    expect(screen.queryByText('Due date moved')).toBeNull();
    expect(screen.getByText('You laid it to rest on Jul 3.')).toBeInTheDocument();
  });

  it('remembers what was still open when a past year ended', async () => {
    const ghost = { ...makeTask({ title: 'Attic', created: -400 }), originalDueDate: '2025-11-01' };
    await open([...many(1, 2025), ghost]);
    goTo('haunted');
    expect(screen.getByText('It was still open when the year ended.')).toBeInTheDocument();
  });

  it('counts several moves of one task', async () => {
    await open([done(new Date(2026, 3, 1), { dueDateHistory: [moved, moved] })]);
    goTo('hall of fame');
    expect(screen.getByText('moved 2 times')).toBeInTheDocument();
    next();
    expect(screen.getByText('2 times')).toBeInTheDocument();
  });

  it.each([
    [2, 3, 'You finished 1 task fewer than in 2024'],
    [2, 2, 'You finished exactly as many tasks as in 2024'],
  ])('compares %i with %i tasks', async (now, before, heading) => {
    await open([...many(now, 2025), ...many(before, 2024, { createdAt: new Date(2024, 0, 4).toISOString() })]);
    goTo('2024');
    expect(title()).toBe(heading);
    expect(screen.getByRole('row', { name: `Tasks finished ${before} ${now}` })).toBeInTheDocument();
    expect(screen.queryByText(/Both years are counted/)).toBeNull();
    expect(
      screen.getByText('Your first task dates from Jan 4, 2024, so that year is not a full one.'),
    ).toBeInTheDocument();
  });

  it('moves by key, button and tap, and stops at both ends', async () => {
    const user = await open(many(1));
    const at = (n: number) => expect(screen.getByRole('img', { name: `Card ${n} of 6` })).toBeInTheDocument();
    at(1);
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await user.keyboard('{ArrowLeft}');
    at(1);
    await user.keyboard('{ArrowRight}');
    at(2);
    expect(screen.getByRole('dialog').querySelector('h3')).toHaveFocus();
    await user.keyboard('{ArrowLeft}a');
    at(1);
    const stage = document.querySelector('.story-stage') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 300 } as DOMRect);
    fireEvent.click(stage, { clientX: 150 });
    at(2);
    fireEvent.click(stage, { clientX: 50 });
    at(1);
    next();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    at(1);
    allTitles();
    at(6);
    await user.keyboard('{ArrowRight}');
    at(6);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await vi.waitFor(() => expect(location.hash).toBe('#/insights'));
  });

  it('saves the summary as an image without passing on task titles', async () => {
    const png = new Blob(['png']);
    vi.mocked(renderWrappedImage).mockResolvedValue(png);
    const secret = { title: 'Secret plan', categories: ['Work'], dueDateHistory: [moved, moved] };
    const user = await open(many(2, 2026, secret));
    allTitles();
    await user.click(screen.getByRole('button', { name: 'Save as image' }));
    expect(downloadBlob).toHaveBeenCalledWith('todo-board-2026.png', png);
    expect(JSON.stringify(vi.mocked(renderWrappedImage).mock.calls)).not.toContain('Secret');
    await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Image saved'));
    // Pressing the button does not also turn the page.
    expect(title()).toBe('Your 2026 so far, all in one');
  });

  it('says so when the image cannot be created', async () => {
    vi.mocked(renderWrappedImage).mockResolvedValue(null);
    const user = await open(many(1));
    allTitles();
    await user.click(screen.getByRole('button', { name: 'Save as image' }));
    await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('could not create the image'));
    expect(downloadBlob).not.toHaveBeenCalled();
  });
});
