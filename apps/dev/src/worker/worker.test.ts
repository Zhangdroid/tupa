import { afterEach, expect, test, vi } from 'vite-plus/test';
import { isAbout, newest, picturesOf, type Run, type Summary } from '../report';
import worker, { type Bucket, type Env } from './index';
import { isWorkflow } from './publisher';

/** A bucket in memory that behaves as R2 does where the Worker depends on it. */
const makeBucket = () => {
  const files = new Map<string, { bytes: Uint8Array<ArrayBuffer>; etag: string }>();
  let version = 0;
  const bucket: Bucket = {
    async get(key, options) {
      const file = files.get(key);
      if (!file) return null;
      const [, from, to] = /bytes=(\d+)-(\d*)/.exec(options?.range?.get('Range') ?? '') ?? [];
      const range = from
        ? { offset: +from, length: (to ? +to + 1 : file.bytes.length) - +from }
        : undefined;
      const part = range ? file.bytes.slice(range.offset, range.offset + range.length) : file.bytes;
      return {
        body: new Response(part).body!,
        etag: file.etag,
        httpEtag: `"${file.etag}"`,
        size: file.bytes.length,
        ...(range && { range }),
        text: async () => new TextDecoder().decode(file.bytes),
      };
    },
    async put(key, value, options) {
      const { etagMatches, etagDoesNotMatch } = options?.onlyIf ?? {};
      if (etagMatches && files.get(key)?.etag !== etagMatches) return null;
      if (etagDoesNotMatch && files.has(key)) return null;
      const bytes = new Uint8Array(await new Response(value).arrayBuffer());
      files.set(key, { bytes, etag: String(++version) });
      return {};
    },
    async list({ prefix, delimiter }) {
      const keys = [...files.keys()].filter((key) => key.startsWith(prefix));
      const folders = keys.flatMap((key) => {
        const end = key.indexOf('/', prefix.length);
        return delimiter && end > 0 ? [key.slice(0, end + 1)] : [];
      });
      return {
        objects: keys.map((key) => ({ key })),
        delimitedPrefixes: [...new Set(folders)],
        truncated: false,
      };
    },
    async delete(keys) {
      for (const key of keys) files.delete(key);
    },
  };
  return { bucket, files };
};

const ORIGIN = 'https://dev.example.com';
const setUp = () => {
  const { bucket, files } = makeBucket();
  const env: Env = { FILES: bucket, REPOSITORY_ID: '7', TUPA_REPORT_KEY: 'thekey' };
  const ask = (path: string, init?: RequestInit) =>
    worker.fetch(new Request(ORIGIN + path, init), env);
  const send = (method: string, path: string, body?: BodyInit, key = 'thekey') =>
    ask(path, { method, body: body ?? null, headers: { Authorization: `Bearer ${key}` } });
  return { env, files, ask, send };
};
const runOf = (id: string, at: string, change: Partial<Run> = {}): Run => ({
  ...{ id, at, seconds: 60, commit: 'a'.repeat(40), subject: 'fix: one', branch: 'main' },
  ...{ main: true, clean: true, where: 'github', coverage: [], screens: [], flows: [] },
  checks: [{ name: 'Backend tests', result: 'passed', seconds: 3 }],
  ...change,
});
const publish = async ({ send }: ReturnType<typeof setUp>, run: Run) => {
  await send('PUT', `/data/runs/${run.id}/run.json`, JSON.stringify(run));
  return send('POST', `/data/runs/${run.id}`);
};
const listed = async ({ ask }: ReturnType<typeof setUp>) =>
  ((await (await ask('/data/index.json')).json()) as { runs: Summary[] }).runs;

test('nobody publishes without the key', async () => {
  const site = setUp();
  for (const key of ['wrong', 'a.b.c', '']) {
    const answer = await site.send('PUT', '/data/runs/one/run.json', '{}', key);
    expect(answer.status).toBe(401);
  }
  expect((await site.ask('/data/runs/one', { method: 'POST' })).status).toBe(401);
  expect(site.files.size).toBe(0);
});

test('only known kinds of files in their own folder are kept', async () => {
  const site = setUp();
  for (const path of [
    '/data/index.json',
    '/data/runs/one/page.html',
    '/data/runs/one/../../site/current',
    '/data/runs/one/a/b.json',
    '/data/site/new/run.exe',
    '/index.html',
  ])
    expect((await site.send('PUT', path, 'x')).status, path).toBeGreaterThanOrEqual(400);
  expect(site.files.size).toBe(0);
});

/** As scripts/dev-site.mjs packs them. */
const pack = (files: Record<string, string>) => {
  const list = JSON.stringify(
    Object.entries(files).map(([name, text]) => ({ name, size: new Blob([text]).size })),
  );
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, new Blob([list]).size);
  return new Blob([length.buffer, list, ...Object.values(files)]);
};

