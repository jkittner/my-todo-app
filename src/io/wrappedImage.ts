import { formatDay } from '../logic/dates';
import { cardWall, percent, type ShareFacts } from '../logic/wrapped';

export const IMAGE_WIDTH = 1080;
export const IMAGE_HEIGHT = 1350;
const MARGIN = 84;
const INNER = IMAGE_WIDTH - 2 * MARGIN;
const PAPER = '#f5b82e';
const INK = '#1b1533';
const font = (px: number, weight = 600) => `${weight} ${px}px "Public Sans", system-ui, sans-serif`;

const plural = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;

/** Cuts `text` with an ellipsis so that it is at most `max` pixels wide in the current font. */
export function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(`${chars.join('').trimEnd()}…`).width > max) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

/** Draws the summary as a PNG on this device. Null when the browser cannot create the image. */
export async function renderWrappedImage(facts: ShareFacts): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Canvas text does not wait for web fonts. The category names decide which subsets are needed.
  const letters = `Aa0${facts.categories.map((c) => c.label).join('')}`;
  await Promise.all([600, 400].map((weight) => document.fonts.load(font(40, weight), letters)));

  const text = (value: string, x: number, y: number, px: number, weight = 600) => {
    ctx.font = font(px, weight);
    ctx.fillText(value, x, y);
  };

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  ctx.fillStyle = INK;
  text(`My ${facts.year}${facts.running ? ' so far' : ''}`, MARGIN, 138, 56);

  ctx.globalAlpha = 0.9;
  for (const c of cardWall(facts.finished, INNER, 270)) ctx.fillRect(MARGIN + c.x, 190 + c.y, c.w, c.h);
  ctx.globalAlpha = 1;

  text(facts.finished.toLocaleString('en'), MARGIN - 8, 680, 230);
  text(`${facts.finished === 1 ? 'task' : 'tasks'} finished on ${plural(facts.days, 'day')}`, MARGIN, 744, 42);

  const figures: [string, string][] = [
    ['Busiest day', `${plural(facts.bestDay.count, 'task')} on ${formatDay(facts.bestDay.key)}`],
    ['Longest streak', plural(facts.streak, 'day')],
    ['Finished on time', percent(facts.onTime)],
  ];
  if (facts.habit) figures.push(['Type', facts.habit]);
  figures.forEach(([label, value], i) => {
    const x = MARGIN + (i % 2) * (INNER / 2);
    const y = 846 + Math.floor(i / 2) * 116;
    text(label, x, y, 28, 400);
    text(value, x, y + 48, 42);
  });

  facts.categories.forEach(({ label, count }, i) => {
    const y = 1100 + i * 72;
    const amount = count.toLocaleString('en');
    ctx.font = font(32);
    text(fitText(ctx, label, 300), MARGIN, y, 32);
    const full = INNER - 330 - 110;
    const width = (count / facts.categories[0].count) * full;
    ctx.fillRect(MARGIN + 330, y - 25, width, 30);
    text(amount, MARGIN + 330 + width + 16, y, 32);
  });

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
