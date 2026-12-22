import { DatabaseSync } from 'node:sqlite';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import { expect, it } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';

const appId = 'example.seed',
  type = appId + '.item';
const initial = { version: 2 as const, appId, types: { [type]: {} } };
const next = {
  ...initial,
  revision: 1,
  types: {
    [type]: {
      fields: {
        count: { type: 'integer' as const, required: true, initial: 0 },
        seen: { type: 'boolean' as const, required: true, initial: false },
      },
    },
  },
};

it('migrates all pages once and preserves pending offline edits on new fields', async () => {
  const { client, platform } = await fixture();
  const { zoneId, id: accountId } = await client.account();
  await client.installApp(initial);
  for (let n = 0; n < 12; n++) await client.create(type, { title: 'Seed ' + n });
  const db = new DatabaseSync(':memory:');
  try {
    const scope = { origin: platform.origin, accountId, zoneId };
    const replica = new OfflineReplica(sqliteDriver(db), scope, client);
    await replica.sync();
    const first = replica.list()[0]!;
    replica.update(first.id, { count: 8 });
    await client.installApp(next);
    const request = { zoneId, revision: 1, confirm: true as const };
    expect(await client.migrateApp(appId, request)).toEqual({ scanned: 12, changed: 12 });
    expect(await client.migrateApp(appId, request)).toEqual({ scanned: 12, changed: 0 });
    await replica.sync();
    expect(replica.pending()).toHaveLength(0);
    expect((await client.get(first.id)).payload).toEqual({
      ...first.payload,
      count: 8,
      seen: false,
    });
    const fresh = new OfflineReplica(sqliteDriver(db), scope, client, next.types);
    const draft = fresh.create(type, { title: 'Seed' });
    await fresh.sync();
    expect(fresh.get(draft.id)?.payload).toEqual({ title: 'Seed', count: 0, seen: false });
  } finally {
    db.close();
  }
});

it('rolls back a whole migration page on a concurrent edit', async () => {
  const { client, platform } = await fixture();
  const { zoneId } = await client.account();
  await client.installApp(initial);
  const first = await client.create(type, {});
  const second = await client.create(type, {});
  await client.installApp(next);
  const batch = platform.db.batch.bind(platform.db);
  let raced = false;
  platform.db.batch = async (statements) => {
    if (!raced && statements[0]![0].includes('change_set_guard')) {
      raced = true;
      await client.update(second.id, { count: 5 });
    }
    return batch(statements);
  };
  const run = () => client.migrateApp(appId, { zoneId, revision: 1, confirm: true });
  await expect(run()).rejects.toMatchObject({ message: 'migration_changed' });
  expect((await client.get(first.id)).payload).toEqual({});
  expect((await client.get(second.id)).payload).toEqual({ count: 5 });
  expect((await run()).changed).toBe(2);
  expect((await client.get(second.id)).payload).toEqual({ count: 5, seen: false });
});
