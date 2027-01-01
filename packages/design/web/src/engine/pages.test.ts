import { expect, test } from 'vite-plus/test';
import { directionOf, pageTransition } from './pages';

test('a page further in comes from the right, and the way back from the left', () => {
  expect(directionOf('/', '/settings')).toBe('forward');
  expect(directionOf('/', '/trip/')).toBe('forward');
  expect(directionOf('/trip/settings', '/trip/')).toBe('back');
  expect(directionOf('/setup', '/settings')).toBe('none');
});

test('the first page and a change of the query do not play a transition', () => {
  const to = { pathname: '/trip' };
  expect(pageTransition.types({ toLocation: to, pathChanged: true })).toBe(false);
  expect(pageTransition.types({ fromLocation: to, toLocation: to, pathChanged: false })).toBe(
    false,
  );
});
