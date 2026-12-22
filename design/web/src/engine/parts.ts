import { calm } from './motion';
import { type Direction, glide } from './pages';
import { wake } from './stage';

/*
 * A part of a page changes without a picture of the whole page, which is slow to take over a photo.
 * Its elements fade by themselves, and their glass with them. What stays is not touched at all.
 */

type Parts = Iterable<HTMLElement>;
/** A part that is hidden, such as one kept by `Activity`, has nothing to fade. */
const shown = (parts: Parts) => [...parts].filter((part) => part.checkVisibility());
const leaving = new Set<Animation>();
/**
 * What is left of the old content when the new one takes over, so that a card or a page is never
 * empty. On a page the two stand in different places, so less is left.
 */
const least = (part: HTMLElement) => (part.parentElement?.closest('.t-card') ? 0.3 : 0.16);
const fade = (part: HTMLElement, comes: boolean) => {
  const pale = least(part);
  part.dataset.fades = '';
  return part.animate([{ opacity: comes ? pale : 1 }, { opacity: comes ? 1 : pale }], {
    duration: comes ? (calm() ? 120 : 300) : 120,
    easing: comes ? 'ease-out' : 'ease-in',
    fill: comes ? 'none' : 'forwards',
  });
};
/** Fades out what is about to be replaced. Change the content once it is done, then call `enterPart`. */
export const leavePart = async (parts: Parts) => {
  const fades = shown(parts).map((part) => fade(part, false));
  for (const item of fades) leaving.add(item);
  wake();
  await Promise.allSettled(fades.map((item) => item.finished));
};
/** Fades in what has replaced it. Call it before the browser draws the new content. */
export const enterPart = (parts: Parts, direction: Direction = 'none') => {
  for (const item of leaving) item.cancel();
  leaving.clear();
  const words = shown(parts);
  for (const part of words) {
    const arrival = fade(part, true);
    arrival.onfinish = arrival.oncancel = () => delete part.dataset.fades;
  }
  glide(direction, words);
  wake();
};
