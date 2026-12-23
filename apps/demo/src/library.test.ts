import { readFile } from 'node:fs/promises';
import { demoPerson } from '@tupa/account/demo';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { staged } from './clock';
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
  return async (path: string, body?: object) =>
    (
      await engine.request(path, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        ...(body && { body: JSON.stringify(body) }),
      })
    ).json() as Promise<never>;
};

test.each(['en', 'zh-Hans'])(
  'the server accepts every example in %s',
  async (locale) => {
    const engine = await library(locale);
    const get = await signIn(engine);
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
