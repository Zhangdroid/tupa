import type { IconName } from '@tupa/controls';
import words from '../../shared/words.json';
import type { Line } from './model';

const icons = Object.entries(words.icons) as [IconName, string[]][];
const isLatin = /^[\p{Script=Latin}\s]+$/u;

/** What stands in the window of a line: a phone for a call, a suitcase for packing. */
export function sightOf({ title, trip, box }: Pick<Line, 'title' | 'trip' | 'box'>): IconName {
  const text = ` ${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  let best: { icon: IconName; length: number } | undefined;
  for (const [icon, names] of icons)
    for (const name of names) {
      const isIn = text.includes(isLatin.test(name) ? ` ${name} ` : name);
      // The longer word says more: `call`, but `phone bill`.
      if (isIn && name.length > (best?.length ?? 0)) best = { icon, length: name.length };
    }
  return best?.icon ?? (trip ? 'suitcase' : box ? 'notebook' : 'check');
}
