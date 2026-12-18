import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { heatLevel, type HeatCuts } from '../../logic/stats';
import { useTip, useWidth } from './charts';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface HeatCell {
  col: number;
  /** Weekday, 0 for Monday. */
  row: number;
  count: number;
  /** Full description, shown as the tooltip. */
  title: string;
}

const HEAD_PX = 18; // column labels above the grid
const ROW_LABEL_PX = 34; // weekday labels; keep in step with .heat-days in app.css
const GAP_PX = 2;
const MAX_PITCH = 22;

const at = (col: number, row: number) => `${col},${row}`;
const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * A grid of shaded squares with the weekdays down the side. Squares grow to fill the card between
 * `minPitch` and a maximum; below that the grid scrolls sideways, starting at its last square.
 * The grid is one tab stop: arrow keys move between squares.
 */
export function HeatGrid(p: {
  label: string;
  cells: HeatCell[];
  columns: number;
  /** Columns the square size is worked out from, so it stays the same as `columns` varies. */
  fitColumns: number;
  minPitch: number;
  /** Pixels kept free on the right for a label that starts on the last column. */
  tail: number;
  columnLabels: { col: number; text: string }[];
  cuts: HeatCuts;
}) {
  const { bind, node } = useTip(true);
  const { ref, width } = useWidth(640);
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState('');
  const fit = Math.floor((width - ROW_LABEL_PX - p.tail) / p.fitColumns);
  const pitch = Math.min(MAX_PITCH, Math.max(p.minPitch, fit));
  const size = pitch - GAP_PX;
  const height = HEAD_PX + 7 * pitch;
  const last = p.cells[p.cells.length - 1];
  const lastKey = at(last.col, last.row);

  useLayoutEffect(() => {
    const el = scroller.current as HTMLDivElement;
    el.scrollLeft = (last.col + 1) * pitch + p.tail - el.clientWidth;
  }, [lastKey, pitch]);

  // The period may have changed to one without the square last visited.
  const tabStop = p.cells.some((c) => at(c.col, c.row) === active) ? active : lastKey;
  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const [col, row] = tabStop.split(',').map(Number);
    const next = at(col + step[0], row + step[1]);
    (e.currentTarget as Element).querySelector<SVGElement>(`[data-cell="${next}"]`)?.focus();
  };

  return (
    <div class="chart-body" ref={ref}>
      <div class="heat">
        <div class="heat-days" aria-hidden="true" style={{ paddingTop: `${HEAD_PX}px` }}>
          {WEEKDAYS.map((d) => (
            <span key={d} style={{ height: `${pitch}px`, lineHeight: `${size}px` }}>
              {d}
            </span>
          ))}
        </div>
        <div class="heat-scroll" ref={scroller}>
          <svg
            width={p.columns * pitch + p.tail}
            height={height}
            class="heat-svg"
            role="group"
            aria-label={p.label}
            onKeyDown={onKeyDown}
          >
            {p.columnLabels.map((l) => (
              <text key={l.col} x={l.col * pitch} y={HEAD_PX - 7} class="tick" aria-hidden="true">
                {l.text}
              </text>
            ))}
            {p.cells.map((c) => {
              const key = at(c.col, c.row);
              const tip = bind(c.title);
              return (
                <rect
                  key={key}
                  data-cell={key}
                  class={`heat-cell heat-${heatLevel(c.count, p.cuts)}`}
                  x={c.col * pitch}
                  y={HEAD_PX + c.row * pitch}
                  width={size}
                  height={size}
                  rx={2}
                  role="img"
                  {...tip}
                  tabindex={key === tabStop ? 0 : -1}
                  onFocus={(e: FocusEvent) => {
                    setActive(key);
                    tip.onFocus(e);
                  }}
                />
              );
            })}
          </svg>
        </div>
      </div>
      <HeatLegend cuts={p.cuts} />
      {node}
    </div>
  );
}

/** The counts each shade stands for, e.g. 0, 1, 2–3, 4–5, 6+. */
function HeatLegend({ cuts: [a, b, c] }: { cuts: HeatCuts }) {
  const span = (from: number, to: number) => (from === to ? String(from) : `${from}–${to}`);
  const labels = ['0', span(1, a), span(a + 1, b), span(b + 1, c), `${c + 1}+`];
  return (
    <ul class="legend heat-legend" aria-label="Tasks per square">
      {labels.map((text, level) => (
        <li key={level}>
          <span class={`swatch heat-${level}`} aria-hidden="true" />
          {text}
        </li>
      ))}
    </ul>
  );
}
