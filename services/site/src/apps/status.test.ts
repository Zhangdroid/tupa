import { expect, test } from 'vite-plus/test';
import { readFileSync } from 'node:fs';
import { readApps, viewOf } from './plugin';
import { readDemo, readStatus } from './status';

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
  const beta = {
    version: '0.9.0',
    url: 'https://github.com/Zhangdroid/tupa/releases/x',
    beta: true,
  };
  expect(read({ trip: { android: { store: beta } } })!.of('trip', 'android')!.store).toEqual(beta);
  const other = { ...beta, url: 'https://github.com/someone/tupa/releases/x' };
  expect(read({ trip: { android: { store: other } } })!.of('trip', 'android')).toBeUndefined();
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

test('every app has something to see through its window', () => {
  for (const { id } of readApps()) {
    const icon = readFileSync(
      `${import.meta.dirname}/../../../../apps/${id}/public/icon.svg`,
      'utf8',
    );
    const view = viewOf(icon);
    expect(view, id).toContain('viewBox="25 7 50 75" width="400" height="600"');
    expect(view, id).not.toContain('url(#arch)');
    expect(icon, `The icon of ${id} needs its picture in an arch`).toContain('url(#arch)');
  }
});

test('a new app on the website waits for its own demo deployment', () => {
  const inventory = readDemo(JSON.stringify({ version: 'abc', apps: ['home', 'trip'] }));
  expect(inventory?.has('trip')).toBe(true);
  expect(inventory?.has('note')).toBe(false);
  for (const answer of [
    '<html>Home</html>',
    '{}',
    '{"apps":["home"]}',
    '{"apps":["home","../other"],"version":"abc"}',
  ])
    expect(readDemo(answer)).toBeUndefined();
});
