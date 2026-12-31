import { afterEach, expect, test, vi } from 'vite-plus/test';
import { COUNTS, SITES, startCounting } from './client';

type Listener = (event: object) => void;
/** A page as far as counting looks at it. */
const open = (
  address: string,
  { referrer = '', signals = {}, kept = {} as Record<string, string> } = {},
) => {
  const listeners: Record<string, Listener[]> = {};
  const addEventListener = (name: string, listener: Listener) =>
    void (listeners[name] ??= []).push(listener);
  const sent: { to: string; body: Record<string, unknown> }[] = [];
  const replaced: string[] = [];
  vi.stubGlobal('location', new URL(address));
  vi.stubGlobal('history', {
    state: null,
    replaceState: (_: unknown, __: string, url: URL) => replaced.push(url.href),
  });
  vi.stubGlobal('navigator', {
    ...signals,
    sendBeacon: (to: string, body: string) => sent.push({ to, body: JSON.parse(body) }),
  });
  vi.stubGlobal('document', {
    referrer,
    documentElement: { lang: 'zh-Hans' },
    visibilityState: 'visible',
    addEventListener,
    removeEventListener: () => {},
  });
  vi.stubGlobal('sessionStorage', {
    getItem: (name: string) => kept[name] ?? null,
    setItem: (name: string, value: string) => (kept[name] = value),
    removeItem: (name: string) => delete kept[name],
  });
  vi.stubGlobal('addEventListener', addEventListener);
  const count = startCounting(COUNTS, SITES);
  const fire = (type: string, event = {}) =>
    listeners[type]?.forEach((listener) => listener({ type, ...event }));
  const press = (href: string) => {
    const link = { href };
    fire('click', { target: { closest: () => link } });
    return link.href;
  };
  const presses = () => sent.filter(({ to }) => to.endsWith('/count'));
  const visits = () => sent.filter(({ to }) => to.endsWith('/visit'));
  return {
    ...{ count, press, leave: () => fire('pagehide'), replaced, kept },
    get sent() {
      return presses();
    },
    get visits() {
      return visits();
    },
  };
};
afterEach(() => vi.unstubAllGlobals());

test('sends nothing about buttons until one was pressed, and then once', () => {
  const page = open('https://tupa.one/install', { referrer: 'https://www.forum.example/t/1' });
  page.leave();
  expect(page.sent).toEqual([]);
  page.count('copy:nas');
  page.count('copy:nas');
  page.press('https://github.com/Zhangdroid/tupa');
  page.leave();
  page.leave();
  expect(page.sent).toEqual([
    {
      to: 'https://counts.tupa.one/count',
      body: {
        lang: 'zh',
        source: 'forum.example',
        pressed: [
          ['/install', 'copy:nas'],
          ['/install', 'github'],
        ],
      },
    },
  ]);
});

test('knows where someone came from, on the next page and in the demo too', () => {
  for (const [address, referrer, source] of [
    ['https://tupa.one/?utm_source=Spring_News', '', 'spring_news'],
    ['https://tupa.one/?utm_source=my%20blog!', 'https://t.co/abc', 'my-blog'],
    // Links that were posted before.
    ['https://tupa.one/?from=x', '', 'x'],
    ['https://tupa.one/', 'https://t.co/abc', 't.co'],
    ['https://tupa.one/', 'https://www.google.com/', 'google.com'],
    ['https://tupa.one/?utm_source=<>', '', 'direct'],
    ['https://tupa.one/', '', 'direct'],
  ] as const) {
    const page = open(address, { referrer });
    page.count('a');
    page.leave();
    expect(page.sent[0]!.body.source, address + referrer).toBe(source);
  }
  const first = open('https://tupa.one/?utm_source=news&utm_medium=post&a=1#start');
  expect(first.replaced).toEqual(['https://tupa.one/?a=1#start']);
  const next = open('https://tupa.one/install', { kept: first.kept });
  expect(next.press('https://demo.tupa.one/')).toBe('https://demo.tupa.one/?from=news');
});

test('sends once for a visit, also when it goes over several pages', () => {
  const first = open('https://tupa.one/');
  first.press('https://tupa.one/install');
  first.leave();
  expect(first.sent).toEqual([]);
  const next = open('https://tupa.one/install', { kept: first.kept });
  next.count('copy:any');
  next.leave();
  expect(next.sent.map(({ body }) => body.pressed)).toEqual([
    [
      ['/', 'install'],
      ['/install', 'copy:any'],
    ],
  ]);
  expect(next.kept).toEqual({ visited: '1' });
  expect([first.visits.length, next.visits.length]).toEqual([1, 0]);
});

test('leaves the ID of a trip out', () => {
  const page = open('https://demo.tupa.one/trip/0b1c-secret/map');
  page.count('save:tupa.place');
  page.leave();
  expect(page.sent[0]!.body.pressed).toEqual([['/trip', 'save:tupa.place']]);
});

test('counts nothing elsewhere, or for someone who asks not to be tracked', () => {
  for (const [address, signals] of [
    ['https://my.tupa.one/', {}],
    ['http://localhost:5173/', {}],
    ['https://demo.example.com/', {}],
    ['https://tupa.one/', { doNotTrack: '1' }],
    ['https://tupa.one/', { globalPrivacyControl: true }],
    ['https://tupa.one/', { webdriver: true }],
  ] as const) {
    const page = open(address, { signals, referrer: 'https://t.co/a' });
    page.count('a');
    expect(page.press('https://demo.tupa.one/')).toBe('https://demo.tupa.one/');
    page.leave();
    expect([page.sent, page.visits, page.kept], address).toEqual([[], [], {}]);
  }
});

test('works as text in a page, where nothing else is around it', () => {
  const page = open('https://tupa.one/');
  const count = new Function('to', 'sites', `return (${startCounting})(to, sites)`)(
    COUNTS,
    SITES,
  ) as (name: string) => void;
  count('a');
  page.leave();
  expect(page.sent).toHaveLength(1);
});
