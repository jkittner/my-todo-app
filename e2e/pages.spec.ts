import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { NOW, SAMPLE_DB, SAMPLE_TASKS } from './fixtures';
import { generateDb } from './generate';
import { column, openApp, stored, STORAGE_KEY } from './helpers';

test('insights shows charts, flow figures, and the month table', async ({ page }) => {
  await openApp(page, '#/insights');
  await expect(page.getByRole('heading', { name: 'Insights' })).toBeVisible();
  for (const title of [
    'Tasks by status',
    'Tasks by priority',
    'Tasks by category',
    'Priority and status',
    'Completed and overdue per week',
    'Finished tasks per day',
    'Finished tasks by time of day',
    'Finished tasks by category',
  ])
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByText('Rescheduled tasks')).toBeVisible();
  const table = page.getByRole('region', { name: 'Due in October 2026' });
  await expect(table.getByRole('row')).toHaveCount(8);
  await table.getByRole('link', { name: 'Book bike service' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible();
  await expect(page).toHaveURL(/#\/insights\?task=t-bike$/);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#\/insights$/);
  await expect(page.getByRole('heading', { name: 'Insights' })).toBeVisible();
});

test('insights charts move through time on their own', async ({ page }) => {
  // An open task from long ago gives the weekly chart something to step back to.
  const old = { ...SAMPLE_TASKS[0], id: 't-ancient', createdAt: '2026-05-20T09:00:00.000Z' };
  await openApp(page, '#/insights', { ...SAMPLE_DB, tasks: [...SAMPLE_TASKS, old] });
  const card = (title: string) =>
    page.locator('.chart-card', { has: page.getByRole('heading', { name: title, exact: true }) });

  const days = card('Finished tasks per day');
  await expect(days.getByText('4 tasks finished in the past year')).toBeVisible();
  await expect(days.locator('.heat-cell')).toHaveCount(365);
  await days.getByRole('img', { name: 'Sun, Oct 11: 1 task finished' }).hover();
  await expect(days.getByRole('tooltip')).toHaveText('Sun, Oct 11: 1 task finished');
  await days.getByRole('button', { name: 'By year' }).click();
  await expect(days.getByText('4 tasks finished in 2026')).toBeVisible();
  await expect(days.getByRole('button', { name: 'Previous year' })).toBeDisabled();

  const hours = card('Finished tasks by time of day');
  await expect(hours.getByText('4 tasks finished in the past year')).toBeVisible();
  const four = hours.getByRole('img', { name: 'Sun, 16:00 to 17:00: 2 tasks finished' });
  await four.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(hours.getByRole('tooltip')).toHaveText('Sun, 15:00 to 16:00: no tasks finished');

  const radar = card('Finished tasks by category');
  await radar.getByRole('button', { name: 'By month' }).click();
  await expect(radar.getByText('2 tasks finished in October 2026')).toBeVisible();
  await radar.getByRole('button', { name: 'Previous month' }).click();
  await expect(radar.getByText('2 tasks finished in September 2026')).toBeVisible();

  const weekly = card('Completed and overdue per week');
  await expect(weekly.getByText('Jul 27 to Oct 18')).toBeVisible();
  await expect(weekly.getByRole('button', { name: 'Next 12 weeks' })).toBeDisabled();
  await weekly.getByRole('button', { name: 'Previous 12 weeks' }).click();
  await expect(weekly.getByText('May 4 to Jul 26')).toBeVisible();
  await expect(weekly.getByRole('button', { name: 'Previous 12 weeks' })).toBeDisabled();
  await weekly.getByRole('button', { name: 'Next 12 weeks' }).click();
  await expect(weekly.getByText('Jul 27 to Oct 18')).toBeVisible();
});

test('calendar shows tasks on their day and opens them', async ({ page }) => {
  await openApp(page, '#/calendar');
  const day = page.getByRole('gridcell', { name: 'Tuesday, October 13' });
  await day.getByRole('link', { name: /Send October invoice/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit task' });
  await expect(dialog.getByLabel('Title')).toHaveValue('Send October invoice to Lindqvist & Partner');
  await expect(page).toHaveURL(/#\/calendar\?task=t-invoice$/);
  await expect(page.getByRole('grid', { name: 'October 2026' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible();
  // Opening a task keeps the calendar on the month you were looking at.
  await page
    .getByRole('gridcell', { name: 'Wednesday, November 4' })
    .getByRole('link', { name: 'Read the RFC 5545 VTODO section' })
    .click();
  await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible();
  await expect(page.getByRole('grid', { name: 'November 2026' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#\/calendar$/);
  await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible();
});

test('exports iCalendar files for Thunderbird', async ({ page }) => {
  await openApp(page, '#/calendar');
  const [cal] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export calendar (.ics)' }).click(),
  ]);
  expect(cal.suggestedFilename()).toBe('todo-board-calendar-2026-10-15.ics');
  const calText = await readFile((await cal.path()) as string, 'utf8');
  expect(calText.match(/BEGIN:VEVENT/g)).toHaveLength(10);
  const [todo] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export tasks for Thunderbird (.ics)' }).click(),
  ]);
  const todoText = await readFile((await todo.path()) as string, 'utf8');
  expect(todoText.match(/BEGIN:VTODO/g)).toHaveLength(10);
  expect(todoText).toContain('STATUS:IN-PROCESS');
  expect(todoText).toContain('SUMMARY:Send October invoice to Lindqvist & Partner');
});

test('backs up, clears, and restores tasks', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Data' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Back up tasks (.json)' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('todo-board-backup-2026-10-15.json');
  const file = (await download.path()) as string;

  await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your board is empty' })).toBeVisible();

  await page.getByTestId('restore-input').setInputFiles(file);
  await page
    .getByRole('dialog', { name: 'Restore from backup' })
    .getByRole('button', { name: 'Replace tasks' })
    .click();
  await expect(page.getByRole('status')).toContainText('Restored 10 tasks from backup');
  await expect(column(page, 'To do').getByText('Book bike service')).toBeVisible();
  await expect.poll(async () => (await stored(page)).tasks.length).toBe(10);
});

test('rejects files that are not backups', async ({ page }) => {
  await openApp(page);
  await page
    .getByTestId('restore-input')
    .setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByRole('status')).toContainText('not a Todo board backup');
});

test('keeps all data in local storage only', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await openApp(page);
  await page.getByRole('button', { name: /^Book bike service/ }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  const external = requests.filter(
    (u) => !u.startsWith('http://localhost:4173') && !u.startsWith('file://') && !u.startsWith('data:'),
  );
  expect(external).toEqual([]);
});

test('works on a phone-sized screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openApp(page, '#/calendar');
  await expect(page.getByRole('grid')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Tuesday, October 13' })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test.describe('when the app cannot start', () => {
  test('the source page explains how to run the app', async ({ page }) => {
    await page.goto(pathToFileURL(path.resolve('index.html')).href);
    await expect(page.getByText('This is the source page, which only runs through the dev server.')).toBeVisible();
  });

  test('the built page asks for JavaScript', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(baseURL as string);
    await expect(page.getByText('Todo board needs JavaScript to run.')).toBeVisible();
    await context.close();
  });

  test('the note never shows once the app runs', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('.boot-note')).toHaveCount(0);
  });
});

test('restores the 1,500-task example backup', async ({ page }) => {
  await openApp(page, '#/board', {
    schemaVersion: 1,
    tasks: [],
    tags: [],
    categories: [],
    prefs: { sort: { key: 'due', dir: 'asc' }, hideDone: false },
  });
  await page.getByTestId('restore-input').setInputFiles(path.resolve('examples/sample-1500-tasks.json'));
  await page.getByRole('button', { name: 'Replace tasks' }).click();
  await expect(page.getByRole('status')).toContainText('Restored 1500 tasks from backup');
  await expect.poll(async () => (await stored(page)).tasks.length).toBe(1500);
});

test('month buttons stay under the pointer while the due table changes length', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, '#/insights');
  // Scrolled to the bottom, a shorter month would otherwise shorten the page and pull it down.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const next = page.getByRole('button', { name: 'Next month' });
  const previous = page.getByRole('button', { name: 'Previous month' });
  const top = async () => (await next.boundingBox())!.y;
  const start = await top();
  const rows = page.getByRole('region', { name: /^Due in / }).getByRole('row');
  await expect(rows).toHaveCount(8);
  await next.click();
  await expect(page.getByRole('heading', { name: 'Due in November 2026' })).toBeVisible();
  expect(await top()).toBe(start);
  await next.click();
  await expect(page.getByText('Nothing is due in December 2026.')).toBeVisible();
  expect(await top()).toBe(start);
  await previous.click();
  await previous.click();
  await expect(rows).toHaveCount(8);
  expect(await top()).toBe(start);
});

