import { useRef, useState } from 'preact/hooks';
import { PRIORITY_LABEL, STATUS_LABEL, type Task } from '../../model/task';
import { addDays, formatDateKey, formatDay, monthRange, parseDateKey, toDateKey } from '../../logic/dates';
import { isOverdue } from '../../logic/filter';
import { periodLabel, periodRange, type Period } from '../../logic/periods';
import {
  categoryCounts,
  rollingFlow,
  finishedByHour,
  finishedCategories,
  finishedIn,
  finishedPerDay,
  finishedTasks,
  heatCuts,
  weeklyDoneVsOverdue,
  type Finished,
  type NetDay,
} from '../../logic/stats';
import { routeHref } from '../common/hooks';
import {
  AHEAD_FILL,
  BarList,
  BEHIND_FILL,
  ChartCard,
  GroupedColumns,
  Legend,
  NetLine,
  signed,
  SimpleTable,
  type Datum,
} from './charts';
import { HeatGrid, WEEKDAYS, type HeatCell } from './HeatGrid';
import { PeriodControls, StepButtons } from './PeriodControls';
import { Radar } from './Radar';

const WEEKS = 12;
const MAX_SPOKES = 12;
/** Most week columns a year can touch: a leap year that starts on a Sunday. */
const YEAR_COLUMNS = 54;

const weekday = (d: Date) => (d.getDay() + 6) % 7;
const taskCount = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;
const monthFmt = new Intl.DateTimeFormat('en', { month: 'short' });
const weekdayFmt = new Intl.DateTimeFormat('en', { weekday: 'short' });
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;

interface FinishedProps {
  finished: Finished[];
  now: Date;
}

/** The period a chart shows, the tasks finished in it, and its controls and summary line. */
function usePeriod({ finished, now }: FinishedProps, title: string, kinds: Period['kind'][]) {
  const [period, setPeriod] = useState<Period>({ kind: 'past' });
  const range = periodRange(period, now);
  const shown = finishedIn(finished, range);
  const where = periodLabel(period);
  const controls = (
    <>
      <PeriodControls
        label={`Period for ${title}`}
        kinds={kinds}
        period={period}
        onChange={setPeriod}
        first={finished.length ? finished[0].at : null}
        now={now}
      />
      <p class="chart-summary" aria-live="polite">
        {shown.length ? taskCount(shown.length) : 'No tasks'} finished in {where}
      </p>
    </>
  );
  return { range, shown, where, controls };
}

/** Month names over the week column that holds the 1st, plus the first month if there is room for it. */
export function monthLabels(from: Date, to: Date): { col: number; text: string }[] {
  const lead = weekday(from);
  const labels: { col: number; text: string }[] = [];
  let d = from;
  for (let i = 0; d < to; i++, d = addDays(from, i))
    if (i === 0 || d.getDate() === 1) labels.push({ col: Math.floor((lead + i) / 7), text: monthFmt.format(d) });
  return labels.length > 1 && labels[1].col < 3 ? labels.slice(1) : labels;
}

