import { readFile } from 'node:fs/promises';
import { demoPerson } from '@tupa/account/demo';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { staged } from './clock';
import demoHost from '../../../server/runtime/demo';
import { type Engine, startEngine } from './engine';
import { fill, signOutAll } from './library';
import { prepare } from './prepare';
import { moveIn, unpack } from './prepared';
import { fixed, situations } from './situations';

const origin = 'https://demo.example';
beforeAll(() => {
  vi.stubGlobal('fetch', async (path: string) => {
    // The pictures in the examples of an app lie with the app.
    const ofApp = /^\/(\w+)(\/samples\/.*)$/.exec(path);
    return new Response(
      await readFile(
        new URL(
          ofApp ? `../../../apps/${ofApp[1]}/public${ofApp[2]}` : `../public${path}`,
          import.meta.url,
        ),
      ),
    );
  });
}, 30_000);
afterAll(() => vi.unstubAllGlobals());

async function library(locale: string) {
  const engine = await startEngine({
    origin,
    platform: {
      ...situations.everyday.platform,
      pepper: 'example',
      registration: 'invite',
      connectPage: `${origin}/connect`,
      bootstrap: 'example-setup-key',
    },
  });
  await staged((set) => fill({ engine, set, locale, origin, isEmpty: false, app: '/trip/' }));
  await signOutAll(engine);
  return engine;
}
const signIn = async (engine: Engine) => {
  const post = (path: string, body: object) =>
    engine.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const { accessToken } = (await (await post('/v1/auth/login', demoPerson)).json()) as {
    accessToken: string;
  };
  const send = (path: string, body?: object, method = body ? 'POST' : 'GET') =>
    engine.request(path, {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
    });
  const get = async (path: string, body?: object) =>
    (await send(path, body)).json() as Promise<never>;
  return { get, send };
};

/** What a visitor gets who comes at this time. */
async function visitAt(now: number, file: Uint8Array) {
  const { about, data } = await unpack(new Blob([new Uint8Array(file)]).stream());
  const visitor = { now, person: crypto.randomUUID(), origin, label: 'Chrome, Mac' };
  const engine = await startEngine({
    origin,
    data,
    adapt: (db) => moveIn(db, about, visitor),
    platform: fixed(origin, situations.everyday.platform),
  });
  return { engine, about, visitor };
}
type Trips = { items: { payload: { title: string; tripV1?: { startDay?: string } } }[] };

test('the trip under way is on its second day whenever someone comes', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-08T07:00:00Z') });
  try {
    const file = await prepare('en');
    for (const [now, start] of [
      // One in the morning in Kyoto, weeks after the build and minutes before midnight there.
      ['2026-12-23T16:00:00Z', '2026-12-23'],
      ['2026-12-23T14:50:00Z', '2026-12-22'],
      ['2026-11-08T07:00:00Z', '2026-11-07'],
    ] as const) {
      vi.setSystemTime(Date.parse(now));
      const { engine } = await visitAt(Date.parse(now), file);
      const { get } = await signIn(engine);
      const { items }: Trips = await get('/v1/me/records?type=tupa.trip&limit=100');
      const trip = items.find(({ payload }) => payload.title === 'Seven days in Kyoto');
      expect(trip?.payload.tripV1?.startDay).toBe(start);
      // The photos were taken there on its first day.
      const photos: { items: { payload: { title?: string; takenAt?: string } }[] } = await get(
        '/v1/me/records?type=tupa.photo&limit=100',
      );
      const photo = photos.items.find(({ payload }) => payload.title === 'Mia found the turtle');
      expect(photo?.payload.takenAt).toBe(`${start}T16:25:00+09:00`);
      engine.close();
    }
  } finally {
    vi.useRealTimers();
  }
}, 60_000);

test('what is to do today is about today, also where it is a day earlier than in UTC', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-20T07:00:00Z') });
  vi.stubEnv('TZ', 'UTC');
  try {
    const file = await prepare('en');
    // Four in the afternoon in California.
    vi.stubEnv('TZ', 'America/Los_Angeles');
    const now = Date.parse('2026-12-25T00:05:00Z');
    vi.setSystemTime(now);
    const { engine } = await visitAt(now, file);
    const { get } = await signIn(engine);
    const { items }: { items: { payload: { title: string; due?: string } }[] } = await get(
      '/v1/me/records?type=tupa.task&limit=100',
    );
    const due = (title: string) =>
      items.find(({ payload }) => payload.title === title)?.payload.due;
    expect(due('Call the dentist')).toMatch(/^2026-12-24T10:00/);
    expect(due('Water the plants')).toBe('2026-12-24');
    engine.close();
  } finally {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
}, 60_000);

