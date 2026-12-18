import type { ComponentChildren } from 'preact';
import { formatDay, humanDuration } from '../../logic/dates';
import {
  cardWall,
  HAUNT_POINTS,
  percent,
  shareFacts,
  type Change,
  type Count,
  type FameEntry,
  type Haunting,
  type ShareFacts,
  type Wrapped,
} from '../../logic/wrapped';

/** Background and ink of a card; see `.tone-*` in app.css. */
type Tone = 'marigold' | 'cobalt' | 'coral' | 'mint' | 'plum';

export interface StoryCard {
  key: string;
  tone: Tone;
  heading: ComponentChildren;
  body: ComponentChildren;
}

const plural = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;
const times = (n: number) => (n === 1 ? 'Once' : `${n.toLocaleString('en')} times`);
const MONTHS = Array.from({ length: 12 }, (_, m) =>
  new Intl.DateTimeFormat('en', { month: 'long' }).format(new Date(2026, m, 1)),
);
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;
/** Upright bars with the highest one picked out. Every bar reads as "July: 3 tasks". */
function Bars(p: {
  label: string;
  values: number[];
  best: number;
  name: (i: number) => string;
  tick: (i: number) => string;
}) {
  const max = p.values[p.best];
  return (
    <ul class="story-bars" aria-label={p.label}>
      {p.values.map((v, i) => {
        const text = `${p.name(i)}: ${plural(v, 'task')}`;
        return (
          <li key={i} title={text} class={i === p.best ? 'is-best' : ''}>
            <span class="visually-hidden">{text}</span>
            <span class="story-bar-track" aria-hidden="true">
              <span class="story-bar" style={{ height: `${(v / max) * 100}%` }} />
            </span>
            <span class="story-tick" aria-hidden="true">
              {p.tick(i)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Ranking({ title, rows }: { title: string; rows: Count[] }) {
  return (
    <section class="story-ranking">
      <h4>{title}</h4>
      <ol>
        {rows.map((r) => (
          <li key={r.label}>
            <span class="story-rank-label">{r.label}</span>
            <span class="story-rank-count">{plural(r.count, 'task')}</span>
            <span class="story-rank-bar" aria-hidden="true" style={{ width: `${(r.count / rows[0].count) * 100}%` }} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl class="story-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const WALL = { width: 1000, height: 320 };

/** One small card per finished task, drawn as a single path so thousands stay cheap. */
function Wall({ count }: { count: number }) {
  const path = cardWall(count, WALL.width, WALL.height)
    .map((c) => `M${c.x.toFixed(1)} ${c.y.toFixed(1)}h${c.w.toFixed(1)}v${c.h.toFixed(1)}h${(-c.w).toFixed(1)}z`)
    .join('');
  return (
    <svg
      class="story-wall"
      viewBox={`0 0 ${WALL.width} ${WALL.height}`}
      preserveAspectRatio="xMinYMin"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

function Fame({ label, entry, value }: { label: string; entry: FameEntry | null; value: (n: number) => string }) {
  if (!entry) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <span class="story-task">{entry.title}</span>
        <span class="story-fame-value">{value(entry.value)}</span>
      </dd>
    </div>
  );
}

function Ghost({ ghost, running }: { ghost: Haunting; running: boolean }) {
  const rows: [string, string][] = [];
  if (ghost.overdueDays) rows.push(['Past its first due date', plural(ghost.overdueDays, 'day')]);
  if (ghost.moves) rows.push(['Due date moved', times(ghost.moves)]);
  if (ghost.returns) rows.push(['Came back', times(ghost.returns)]);
  const open = running ? 'It is still out there.' : 'It was still open when the year ended.';
  return (
    <>
      <Facts rows={rows} />
      <p class="story-ending">{ghost.finishedOn ? `You laid it to rest on ${formatDay(ghost.finishedOn)}.` : open}</p>
      <p class="story-note">
        Picked by points: {HAUNT_POINTS.day} for each day overdue, {HAUNT_POINTS.move} for each moved due date and{' '}
        {HAUNT_POINTS.return} for each time it was reopened or sent back to To do.
      </p>
    </>
  );
}

function compareHeading({ before, now }: Change, w: Wrapped): string {
  const then = w.running ? `at this point in ${w.year - 1}` : `in ${w.year - 1}`;
  if (now === before) return `You finished exactly as many tasks as ${then}`;
  return `You finished ${plural(Math.abs(now - before), 'task')} ${now > before ? 'more' : 'fewer'} than ${then}`;
}

function Comparison({ w, last }: { w: Wrapped; last: NonNullable<Wrapped['lastYear']> }) {
  const row = (label: string, c: Change, format: (n: number) => string) => (
    <tr>
      <th scope="row">{label}</th>
      <td>{format(c.before)}</td>
      <td>{format(c.now)}</td>
    </tr>
  );
  return (
    <>
      <table class="story-compare">
        <thead>
          <tr>
            <td />
            <th scope="col">{w.year - 1}</th>
            <th scope="col">{w.year}</th>
          </tr>
        </thead>
        <tbody>
          {row('Tasks finished', last.finished, (n) => n.toLocaleString('en'))}
          {row('Finished on time', last.onTime, percent)}
          {row('Median time from adding to finishing', last.medianMs, humanDuration)}
        </tbody>
      </table>
      {w.running && <p class="story-note">Both years are counted from January 1 to today’s date.</p>}
      {last.boardStart && (
        <p class="story-note">
          Your first task dates from {formatDay(last.boardStart)}, {w.year - 1}, so that year is not a full one.
        </p>
      )}
    </>
  );
}

/** The cards of a year in order; those without enough data are left out. */
export function storyCards(w: Wrapped, onSave: (facts: ShareFacts) => void): StoryCard[] {
  const cards: (StoryCard | null)[] = [
    {
      key: 'intro',
      tone: 'marigold',
      heading: (
        <>
          Your <span class="story-year">{w.year}</span>
          {w.running && ' so far'}
        </>
      ),
      body: <p>A look back at the tasks you finished. It is put together in this browser and stays here.</p>,
    },
    {
      key: 'total',
      tone: 'cobalt',
      heading: (
        <>
          You finished <span class="story-number">{w.finished.toLocaleString('en')}</span>{' '}
          {w.finished === 1 ? 'task' : 'tasks'} on {plural(w.days, 'day')}
        </>
      ),
      body: (
        <>
          <Wall count={w.finished} />
          <p class="story-note">Every little card is one finished task.</p>
        </>
      ),
    },
    {
      key: 'busiest',
      tone: 'coral',
      heading: `${MONTHS[w.bestMonth]} was your busiest month`,
      body: (
        <>
          <Bars
            label="Finished tasks per month"
            values={w.months}
            best={w.bestMonth}
            name={(m) => MONTHS[m]}
            tick={(m) => MONTHS[m][0]}
          />
          <Facts
            rows={[
              ['Busiest month', plural(w.months[w.bestMonth], 'task')],
              ['Busiest day', `${plural(w.bestDay.count, 'task')} on ${formatDay(w.bestDay.key)}`],
              ['Longest streak', plural(w.streak, 'day')],
            ]}
          />
          <p class="story-note">A streak is days in a row with a finished task. Weekends off don’t break it.</p>
        </>
      ),
    },
    w.rhythm && {
      key: 'rhythm',
      tone: 'plum',
      heading: `${DAYS[w.rhythm.weekday]} is your day, ${hour(w.rhythm.hour)} is your hour`,
      body: (
        <>
          <Bars
            label="Finished tasks per hour of the day"
            values={w.rhythm.hours}
            best={w.rhythm.hour}
            name={(h) => `${hour(h)} to ${hour(h + 1)}`}
            tick={(h) => (h % 6 === 0 ? hour(h) : '')}
          />
          <p class="story-note">Based on when you moved tasks to Done.</p>
        </>
      ),
    },
    w.topics && {
      key: 'topics',
      tone: 'mint',
      heading: `${(w.topics.categories[0] ?? w.topics.tags[0]).label} came up most often`,
      body: (
        <div class="story-rankings">
          {w.topics.categories.length > 0 && <Ranking title="Top categories" rows={w.topics.categories} />}
          {w.topics.tags.length > 0 && <Ranking title="Top tags" rows={w.topics.tags} />}
        </div>
      ),
    },
    w.fame && {
      key: 'fame',
      tone: 'marigold',
      heading: 'Your hall of fame',
      body: (
        <dl class="story-fame">
          <Fame label="Waited longest to be finished" entry={w.fame.longest} value={humanDuration} />
          <Fame label="Fastest from In progress to Done" entry={w.fame.fastest} value={humanDuration} />
          <Fame label="Most rescheduled" entry={w.fame.moved} value={(n) => `moved ${times(n).toLowerCase()}`} />
        </dl>
      ),
    },
    w.haunted && {
      key: 'haunted',
      tone: 'plum',
      heading: (
        <>
          You were haunted by <span class="story-ghost">{w.haunted.title}</span>
        </>
      ),
      body: <Ghost ghost={w.haunted} running={w.running} />,
    },
    {
      key: 'deadlines',
      tone: 'cobalt',
      heading: (
        <>
          You finished <span class="story-number">{percent(w.deadlines.final)}</span> on time
        </>
      ),
      body: (
        <Facts
          rows={[
            ['Measured against the first due date', percent(w.deadlines.first)],
            ['Due dates moved', times(w.deadlines.changes)],
            ['Tasks with a moved due date', w.deadlines.movedTasks.toLocaleString('en')],
          ]}
        />
      ),
    },
    w.habit && {
      key: 'habit',
      tone: 'coral',
      heading: (
        <>
          You are <span class="story-habit">{w.habit.phrase}</span>
        </>
      ),
      body: <p>{w.habit.reason}</p>,
    },
    w.lastYear && {
      key: 'last-year',
      tone: 'plum',
      heading: compareHeading(w.lastYear.finished, w),
      body: <Comparison w={w} last={w.lastYear} />,
    },
    {
      key: 'summary',
      tone: 'marigold',
      heading: `Your ${w.year}${w.running ? ' so far' : ''}, all in one`,
      body: <Summary w={w} onSave={onSave} />,
    },
  ];
  return cards.filter((c) => c !== null);
}

function Summary({ w, onSave }: { w: Wrapped; onSave: (facts: ShareFacts) => void }) {
  const facts = shareFacts(w);
  const rows: [string, string][] = [
    ['Tasks finished', facts.finished.toLocaleString('en')],
    ['Days with a finished task', facts.days.toLocaleString('en')],
    ['Busiest day', `${plural(facts.bestDay.count, 'task')} on ${formatDay(facts.bestDay.key)}`],
    ['Longest streak', plural(facts.streak, 'day')],
    ['Finished on time', percent(facts.onTime)],
  ];
  if (facts.habit) rows.push(['Type', facts.habit]);
  if (facts.categories.length) rows.push(['Top categories', facts.categories.map((c) => c.label).join(', ')]);
  return (
    <>
      <Facts rows={rows} />
      <button type="button" class="story-button is-solid" onClick={() => onSave(facts)}>
        Save as image
      </button>
      <p class="story-note">
        The image shows figures{facts.categories.length > 0 && ' and category names'}, but no task titles. It is saved
        to this device only.
      </p>
    </>
  );
}
