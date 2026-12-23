import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { local } from '../storage/local';
import { Records } from './records';
import { list } from './query';
import { id, type Principal } from '../core/platform';
import { TupaClient } from '@tupa/sdk';
import { createApp } from '../api/app';
import { reference } from '../api/reference';
const migrations = fileURLToPath(new URL('../storage/migrations', import.meta.url));
describe('portable cloud', () => {
  let root: string, store: ReturnType<typeof local>, r: Records, p: Principal;
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'cloud-'));
    store = local(root, migrations);
    p = {
      user: id(),
      device: id(),
      token: 'test',
      scope: 'session',
      zone: null,
      space: id(),
      zoneId: id(),
      admin: 0,
      verified: 1,
    };
    await store.db.batch([
      [
        'INSERT INTO users (id,email,pass,name,quota,created) VALUES(?,?,?,?,?,?)',
        p.user,
        'test@example.invalid',
        'invalid',
        'test',
        100000,
        Date.now(),
      ],
      ['INSERT INTO spaces(id,owner) VALUES(?,?)', p.space, p.user],
      ['INSERT INTO zones(id,space,name) VALUES(?,?,?)', p.zoneId, p.space, 'test'],
    ]);
    r = new Records(store.db, p);
  });
  afterEach(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  function note() {
    return {
      id: id(),
      op: id(),
      type: 'tupa.note',
      patch: {
        title: '海边的日落',
        content: 'San Diego',
        tags: ['trip'],
        location: { lat: 32.85, lng: -117.27 },
        occurredAt: '2026-12-24T18:00:00-08:00',
      },
    };
  }
  it('keeps unrelated offline edits and never resurrects a removed field or tombstone implicitly', async () => {
    const m = note(),
      start = Date.now() - 2000;
    const at = (n: number) => String(start + n) + '-000000-' + p.device;
    await r.mutate({ ...m, clock: at(0) });
    const left = { op: id(), id: m.id, patch: { title: 'A' }, clock: at(2) };
    const right = { op: id(), id: m.id, patch: { content: 'B' }, clock: at(1) };
    await Promise.all([r.mutate(left), r.mutate(right)]);
    expect((await r.require(m.id)).payload).toMatchObject({ title: 'A', content: 'B' });
    await r.mutate({ id: m.id, op: id(), unset: ['tags'], deleted: true, clock: at(4) });
    await r.mutate({ id: m.id, op: id(), patch: { tags: ['stale'] }, clock: at(3) });
    expect((await r.require(m.id)).payload.tags).toBeUndefined();
    expect((await list(r, {})).items).toHaveLength(0);
    await r.mutate(left);
    const first = await r.pull(0, 2);
    expect(first.hasMore).toBe(true);
    expect((await r.pull(first.cursor, 10)).items).toHaveLength(3);
    await expect(r.mutate({ ...left, id: id() })).rejects.toThrow('operation_reused');
  });
  it('finds Chinese substrings, English tokens, tags, nearby points and UTC event times', async () => {
    const m = note();
    await r.mutate(m);
    for (const q of [
      { q: '日落' },
      { q: 'san die' },
      { tag: 'trip' },
      { lat: 32.84, lng: -117.27, km: 3 },
      { from: '2026-12-25', to: '2026-12-26' },
    ])
      expect((await list(r, q)).items[0]?.id).toEqual(m.id);
    expect((await list(r, { lat: 37, lng: -120, km: 1 })).items).toHaveLength(0);
    await r.mutate({ id: m.id, op: id(), patch: { content: 'La Jolla' } });
    expect((await list(r, { q: 'Diego' })).items).toEqual([]);
    store.close();
    store = local(root, migrations);
    expect((await list(new Records(store.db, p), { q: 'Jolla' })).items).toHaveLength(1);
  });
  it('keeps filters, ordering and offsets identical on both sides of the FTS sample boundary', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 257; i++) {
      const m = note();
      ids.push(m.id);
      await r.mutate({
        ...m,
        patch: { ...m.patch, content: i === 256 ? 'universal' : 'universal narrow' },
      });
    }

    for (const q of ['universal', 'narrow']) {
      const expected = ids
        .slice(0, q === 'universal' ? 257 : 256)
        .sort()
        .reverse()
        .slice(80, 87);
      const result = await list(r, { q, offset: 80, limit: 7, tag: 'trip', type: 'tupa.note' });
      expect(result.items.map((item) => item.id)).toEqual(expected);
      expect(result.next).toBe(87);
    }
    expect((await list(r, { q: 'universal', offset: 250, limit: 7 })).next).toBeNull();
    expect((await list(r, { q: 'universal', type: 'tupa.task' })).items).toEqual([]);
  }, 15000);

  it('rejects cross-zone lookups, duplicate sources, schema errors and dangling relations', async () => {
    const m = note(),
      n = note();
    const saved = await r.mutate({ ...m, source: 'external:1' });
    await expect(r.mutate({ ...n, source: 'external:1' })).rejects.toThrow('duplicate_source');
    await expect(r.mutate({ ...n, patch: {} })).rejects.toThrow();
    const edge = {
      id: id(),
      op: id(),
      type: 'tupa.relation',
      patch: { from: m.id, to: n.id, kind: 'see', origin: 'manual' },
    };
    await expect(r.mutate(edge)).rejects.toThrow('unknown_endpoint');
    await r.mutate(n);
    await r.mutate(edge);
    expect((await r.related(n.id))[0]?.record.id).toBe(m.id);
    const zoneId = id();
    await store.db.run('INSERT INTO zones VALUES(?,?,?)', zoneId, p.space, 'other');
    const other = new Records(store.db, { ...p, zoneId });
    expect(await other.get(m.id)).toBeUndefined();
    expect((await list(other, { q: 'Diego' })).items).toEqual([]);
    await other.restore(saved);
    await other.restore(saved);
    expect((await other.pull(0, 10)).items).toHaveLength(1);
  });
  it('uses the same client contract through the HTTP boundary', async () => {
    const app = createApp({ ...store, registration: 'open' });
    const res = await app.request('/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sdk@example.com', password: 'Tupa-Lab-Example-123456!' }),
    });
    expect(res.ok).toBe(true);
    const client = new TupaClient('https://cloud.example', await res.json(), async (input, init) =>
      app.request(input instanceof URL ? input.toString() : input, init),
    );
    const item = await client.create('tupa.note', { title: 'memo', content: 'hello' });
    expect((await client.search({ q: 'hello' })).items[0]?.id).toBe(item.id);
    expect((await client.pull()).items.length).toBe(1);
    await client.delete(item.id);
    await client.logout();
    await expect(client.get(item.id)).rejects.toThrow();
  });
});

