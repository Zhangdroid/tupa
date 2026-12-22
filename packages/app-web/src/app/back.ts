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

const indexOf = ({ state }: Place) => state.__TSR_index;

/** The page before each step of the history, as far as this app was open. */
const before = new Map<number, string>();

/** Lets `stepBack` know the way that someone came. Call it once with the router of the app. */
export function rememberWay(router: Router) {
  router.subscribe('onBeforeNavigate', ({ fromLocation, toLocation }) => {
    if (fromLocation && indexOf(toLocation) === indexOf(fromLocation) + 1)
      before.set(indexOf(toLocation), fromLocation.href);
  });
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