test('calendar switches between due dates and completed tasks', async ({ page }) => {
  await openApp(page, '#/calendar');
  await expect(page.getByRole('button', { name: 'Due dates' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('7 tasks due this month')).toBeVisible();

  await page.getByRole('button', { name: 'Completed' }).click();
  await expect(page.getByText('2 tasks completed this month')).toBeVisible();
  await expect(page.getByRole('gridcell', { name: 'Tuesday, October 6' }).getByRole('link')).toHaveText(
    'Call dentist to reschedule',
  );
  await expect(page.getByRole('gridcell', { name: 'Sunday, October 11' }).getByRole('link')).toHaveText(
    'Prepare team retro slides',
  );
  // Open tasks are not in this view.
  await expect(page.getByRole('link', { name: /Book bike service/ })).toHaveCount(0);

  // Opening a finished task keeps the completed view.
  await page.getByRole('link', { name: /Prepare team retro slides/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Completed' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('gridcell', { name: 'Sunday, September 27' }).getByRole('link')).toHaveText(
    'Set up laptop backups',
  );

  // Coming back to the calendar starts on due dates again.
  await page.getByRole('link', { name: 'Board', exact: true }).click();
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByRole('button', { name: 'Due dates' })).toHaveAttribute('aria-pressed', 'true');
});

for (const [name, width, height] of [
  ['desktop', 1280, 800],
  ['phone', 375, 667],
] as const)
  test(`year in review runs from Insights to a saved image (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openApp(page, '#/insights', generateDb(600, NOW));
    await page.getByRole('link', { name: 'Your 2026 in tasks' }).click();
    const dialog = page.getByRole('dialog', { name: 'Your 2026 in tasks' });
    await expect(dialog.getByRole('heading', { name: 'Your 2026 so far' })).toBeFocused();

    const save = dialog.getByRole('button', { name: 'Save as image' });
    const progress = dialog.locator('.story-progress');
    const total = await progress.locator('span').count();
    expect(total).toBeGreaterThanOrEqual(9);
    for (let i = 1; i <= total; i++) {
      await expect(progress).toHaveAttribute('aria-label', `Card ${i} of ${total}`);
      const overflow = await dialog.locator('.story-stage').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `card ${i} is wider than the screen`).toBe(0);
      if (i < total) await page.keyboard.press('ArrowRight');
    }

    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    expect(download.suggestedFilename()).toBe('todo-board-2026.png');
    const png = await readFile((await download.path()) as string);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/insights$/);
    await expect(page.getByRole('link', { name: 'Your 2026 in tasks' })).toBeFocused();
  });
