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
export const glide = (
  direction: Direction,
  words: Iterable<HTMLElement> = document.querySelectorAll<HTMLElement>('[data-page]'),
) => {
  offset.set(0);
  placePages();
  if (direction === 'none' || calm()) return;
  gliding = [...words];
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
/** For the option `defaultViewTransition` of TanStack Router. */
export const pageTransition = {
  types: ({
    fromLocation,
    toLocation,
    pathChanged,
  }: {
    fromLocation?: Place | undefined;
    toLocation: Place;
    pathChanged: boolean;
  }): string[] | false => {
    if (!fromLocation || !pathChanged) return false;
    travelled();
    // Coming from another app still moves, and the browser refuses a second move.
    if ('crossing' in document.documentElement.dataset) return false;
    coming = directionOf(fromLocation.pathname, toLocation.pathname);
    return [];
  },
};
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

/**
 * The parts at the top that every app has, marked with `data-stays`. The browser looks for what two
 * pages share before the new app has drawn anything, so `arrivalScript` puts empty stand-ins where
 * they were. Once the page is known, each goes where its part is, and the picture of the old one glides there.
 */
const placeStays = () => {
  for (const standIn of document.querySelectorAll<HTMLElement>('[data-stands-for]')) {
    const name = standIn.dataset.standsFor;
    const part = document.querySelector(`[data-stays='${name}']`);
    // Not on this page. Its old picture fades with the words.
    if (!part) {
      document.documentElement.animate(
        { opacity: [1, 0] },
        { duration: 140, fill: 'forwards', pseudoElement: `::view-transition-old(t-${name})` },
      );
      continue;
    }
    const { left, top, width, height } = part.getBoundingClientRect();
    Object.assign(standIn.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
  }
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
  if (direction && main.innerText.trim() && !main.querySelector('[data-soon]')) {
    const show = () =>
      // The glass needs a frame before the page can be shown.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!arriving()) return;
          placeStays();
          delete document.documentElement.dataset.arriving;
          glide(direction);
        }),
      );
    // The mark of the old app clears away over the one of this app, so that has to be there.
    const mark = document.querySelector<HTMLImageElement>("img[data-stays='mark']");
    if (mark && !mark.complete) mark.decode().then(show, show);
    else show();
  }
};

/**
 * Runs in the head, before the first frame of an app. When the person comes from another app on this
 * server, the page they left stays on screen until this one has something to show. The page itself
 * notes where it was, because the server asks the browser not to tell.
 */
export const arrivalScript = `addEventListener('pageswap',function(){
var s={};document.querySelectorAll('[data-stays]').forEach(function(p){
var b=p.getBoundingClientRect();if(b.width)s[p.dataset.stays]=[b.left,b.top,b.width,b.height]});
try{sessionStorage.setItem('tupa:left',JSON.stringify({path:location.pathname,stays:s}))}catch(e){}});
addEventListener('pagereveal',function(e){
var t=e.viewTransition,m=document.querySelector('.t-main'),r=document.documentElement;
if(t){r.dataset.travelled=r.dataset.crossing='';t.finished.finally(function(){delete r.dataset.crossing})}
if(!t||m&&m.innerText.trim())return;
var d=function(p){return p.split('/').filter(Boolean).length},f=null;
try{f=JSON.parse(sessionStorage.getItem('tupa:left'))}catch(e){}
var n=f?d(location.pathname)-d(f.path):0;
r.dataset.arriving=n>0?'forward':n<0?'back':'none';
var s=Object.entries(f?f.stays:{}).map(function(k){var i=document.createElement('i'),b=k[1];
i.dataset.standsFor=k[0];i.ariaHidden='true';
i.style.cssText='left:'+b[0]+'px;top:'+b[1]+'px;width:'+b[2]+'px;height:'+b[3]+'px';return r.appendChild(i)});
t.finished.finally(function(){s.forEach(function(i){i.remove()})});
setTimeout(function(){delete r.dataset.arriving},2000)
});`.replaceAll('\n', '');