it('publishes a self-contained OpenAPI contract with protected verification requests', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cloud-spec-'));
  const store = local(root, migrations);
  try {
    const app = createApp({ ...store, registration: 'closed' });
    const res = await app.request('/openapi.json');
    expect(res.status).toBe(200);
    const doc = await res.json();
    expect(doc.paths['/v1/auth/verify/request'].post.security).toEqual([{ bearer: [] }]);
    expect(doc.paths['/v1/auth/login'].post.security).toEqual([]);
    expect(doc.paths['/v1/records'].post.requestBody.required).toBe(true);
    expect(doc.paths['/v1/sync'].get.parameters.map((p: { name: string }) => p.name)).toContain(
      'cursor',
    );
    expect(Object.keys(doc.paths).length).toBeGreaterThan(30);
    // The words of the reference belong to the routes that there are, and every route has some.
    const operations = Object.entries(
      doc.paths as Record<string, Record<string, { summary?: string; tags?: string[] }>>,
    ).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, { summary, tags }]) => ({
        name: `${method.toUpperCase()} ${path}`,
        described: !!summary && tags?.length === 1,
      })),
    );
    expect(operations.filter(({ described }) => !described)).toEqual([]);
    const described = reference.flatMap(({ requests }) => Object.keys(requests));
    expect(described.toSorted()).toEqual(operations.map(({ name }) => name).toSorted());
    JSON.stringify(doc, (k, v: unknown) => {
      if (k === '$ref' && typeof v === 'string') {
        let ref = doc;
        for (const part of v.slice(2).split('/')) ref = ref[part];
        expect(ref).toBeDefined();
      }
      return v;
    });
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

describe('record page plans', () => {
  it('keeps tied timestamps in index order for typed and untyped pages', async () => {
    const root = mkdtempSync(join(tmpdir(), 'record-pages-'));
    const store = local(root, migrations);
    try {
      const unicode = await store.db.all<{ detail: string }>(
        `EXPLAIN QUERY PLAN SELECT doc FROM records WHERE zone='z' AND deleted=0
        AND length(CAST(search AS BLOB)) > length(search) AND instr(search,?)>0
        ORDER BY occurred DESC,id DESC LIMIT 31`,
        '旅行',
      );
      expect(unicode.some(({ detail }) => detail.includes('unicode_timeline'))).toBe(true);
      const source = await store.db.all<{ detail: string }>(
        `EXPLAIN QUERY PLAN SELECT doc FROM records WHERE zone=? AND deleted=? AND source=?
        ORDER BY occurred DESC,id DESC LIMIT ? OFFSET ?`,
        'z',
        0,
        'upload:1',
        31,
        0,
      );
      expect(source.some(({ detail }) => detail.includes('INDEX sources'))).toBe(true);
      for (const type of ['', "AND type='app.test.item'"]) {
        const plan = await store.db.all<{ detail: string }>(
          `EXPLAIN QUERY PLAN SELECT doc FROM records WHERE zone='z' AND deleted=0
            ${type} ORDER BY occurred DESC,id DESC LIMIT 31`,
        );
        const details = plan.map((row) => row.detail).join(' ');
        expect(details).toContain(type ? 'typed_timeline' : 'timeline');
        expect(details).not.toContain('TEMP B-TREE');
      }
    } finally {
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
