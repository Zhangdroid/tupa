import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vite-plus/test';
import { Counts, DAY, type Sql } from './store';
import worker, { CountsObject, readPressed } from './worker';

const makeSql = (): Sql => {
  const db = new DatabaseSync(':memory:');
  return {
    exec: (query, ...values) => {
      const rows = db.prepare(query).all(...values);
      return { toArray: () => rows };
    },
  };
};
const pressed = {
  lang: 'zh',
  source: 'forum',
  pressed: [
    ['/', 'demo'],
    ['/install', 'copy:nas'],
  ] as [string, string][],
};
const start = (isAllowed = true) => {
  const keys: string[] = [];
  const sql = makeSql();
  const object = new CountsObject({ storage: { sql, setAlarm: async () => {} } });
  const env = {
    COUNTS: { getByName: () => object },
    LIMIT: {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: isAllowed };
      },
    },
  };
  const send = (body: unknown, origin = 'https://tupa.one') =>
    worker.fetch(
      new Request('https://counts.tupa.one/count', {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.7', 'User-Agent': 'Mine/1.0' },
      }),
      env,
    );
  const rows = async () =>
    (await (await object.fetch(new Request('https://counts/?since=0'))).json()) as object[];
  const ask = (path: string, init?: RequestInit) =>
    worker.fetch(new Request(`https://counts.tupa.one${path}`, init), env);
  const visit = (address: string, browser = 'Mozilla/5.0 Chrome/140', more = {}) =>
    ask('/visit', {
      method: 'POST',
      body: JSON.stringify({ lang: 'en', source: 'spring_news' }),
      headers: {
        Origin: 'https://tupa.one',
        'CF-Connecting-IP': address,
        'User-Agent': browser,
        ...more,
      },
    });
  return { send, rows, keys, ask, visit, object, sql };
};

test('adds up what was pressed and keeps nothing about who did', async () => {
  const { send, rows } = start();
  expect((await send(pressed)).status).toBe(204);
  await send({ ...pressed, pressed: [['/', 'demo']], email: 'someone@example.com' });
  const all = await rows();
  expect(all).toHaveLength(2);
  expect(all).toContainEqual({
    hour: expect.any(Number),
    site: 'tupa.one',
    name: 'demo',
    page: '/',
    lang: 'zh',
    source: 'forum',
    count: 2,
  });
  expect(JSON.stringify(all)).not.toMatch(/192\.0|Mine|someone/);
});

test('refuses other sites, and all that no page of ours would send', () => {
  const read = (more: object, origin = 'https://tupa.one') =>
    readPressed(origin, JSON.stringify({ ...pressed, ...more }));
  expect(read({})).toBeTruthy();
  for (const origin of ['https://my.tupa.one', 'https://example.com', 'null'])
    expect(read({}, origin), origin).toBeUndefined();
  for (const more of [
    { pressed: [['https://tupa.one/', 'demo']] },
    { pressed: [['/trip?x=1', 'demo']] },
    { pressed: ['demo'] },
    { pressed: [['/', 'visit']] },
    { lang: 'zh-Hans' },
    { source: 'https://x.com/someone' },
    { source: '' },
    { pressed: [] },
    { pressed: [['/', 'Paris in May']] },
    { pressed: Array.from({ length: 41 }, (_, i) => ['/', `a${i}`]) },
    { pressed: 'demo' },
  ])
    expect(read(more), JSON.stringify(more)).toBeUndefined();
  expect(readPressed('https://tupa.one', 'null')).toBeUndefined();
  expect(readPressed('https://tupa.one', '{')).toBeUndefined();
});

test('shows the numbers to nobody without the key', async () => {
  const { send, ask } = start();
  await send(pressed);
  const cookie = `__Host-owner=${'0'.repeat(64)}`;
  for (const headers of [{}, { Cookie: cookie }, { Cookie: '__Host-owner=' }])
    expect((await ask('/data?since=0', { headers })).status).toBe(401);
  const opened = await ask('/open', { method: 'POST', body: '0'.repeat(64) });
  expect([opened.status, opened.headers.get('Set-Cookie')]).toEqual([401, null]);
  expect((await ask('/')).status).toBe(404);
});

test('counts a visitor once a day and can never say who it was', async () => {
  const { visit, rows, object, sql } = start();
  await visit('192.0.2.1');
  await visit('192.0.2.1');
  await visit('192.0.2.2');
  await visit('192.0.2.1', 'Mozilla/5.0 Firefox/140');
  await visit('192.0.2.1', 'Mozilla/5.0 Chrome/140', { Origin: 'https://demo.tupa.one' });
  for (const program of ['Googlebot/2.1', 'Mozilla/5.0 HeadlessChrome/140', 'curl/8', ''])
    expect((await visit('192.0.2.9', program)).status).toBe(204);
  const count = async (site: string) =>
    ((await rows()) as { site: string; name: string; source: string; count: number }[]).find(
      (row) => row.site === site && row.name === 'visit' && row.source === 'spring_news',
    )?.count;
  expect([await count('tupa.one'), await count('demo.tupa.one')]).toEqual([3, 1]);
  const kept = () =>
    ['seen', 'salts'].flatMap((table) => sql.exec(`SELECT * FROM ${table}`).toArray());
  expect(kept()).toHaveLength(5);
  expect(JSON.stringify(kept())).not.toMatch(/192\.0|Mozilla/);
  object.alarm();
  expect(kept()).toEqual([]);
  // Without the number of the day nobody is known again.
  await visit('192.0.2.1');
  expect(await count('tupa.one')).toBe(4);
});

test('stops one address that sends too much', async () => {
  const { send, rows, keys } = start(false);
  expect((await send(pressed)).status).toBe(429);
  expect(await rows()).toEqual([]);
  expect(keys).toEqual(['192.0.2.7']);
});

test('a day has an end, and the next one begins anew', () => {
  let now = Date.UTC(2026, 11, 23, 10);
  const counts = new Counts(makeSql(), () => now);
  const add = (name: string) =>
    counts.add({ site: 'tupa.one', ...pressed, pressed: [['/', name]] });
  for (let i = 0; i < DAY.rows; i++) expect(add(`a${i}`)).toBe(true);
  expect(add('b')).toBe(false);
  now += 24 * 3_600_000;
  expect(add('b')).toBe(true);
  expect(counts.since(0)[0]).toMatchObject({ name: 'b', count: 1 });
  now += 500 * 24 * 3_600_000;
  add('c');
  expect(counts.since(0)).toHaveLength(1);
});
