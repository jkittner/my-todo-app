import {
  currentPeriod,
  hasEarlier,
  hasLater,
  periodRange,
  shiftPeriod,
  type Period,
  type PeriodKind,
} from '../../logic/periods';

/** Previous, Today and Next buttons; `unit` names one step, e.g. "month". */
export function StepButtons(p: {
  unit: string;
  onStep: (n: number) => void;
  onToday: () => void;
  /** Turns off Previous when there is nothing earlier to show. */
  atStart?: boolean;
  /** Turns off Next and Today when the latest step is shown. */
  atEnd?: boolean;
}) {
  return (
    <div class="calendar-nav">
      <button
        type="button"
        class="button-secondary"
        disabled={p.atStart}
        onClick={() => p.onStep(-1)}
        aria-label={`Previous ${p.unit}`}
      >
        Previous
      </button>
      <button type="button" class="button-secondary" disabled={p.atEnd} onClick={p.onToday}>
        Today
      </button>
      <button
        type="button"
        class="button-secondary"
        disabled={p.atEnd}
        onClick={() => p.onStep(1)}
        aria-label={`Next ${p.unit}`}
      >
        Next
      </button>
    </div>
  );
}

const KIND_LABEL: Record<PeriodKind, string> = { past: 'Past year', year: 'By year', month: 'By month' };

/** Switches a chart between the moving past year and single years or months, and steps through those. */
export function PeriodControls(p: {
  /** What the controls belong to, for screen readers. */
  label: string;
  kinds: PeriodKind[];
  period: Period;
  onChange: (period: Period) => void;
  /** When the first task was finished; there is nothing to step back to before it. */
  first: Date | null;
  now: Date;
}) {
  const { period, now } = p;
  const range = periodRange(period, now);
  return (
    <div class="period-controls" role="group" aria-label={p.label}>
      <div class="segmented">
        {p.kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            class="segment-button"
            aria-pressed={period.kind === kind}
            onClick={() => p.onChange(currentPeriod(kind, now))}
          >
            {KIND_LABEL[kind]}
          </button>
        ))}
      </div>
      {period.kind !== 'past' && (
        <StepButtons
          unit={period.kind}
          onStep={(n) => p.onChange(shiftPeriod(period, n))}
          onToday={() => p.onChange(currentPeriod(period.kind, now))}
          atStart={!hasEarlier(range, p.first)}
          atEnd={!hasLater(range, now)}
        />
      )}
    </div>
  );
}
