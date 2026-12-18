import { PRIORITY_LABEL, STATUS_LABEL, STATUSES, type Task } from '../../model/task';
import { formatDuration, humanDuration, MINUTE_MS } from '../../logic/dates';
import {
  categoryCompletion,
  categoryCounts,
  finishedTasks,
  flowSummary,
  PRIORITY_KEYS,
  priorityByStatus,
  priorityCounts,
  statusCounts,
  type PriorityKey,
} from '../../logic/stats';
import { wrappedYears } from '../../logic/wrapped';
import { wrappedHref } from '../common/hooks';
import { BarList, BoxPlotList, ChartCard, Legend, ShareBar, SimpleTable, StackedRows, type Datum } from './charts';
import { OverTime } from './OverTime';

const STATUS_COLOR = { todo: 'var(--c-todo)', doing: 'var(--c-doing)', done: 'var(--c-done)' };
const PRIORITY_COLOR: Record<PriorityKey, string> = {
  high: 'var(--c-high)',
  medium: 'var(--c-medium)',
  low: 'var(--c-low)',
  none: 'var(--c-none)',
};
const priorityName = (p: PriorityKey) => (p === 'none' ? 'No priority' : PRIORITY_LABEL[p]);
const orDash = (ms: number | null) => (ms === null ? 'Not enough data yet' : formatDuration(ms));

export function Insights({ tasks, now }: { tasks: Task[]; now: Date }) {
  const statuses = statusCounts(tasks);
  const statusData: Datum[] = STATUSES.map((s) => ({
    key: s,
    label: STATUS_LABEL[s],
    value: statuses[s],
    color: STATUS_COLOR[s],
  }));
  const prio = priorityCounts(tasks);
  const prioData: Datum[] = PRIORITY_KEYS.map((p) => ({
    key: p,
    label: priorityName(p),
    value: prio[p],
    color: PRIORITY_COLOR[p],
  }));
  const catData: Datum[] = categoryCounts(tasks).map((c) => ({
    key: c.label,
    label: c.label,
    value: c.count,
    color: 'var(--c-bar)',
  }));
  const completion = categoryCompletion(tasks);
  const completionRows = completion.map((c) => ({ key: c.label, label: c.label, count: c.count, box: c.box }));
  const pbs = priorityByStatus(tasks);
  const flow = flowSummary(tasks, now);
  const years = wrappedYears(finishedTasks(tasks));

  return (
    <div class="insights">
      <h1 class="page-title">Insights</h1>

      <section class="insights-section" aria-labelledby="long-term-heading">
        <h2 id="long-term-heading">Long-term statistics</h2>
        <section class="flow" aria-labelledby="flow-heading">
          <div class="flow-head">
            <h3 id="flow-heading">How work moves</h3>
            {years.length > 0 && (
              <div class="year-links" role="group" aria-label="Your year in tasks">
                {years.map((year, i) => (
                  <a key={year} class="button-secondary" href={wrappedHref(year)} aria-label={`Your ${year} in tasks`}>
                    {i === 0 ? `Your ${year} in tasks` : year}
                  </a>
                ))}
              </div>
            )}
          </div>
          <dl class="flow-list">
            <div>
              <dt>Median wait before starting</dt>
              <dd>{orDash(flow.medianWaitMs)}</dd>
            </div>
            <div>
              <dt>Median time worked</dt>
              <dd>{orDash(flow.medianWorkMs)}</dd>
            </div>
            <div>
              <dt>Finished late against the first due date</dt>
              <dd>
                {flow.lateVsOriginal} {flow.lateVsOriginal === 1 ? 'task' : 'tasks'}
                {flow.medianLateOriginalMs !== null && (
                  <span class="muted">, median {formatDuration(flow.medianLateOriginalMs)} late</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Finished late against the current due date</dt>
              <dd>
                {flow.lateVsCurrent} {flow.lateVsCurrent === 1 ? 'task' : 'tasks'}
                {flow.medianLateCurrentMs !== null && (
                  <span class="muted">, median {formatDuration(flow.medianLateCurrentMs)} late</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Rescheduled tasks</dt>
              <dd>
                {flow.rescheduledTasks} <span class="muted">({flow.totalDueChanges} due date changes in total)</span>
              </dd>
            </div>
          </dl>
        </section>

        <div class="chart-grid">
          <ChartCard
            title="Tasks by status"
            table={<SimpleTable head={['Status', 'Tasks']} rows={statusData.map((d) => [d.label, d.value])} />}
          >
            <ShareBar data={statusData} />
          </ChartCard>

          <ChartCard
            title="Tasks by priority"
            table={<SimpleTable head={['Priority', 'Tasks']} rows={prioData.map((d) => [d.label, d.value])} />}
          >
            <ShareBar data={prioData} />
          </ChartCard>

          <ChartCard
            title="Tasks by category"
            note="A task with several categories counts once in each."
            table={<SimpleTable head={['Category', 'Tasks']} rows={catData.map((d) => [d.label, d.value])} />}
          >
            <BarList data={catData} />
          </ChartCard>

          <ChartCard
            title="Time to complete by category"
            note="From moving a task to In progress to moving it to Done; tasks moved straight from To do are left out. The box spans the interquartile range (IQR) of finished tasks and the line in it is the median. Whiskers reach the furthest task within 1.5 × IQR of the box; tasks beyond them are left out. A task with several categories counts once in each."
            table={
              <SimpleTable
                head={['Category', 'Median', 'Interquartile range', 'Whiskers', 'Finished tasks']}
                rows={completion.map(({ label, box: b, count }) => [
                  label,
                  humanDuration(b.median),
                  `${humanDuration(b.q1)} to ${humanDuration(b.q3)}`,
                  `${humanDuration(b.low)} to ${humanDuration(b.high)}`,
                  count,
                ])}
              />
            }
          >
            <BoxPlotList rows={completionRows} format={humanDuration} logFloor={MINUTE_MS} />
          </ChartCard>

          <ChartCard
            title="Priority and status"
            table={
              <SimpleTable
                head={['Priority', ...STATUSES.map((s) => STATUS_LABEL[s])]}
                rows={PRIORITY_KEYS.map((p) => [priorityName(p), ...STATUSES.map((s) => pbs[p][s])])}
              />
            }
          >
            <Legend items={statusData} />
            <StackedRows
              rows={PRIORITY_KEYS.map((p) => ({
                key: p,
                label: priorityName(p),
                parts: STATUSES.map((s) => ({
                  key: s,
                  label: STATUS_LABEL[s],
                  value: pbs[p][s],
                  color: STATUS_COLOR[s],
                })),
              }))}
            />
          </ChartCard>
        </div>
      </section>

      <OverTime tasks={tasks} now={now} />
    </div>
  );
}
