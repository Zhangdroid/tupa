import { expect, test } from 'vite-plus/test';
import { readApps } from './plugin';
import { readStatus } from './status';

const at = '2027-01-02T10:00:00.000Z';
const url = 'https://apps.apple.com/app/id7';
const read = (apps: unknown) => readStatus(JSON.stringify({ checkedAt: at, apps }));

test('tells what is for sale, what comes next and what nobody knows', () => {
  const status = read({
    trip: {
      ios: { store: { version: '1.0', url }, next: { version: '2.0', state: 'waiting' } },
      android: { store: null, next: { state: 'coming' } },
    },
    home: { ios: { store: null, next: { state: 'refused' } }, android: null },
  })!;
  expect(status.of('trip', 'ios')).toEqual({
    store: { version: '1.0', url },
    next: { version: '2.0', state: 'waiting' },
  });
  expect(status.of('trip', 'android')).toEqual({ store: null, next: { state: 'coming' } });
  expect(status.of('home', 'ios')).toBeUndefined();
  expect(status.of('home', 'android')).toBeNull();
  expect(status.of('constructor', 'ios')).toBeUndefined();
});

test('claims nothing without a proper answer', () => {
  for (const text of [undefined, '', 'oops', '[]', '{"apps":{}}', 'null'])
    expect(readStatus(text)).toBeUndefined();
  const store = { version: '1.0', url: 'javascript:alert(1)' };
  expect(read({ trip: { ios: { store } } })!.of('trip', 'ios')).toBeUndefined();
});

test('lists every app that a server shows, the home app first', () => {
  const apps = readApps();
  expect(apps[0]?.id).toBe('home');
  expect(apps.map(({ id }) => id)).toContain('trip');
  expect(apps.map(({ id }) => id)).not.toContain('site');
  for (const { name, about } of apps)
    for (const words of [name.en, name.zh, about.en, about.zh]) expect(words).not.toBe('');
});
