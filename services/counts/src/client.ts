/*
 * Counts what visitors press on tupa.one and demo.tupa.one, and nothing about who they are. See
 * README.md. Only these two sites may use it: a server of one's own never has this code, which
 * own-servers.test.ts checks.
 */

/** Where the counts go, and the only sites that send any. A copy at another address stays silent. */
export const COUNTS = 'https://counts.tupa.one';
export const SITES = ['tupa.one', 'demo.tupa.one'];
export type Count = (name: string) => void;

/**
 * Starts to count on this page and gives the function that does it. The demo writes this function into
 * its HTML as text, so it may use nothing from outside.
 *
 * A visit sends once when it begins. What was pressed goes out when someone leaves the site, all pages
 * together. So a visitor takes little from what all sites of the account may use in a day.
 */
export function startCounting(to: string, sites: string[]): Count {
  const { hostname, pathname } = location;
  const onDemo = hostname.startsWith('demo.');
  // Links in posts say where they stand with `utm_source`. The other site of ours, and links from before
  // that, say it with `from`. Someone who copies the address should not pass that on.
  const url = new URL(location.href);
  const said = url.searchParams.get('utm_source') || url.searchParams.get('from') || '';
  const notes = [...url.searchParams.keys()].filter((key) => key === 'from' || /^utm_/.test(key));
  if (notes.length) {
    for (const key of notes) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
  }
  const asksNot =
    navigator.doNotTrack === '1' ||
    (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  // A browser that a program drives, such as the one of our own checks, is no visitor.
  if (!sites.includes(hostname) || asksNot || navigator.webdriver) return () => {};

  /** What the link says, or else the site someone comes from, never the page there. */
  const findSource = () => {
    const name = said
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[^a-z0-9]+/, '')
      .slice(0, 40)
      .replace(/-+$/, '');
    if (name) return name;
    let host = '';
    try {
      host = new URL(document.referrer).hostname.replace(/^www\./, '');
    } catch {}
    return host.endsWith('tupa.one') ? '' : host.slice(0, 40);
  };
  let source = findSource();
  let waiting: [page: string, name: string][] = [];
  // The next page of the same visit only knows this page. The tab forgets it when it is closed.
  try {
    if (source) sessionStorage.setItem('source', source);
    else source = sessionStorage.getItem('source') ?? '';
    waiting = JSON.parse(sessionStorage.getItem('pressed') ?? '[]') as typeof waiting;
    sessionStorage.removeItem('pressed');
  } catch {}

  // The address of a page in the demo may hold the ID of a trip.
  const page = onDemo ? `/${pathname.split('/')[1]}` : pathname.replace(/(.)\/$/, '$1');
  const known = new Set<string>();
  const count = (name: string) => {
    if (known.has(name) || known.size === 30) return;
    known.add(name);
    if (waiting.length < 40) waiting.push([page, name]);
  };
  const say = (path: string, what: object) => {
    const lang = document.documentElement.lang.slice(0, 2) || 'en';
    try {
      navigator.sendBeacon(
        `${to}/${path}`,
        JSON.stringify({ lang, source: source || 'direct', ...what }),
      );
    } catch {}
  };
  /** A browser may load a page that nobody ever sees. */
  const arrive = () => {
    if (document.visibilityState === 'hidden') return;
    document.removeEventListener('visibilitychange', arrive);
    try {
      if (sessionStorage.getItem('visited')) return;
      sessionStorage.setItem('visited', '1');
    } catch {}
    say('visit', {});
  };
  document.addEventListener('visibilitychange', arrive);
  arrive();
  /** When a link to another page of this site was pressed. */
  let goesOn = -Infinity;
  const send = () => {
    if (!waiting.length) return;
    if (performance.now() - goesOn < 3000)
      try {
        sessionStorage.setItem('pressed', JSON.stringify(waiting));
        return;
      } catch {}
    say('count', { pressed: waiting });
    waiting = [];
  };
  addEventListener('pagehide', send);
  // Back from the memory of the browser. The other page took what was waiting.
  addEventListener('pageshow', ({ persisted }) => {
    if (persisted) waiting = [];
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send();
  });

  /** A link is named after where it leads. */
  const onPress = (event: MouseEvent) => {
    if (event.type === 'auxclick' && event.button !== 1) return;
    const link = (event.target as Element | null)?.closest?.('a');
    if (!link?.href) return;
    const next = new URL(link.href);
    const { host, pathname: path } = next;
    const opensHere =
      event.type === 'click' &&
      !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
      link.target !== '_blank';
    if (host === hostname && opensHere) goesOn = performance.now();
    if (host === 'demo.tupa.one' && !onDemo) count('demo');
    else if (host === 'github.com') count('github');
    else if (host === 'apps.apple.com') count('app-store');
    else if (host === 'tupa.one' && /^\/(install|docs|apps)$/.test(path)) count(path.slice(1));
    // The other site would not know where someone came from first.
    if (host !== hostname && sites.includes(host)) {
      next.searchParams.set('from', source || hostname);
      link.href = next.href;
    }
  };
  addEventListener('click', onPress, true);
  addEventListener('auxclick', onPress, true);
  return count;
}
