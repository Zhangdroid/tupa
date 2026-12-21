import { it, expect } from 'vite-plus/test';
import { id } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { reindexQueue, scheduleIndexBatch } from './reindex';

async function failedScan() {
  const context = await fixture();
  const {
    client,
    platform: { db },
  } = context;
  const zone = client.credentials.zoneId!;
  const jobs = reindexQueue(db);
  const scan = await jobs.submit(zone, id(), true);
  for (let step = 0; step < 65; step++)
    await client.create('tupa.note', { title: 'Private draft', content: 'Hidden' });
  await db.run('DELETE FROM memory_jobs');
  await scheduleIndexBatch(db, zone);
  await db.run('DELETE FROM memory_jobs');
  for (let attempt = 0; attempt < 4; attempt++) {
    await jobs.run(async () => {
      throw Error('Private connector failure');
    }, zone);
    await db.run('UPDATE jobs SET due=0 WHERE id=?', scan.id);
  }
  const failure = await jobs.get(zone, scan.id);
  expect(failure).toMatchObject({ state: 'failed', attempts: 4, scheduled: 64 });
  return { ...context, jobs, zone, db, failure };
}

it('resumes only the reviewed failed generation and continues after the committed checkpoint', async () => {
  const { db, client, zone, failure, jobs } = await failedScan();
  const page = await client.reindexJobs();
  expect(page.items).toEqual([
    { ...failure, diagnostic: 'attempts_exhausted', retryAt: null, canResume: true },
  ]);
  expect(JSON.stringify(page)).not.toMatch(/Private|Hidden|cursor|lease|connector/);
  await expect(client.resumeReindex(failure.id, failure.updatedAt - 1)).rejects.toMatchObject({
    status: 409,
  });
  const results = await Promise.allSettled(
    [0, 1].map(() => client.resumeReindex(failure.id, failure.updatedAt)),
  );
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  const queued = await jobs.get(zone, failure.id);
  expect(queued).toMatchObject({ state: 'queued', scheduled: 64, attempts: 0, key: failure.key });
  expect(queued.updatedAt).toBeGreaterThan(failure.updatedAt);
  await scheduleIndexBatch(db, zone);
  expect(await jobs.get(zone, failure.id)).toMatchObject({ state: 'succeeded', scheduled: 65 });
  expect(await db.all('SELECT * FROM memory_jobs')).toHaveLength(1);
  await expect(client.resumeReindex(failure.id, failure.updatedAt)).rejects.toMatchObject({
    status: 409,
  });
});

it('blocks resumption while a second scan is active and exposes only sanitized timer diagnostics', async () => {
  const { db, client, failure, jobs, zone } = await failedScan();
  const active = await jobs.submit(zone, id(), true);
  const future = Date.now() + 60000;
  await db.run('UPDATE jobs SET attempts=1,due=? WHERE id=?', future, active.id);
  const page = await client.reindexJobs({ state: 'queued' });
  expect(page.counts).toMatchObject({ queued: 1, failed: 1 });
  expect(page.items).toMatchObject([
    { diagnostic: 'retry_wait', retryAt: future, canResume: false },
  ]);
  expect((await client.reindexJobs({ state: 'failed' })).items[0]!.canResume).toBe(false);
  await expect(client.resumeReindex(failure.id, failure.updatedAt)).rejects.toMatchObject({
    status: 409,
  });
  await db.run("UPDATE jobs SET state='running',lease='private',due=0 WHERE id=?", active.id);
  const expired = await client.reindexJobs({ state: 'running' });
  expect(expired.items).toMatchObject([{ diagnostic: 'lease_expired', retryAt: null }]);
  expect(JSON.stringify(expired)).not.toContain('private');
  await jobs.cancel(zone, active.id);
  expect((await client.reindexJobs({ state: 'failed' })).items[0]!.canResume).toBe(true);
});

it('checks the live session in the conditional resume write', async () => {
  const { db, client, failure, jobs, zone } = await failedScan();
  const all = db.all.bind(db);
  db.all = async (sql, ...values) => {
    if (sql.includes("UPDATE jobs SET state='queued'")) {
      db.all = all;
      await db.run("DELETE FROM sessions WHERE scope='session'");
    }
    return all(sql, ...values);
  };
  await expect(client.resumeReindex(failure.id, failure.updatedAt)).rejects.toMatchObject({
    status: 401,
  });
  expect(await jobs.get(zone, failure.id)).toEqual(failure);
});
