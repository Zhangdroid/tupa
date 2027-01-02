import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { digest, Failure, type DB, type Platform } from '../core/platform';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { assetRoutes } from './routes';
import type { CloudApp } from '../api/types';

describe('private assets', () => {
  let sqlite: DatabaseSync;
  let stored: Map<string, ArrayBuffer>;
  let app: CloudApp;

  beforeEach(() => {
    sqlite = new DatabaseSync(':memory:');
    for (const migration of [
      '0001_cloud.sql',
      '0002_auth.sql',
      '0003_assets.sql',
      '0008_app_grants.sql',
      '0037_download_indexes.sql',
      '0047_media.sql',
    ]) {
      sqlite.exec(
        readFileSync(new URL('../storage/migrations/' + migration, import.meta.url), 'utf8'),
      );
    }
    for (const suffix of ['a', 'b']) {
      sqlite
        .prepare(
          'INSERT INTO users(id, email, pass, name, quota, created) VALUES (?, ?, ?, ?, ?, 0)',
        )
        .run(suffix, suffix + '@example.test', '', suffix, 20 * 1024 * 1024);
      sqlite.prepare('INSERT INTO spaces(id, owner) VALUES (?, ?)').run(suffix, suffix);
      sqlite
        .prepare('INSERT INTO zones(id, space, name) VALUES (?, ?, ?)')
        .run(suffix, suffix, suffix);
    }
    sqlite
      .prepare('INSERT INTO zones(id, space, name) VALUES (?, ?, ?)')
      .run('other', 'a', 'other');
    sqlite.exec(`INSERT INTO sessions(token,user,device,expires,until_ms,scope,zone,created)
       SELECT id,space,'device',9007199254740991,9007199254740991,'write',id,0 FROM zones`);
    const db: DB = {
      all: async (sql, ...args) => sqlite.prepare(sql).all(...args) as never[],
      run: async (sql, ...args) => Number(sqlite.prepare(sql).run(...args).changes),
      batch: async () => {
        throw new Error('unused');
      },
    };
    stored = new Map();
    const platform: Platform = {
      db,
      registration: 'closed',
      storage: {
        get: async (key) => stored.get(key) ?? null,
        put: async (key, body) => {
          stored.set(key, body);
        },
        delete: async (key) => {
          stored.delete(key);
        },
      },
    };
    app = new Hono();
    app.use('/v1/*', async (c, next) => {
      const zoneId = c.req.header('test-zone') ?? 'a';
      const user = zoneId === 'b' ? 'b' : 'a';
      c.set('principal', {
        user,
        zoneId,
        device: 'device',
        token: zoneId,
        appGrant: null,
        scope: 'write',
        zone: zoneId,
        space: user,
        admin: 0,
        verified: 1,
      });
      await next();
    });
    app.onError((error) => {
      if (error instanceof Failure)
        return Response.json({ error: error.message }, { status: error.status });
      throw error;
    });
    assetRoutes(app, platform);
  });

  afterEach(() => sqlite.close());

  function request(path: string, init?: RequestInit) {
    return app.request(path, init);
  }

  function put(hash: string, body: BodyInit, zone = 'a') {
    return request('/v1/assets/' + hash, { method: 'PUT', headers: { 'test-zone': zone }, body });
  }

  async function start(hash: string, size: number) {
    const response = await request('/v1/assets/uploads', {
      method: 'POST',
      body: JSON.stringify({ hash, size }),
    });
    expect(response.status).toBe(201);
    return (await response.json()) as { id: string; partSize: number; parts: number[] };
  }

  it('validates digests and deduplicates bytes within each zone', async () => {
    const hash = await digest('one');
    const path = '/v1/assets/' + hash;
    expect((await put(hash, 'two')).status).toBe(422);
    expect((await put(hash, 'one')).status).toBe(201);
    expect((await put(hash, 'one')).status).toBe(200);
    expect(stored.size).toBe(1);
    expect((await request(path, { headers: { 'test-zone': 'b' } })).status).toBe(404);
    expect(await (await request(path)).text()).toBe('one');
    expect((await put(hash, 'one', 'b')).status).toBe(201);
    expect(stored.size).toBe(2);
  });

  it('applies quota across zones and counts outstanding reservations', async () => {
    sqlite.exec("UPDATE users SET quota = 5 WHERE id = 'a'");
    const pending = await start(await digest('three'), 5);
    const hash = await digest('four');
    expect((await put(hash, 'four', 'other')).status).toBe(413);
    expect(stored.size).toBe(0);
    expect((await request('/v1/assets/uploads/' + pending.id, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await put(hash, 'four', 'other')).status).toBe(201);
    expect((await put(await digest('hi'), 'hi')).status).toBe(413);
    expect((await put(await digest('hi'), 'hi', 'b')).status).toBe(201);
  });

  it('resumes out-of-order parts, rejects conflicting retries, and verifies the assembled hash', async () => {
    const left = new Uint8Array(4 * 1024 * 1024).fill(42);
    const right = new TextEncoder().encode('last');
    const expected = new Uint8Array(left.byteLength + right.byteLength);
    expected.set(left);
    expected.set(right, left.byteLength);
    const hash = await digest(expected.buffer);
    const upload = await start(hash, expected.byteLength);
    const path = '/v1/assets/uploads/' + upload.id;
    const part = (number: number, body: BodyInit) =>
      request(path + '/parts/' + number, { method: 'PUT', body });
    expect((await part(2, right)).status).toBe(200);
    expect((await part(2, right)).status).toBe(200);
    expect((await part(2, 'else')).status).toBe(409);
    expect((await request(path + '/complete', { method: 'POST' })).status).toBe(409);
    expect(await (await request(path)).json()).toMatchObject({ parts: [2] });
    expect((await request(path, { headers: { 'test-zone': 'b' } })).status).toBe(404);
    expect((await part(1, left)).status).toBe(200);
    expect((await request(path + '/complete', { method: 'POST' })).status).toBe(200);
    expect((await request('/v1/assets/' + hash)).status).toBe(200);
    expect(stored.size).toBe(1);

    const wrong = await start(await digest('valid'), 5);
    const wrongPath = '/v1/assets/uploads/' + wrong.id;
    expect((await request(wrongPath + '/parts/1', { method: 'PUT', body: 'wrong' })).status).toBe(
      200,
    );
    expect((await request(wrongPath + '/complete', { method: 'POST' })).status).toBe(422);
  });

  it('expires public capabilities and preserves bytes referenced by version history', async () => {
    const hash = await digest('file');
    const path = '/v1/assets/' + hash;
    const nextHash = await digest('last');
    await put(hash, 'file');
    await put(nextHash, 'last');
    const link = await request(path + '/downloads', { method: 'POST' });
    expect(link.status).toBe(201);
    const { url } = (await link.json()) as { url: string };
    const publicDownload = await request(url);
    expect(await publicDownload.text()).toBe('file');
    expect(publicDownload.headers.get('Cache-Control')).toBe('private, no-store');
    sqlite.exec('UPDATE downloads SET expires = 0');
    expect((await request(url)).status).toBe(404);

    const record = sqlite.prepare(
      "INSERT INTO records(zone, id, type, doc, op, stamp, occurred, deleted, search) VALUES ('a', 'file', 'tupa.file', ?, 'insert', '', '', 0, '')",
    );
    expect(() => record.run(JSON.stringify({ payload: { assetId: 'missing' } }))).toThrow(
      'missing_asset',
    );
    record.run(JSON.stringify({ payload: { assetId: hash } }));
    expect((await request(path, { method: 'DELETE' })).status).toBe(409);
    sqlite
      .prepare("UPDATE records SET doc = ?, op = 'update' WHERE zone = 'a' AND id = 'file'")
      .run(JSON.stringify({ payload: { assetId: nextHash } }));
    expect((await request(path, { method: 'DELETE' })).status).toBe(409);
    const orphan = await digest('orphan');
    await put(orphan, 'orphan');
    expect((await request('/v1/assets/' + orphan, { method: 'DELETE' })).status).toBe(204);
    expect((await request('/v1/assets/' + orphan)).status).toBe(404);
    expect(stored.size).toBe(2);
  });

  it('paginates only completed blobs using the last returned hash', async () => {
    const insert = sqlite.prepare(
      "INSERT INTO blobs(zone, hash, size, created) VALUES ('a', ?, 0, 0)",
    );
    for (let value = 0; value < 101; value++) insert.run(value.toString(16).padStart(64, '0'));
    const first = (await (await request('/v1/assets')).json()) as {
      items: { hash: string; size: number }[];
      next: string;
    };
    expect(first.items).toHaveLength(100);
    expect(first.next).toBe(first.items.at(-1)?.hash);
    const last: unknown = await (await request('/v1/assets?after=' + first.next)).json();
    expect(last).toEqual({ items: [{ hash: '64'.padStart(64, '0'), size: 0 }] });
  });
});
