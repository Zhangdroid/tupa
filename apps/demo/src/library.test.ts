import { readFile } from 'node:fs/promises';
import { demoPerson } from '@tupa/account/demo';
import { addDays, today } from '@tupa/app-web/time';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { staged } from './clock';
import demoHost from '../../../server/runtime/demo';
import { type Engine, startEngine } from './engine';
import { fill, signOutAll } from './library';
import { situations } from './situations';

const origin = 'https://demo.example';
beforeAll(() => {
  vi.stubGlobal('fetch', async (path: string) => {
    return new Response(await readFile(new URL(`../public${path}`, import.meta.url)));
  });
}, 30_000);
afterAll(() => vi.unstubAllGlobals());

async function library(locale: string, now = new Date()) {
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
  await staged((set) => {
    set(now);
    return fill({ engine, set, locale, origin, isEmpty: false, app: '/trip/' });
  });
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

test.each(['14:30', '15:30', '20:30', '21:30'])(
  'the trip under way is on its second day where it is, at %s UTC',
  async (time) => {
    const now = new Date(`${new Date().toISOString().slice(0, 10)}T${time}:00Z`);
    const engine = await library('en', now);
    const { get } = await signIn(engine);
    const { items } = (await get('/v1/me/records?type=tupa.trip&limit=100')) as {
      items: { payload: { title: string; tripV1: { startDay?: string } } }[];
    };
    const kyoto = items.find(({ payload }) => payload.title === 'Seven days in Kyoto')!;
    expect(kyoto.payload.tripV1.startDay).toBe(addDays(today('Asia/Tokyo', now), -1));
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
    await readFile(new URL('../../../scripts/demo.mjs', import.meta.url), 'utf8'),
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
