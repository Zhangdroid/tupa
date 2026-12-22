import { expect, it } from 'vite-plus/test';
import { rememberWay, stepBack } from './back';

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
