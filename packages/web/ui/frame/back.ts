interface Place {
  href: string;
  state: { __TSR_index: number };
}
/** The parts of TanStack Router that this needs. */
interface Router {
  latestLocation: Place;
  history: { back: () => void };
  subscribe: (
    event: 'onBeforeNavigate',
    listen: (move: { fromLocation?: Place; toLocation: Place }) => void,
  ) => unknown;
}
/** The same router, for a page that waits until it has been left. */
interface Leaving {
  subscribe: (event: 'onResolved', listen: () => void) => () => void;
}

const indexOf = ({ state }: Place) => state.__TSR_index;

/** The page before each step of the history, as far as this app was open. */
const before = new Map<number, string>();

/** The page of this server that this tab showed before the app was opened. */
let earlier: string | undefined;
const place = 'tupa.before';
/**
 * Leaves the address of the page for the app that opens next. The server tells browsers to send no
 * referrer, so nothing else would say it. Call it once in every app.
 */
export function leaveTrace() {
  try {
    const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    // Someone who went back in the history has another page behind them.
    earlier = visit?.type === 'navigate' ? (sessionStorage.getItem(place) ?? undefined) : undefined;
    addEventListener('pagehide', () => sessionStorage.setItem(place, location.pathname));
  } catch {
    // Without storage the arrow leads to the first screen.
  }
}

/** Lets `stepBack` know the way that someone came. Call it once with the router of the app. */
export function rememberWay(router: Router) {
  leaveTrace();
  router.subscribe('onBeforeNavigate', ({ fromLocation, toLocation }) => {
    if (fromLocation && indexOf(toLocation) === indexOf(fromLocation) + 1)
      before.set(indexOf(toLocation), fromLocation.href);
  });
}

/**
 * Leads the arrow back to another app when someone followed a link from there and this is still the
 * page that it opened. Only for the arrow: after a removal the person stays here, where the undo is.
 */
export function backToApp(router: Router) {
  const app = earlier?.split('/')[1];
  if (before.has(indexOf(router.latestLocation)) || history.length < 2) return false;
  // The home page only opens an app.
  if (!app || app === location.pathname.split('/')[1]) return false;
  // An invitation or a sign-in puts the app in its own place. Then something else lies behind it.
  // Only pages of this server count here, and the browser keeps their addresses to itself.
  if (globalThis.navigation?.canGoBack === false) return false;
  router.history.back();
  return true;
}

/**
 * Goes back in the history when the page before is the one that the button leads to. It is then
 * where it was left, and the back button of the browser does not repeat the way. Returns false when
 * the person came from elsewhere, so that the button has to open its page itself.
 */
export function stepBack(router: Router, leadsTo: (href: string) => boolean) {
  const href = before.get(indexOf(router.latestLocation));
  if (href === undefined || !leadsTo(href)) return false;
  router.history.back();
  return true;
}

/**
 * Leaves the page with `back` and waits until the next one is there. A page does this before it
 * deletes what it shows, or it would say for a moment that the thing is gone.
 */
export const leavePage = (router: Leaving, back: () => void) =>
  new Promise<void>((done) => {
    const stop = router.subscribe('onResolved', () => {
      stop();
      done();
    });
    back();
  });
