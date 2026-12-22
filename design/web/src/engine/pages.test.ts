import { expect, test, vi } from 'vite-plus/test';
import { directionOf, pageTransition, pageTransitionBy } from './pages';

test('a page further in comes from the right, and the way back from the left', () => {
  expect(directionOf('/', '/settings')).toBe('forward');
  expect(directionOf('/', '/trip/')).toBe('forward');
  expect(directionOf('/trip/settings', '/trip/')).toBe('back');
  expect(directionOf('/setup', '/settings')).toBe('none');
});

test('the first page and a change of the query do not play a transition', () => {
  const to = { pathname: '/trip' };
  expect(pageTransition.types({ toLocation: to })).toBe(false);
  expect(pageTransition.types({ fromLocation: to, toLocation: to })).toBe(false);
});

test('an app can say which part of its query is a page', () => {
  vi.stubGlobal('document', { documentElement: { dataset: {} } });
  const { types } = pageTransitionBy(({ pathname, view }: { pathname: string; view?: string }) =>
    view ? `${pathname}/${view}` : pathname,
  );
  const [trip, money] = [{ pathname: '/1' }, { pathname: '/1', view: 'money' }];
  expect(types({ fromLocation: trip, toLocation: money })).toEqual([]);
  expect(types({ fromLocation: money, toLocation: money })).toBe(false);
  vi.unstubAllGlobals();
});