test('a prepared library works like one that was written here', async () => {
  const now = Date.now() + 9 * 24 * 3_600_000;
  const { engine, about, visitor } = await visitAt(now, await prepare('en'));
  const { all } = engine.platform.db;
  // Everything keeps its distance to now, and nothing is left of the build.
  const [last] = await all<{ at: number }>('SELECT max(created) AS at FROM blobs');
  expect(last!.at).toBeLessThanOrEqual(now);
  expect(last!.at).toBeGreaterThan(now - 24 * 3_600_000);
  const tables = await all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type='table'");
  for (const { name } of tables) {
    const rows = JSON.stringify(await all(`SELECT * FROM "${name}"`), (_, value) =>
      value instanceof Uint8Array ? null : value,
    );
    for (const old of [about.person, 'demo-browser']) expect(rows, name).not.toContain(old);
  }
  expect(await all('PRAGMA foreign_key_check')).toEqual([]);
  expect(await all('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  const { get } = await signIn(engine);
  expect(await get('/v1/me')).toMatchObject({ id: visitor.person });
  const found: { items: unknown[] } = await get('/v1/me/data/records', { q: 'Kyoto' });
  expect(found.items.length).toBeGreaterThan(0);
  // Whoever changes something is still heard by the other apps.
  const session = await engine.request('/v1/auth/device/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceKey: about.deviceKey }),
  });
  expect(session.status).toBe(200);
  engine.close();
}, 60_000);

test.each(['en', 'zh-Hans'])(
  'the server accepts every example in %s',
  async (locale) => {
    const engine = await library(locale);
    const { get } = await signIn(engine);
    const { zones } = (await get('/v1/me/data')) as {
      zones: { people: { via: string }[]; types: { type: string }[] }[];
    };
    // Trips and single things, some of them shared in every way there is.
    expect(zones.length).toBeGreaterThan(5);
    expect(new Set(zones.flatMap(({ people }) => people.map(({ via }) => via)))).toEqual(
      new Set(['guest', 'member', 'link']),
    );
    const { items: bin } = (await get('/v1/me/data/bin', {})) as { items: unknown[] };
    expect(bin.length).toBe(4);
    const { items: chats } = (await get('/v1/assistant/conversations')) as { items: unknown[] };
    expect(chats.length).toBe(1);
    // A line in a form is read by the rules of the app, and nothing fails.
    const read = await get('/v1/assistant/understanding', {
      text: 'Dinner at 7',
      instructions: 'Read it.',
      schema: { type: 'object', properties: {} },
    });
    expect(read).toMatchObject({ value: {} });
    engine.close();
  },
  30_000,
);

/*
 * Anyone may use the public demo as much as they like, so nothing in it may cost its owner money.
 * Whatever a visitor chooses there, the answers were written in advance.
 */
test('no visitor can reach a real model, in any situation and with any provider', async () => {
  const engine = await library('en');
  const { send } = await signIn(engine);
  const outside: string[] = [];
  const files = globalThis.fetch;
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
    const address = input instanceof Request ? input.url : String(input);
    if (/^\w+:/.test(address)) outside.push(address);
    return files(input, init);
  });
  try {
    for (const { platform } of Object.values(situations)) {
      // A model that comes with the server would answer without a key, at the expense of its owner.
      expect(platform).toHaveProperty('assistantFetch');
      expect([platform.smallModel, platform.models]).toEqual([undefined, undefined]);
    }
    const models = new Set(
      Object.values(situations).flatMap(({ platform }) => platform.assistantFetch ?? []),
    );
    for (const assistantFetch of models) {
      engine.change({ ...engine.platform, assistantFetch });
      for (const provider of ['anthropic', 'openai', 'deepseek', 'own']) {
        const place = provider === 'own' ? { endpoint: 'http://localhost:11434' } : {};
        const key = 'any-key';
        await send('/v1/assistant/settings', { provider, key, ...place }, 'PUT');
        const answer = await send('/v1/assistant/questions', { text: 'What do you know?' });
        const words = [...(await answer.text()).matchAll(/"(?:text|failure)":"([^"]*)"/g)];
        expect(words.map(([, word]) => word).join('')).toMatch(/written in advance|key_rejected/);
      }
    }
    expect(outside).toEqual([]);
  } finally {
    vi.stubGlobal('fetch', files);
    engine.close();
  }
}, 60_000);

test('the host of the demo has files and nothing else', async () => {
  const config = /const config = \{[\s\S]*?\n\};/.exec(
    await readFile(new URL('../../../scripts/deploy/demo.mjs', import.meta.url), 'utf8'),
  )![0];
  // A model, a database, a key or a variable would each need a line of its own here.
  expect([...config.matchAll(/^ {2}(\w+)/gm)].map(([, name]) => name)).toEqual([
    'name',
    'main',
    'compatibility_date',
    'workers_dev',
    'preview_urls',
    'observability',
  ]);
  const WEB = { fetch: async () => new Response(null, { status: 404 }) };
  const asked = new Request(`${origin}/v1/assistant/questions`, { method: 'POST', body: '{}' });
  const { status } = await demoHost.fetch(asked, { WEB } as never);
  expect(status).toBe(404);
});

test('photos and tasks have dates around today, although they are written back in time', async () => {
  const engine = await library('en');
  const { get } = await signIn(engine);
  const { items }: { items: { payload: { takenAt?: string } }[] } = await get(
    '/v1/me/records?type=tupa.photo&limit=100',
  );
  const newest = Math.max(
    ...items.flatMap(({ payload }) => (payload.takenAt ? [Date.parse(payload.takenAt)] : [])),
  );
  expect((Date.now() - newest) / 86_400_000).toBeLessThan(60);
  engine.close();
}, 60_000);
