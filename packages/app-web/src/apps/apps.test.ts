import { expect, it } from 'vite-plus/test';
import { appOf } from './index';

it('opens a thing on its page, a part on the page of its whole, and the rest in its app', () => {
  const at = (type: string, payload = {}, trip?: string) =>
    appOf({ type, id: 'one', payload }, trip).href;
  expect(at('tupa.note')).toBe('/note/one');
  expect(at('tupa.bookmark')).toBe('/clip/one');
  expect(at('tupa.task')).toBe('/todo/');
  expect(at('app.money.entry')).toBe('/money/');
  expect(at('app.clip.mark', { pageId: 'page' })).toBe('/clip/page');
  expect(at('app.people.line', { personIds: ['mia'] })).toBe('/people/mia');
  expect(at('app.habits.month', { habitId: 'run' })).toBe('/habits/run');
  expect(at('app.people.line')).toBe('/people/');
});

it('opens what lies in a trip there', () => {
  expect(appOf({ type: 'tupa.task', id: 'one' }, 'kyoto').href).toBe('/trip/kyoto?view=plan');
  expect(appOf({ type: 'tupa.purchase', id: 'one' }, 'kyoto').href).toBe('/trip/kyoto?view=money');
});

it('knows no app for a type that none shows', () => {
  expect(appOf({ type: 'tupa.workout', id: 'one' }).path).toBe('');
});