test('many files come in one request, and all of them or none are kept', async () => {
  const site = setUp();
  const run = runOf('one', '2026-12-23T10:00:00Z');
  const files = { 'run.json': JSON.stringify(run), 'trip.mp4': 'a film', 'é.webp': 'x' };
  expect((await site.send('PUT', '/data/runs/one', pack(files))).status).toBe(415);
  expect((await site.send('PUT', '/data/runs/one', 'no files')).status).toBe(400);
  expect((await site.send('PUT', '/data/runs/one', pack({}), 'wrong')).status).toBe(401);
  expect(site.files.size).toBe(0);

  const { 'é.webp': _, ...good } = files;
  expect((await site.send('PUT', '/data/runs/one', pack(good))).status).toBe(201);
  expect((await site.send('POST', '/data/runs/one')).status).toBe(200);
  expect((await listed(site)).map(({ id }) => id)).toEqual(['one']);
  const film = await site.ask('/data/runs/one/trip.mp4');
  expect(film.headers.get('Content-Type')).toBe('video/mp4');
  expect(await film.text()).toBe('a film');

  const page = { 'index.html': 'Grüße', 'assets/a.js': '1' };
  expect((await site.send('PUT', '/data/site/new', pack(page))).status).toBe(201);
  await site.send('POST', '/data/site/new');
  expect(await (await site.ask('/')).text()).toBe('Grüße');
  expect(await (await site.ask('/assets/a.js')).text()).toBe('1');
});

test('keeps where each app can be used', async () => {
  const site = setUp();
  expect((await site.ask('/data/apps.json')).status).toBe(404);
  expect((await site.send('PUT', '/data/apps.json', '{}', 'wrong')).status).toBe(401);
  expect((await site.send('PUT', '/data/apps.json', '{"apps":{}}')).status).toBe(201);
  const answer = await site.ask('/data/apps.json');
  expect(answer.headers.get('Cache-Control')).toBe('no-cache');
  expect(await answer.json()).toEqual({ apps: {} });
});

const store = (...results: object[]) =>
  vi.stubGlobal('fetch', async () => Response.json({ results }));
afterEach(() => vi.unstubAllGlobals());

test('looks into the App Store by itself, and keeps what it knew when the store is silent', async () => {
  const site = setUp();
  const look = async () => {
    await worker.scheduled({}, site.env);
    const answer = await site.ask('/data/apps.json');
    return answer.ok ? answer.json() : undefined;
  };
  store();
  expect(await look()).toBeUndefined();
  const url = 'https://apps.apple.com/app/id7';
  const ios = {
    bundle: 'one.tupa.trip',
    version: '2.0',
    store: { version: '1.0', url },
    next: { version: '2.0', state: 'review' },
  };
  const before = { checkedAt: '2026-01-01T00:00:00.000Z', apps: { trip: { ios, android: null } } };
  await site.send('PUT', '/data/apps.json', JSON.stringify(before));

  vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
  expect(await look()).toEqual(before);
  store({ bundleId: 'one.tupa.trip', version: '1.0', trackId: 7 });
  expect(await look()).toMatchObject({ apps: before.apps });
  store({ bundleId: 'one.tupa.trip', version: '2.0', trackId: 7 });
  const after = (await look()) as typeof before;
  expect(after.apps.trip.ios).toEqual({ ...ios, store: { version: '2.0', url }, next: null });
  expect(after.checkedAt > before.checkedAt).toBe(true);
});

test('a run is listed once it is complete, newest first', async () => {
  const site = setUp();
  expect(await listed(site)).toEqual([]);
  expect((await site.send('POST', '/data/runs/one')).status).toBe(409);
  await publish(site, runOf('one', '2026-12-22T10:00:00Z'));
  await publish(site, runOf('two', '2026-12-23T10:00:00Z'));
  await publish(site, runOf('one', '2026-12-22T10:00:00Z'));
  expect((await listed(site)).map(({ id }) => id)).toEqual(['two', 'one']);
});

test('two runs that finish at once both get in', async () => {
  const site = setUp();
  await Promise.all(
    ['a', 'b', 'c'].map((id, i) => publish(site, runOf(id, `2026-12-23T1${i}:00:00Z`))),
  );
  expect(await listed(site)).toHaveLength(3);
});

