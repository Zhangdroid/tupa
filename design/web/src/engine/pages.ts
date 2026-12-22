import { calm, Spring } from './motion';

/*
 * One way to change pages, inside an app and between two apps on a server. The old page fades out,
 * then the new one fades in, and what both share stays (see styles.css). The words of the new page, marked with
 * `data-page`, glide in: from the right for a page further in, from the left on the way back. They
 * are live elements, so their glass follows them.
 */

export type Direction = 'forward' | 'back' | 'none';
const DISTANCE = 28;

/** The direction of a page change whose new page is not in the document yet. */
let coming: Direction | undefined;

const offset = new Spring(0, { duration: 0.5, bounce: 0 });
let gliding: HTMLElement[] = [];

/** The stage calls this in each frame before it measures the page, so glass and words never part. */
export const placePages = () => {
  if (!gliding.length) return;
  for (const words of gliding) words.style.translate = offset.x ? `${offset.x}px` : '';
  if (!offset.x) gliding = [];
};
const glide = (direction: Direction) => {
  offset.set(0);
  placePages();
  if (direction === 'none' || calm()) return;
  gliding = [...document.querySelectorAll<HTMLElement>('[data-page]')];
  offset.set(direction === 'forward' ? DISTANCE : -DISTANCE);
  placePages();
  offset.to(0);
};

/** Lets a page skip the entrance that it plays only for someone who has just come. */
const travelled = () => {
  document.documentElement.dataset.travelled = '';
};

const depth = (path: string) => path.split('/').filter(Boolean).length;
export const directionOf = (from: string, to: string): Direction =>
  depth(from) === depth(to) ? 'none' : depth(to) > depth(from) ? 'forward' : 'back';

interface Place {
  pathname: string;
}
interface Change<P extends Place> {
  fromLocation?: P | undefined;
  toLocation: P;
}
/**
 * For the option `defaultViewTransition` of TanStack Router, when a part of the address besides its
 * path chooses a page. `pathOf` writes such a page as a path, so that its depth is known.
 */
export const pageTransitionBy = <P extends Place>(pathOf: (place: P) => string) => ({
  types: ({ fromLocation, toLocation }: Change<P>): string[] | false => {
    if (!fromLocation) return false;
    const [from, to] = [pathOf(fromLocation), pathOf(toLocation)];
    if (from === to) return false;
    travelled();
    coming = directionOf(from, to);
    return [];
  },
});
/** The same for an app whose every page has its own path. */
export const pageTransition = pageTransitionBy((place: Place) => place.pathname);
/** For one navigation that keeps the path, such as between the tabs of a page. */
export const pageTransitionTo = (direction: Direction) => ({
  types: () => {
    coming = direction;
    return [];
  },
});

const arriving = () => document.documentElement.dataset.arriving as Direction | undefined;

/** Changes the page without a router. `update` has to change the document before it returns. */
export const changePage = (update: () => void, direction: Direction = 'none') => {
  if (document.querySelector('[data-page]')) travelled();
  // The page of another app is still showing, and fades once this one is in place.
  if (arriving() || !document.startViewTransition) return update();
  const change = document.startViewTransition(() => {
    update();
    glide(direction);
  });
  // A newer change replaces this one. That is not a failure.
  change.ready.catch(() => {});
};

/** The stage calls this after every change of the content, before the browser draws it. */
export const pageChanged = (main: HTMLElement, changes: MutationRecord[]) => {
  if (
    coming &&
    changes.some(({ addedNodes }) =>
      [...addedNodes].some((node) => node instanceof Element && main.contains(node)),
    )
  ) {
    glide(coming);
    coming = undefined;
  }
  const direction = arriving();
  if (direction && main.innerText.trim()) {
    // The glass needs a frame before the page can be shown.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!arriving()) return;
        delete document.documentElement.dataset.arriving;
        glide(direction);
      }),
    );
  }
};

/**
 * Runs in the head, before the first frame of an app. When the person comes from another app on this
 * server, the page they left stays on screen until this one has something to show.
 */
export const arrivalScript = `addEventListener('pagereveal',function(e){
var t=e.viewTransition,m=document.querySelector('.t-main'),r=document.documentElement;
if(t)r.dataset.travelled='';
if(!t||m&&m.innerText.trim())return;
var d=function(u){return new URL(u).pathname.split('/').filter(Boolean).length},
f=window.navigation&&navigation.activation&&navigation.activation.from,
n=f&&f.url?d(location.href)-d(f.url):0;
r.dataset.arriving=n>0?'forward':n<0?'back':'none';
setTimeout(function(){delete r.dataset.arriving},2000)
});`.replaceAll('\n', '');
