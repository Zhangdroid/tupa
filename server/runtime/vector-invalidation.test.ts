import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vite-plus/test';
import type { Arg, DB } from '../core/platform';
import { fixture } from './test-installation';
import { vectorIndex } from './vector-index';

async function setup() {
  const {
    client,
    platform: { db },
  } = await fixture();
  const { id, zoneId: zone } = await client.create('tupa.note', {
    title: 'Example',
    content: 'Test',
  });
  await client.processMemory();
  await db.run(
    "INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector) VALUES(?,?,'v','','','m','[1,0]')",
    zone,
    id,
  );
  const query = { db, zone, model: 'm', vector: [1, 0] };
  const lookup = vectorIndex('1');
  const run = () => lookup(query);
  return { client, db, run, query, lookup };
}

it('detects replacement and deletion from a separate SQLite connection even with identical row IDs', async () => {
  const { db, run } = await setup();
  expect((await run()).hits).toHaveLength(1);
  const [main] = await db.all<{ file: string }>(
    "SELECT file FROM pragma_database_list WHERE name='main'",
  );
  const other = new DatabaseSync(main!.file);
  try {
    other.exec("UPDATE memory_parts SET vector='[0,1]' WHERE model='m'");
    expect((await run()).hits).toEqual([]);
    other.exec("UPDATE memory_parts SET vector='[1,0]' WHERE model='m'");
    expect((await run()).hits).toHaveLength(1);
    other.exec("DELETE FROM memory_parts WHERE model='m'");
    expect((await run()).hits).toEqual([]);
  } finally {
    other.close();
  }
});

it('rolls back failed mutations, skips warm rescans and rejects mixed-version scoring', async () => {
  const { db, run } = await setup();
  expect((await run()).hits).toHaveLength(1);
  await expect(
    db.batch([
      ["UPDATE memory_parts SET vector='[0,1]' WHERE model='m'"],
      ['INSERT INTO nonexistent VALUES(1)'],
    ]),
  ).rejects.toThrow();
  const all = db.all.bind(db);
  let membership = 0;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    if (sql.includes('FROM memory_parts p')) membership++;
    return all<T>(sql, ...args);
  };
  expect((await run()).hits).toHaveLength(1);
  expect(membership).toBe(0);
  const pending = run();
  await db.run("UPDATE memory_parts SET vector='[0,1]' WHERE model='m'");
  await expect(pending).rejects.toThrow('vector_index_changed');
  expect((await run()).hits).toEqual([]);
  expect(membership).toBeGreaterThan(0);
});

it('streams again for unrecognized database adapters', async () => {
  const { db, query, lookup } = await setup();
  const wrapper: DB = { all: db.all.bind(db), run: db.run.bind(db), batch: db.batch.bind(db) };
  expect((await lookup({ ...query, db: wrapper })).hits).toHaveLength(1);
  await db.run("UPDATE memory_parts SET vector='[0,1]' WHERE model='m'");
  expect((await lookup({ ...query, db: wrapper })).hits).toEqual([]);
});

it('keeps a warm query valid when another zone is updated locally', async () => {
  const { client, db, run, query, lookup } = await setup();
  const primary = await run();
  const zone = (await client.createZone('Other')).id;
  client.credentials.zoneId = zone;
  const { id } = await client.create('tupa.note', { title: 'Other', content: 'Other' });
  await client.processMemory();
  await db.run(
    "INSERT INTO memory_parts(zone,id,anchor,excerpt,terms,model,vector) VALUES(?,?,'v','','','m','[1,0]')",
    zone,
    id,
  );
  const all = db.all.bind(db);
  let scans = 0;
  db.all = async <T>(sql: string, ...args: Arg[]) => {
    if (sql.includes('FROM memory_parts p')) scans++;
    return all<T>(sql, ...args);
  };
  const pending = run();
  expect(
    await db.run("UPDATE memory_parts SET vector='[0,1]' WHERE zone=? AND model='m'", zone),
  ).toBe(1);
  expect(await pending).toEqual(primary);
  expect(scans).toBe(0);
  // Evict a stamp by opening many empty scopes. An old epoch must not be reused.
  for (let i = 0; i < 512; i++) await lookup({ ...query, zone: 'test-' + i });
  await db.run("UPDATE memory_parts SET vector='[0,1]' WHERE model='m'");
  expect((await run()).hits).toEqual([]);
});
