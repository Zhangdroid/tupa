import { expect, test } from 'vite-plus/test';
import { DatabaseSync } from 'node:sqlite';
import { visitPage } from '@tupa/schemas/projections';
import type { ProjectionDeltaInput } from '@tupa/schemas/projection-delta';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { ProjectionCache } from '@tupa/sdk/projections';
import { fixture } from '../runtime/test-installation';
import type { Arg } from '../core/platform';
import { describe, type Access } from './access';
import { deltaReader } from './delta';

const purpose = 'places.visits.v1';
const viewer: Access = {
  id: 'fixture',
  appId: 'test.places',
  zone: 'shared',
  seed: 'test',
  generation: 1,
  participant: 'person',
  bindingId: 'binding',
  subject: 'user',
  expiresAt: Date.now() + 600000,
  purpose,
};
const key = (i: number) => i.toString(16).padStart(64, '0');
function entry(i: number) {
  return { key: key(i), revision: key(10000 + i), day: '2026-01-02', place: 'Place ' + i };
}

test('merges multiple local prefixes and only uploads opaque keys and revisions', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const grant = await describe(viewer);
    const active = { ...viewer };
    let entries = Array.from({ length: 235 }, (_, i) => entry(i * 2));
    let loads = 0;
    const read = deltaReader(async () => {
      loads++;
      return [...entries];
    });
    const requests: ProjectionDeltaInput[] = [];
    const cache = new ProjectionCache(
      sqliteDriver(db),
      grant,
      async () => {
        throw Error('unexpected full fetch');
      },
      visitPage,
      async (input) => {
        requests.push(input);
        return read(active, { ...input, limit: 23 });
      },
    );
    await cache.refresh();
    expect(cache.read()?.items).toEqual(entries);
    expect(loads).toBe(1);
    requests.length = 0;
    await cache.refresh();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.known).toHaveLength(1);
    expect(loads).toBe(1);
    active.generation++;
    entries = entries
      .filter((_, i) => i % 4 !== 0)
      .map((item, i) =>
        i % 9 === 0 ? { ...item, place: 'Renamed', revision: key(i + 20000) } : item,
      );
    entries.push(
      ...Array.from({ length: 128 }, (_, i) => entry(i * 5 + 1)).filter(
        (item) => !entries.some((e) => e.key === item.key),
      ),
    );
    entries.sort((a, b) => (a.key < b.key ? -1 : 1));
    await cache.refresh();
    expect(cache.read()?.items).toEqual(entries);
    expect(loads).toBe(2);
    expect(JSON.stringify(requests)).not.toMatch(/Place|Renamed|participant|generation/);
    expect(requests.every((r) => (r.known?.length ?? 0) <= 100)).toBe(true);
    active.generation++;
    entries = [];
    await cache.refresh();
    expect(cache.read()?.items).toEqual([]);
  } finally {
    db.close();
  }
});

test('cache entries are bounded, independent per database and keyed by the grant', async () => {
  const { scope } = await describe(viewer);
  let loads = 0;
  const first = deltaReader(async () => {
    loads++;
    return [entry(1)];
  });
  const second = deltaReader(async () => [entry(2)]);
  expect((await first(viewer, { scope })).items[0]?.key).toBe(key(1));
  expect((await second(viewer, { scope })).items[0]?.key).toBe(key(2));
  for (let i = 0; i < 16; i++) await first({ ...viewer, id: String(i) }, { scope });
  await first(viewer, { scope });
  expect(loads).toBe(18);
  await expect(first(viewer, { scope: key(0) })).rejects.toMatchObject({ status: 403 });
  expect(loads).toBe(18);
});

async function visits() {
  const { client, platform, transport } = await fixture();
  const zoneId = client.credentials.zoneId!;
  const person = await client.create('tupa.participant', { name: 'Owner' });
  const place = await client.create('tupa.place', { name: 'Harbour' });
  for (const day of ['2026-01-01', '2026-01-02', '2026-01-03'])
    await client.create('tupa.visit', {
      visit: { day, placeId: place.id, participantId: person.id, selected: true },
    });
  const binding = await client.bindParticipant(zoneId, person.id);
  await client.setProjectionPolicy(zoneId, purpose, true);
  const grant = await client.createProjectionGrant({
    bindingId: binding.id,
    purpose,
    appId: 'test.places',
  });
  const reader = new TupaClient(platform.origin, { accessToken: grant.token }, transport);
  const delta = (input: ProjectionDeltaInput) => reader.projectionDelta(input);
  return { client, grant, reader, delta, place, db: platform.db };
}

test('preserves the old snapshot on interruption, retries a stale page once and clears on revocation', async () => {
  const { client, grant, reader, place, delta } = await visits();
  const db = new DatabaseSync(':memory:');
  try {
    let offline = false,
      change = false,
      starts = 0;
    const cache = new ProjectionCache(
      sqliteDriver(db),
      grant,
      () => reader.projectionPage(),
      visitPage,
      async (input) => {
        if (!input.after) starts++;
        if (input.after && offline) throw Error('offline');
        if (input.after && change) {
          change = false;
          await client.update(place.id, { name: 'Changed again' });
        }
        return delta({ ...input, limit: 1 });
      },
    );
    await cache.refresh();
    const original = cache.read();
    expect(original?.items).toHaveLength(3);
    await client.update(place.id, { name: 'Changed' });
    offline = true;
    await expect(cache.refresh()).rejects.toThrow('offline');
    expect(cache.read()).toEqual({ ...original, stale: true });
    offline = false;
    change = true;
    starts = 0;
    await cache.refresh();
    expect(starts).toBe(2);
    expect(cache.read()?.items.map((item) => item.place)).toEqual(Array(3).fill('Changed again'));
    await client.revokeProjectionGrant(grant.id);
    await expect(cache.refresh()).rejects.toMatchObject({ status: 401 });
    expect(cache.read()).toBeUndefined();
  } finally {
    db.close();
  }
});

test('a cache hit cannot release entries if the grant is revoked during audit', async () => {
  const { grant, client, delta, db } = await visits();
  const body = { scope: grant.scope };
  await delta(body);
  const all = db.all.bind(db);
  let revoked = false;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (!revoked && sql.includes('INSERT INTO access_audit')) {
      revoked = true;
      await client.revokeProjectionGrant(grant.id);
    }
    return rows;
  };
  await expect(delta(body)).rejects.toMatchObject({ status: 401 });
  expect(revoked).toBe(true);
});