function DayHeatMap(props: FinishedProps) {
  const { now } = props;
  const title = 'Finished tasks per day';
  const { range, shown, where, controls } = usePeriod(props, title, ['past', 'year']);
  const perDay = finishedPerDay(shown);
  const lead = weekday(range.from);
  const cells: HeatCell[] = [];
  let days = 0;
  for (let d = range.from; d < range.to; d = addDays(range.from, ++days)) {
    if (d > now) continue; // the rest of this year stays blank
    const key = toDateKey(d);
    const count = perDay.get(key) ?? 0;
    cells.push({
      col: Math.floor((lead + days) / 7),
      row: (lead + days) % 7,
      count,
      title: `${weekdayFmt.format(d)}, ${formatDateKey(key, now)}: ${count ? taskCount(count) : 'no tasks'} finished`,
    });
  }
  return (
    <ChartCard
      title={title}
      wide
      controls={controls}
      table={
        <div class="table-scroll table-tall">
          <SimpleTable
            head={['Day', 'Finished tasks']}
            rows={[...perDay].reverse().map(([key, n]) => [formatDateKey(key, now), n])}
          />
        </div>
      }
    >
      <HeatGrid
        label={`${title}, ${where}`}
        cells={cells}
        columns={Math.ceil((lead + days) / 7)}
        fitColumns={YEAR_COLUMNS}
        minPitch={13}
        tail={14}
        columnLabels={monthLabels(range.from, range.to)}
        cuts={heatCuts([...perDay.values()])}
      />
    </ChartCard>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const HOUR_LABELS = HOURS.filter((h) => h % 4 === 0).map((h) => ({ col: h, text: hour(h) }));

function HourHeatMap(props: FinishedProps) {
  const title = 'Finished tasks by time of day';
  const { shown, where, controls } = usePeriod(props, title, ['past', 'year']);
  const byHour = finishedByHour(shown);
  return (
    <ChartCard
      title={title}
      controls={controls}
      table={
        <div class="table-scroll table-tall">
          <SimpleTable head={['Hour', ...WEEKDAYS]} rows={HOURS.map((h) => [hour(h), ...byHour.map((d) => d[h])])} />
        </div>
      }
    >
      <HeatGrid
        label={`${title}, ${where}`}
        cells={byHour.flatMap((counts, row) =>
          counts.map((count, h) => ({
            col: h,
            row,
            count,
            title: `${WEEKDAYS[row]}, ${hour(h)} to ${hour(h + 1)}: ${count ? taskCount(count) : 'no tasks'} finished`,
          })),
        )}
        columns={24}
        fitColumns={24}
        minPitch={10}
        tail={0}
        columnLabels={HOUR_LABELS}
        cuts={heatCuts(byHour.flat())}
      />
    </ChartCard>
  );
}

function CategoryRadar(props: FinishedProps) {
  const title = 'Finished tasks by category';
  const { shown, where, controls } = usePeriod(props, title, ['past', 'year', 'month']);
  const { all, shown: spokes } = finishedCategories(props.finished, MAX_SPOKES);
  const counts = new Map(categoryCounts(shown.map((f) => f.task)).map((c) => [c.label, c.count]));
  const value = (c: string) => counts.get(c) ?? 0;
  const hidden = all.length - spokes.length;
  return (
    <ChartCard
      title={title}
      note={
        'A task with several categories counts once in each.' +
        (hidden ? ` Showing the ${MAX_SPOKES} largest categories; ${hidden} more in the table.` : '')
      }
      controls={controls}
      table={<SimpleTable head={['Category', 'Finished tasks']} rows={all.map((c) => [c, value(c)])} />}
    >
      {spokes.length < 3 ? (
        // Two spokes or fewer make no shape.
        <BarList data={spokes.map((c) => ({ key: c, label: c, value: value(c), color: 'var(--c-bar)' }))} />
      ) : (
        <Radar
          label={`${title}, ${where}`}
          data={spokes.map((c) => ({ label: c, value: value(c), title: `${c}: ${taskCount(value(c))} finished` }))}
        />
      )}
    </ChartCard>
  );
}

const WEEKLY_LEGEND: Datum[] = [
  { key: 'done', label: 'Completed', value: 0, color: 'var(--c-done)' },
  { key: 'overdue', label: 'Overdue', value: 0, color: 'var(--c-overdue)' },
];

function WeeklyChart({ tasks, now }: { tasks: Task[]; now: Date }) {
  const [back, setBack] = useState(0);
  const weekly = weeklyDoneVsOverdue(tasks, now, WEEKS, back);
  const from = weekly[0].weekStart;
  const to = toDateKey(addDays(parseDateKey(weekly[WEEKS - 1].weekStart), 6));
  const start = parseDateKey(from);
  return (
    <ChartCard
      title="Completed and overdue per week"
      wide
      note="Overdue counts open tasks past their due date at the end of each week."
      controls={
        <>
          <div class="period-controls" role="group" aria-label="Period for Completed and overdue per week">
            <StepButtons
              unit="12 weeks"
              onStep={(n) => setBack(back - n * WEEKS)}
              onToday={() => setBack(0)}
              atStart={!tasks.some((t) => new Date(t.createdAt) < start)}
              atEnd={back === 0}
            />
          </div>
          <p class="chart-summary" aria-live="polite">
            {formatDateKey(from, now)} to {formatDateKey(to, now)}
          </p>
        </>
      }
      table={
        <SimpleTable
          head={['Week of', 'Completed', 'Overdue']}
          rows={weekly.map((w) => [formatDateKey(w.weekStart, now), w.done, w.overdue])}
        />
      }
    >
      <Legend items={WEEKLY_LEGEND} />
      <GroupedColumns
        groups={weekly.map((w) => ({
          key: w.weekStart,
          label: formatDay(w.weekStart),
          title: `Week of ${formatDateKey(w.weekStart, now)}`,
          values: [
            { ...WEEKLY_LEGEND[0], value: w.done },
            { ...WEEKLY_LEGEND[1], value: w.overdue },
          ],
        }))}
      />
    </ChartCard>
  );
}

const NET_LEGEND: Datum[] = [
  { key: 'ahead', label: 'Ahead: more completed than created', value: 0, color: AHEAD_FILL },
  { key: 'behind', label: 'Behind: more created than completed', value: 0, color: BEHIND_FILL },
];
const NET_WINDOW = 7;

function NetChart({ tasks, now }: { tasks: Task[]; now: Date }) {
  const title = 'Completed minus created';
  const [period, setPeriod] = useState<Period>({ kind: 'past' });
  const range = periodRange(period, now);
  const where = periodLabel(period);
  const days = rollingFlow(tasks, range, now, NET_WINDOW);
  const net = (d: NetDay) => d.windowCompleted - d.windowCreated;
  const created = days.reduce((n, d) => n + d.created, 0);
  const completed = days.reduce((n, d) => n + d.completed, 0);
  const total = completed - created;
  const first = tasks.reduce<string | null>((min, t) => (min === null || t.createdAt < min ? t.createdAt : min), null);

  let span = 0;
  const xLabels: { i: number; text: string }[] = [];
  for (let d = range.from; d < range.to; d = addDays(range.from, ++span)) {
    if (period.kind === 'month' ? (d.getDate() - 1) % 7 === 0 : d.getDate() === 1)
      xLabels.push({
        i: span,
        text: period.kind === 'month' ? `${monthFmt.format(d)} ${d.getDate()}` : monthFmt.format(d),
      });
  }

  const summary =
    created + completed === 0
      ? `No tasks created or completed in ${where}`
      : (total > 0 ? `Ahead by ${total}` : total < 0 ? `Behind by ${-total}` : 'Even') +
        ` in ${where}: ${completed} completed, ${created} created`;
  const dayName = (d: NetDay) => `${weekdayFmt.format(parseDateKey(d.day))}, ${formatDateKey(d.day, now)}`;
  const describe = (i: number) => {
    const d = days[i];
    return (
      `${dayName(d)}: net ${signed(net(d))} over the ${NET_WINDOW} days to here ` +
      `(${d.windowCompleted} completed, ${d.windowCreated} created)`
    );
  };
  return (
    <ChartCard
      title={title}
      wide
      note={`Each day shows tasks completed minus tasks created over the ${NET_WINDOW} days up to and including it. Deleted tasks are not counted, and a task moved out of Done no longer counts as completed.`}
      controls={
        <>
          <PeriodControls
            label={`Period for ${title}`}
            kinds={['past', 'year', 'month']}
            period={period}
            onChange={setPeriod}
            first={first === null ? null : new Date(first)}
            now={now}
          />
          <p class="chart-summary" aria-live="polite">
            {summary}
          </p>
        </>
      }
      table={
        <div class="table-scroll table-tall">
          <SimpleTable
            head={['Day', 'Created', 'Completed', `Net over ${NET_WINDOW} days`]}
            rows={days
              .filter((d) => d.created || d.completed)
              .reverse()
              .map((d) => [formatDateKey(d.day, now), d.created, d.completed, signed(net(d))])}
          />
        </div>
      }
    >
      <Legend items={NET_LEGEND} />
      <NetLine
        label={`${title} over ${NET_WINDOW} days, each day of ${where}`}
        values={days.map(net)}
        days={span}
        xLabels={xLabels}
        describe={describe}
      />
    </ChartCard>
  );
}

function DueTable({ tasks, now }: { tasks: Task[]; now: Date }) {
  const [monthStart, setMonthStart] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  // Switching to a month with fewer rows would shorten the page; scrolled to the bottom, the
  // browser then pulls everything down and the month buttons move away from the pointer. So the
  // table keeps the tallest height it has had while you step through months: it can grow, but
  // never shrinks under the buttons.
  const monthRef = useRef<HTMLElement>(null);
  const [monthFloor, setMonthFloor] = useState(0);
  const showMonth = (start: Date) => {
    setMonthFloor((f) => Math.max(f, (monthRef.current as HTMLElement).offsetHeight));
    setMonthStart(start);
  };
  const shiftMonth = (n: number) => showMonth(new Date(monthStart.getFullYear(), monthStart.getMonth() + n, 1));
  const month = monthRange(monthStart);
  const dueInMonth = tasks
    .filter((t) => t.dueDate >= month.from && t.dueDate <= month.to)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title));
  const monthName = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(monthStart);

  return (
    <section
      class="month-table"
      aria-labelledby="month-heading"
      ref={monthRef}
      style={monthFloor ? { minHeight: `${monthFloor}px` } : undefined}
    >
      <div class="month-table-head">
        <h3 id="month-heading" aria-live="polite">
          Due in {monthName}
        </h3>
        <StepButtons
          unit="month"
          onStep={shiftMonth}
          onToday={() => showMonth(new Date(now.getFullYear(), now.getMonth(), 1))}
        />
      </div>
      {dueInMonth.length === 0 ? (
        <p class="empty-note">Nothing is due in {monthName}.</p>
      ) : (
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">Status</th>
                <th scope="col">Priority</th>
                <th scope="col">Due</th>
              </tr>
            </thead>
            <tbody>
              {dueInMonth.map((t) => (
                <tr key={t.id}>
                  <th scope="row">
                    <a href={routeHref('insights', t.id)}>{t.title}</a>
                  </th>
                  <td>{STATUS_LABEL[t.status]}</td>
                  <td>{t.priority ? PRIORITY_LABEL[t.priority] : 'None'}</td>
                  <td class={isOverdue(t, now) ? 'is-overdue' : ''}>
                    {isOverdue(t, now) && 'Overdue, '}
                    {formatDateKey(t.dueDate, now)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** The part of Insights where every chart can be moved through time on its own. */
export function OverTime({ tasks, now }: { tasks: Task[]; now: Date }) {
  const finished = finishedTasks(tasks);
  return (
    <section class="insights-section" aria-labelledby="over-time-heading">
      <h2 id="over-time-heading">Over time</h2>
      <div class="chart-grid">
        <DayHeatMap finished={finished} now={now} />
        <HourHeatMap finished={finished} now={now} />
        <CategoryRadar finished={finished} now={now} />
        <WeeklyChart tasks={tasks} now={now} />
        <NetChart tasks={tasks} now={now} />
      </div>
      <DueTable tasks={tasks} now={now} />
    </section>
  );
}
