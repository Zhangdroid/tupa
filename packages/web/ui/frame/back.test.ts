import { afterEach, expect, it, vi } from 'vite-plus/test';
import { backToApp, rememberWay, stepBack } from './back';

function router() {
  const pages = [{ href: '/', state: { __TSR_index: 0 } }];
  const listeners: ((move: { fromLocation: Page; toLocation: Page }) => void)[] = [];
  type Page = (typeof pages)[number];
  const self = {
    latestLocation: pages[0]!,
    history: {
      back: () => void (self.latestLocation = pages[self.latestLocation.state.__TSR_index - 1]!),
    },
    subscribe: (_: string, listen: (typeof listeners)[number]) => listeners.push(listen),
  };
  const go = (href: string) => {
    const from = self.latestLocation;
    const to = { href, state: { __TSR_index: from.state.__TSR_index + 1 } };
    for (const listen of listeners) listen({ fromLocation: from, toLocation: to });
    pages[to.state.__TSR_index] = to;
    self.latestLocation = to;
  };
  rememberWay(self);
  return { self, go };
}

it('goes back only to the page that the button names', () => {
  const { self, go } = router();
  expect(stepBack(self, () => true)).toBe(false);
  go('/kyoto?view=plan');
  go('/kyoto?view=money');
  expect(stepBack(self, (href) => href === '/')).toBe(false);
  expect(self.latestLocation.href).toBe('/kyoto?view=money');
  expect(stepBack(self, (href) => href.includes('view=plan'))).toBe(true);
  expect(self.latestLocation.href).toBe('/kyoto?view=plan');
  expect(stepBack(self, (href) => href === '/')).toBe(true);
  expect(self.latestLocation.href).toBe('/');
});

afterEach(() => vi.unstubAllGlobals());
it('leads back to the app whose link was followed, only from the page that it opened', () => {
  const from = (earlier: string | null, { type = 'navigate', length = 3 } = {}) => {
    vi.stubGlobal('performance', { getEntriesByType: () => [{ type }] });
    vi.stubGlobal('sessionStorage', { getItem: () => earlier });
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('history', { length });
    vi.stubGlobal('location', new URL('https://my.example/note/one'));
    const { self, go } = router();
    const back = vi.fn();
    self.history.back = back;
    return { go, tried: () => backToApp(self) && back.mock.calls.length === 1 };
  };
  expect(from('/people/mia').tried()).toBe(true);
  expect(from('/').tried()).toBe(false);
  expect(from('/note/').tried()).toBe(false);
  expect(from(null).tried()).toBe(false);
  // Whoever came with the back button of the browser has another page behind them.
  expect(from('/people/mia', { type: 'back_forward' }).tried()).toBe(false);
  // An invitation takes its own place in the history, and an empty page lies behind it.
  vi.stubGlobal('navigation', { canGoBack: false });
  expect(from('/join').tried()).toBe(false);
  vi.stubGlobal('navigation', { canGoBack: true });
  expect(from('/people/mia').tried()).toBe(true);
  vi.stubGlobal('navigation', undefined);
  // A tab of its own has nothing before it.
  expect(from('/people/mia', { length: 1 }).tried()).toBe(false);
});
it('steps back inside the app once someone went on there', () => {
  vi.stubGlobal('history', { length: 3 });
  vi.stubGlobal('location', new URL('https://my.example/note/one'));
  const { self, go } = router();
  go('/note/two');
  expect(backToApp(self)).toBe(false);
});
