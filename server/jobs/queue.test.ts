import { expect, test } from 'vite-plus/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TupaClient } from '@tupa/sdk';
import { id } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { local } from '../storage/local';
import { createApp } from '../api/app';
import { queue, type Step } from './queue';
import { reindexQueue, scheduleIndexBatch } from './reindex';

function effect(value: string): Step {
  return {
    scheduled: 1,
    writes: ([guard, ...args]) => [
      ['INSERT INTO effects(value) SELECT ? WHERE ' + guard, value, ...args],
    ],
  };
}

test('leases survive restart and stale workers cannot publish after reclaim', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tupa-jobs-'));
  const open = () => local(root, fileURLToPath(new URL('../storage/migrations', import.meta.url)));
  let host = open();
  try {
    const origin = 'https://jobs.example.test';
    const app = createApp({
      ...host,
      origin,
      registration: 'open',
      pepper: 'fixture',
      passwordIterations: 100000,
    });
    const client = new TupaClient(origin, undefined, async (url, init) =>
      app.request(url instanceof URL ? url.href : url, init),
    );
    await client.register('owner@example.test', 'temporary integration fixture');
    const zone = client.credentials.zoneId!;
    const job = await queue(host.db, 'fixture').submit(zone, id());
    await host.db.run("UPDATE jobs SET state='running',attempts=1,lease='crashed',due=0");
    host.close();
    host = open();
    const db = host.db;
    const worker = queue(db, 'fixture');
    await db.run('CREATE TABLE effects(value TEXT)');
    const events: string[] = [];
    await worker.run(async (first, renew) => {
      events.push('first ' + first.attempts);
      if (await renew()) events.push('renewed');
      await worker.run(async () => {
        events.push('overlap');
        return effect('overlap');
      });
      await db.run('UPDATE jobs SET due=0');
      if (await renew()) events.push('revived');
      await worker.run(async (second) => {
        events.push('second ' + second.attempts);
        return effect('winner');
      });
      return effect('stale');
    });
    expect(events).toEqual(['first 2', 'renewed', 'second 3']);
    expect(await db.all('SELECT * FROM effects')).toEqual([{ value: 'winner' }]);
    expect(await worker.get(zone, job.id)).toMatchObject({
      state: 'succeeded',
      scheduled: 1,
      attempts: 3,
    });
  } finally {
    host.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('cancelling an active lease blocks writes and leaves the idempotency key terminal', async () => {
  const {
    platform: { db },
    client,
  } = await fixture();
  const zone = client.credentials.zoneId!;
  const jobs = queue(db, 'fixture');
  await db.run('CREATE TABLE effects(value TEXT)');
  const job = await jobs.submit(zone, id(), true);
  await expect(jobs.submit(zone, id(), true)).rejects.toMatchObject({ status: 409 });
  await jobs.run(async () => {
    await jobs.cancel(zone, job.id);
    return effect('cancelled');
  }, zone);
  expect(await jobs.submit(zone, job.key, true)).toMatchObject({
    id: job.id,
    state: 'cancelled',
    scheduled: 0,
  });
  expect(await db.all('SELECT * FROM effects')).toEqual([]);
  expect((await jobs.submit(zone, id(), true)).state).toBe('queued');
});

test('an interrupted batch rolls back, backs off and stops after four attempts', async () => {
  const {
    platform: { db },
    client,
  } = await fixture();
  const zone = client.credentials.zoneId!;
  await db.run('CREATE TABLE effects(value TEXT)');
  const jobs = queue(db, 'fixture');
  const job = await jobs.submit(zone, id());
  for (let i = 1; i <= 4; i++) {
    await jobs.run(async () => ({
      ...effect('bad'),
      writes: (fence) => [...effect('bad').writes(fence), ['INSERT INTO missing_table VALUES(1)']],
    }));
    expect(await jobs.get(zone, job.id)).toMatchObject({
      state: i === 4 ? 'failed' : 'queued',
      attempts: i,
      scheduled: 0,
    });
    await jobs.run(async () => effect('too soon'));
    await db.run('UPDATE jobs SET due=0');
  }
  await jobs.run(async () => effect('exhausted'));
  expect(await db.all('SELECT * FROM effects')).toEqual([]);
  expect(JSON.stringify(await db.all('SELECT * FROM jobs'))).not.toContain('missing_table');
});

test('a real reindex advances one bounded checkpoint per tick and supports cancellation', async () => {
  const {
    platform: { db },
    client,
  } = await fixture();
  const zone = client.credentials.zoneId!;
  const jobs = reindexQueue(db);
  for (let i = 0; i < 67; i++)
    await client.create('tupa.note', { title: 'Note ' + i, content: 'unrelated' });
  await db.run('DELETE FROM memory_jobs');
  const job = await jobs.submit(zone, id(), true);
  await scheduleIndexBatch(db, id());
  expect((await jobs.get(zone, job.id)).scheduled).toBe(0);
  await scheduleIndexBatch(db);
  expect(await jobs.get(zone, job.id)).toMatchObject({ state: 'queued', scheduled: 64 });
  expect(await db.all('SELECT id FROM memory_jobs')).toHaveLength(64);
  await jobs.cancel(zone, job.id);
  await scheduleIndexBatch(db);
  expect(await db.all('SELECT id FROM memory_jobs')).toHaveLength(64);
  const second = await jobs.submit(zone, id(), true);
  await scheduleIndexBatch(db, zone);
  await scheduleIndexBatch(db, zone);
  expect(await jobs.get(zone, second.id)).toMatchObject({ state: 'succeeded', scheduled: 67 });
  expect(await db.all('SELECT id FROM memory_jobs')).toHaveLength(67);
});
