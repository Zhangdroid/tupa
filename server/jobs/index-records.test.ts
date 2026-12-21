import { expect, it, vi } from 'vite-plus/test';
import { capabilityTask } from '../ai/capabilities';
import { fixture } from '../runtime/test-installation';

async function failures() {
  const run = vi.fn(async () => {
    throw Error('private provider details');
  });
  const { client, platform } = await fixture(
    {
      version: 1,
      models: [
        {
          version: 1,
          id: 'broken',
          transport: 'in-process',
          tasks: [capabilityTask('embed', run)],
        },
      ],
      profiles: [{ id: 'local', version: 1, model: 'local', protocol: 'broken', tasks: ['embed'] }],
    },
    { TUPA_MEMORY_MODELS: 'auto' },
  );
  const db = platform.db;
  const zoneId = client.credentials.zoneId!;
  for (let i = 0; i < 3; i++) await client.create('tupa.task', { title: 'private title ' + i });
  for (let i = 0; i < 4; i++) {
    await db.run('UPDATE memory_jobs SET due=0');
    expect(await client.processMemory(3)).toEqual({ processed: 0, failed: 3 });
  }
  const page = await client.indexRecords();
  const items = page.items.map(({ id, revision, expectedDue }) => ({
    id,
    revision,
    expectedDue: expectedDue!,
  }));
  return { client, db, zoneId, page, items, run };
}

it('lists only safe failure categories and atomically requeues one reviewed batch exactly once', async () => {
  const { client, items, zoneId, run, page } = await failures();
  expect(page.items).toHaveLength(3);
  expect(JSON.stringify(page)).not.toMatch(/private|title|provider|token|lease/i);
  for (const item of page.items)
    expect(item).toMatchObject({
      diagnostic: 'attempts_exhausted',
      state: 'failed',
      attempts: 4,
      issue: 'embedding',
      retryAt: null,
    });
  const part = await client.indexRecords({ limit: 2 });
  expect(part.items).toEqual(page.items.slice(0, 2));
  expect((await client.indexRecords({ after: part.next! })).items).toEqual(page.items.slice(2));
  const batch = { zoneId, items: items.slice(0, 2) };
  await expect(
    client.retryIndexRecords({ zoneId, items: [items[0]!, { ...items[1]!, expectedDue: 0 }] }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await client.indexRecords()).toEqual(page);
  const results = await Promise.allSettled([
    client.retryIndexRecords(batch),
    client.retryIndexRecords(batch),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toEqual([
    { status: 'fulfilled', value: { version: 1, queued: 2 } },
  ]);
  expect((await client.indexRecords()).items).toEqual([page.items[2]]);
  expect((await client.indexRecords({ state: 'pending' })).items).toMatchObject([
    { diagnostic: 'ready', attempts: 0, expectedDue: null },
    { diagnostic: 'ready', attempts: 0, expectedDue: null },
  ]);
  expect(run).toHaveBeenCalledTimes(12);
  await client.processMemory(1);
  expect(run).toHaveBeenCalledTimes(13);
  await expect(client.retryIndexRecords(batch)).rejects.toMatchObject({ status: 409 });
});

it('protects superseding edits, leases, tombstones and changed sessions at write time', async () => {
  const { client, db, items, zoneId } = await failures();
  const [a, b, c] = items;
  await db.run("UPDATE memory_jobs SET lease='private' WHERE id=?", a!.id);
  expect((await client.indexRecords({ recordId: a!.id })).items[0]!.expectedDue).toBeNull();
  await expect(client.retryIndexRecords({ zoneId, items })).rejects.toMatchObject({ status: 409 });
  await db.run('UPDATE memory_jobs SET lease=NULL WHERE id=?', a!.id);
  await client.revise(await client.get(b!.id), { patch: { title: 'changed' } });
  await client.delete(c!.id);
  await expect(client.retryIndexRecords({ zoneId, items })).rejects.toMatchObject({ status: 409 });
  expect((await client.indexRecords()).items).toHaveLength(1);
  const all = db.all.bind(db);
  db.all = async (sql, ...args) => {
    if (sql.includes('UPDATE memory_jobs SET attempts=0')) {
      db.all = all;
      await db.run("DELETE FROM sessions WHERE scope='session'");
    }
    return all(sql, ...args);
  };
  await expect(client.retryIndexRecords({ zoneId, items: [a!] })).rejects.toMatchObject({
    status: 401,
  });
  expect(await db.all('SELECT attempts FROM memory_jobs WHERE id=?', a!.id)).toEqual([
    { attempts: 4 },
  ]);
});
