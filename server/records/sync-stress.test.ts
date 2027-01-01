import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { OfflineReplica, sqliteDriver } from '@tupa/sdk/offline';
import type { CloudRecord, Mutation } from '@tupa/schemas';
import { digest } from '../core/platform';
import { fixture } from '../runtime/test-installation';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

async function installation() {
  const { platform, client, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const root = mkdtempSync(join(tmpdir(), 'tupa-faults-'));
  cleanups.push(() => rmSync(root, { force: true, recursive: true }));
  const scope = { origin: platform.origin, accountId, zoneId };
  function open(device: number, network = transport) {
    const db = new DatabaseSync(join(root, device + '.sqlite'));
    cleanups.push(() => {
      if (db.isOpen) db.close();
    });
    const mobile = new TupaClient(scope.origin, { ...client.credentials }, network);
    const bound = mobile.syncProvider(scope);
    // Short pages, so that a small feed can be interrupted between them.
    const provider = {
      ...bound,
      pull: (cursor?: number, _limit?: number, checkpoint?: string) =>
        bound.pull(cursor, 30, checkpoint),
    };
    const replica = new OfflineReplica(sqliteDriver(db), scope, provider);
    return { replica, db };
  }
  return { client, transport, open };
}

// An independent model. Applying in ascending HLC order leaves each field's
// final value, regardless of which transport won the race to the server.
function expected(changes: Mutation[]) {
  const rows = new Map<string, { deleted: boolean; payload: Record<string, unknown> }>();
  for (const op of [...changes].sort((a, b) => (a.clock! < b.clock! ? -1 : 1))) {
    const row = rows.get(op.id) ?? { payload: {}, deleted: false };
    if (op.deleted !== undefined) row.deleted = op.deleted;
    Object.assign(row.payload, op.patch);
    for (const key of op.unset ?? []) delete row.payload[key];
    rows.set(op.id, row);
  }
  return rows;
}

it('converges four durable devices through duplicate pushes, dropped receipts and truncated feed pages', async () => {
  const { client, transport, open } = await installation();
  const seed = open(0);
  const ids = Array.from(
    { length: 40 },
    (_, n) => seed.replica.create('tupa.task', { title: 'Task ' + n, marker: 'initial' }).id,
  );
  const operations = seed.replica.pending();
  await seed.replica.sync();
  const faults = { lost: 0, truncated: 0, restarts: 0 };
  const devices = await Promise.all(
    [1, 2, 3, 4].map(async (d) => {
      const first = open(d);
      await first.replica.sync();
      for (let n = 0; n < 64; n++) {
        const id = ids[(n * 13 + d * 7) % ids.length]!;
        if (n % 13 === 0) first.replica.delete(id);
        else if (n % 11 === 0) first.replica.restore(id);
        else
          first.replica.update(
            id,
            {
              title: 'Device ' + d + ' edit ' + n,
              ['device' + d]: n,
              ...(n % 3 ? { marker: n } : {}),
            },
            n % 3 ? [] : ['marker'],
          );
      }
      operations.push(...first.replica.pending());
      first.db.close();
      let pushes = 0;
      let truncate = false;
      const network: typeof fetch = async (url, init) => {
        const response = await transport(url, init);
        if (!response.ok || new URL(url instanceof Request ? url.url : url).pathname !== '/v1/sync')
          return response;
        if (init?.method === 'POST') {
          pushes++;
          if (pushes === 1 || pushes === 5) {
            faults.lost++;
            await response.body?.cancel();
            throw Error('dropped_receipt');
          }
          if (pushes === 3) truncate = true;
        } else if (truncate) {
          truncate = false;
          faults.truncated++;
          await response.body?.cancel();
          return new Response('{"items":[', { status: 200 });
        }
        return response;
      };
      return async () => {
        for (let attempt = 0; attempt < 12; attempt++) {
          const { db, replica } = open(d, network);
          try {
            await replica.sync();
            return replica;
          } catch (error) {
            if (
              !(error instanceof SyntaxError) &&
              !(
                error instanceof Error && ['retry_write', 'dropped_receipt'].includes(error.message)
              )
            )
              throw error;
            const pending = replica.pending();
            const status = replica.status();
            expect(pending.length).toBeGreaterThan(0);
            const preview = replica.get(pending[0]!.id);
            db.close();
            const restarted = open(d);
            expect(restarted.replica.status()).toEqual(status);
            expect(restarted.replica.pending()).toEqual(pending);
            expect(restarted.replica.get(pending[0]!.id)).toEqual(preview);
            restarted.db.close();
            faults.restarts++;
          }
        }
        throw Error('retry_budget_exhausted');
      };
    }),
  );
  const replicas = await Promise.all(devices.map((reconnect) => reconnect()));
  expect(faults.lost).toBe(8);
  expect(faults.truncated).toBe(4);
  expect(faults.restarts).toBeGreaterThanOrEqual(12);
  const model = expected(operations);
  expect(operations).toHaveLength(296);
  let cursor = 0,
    count = 0;
  for (;;) {
    const page = await client.pull(cursor, 17);
    for (const item of page.items) {
      expect(item.seq).toBeGreaterThan(cursor);
      cursor = item.seq;
      count++;
    }
    expect(page.cursor).toBe(cursor);
    if (!page.hasMore) break;
  }
  expect(count).toBe(operations.length);
  await Promise.all(replicas.map((r) => r.sync()));
  for (const replica of replicas) {
    expect(replica.status()).toEqual({ cursor, pending: 0 });
    for (const [id, row] of model) expect(replica.get(id)).toMatchObject(row);
  }
  for (const [id, row] of model) {
    const record = await client.get(id);
    expect(record.payload).toEqual(row.payload);
    for (const replica of replicas) expect(replica.get(id)).toEqual(record);
  }
}, 30000);

it('survives a local acknowledgement rollback, then isolates one blocked record across multiple batches', async () => {
  const { client, open } = await installation();
  const { db, replica } = open(1);
  const bytes = new Uint8Array([91, 2, 3]).buffer;
  const hash = await digest(bytes);
  const tasks = [];
  for (let i = 0; i < 36; i++) tasks.push(replica.create('tupa.task', { title: 'Task ' + i }));
  const blocked = replica.create('tupa.file', { title: 'Pending', assetId: hash });
  replica.update(blocked.id, { title: 'Final' });
  const last = replica.create('tupa.task', { title: 'Trailing' });
  const original = replica.pending();
  db.exec(`CREATE TEMP TRIGGER interrupted BEFORE DELETE ON tupa_outbox_v1
    WHEN OLD.seq=7 BEGIN SELECT RAISE(ABORT,'interrupted_ack'); END`);
  await expect(replica.sync()).rejects.toThrow('interrupted_ack');
  expect(replica.pending()).toEqual(original);
  expect((await client.pull()).items).toHaveLength(10);
  db.close();
  const second = open(1);
  await expect(second.replica.sync()).rejects.toMatchObject({
    status: 422,
    failedOperation: { id: blocked.id, index: 6 },
  });
  expect(second.replica.pending()).toEqual(original.slice(30));
  const held = original.filter((op) => op.id === blocked.id);
  second.replica.pauseRecord(
    blocked.id,
    held.map((op) => op.op),
  );
  await second.replica.sync();
  expect(second.replica.pending()).toEqual(held);
  expect((await client.get(last.id)).payload).toEqual(last.payload);
  expect((await client.history(tasks[0]!.id)).items).toHaveLength(1);
  expect((await client.history(tasks.at(-1)!.id)).items).toHaveLength(1);
  second.db.close();
  const third = open(1);
  await third.replica.sync();
  expect(third.replica.pending()).toEqual(held);
  await client.upload(hash, bytes);
  third.replica.resumeRecord(blocked.id);
  await third.replica.sync();
  expect(third.replica.pending()).toEqual([]);
  expect((await client.get(blocked.id)).payload.title).toBe('Final');
  expect((await client.history(blocked.id)).items).toHaveLength(2);
});

it('repeatedly recovers three offline writers through seeded clock rollback, holds and lost acknowledgements', async () => {
  const { open, transport, client } = await installation();
  const writer = open(0);
  const ids = Array.from(
    { length: 24 },
    (_, i) => writer.replica.create('tupa.task', { title: 'Seed ' + i, flag: 0 }).id,
  );
  const operations = writer.replica.pending();
  await writer.replica.sync();
  writer.db.close();
  let seed = 1729;
  function pick(limit: number) {
    seed = (seed * 16807) % 2147483647;
    return seed % limit;
  }
  const epoch = Date.now();
  const rounds = 16;
  const totals = { interrupted: 0, pages: 0, applied: 0 };
  for (let round = 0; round < rounds; round++) {
    // All three devices edit the same starting feed independently. Some have
    // a device date years behind the host and their own previous edit.
    for (const device of [1, 2, 3]) {
      const { db, replica } = open(device);
      while ((await replica.catchUp(1)).more) totals.pages++;
      const now = vi
        .spyOn(Date, 'now')
        .mockReturnValue(
          round % 4 === 3 ? epoch - 3 * 365 * 86400000 : epoch + 1000 * (round * 3 + device),
        );
      try {
        for (let index = 0; index < 20; index++) {
          const id = ids[pick(ids.length)]!;
          const choice = pick(6);
          if (choice === 0) replica.delete(id);
          else if (choice === 1) replica.restore(id);
          else if (choice === 2) replica.update(id, {}, ['flag']);
          else
            replica.update(id, {
              title: 'T' + pick(10000),
              flag: index,
              ['device' + device]: round,
            });
        }
      } finally {
        now.mockRestore();
      }
      const edits = replica.pending();
      expect(edits).toHaveLength(20);
      expect(edits.slice(1).every((edit, i) => edit.clock! > edits[i]!.clock!)).toBe(true);
      operations.push(...edits);
      const id = edits[pick(20)]!.id;
      replica.pauseRecord(
        id,
        edits.filter((edit) => edit.id === id).map((edit) => edit.op),
      );
      db.close();
    }
    const first = pick(3);
    for (let i = 0; i < 3; i++) {
      const device = ((first + i) % 3) + 1;
      const dropped = open(device, async (url, init) => {
        const result = await transport(url, init);
        if (
          result.ok &&
          init?.method === 'POST' &&
          url instanceof URL &&
          url.pathname === '/v1/sync'
        ) {
          await result.body?.cancel();
          totals.interrupted++;
          throw Error('lost_receipt');
        }
        return result;
      });
      const pending = dropped.replica.pending();
      await expect(dropped.replica.sync()).rejects.toThrow('lost_receipt');
      dropped.db.close();
      const retry = open(device);
      expect(retry.replica.pending()).toEqual(pending);
      expect(retry.replica.diagnostics()).toMatchObject({ action: 'retry', pausedRecords: 1 });
      await retry.replica.sync();
      const [held] = retry.replica.paused();
      expect(retry.replica.pending()).toEqual(pending.filter((edit) => edit.id === held));
      retry.replica.resumeRecord(held!);
      await retry.replica.sync();
      expect(retry.replica.status().pending).toBe(0);
      retry.db.close();
    }
  }
  expect(totals.pages).toBeGreaterThan(0);
  expect(totals.interrupted).toBe(3 * rounds);
  let cursor = 0;
  const final = new Map<string, CloudRecord>();
  for (;;) {
    const feed = await client.pull(cursor, 1 + pick(30));
    for (const event of feed.items) {
      expect(event.seq).toBeGreaterThan(cursor);
      cursor = event.seq;
      final.set(event.record.id, event.record);
      totals.applied++;
    }
    if (!feed.hasMore) break;
  }
  expect(totals.applied).toBe(24 + 3 * rounds * 20);
  const model = expected(operations);
  for (const device of [1, 2, 3]) {
    const { db, replica } = open(device);
    await replica.sync();
    expect(replica.status()).toEqual({ cursor, pending: 0 });
    for (const [id, row] of model) {
      expect(replica.get(id)?.payload).toEqual(row.payload);
      expect(replica.get(id)?.deleted).toBe(row.deleted);
      expect(replica.get(id)).toEqual(final.get(id));
    }
    db.close();
  }
}, 60000);