test('old runs go, but the newest film of each feature stays', async () => {
  const site = setUp();
  const flow = { id: 'trip/a', name: 'A', platform: 'iOS' as const, passed: true };
  const film = { ...flow, film: 'a.mp4', cover: 'a.webp', steps: [] };
  await publish(site, runOf('film', '2026-01-01T00:00:00Z', { flows: [film] }));
  await publish(site, runOf('old', '2026-01-02T00:00:00Z'));
  for (let i = 0; i < 40; i++)
    await publish(site, runOf(`n${i}`, new Date(Date.UTC(2026, 5, 1, i)).toISOString()));
  const ids = (await listed(site)).map(({ id }) => id);
  expect(ids).toHaveLength(41);
  expect(ids).toContain('film');
  expect(ids).not.toContain('old');
  expect(site.files.has('data/runs/old/run.json')).toBe(false);
});

test('a run of one platform keeps its pictures and says nothing about Tupa as a whole', async () => {
  const site = setUp();
  const screen = {
    app: 'trip',
    name: 'Trips',
    size: 'phone',
    scheme: 'light',
    picture: 'a.webp',
  } as const;
  const checks = [{ name: 'Backend tests', result: 'passed' }] as const;
  await publish(site, runOf('web', '2026-01-01T00:00:00Z', { checks: [...checks] }));
  await publish(
    site,
    runOf('ios', '2026-01-02T00:00:00Z', {
      platforms: ['iOS'],
      checks: [...checks],
      screens: [{ ...screen, platform: 'iOS' }],
    }),
  );
  for (let i = 0; i < 40; i++)
    await publish(
      site,
      runOf(`n${i}`, new Date(Date.UTC(2026, 5, 1, i)).toISOString(), {
        checks: [],
        screens: [screen],
      }),
    );
  const runs = await listed(site);
  expect(runs.map(({ id }) => id).slice(-2)).toEqual(['ios', 'web']);
  expect(newest(runs, (run) => picturesOf(run, 'iOS') > 0)?.id).toBe('ios');
  expect(newest(runs, (run) => isAbout(run) && run.checks.passed > 0)?.id).toBe('web');
});

test('a film can be asked for in parts', async () => {
  const site = setUp();
  await site.send('PUT', '/data/runs/one/a.mp4', '0123456789');
  const answer = await site.ask('/data/runs/one/a.mp4', { headers: { Range: 'bytes=2-4' } });
  expect(answer.status).toBe(206);
  expect(answer.headers.get('Content-Range')).toBe('bytes 2-4/10');
  expect(await answer.text()).toBe('234');
});

test('a new build shows at once and the files of the one before stay', async () => {
  const site = setUp();
  expect((await site.ask('/')).status).toBe(503);
  for (const build of ['one', 'two', 'three']) {
    await site.send('PUT', `/data/site/${build}/index.html`, build);
    await site.send('PUT', `/data/site/${build}/assets/${build}.js`, build);
    await site.send('POST', `/data/site/${build}`);
  }
  expect(await (await site.ask('/features/trip/new-trip')).text()).toBe('three');
  expect((await site.ask('/assets/two.js')).status).toBe(200);
  expect((await site.ask('/assets/one.js')).status).toBe(404);
});

const encode = (value: object | ArrayBuffer) =>
  Buffer.from(
    value instanceof ArrayBuffer ? new Uint8Array(value) : JSON.stringify(value),
  ).toString('base64url');

test('a workflow of this repository on main may publish, and no other', async () => {
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const make = () =>
    crypto.subtle.generateKey(
      { ...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
      true,
      ['sign', 'verify'],
    );
  const [github, stranger] = await Promise.all([make(), make()]);
  const jwk = await crypto.subtle.exportKey('jwk', github.publicKey);
  const now = Date.parse('2026-12-23T10:00:00Z');
  const good = {
    iss: 'https://token.actions.githubusercontent.com',
    ...{ aud: ORIGIN, exp: now / 1000 + 300, repository_id: '7' },
    ...{ ref: 'refs/heads/main', event_name: 'push' },
  };
  const check = async (claims: object, { privateKey } = github, alg = 'RS256') => {
    const signed = `${encode({ alg, kid: 'k1' })}.${encode({ ...good, ...claims })}`;
    const mark = await crypto.subtle.sign(algorithm, privateKey, Buffer.from(signed));
    const trust = { repository: '7', audience: ORIGIN, key: undefined };
    return isWorkflow(`${signed}.${encode(mark)}`, trust, now, async () => ({
      keys: [{ ...jwk, kid: 'k1' }],
    }));
  };
  expect(await check({})).toBe(true);
  for (const wrong of [
    { iss: 'https://example.com' },
    { aud: 'https://elsewhere.example.com' },
    { exp: now / 1000 - 1 },
    { repository_id: '8' },
    { ref: 'refs/pull/4/merge' },
    { event_name: 'pull_request_target' },
  ])
    expect(await check(wrong), JSON.stringify(wrong)).toBe(false);
  expect(await check({}, stranger)).toBe(false);
  expect(await check({}, github, 'none')).toBe(false);
});
