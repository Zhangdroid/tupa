import { expect, test } from 'vite-plus/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TupaClient } from '@tupa/sdk';
import { local } from '../storage/local';
import { createApp } from '../api/app';
import type { Arg } from '../core/platform';

test('reopening SQLite reuses private headers, while edits only render affected facts', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-projection-'));
  const origin = 'https://example.test';
  const purpose = 'places.visits.v1';
  let reads = 0;
  function start() {
    const store = local(root, fileURLToPath(new URL('../storage/migrations', import.meta.url)));
    const app = createApp({
      ...store,
      origin,
      registration: 'open',
      passwordIterations: 100000,
      pepper: 'fixture',
    });
    const transport: typeof fetch = async (request, init) =>
      app.request(request instanceof URL ? request.href : request, init);
    const all = store.db.all.bind(store.db);
    store.db.all = async <T>(sql: string, ...args: Arg[]) => {
      const rows = await all<T>(sql, ...args);
      if (sql.includes("json_extract(r.doc,'$.payload') AS data")) reads += rows.length;
      return rows;
    };
    return { ...store, transport };
  }
  let host = start();
  try {
    const owner = new TupaClient(origin, undefined, host.transport);
    await owner.register('owner@example.test', 'local disposable owner');
    const zone = owner.credentials.zoneId!;
    const person = await owner.create('tupa.participant', { name: 'Member' });
    const binding = await owner.bindParticipant(zone, person.id);
    await owner.setProjectionPolicy(zone, purpose, true);
    const grant = await owner.createProjectionGrant({
      appId: 'example.app',
      bindingId: binding.id,
      purpose,
    });
    const read = () => new TupaClient(origin, { accessToken: grant.token }, host.transport);
    const place = await owner.create('tupa.place', { name: 'Original label' });
    const other = await owner.create('tupa.place', { name: 'Other label' });
    for (let i = 0; i < 36; i++)
      await owner.create('tupa.visit', {
        visit: {
          participantId: person.id,
          placeId: i ? other.id : place.id,
          selected: true,
          day: '2026-01-01',
        },
      });
    const full = await read().projectionPage();
    expect(reads).toBe(36);
    const scope = grant.scope;
    const delta = await read().projectionDelta({ scope });
    expect(delta.snapshot).toBe(full.snapshot);
    expect(JSON.stringify(await host.db.all('SELECT * FROM projection_index'))).not.toContain(
      'label',
    );
    host.close();
    host = start();
    const current = new TupaClient(origin, owner.credentials, host.transport);
    reads = 0;
    const query = {
      scope,
      since: full.snapshot,
      known: delta.items.map(({ key, revision }) => ({ key, revision })),
    };
    expect((await read().projectionDelta(query)).items).toEqual([]);
    expect(reads).toBe(0);
    await current.create('tupa.note', { title: 'Not a visit', content: 'Hidden' });
    expect((await read().projectionDelta(query)).items).toEqual([]);
    expect(reads).toBe(0);
    await current.update(place.id, { name: 'Renamed' });
    const batch = host.db.batch.bind(host.db);
    const head = () => host.db.all('SELECT * FROM projection_heads');
    const headers = () => host.db.all('SELECT * FROM projection_index ORDER BY source');
    let exercised = false;
    host.db.batch = async (statements) => {
      if (!statements[0]?.[0].includes('INSERT INTO projection_heads')) return batch(statements);
      const before = await head(),
        rows = await headers();
      await expect(
        batch([...statements, ['INSERT INTO projection_heads DEFAULT VALUES']]),
      ).rejects.toThrow();
      expect(await head()).toEqual(before);
      expect(await headers()).toEqual(rows);
      await batch(statements);
      // Another request captured the same head but its source became unavailable
      // before it rendered. Its delete must not affect the winning writer.
      const winner = await headers();
      const writer = statements[0][2];
      const stale = structuredClone(statements.slice(0, 2));
      for (const statement of stale)
        for (let i = 1; i < statement.length; i++)
          if (statement[i] === writer) statement[i] = 'late-writer';
      await batch(stale);
      expect(await headers()).toEqual(winner);
      exercised = true;
    };
    const edited = await read().projectionDelta(query);
    expect(exercised).toBe(true);
    expect(edited.items).toMatchObject([{ place: 'Renamed' }]);
    expect(reads).toBe(2);
    expect(edited.snapshot).toBe((await read().projectionPage()).snapshot);
    await current.revokeProjectionGrant(grant.id);
    for (const table of ['projection_heads', 'projection_index'])
      expect(await host.db.all('SELECT * FROM ' + table)).toEqual([]);
    await expect(read().projectionDelta(query)).rejects.toMatchObject({ status: 401 });
  } finally {
    host.close();
    rmSync(root, { recursive: true, force: true });
  }
});
