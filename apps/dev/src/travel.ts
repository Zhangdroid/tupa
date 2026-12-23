import { enterPart, leavePart } from '@tupa/controls';

/*
 * Going from page to page. The toolbar, the logo, the menu at the side and everything else that both
 * pages have is never touched. Only what differs fades out, is replaced and fades in again.
 *
 * `data-view` marks the part that a page fills. `data-area` marks a frame around it that several pages
 * share, such as the menu of the API.
 */
type Path = string;

/** Pages of one area have the same frame. */
export const areaOf = (path: Path) => {
  const [, first = ''] = path.split('/');
  if (['api', 'types', 'tools'].includes(first)) return 'api';
  if (first === 'guides') return 'guides';
  if (['quality', 'features', 'screens', 'coverage', 'runs'].includes(first)) return 'quality';
  return '';
};
const depth = (path: Path) => path.split('/').filter(Boolean).length;
export const wayOf = (from: Path, to: Path) =>
  depth(to) > depth(from) ? 'forward' : depth(to) < depth(from) ? 'back' : 'none';

const changing = (within: boolean) =>
  document.querySelectorAll<HTMLElement>(within ? '[data-view]' : '[data-area]');

/** The change that has begun: the old page is pale and the new one is not there yet. */
let going: { from: Path; within: boolean } | undefined;

/** Fades out what the next page does not have. */
export const leave = async (from: Path, to: Path) => {
  if (from === to) return arrive(to);
  const within = areaOf(from) === areaOf(to);
  // Someone who changes their mind meets a page that is pale already.
  if (going) return void (going.within &&= within);
  going = { from, within };
  await leavePart(changing(within));
};
/** Fades in the page that is there now. Call it before the browser draws it. */
export const arrive = (at: Path) => {
  if (!going) return;
  const { from, within } = going;
  going = undefined;
  enterPart(changing(within), wayOf(from, at));
};
