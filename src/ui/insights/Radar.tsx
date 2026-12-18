import { niceStep, useTip, useWidth } from './charts';

const MAX_RADIUS = 112;
const LABEL_GAP = 16;
const SIDE_PX = 92; // least room kept beside the shape for labels
const CHAR_PX = 6.2; // average width of a label character at 12px

/** Whole-number ring values from the first ring out to at or above `max`. */
export function ringValues(max: number): number[] {
  const step = niceStep(Math.max(1, max / 4));
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) }, (_, i) => (i + 1) * step);
}

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** One value per spoke joined into a shape, on a shared scale from the centre. Needs three or more spokes. */
export function Radar({ label, data }: { label: string; data: { label: string; value: number; title: string }[] }) {
  const { bind, node } = useTip(true);
  const { ref, width: W } = useWidth(480);
  const radius = Math.min(MAX_RADIUS, W / 2 - SIDE_PX);
  const H = 2 * (radius + LABEL_GAP + 12);
  const rings = ringValues(Math.max(...data.map((d) => d.value)));
  const top = rings[rings.length - 1];
  const point = (i: number, r: number) => {
    const angle = (i / data.length) * 2 * Math.PI;
    return { x: W / 2 + r * Math.sin(angle), y: H / 2 - r * Math.cos(angle) };
  };
  const shape = (r: (i: number) => number) =>
    data
      .map((_, i) => point(i, r(i)))
      .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
  const reach = (value: number) => (value / top) * radius;

  return (
    <div class="chart-body" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} class="radar-svg" role="group" aria-label={label}>
        {rings.map((v) => (
          <polygon key={v} points={shape(() => reach(v))} class="radar-grid" />
        ))}
        {data.map((d, i) => {
          const end = point(i, radius);
          return <line key={d.label} x1={W / 2} y1={H / 2} x2={end.x} y2={end.y} class="radar-grid" />;
        })}
        <polygon points={shape((i) => reach(data[i].value))} class="radar-shape" />
        {rings.map((v) => (
          <text key={v} x={W / 2 - 5} y={H / 2 - reach(v)} class="radar-tick" text-anchor="end" aria-hidden="true">
            {v}
          </text>
        ))}
        {data.map((d, i) => {
          const { x, y } = point(i, radius + LABEL_GAP);
          const side = Math.round(x - W / 2);
          // Room to the edge of the card, less the count and the space before it.
          const room = side > 0 ? W - x : x;
          const maxChars = Math.floor(room / CHAR_PX) - String(d.value).length - 1;
          return (
            <text
              key={d.label}
              x={x}
              y={y}
              class="radar-label"
              text-anchor={side === 0 ? 'middle' : side > 0 ? 'start' : 'end'}
              dominant-baseline="middle"
              aria-hidden="true"
            >
              {shorten(d.label, maxChars)} <tspan class="radar-value">{d.value}</tspan>
            </text>
          );
        })}
        {data.map((d, i) => {
          if (d.value === 0) return null;
          const { x, y } = point(i, reach(d.value));
          return (
            <g key={d.label} class="radar-mark" role="img" {...bind(d.title)}>
              <circle cx={x} cy={y} r={12} class="radar-hit" />
              <circle cx={x} cy={y} r={4} class="radar-dot" />
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}
