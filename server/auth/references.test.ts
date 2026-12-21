import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import type { Arg } from '../core/platform';
import { fixture } from '../runtime/test-installation';

async function example() {
  const { client, platform, transport } = await fixture();
  const source = await client.create('tupa.book', { title: 'Kyoto', author: 'Private' });
  const { id: zoneId } = await client.createZone('Trip');
  const trip = new TupaClient(
    'https://example.test',
    { accessToken: client.credentials.accessToken, zoneId },
    transport,
  );
  const place = await trip.create('tupa.place', { name: 'Station' });
  const config = {
    zoneId: source.zoneId,
    policy: { kind: 'book.title' as const, recordTypes: ['tupa.book' as const] },
  };
  const preview = await client.previewAppGrant(config);
  const grant = await client.createAppGrant({ ...config, appId: 'example.books' });
  const input = { zoneId, entityId: place.id, grantId: grant.id, ref: preview.items[0]!.ref };
  return { client, platform, trip, source, place, input, grant, zoneId };
}

it('keeps private evidence separate from a shared duplicate decision', async () => {
  const { client, trip, place, zoneId, input } = await example();
  const other = await trip.create('tupa.place', { name: 'Station' });
  expect((await client.appGrantPolicies()).items.map((item) => item.kind)).toContain('book.title');
  const { id } = await client.addEntityReference(input);
  const { otherId, revision, otherRevision } = (await trip.duplicateCandidates(place.id)).items[0]!;
  expect(otherId).toBe(other.id);
  const decision = await trip.confirmDuplicate(place.id, {
    otherId,
    revision,
    otherRevision,
    confirm: true,
  });
  expect(JSON.stringify(decision)).not.toContain(input.ref.recordId);
  expect((await trip.removeDuplicate(place.id, other.id)).deleted).toBe(true);
  expect(await client.entityReferences(zoneId, place.id)).toEqual({
    items: [{ id, grantId: input.grantId, ref: input.ref, value: 'Kyoto' }],
  });
  await client.removeEntityReference(id);
  expect(await client.entityReferences(zoneId, place.id)).toEqual({ items: [] });
});

it('rejects a pointer if the source changes while the owner saves it', async () => {
  const { client, platform, source, input } = await example();
  const all = platform.db.all.bind(platform.db);
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    if (sql.includes('INSERT INTO private_references')) {
      platform.db.all = all;
      await client.update(source.id, { title: 'Changed' });
    }
    return all<T>(sql, ...args);
  };
  await expect(client.addEntityReference(input)).rejects.toMatchObject({ status: 409 });
  expect(await all('SELECT id FROM private_references')).toEqual([]);
});

it('rechecks grant revocation before returning a resolved value', async () => {
  const { client, platform, grant, place, zoneId, input } = await example();
  await client.addEntityReference(input);
  const all = platform.db.all.bind(platform.db);
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (sql.includes('FROM json_each(?) requested')) {
      platform.db.all = all;
      await client.revokeAppGrants(grant.appId, grant.zoneId);
    }
    return rows;
  };
  await expect(client.entityReferences(zoneId, place.id)).rejects.toMatchObject({ status: 409 });
  expect(await client.entityReferences(zoneId, place.id)).toEqual({ items: [] });
  expect(await all('SELECT id FROM private_references')).toEqual([]);
});
