import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Task } from '../../model/task';
import { finishedTasks } from '../../logic/stats';
import { wrapped, wrappedYears, type ShareFacts } from '../../logic/wrapped';
import { Modal } from '../common/Modal';
import { storyCards, type StoryCard } from './cards';

interface Props {
  tasks: Task[];
  /** The year asked for; the latest one with finished tasks if there is nothing to show for it. */
  year: number | null;
  now: Date;
  onSaveImage: (facts: ShareFacts) => void;
  onClose: () => void;
}

const EMPTY: StoryCard = {
  key: 'empty',
  tone: 'marigold',
  heading: 'Nothing finished yet',
  body: <p>Move a task to Done and your year in tasks starts here.</p>,
};

/** The year in review: one full-screen card at a time, moved through by hand. */
export function Wrapped({ tasks, year, now, onSaveImage, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // `now` ticks every minute; the figures only depend on the day.
  const review = useMemo(() => {
    const years = wrappedYears(finishedTasks(tasks));
    const shown = years.find((y) => y === year) ?? years[0];
    return shown === undefined ? null : wrapped(tasks, shown, now);
  }, [tasks, year, now.toDateString()]);

  const cards = review ? storyCards(review, onSaveImage) : [EMPTY];
  const card = cards[index];
  const atStart = index === 0;
  const atEnd = index === cards.length - 1;

  const step = (n: number) => {
    const next = index + n;
    if (next < 0 || next >= cards.length) return;
    moved.current = true;
    setIndex(next);
  };

  // Moving focus to the new heading reads the card out and keeps the arrow keys working. The
  // dialog focuses the first one itself.
  useLayoutEffect(() => {
    if (moved.current) (heading.current as HTMLElement).focus();
  }, [index]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  };
  const onTap = (e: MouseEvent) => {
    if ((e.target as Element).closest('button')) return;
    const box = (e.currentTarget as Element).getBoundingClientRect();
    step(e.clientX < box.left + box.width / 3 ? -1 : 1);
  };

  return (
    <Modal
      title={review ? `Your ${review.year} in tasks` : 'Your year in tasks'}
      hideTitle
      size="full"
      onClose={onClose}
    >
      <div class={`wrapped tone-${card.tone}`} tabIndex={-1} onKeyDown={onKeyDown}>
        <div class="story-top">
          <div class="story-progress" role="img" aria-label={`Card ${index + 1} of ${cards.length}`}>
            {cards.map((c, i) => (
              <span key={c.key} class={i <= index ? 'is-seen' : ''} />
            ))}
          </div>
          <button type="button" class="story-button" onClick={onClose}>
            Close
          </button>
        </div>
        <div class="story-stage" onClick={onTap}>
          <article key={card.key} class={`story-card is-${card.key}`}>
            <h3 ref={heading} tabIndex={-1} data-autofocus>
              {card.heading}
            </h3>
            {card.body}
          </article>
        </div>
        {cards.length > 1 && (
          <div class="story-nav">
            <button type="button" class="story-button" disabled={atStart} onClick={() => step(-1)}>
              Back
            </button>
            <button type="button" class="story-button is-solid" onClick={() => (atEnd ? onClose() : step(1))}>
              {atEnd ? 'Done' : 'Next'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
