/// <reference types="node" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import type { CloudRecord, Mutation } from '@tupa/schemas';
import type { SyncProvider } from './index';
import { OfflineReplica, sqliteDriver } from './offline';

const scope = {
  origin: 'https://cloud.example',
  accountId: 'owner',
  zoneId: '018f0553-d644-7777-bb00-ae3a56c4e3a9',
};
const otherZone = '018f0553-d644-7777-bb00-ae3a56c4e3aa';
const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.useRealTimers();
  while (cleanups.length) cleanups.pop()!();
});
function open(file = ':memory:') {
  const db = new DatabaseSync(file);
  cleanups.push(() => {
    if (db.isOpen) db.close();
  });
  return db;
}

// A scripted feed. Sequence numbers are deliberately non-contiguous across zones.
function feed(records: CloudRecord[] = []) {
  const pushes: Mutation[][] = [];
  const provider: SyncProvider = {
    async pull(cursor = 0, limit = 30) {
      const page = records.slice(cursor / 2, cursor / 2 + limit);
      const items = page.map((record, index) => ({ record, seq: cursor + 2 * index + 2 }));
      const next = cursor + 2 * items.length;
      return { zoneId: scope.zoneId, items, cursor: next, hasMore: next < records.length * 2 };
    },
    async push(operations) {
      pushes.push(operations);
      throw Error('offline');
    },
  };
  return { records, pushes, provider };
}

it('preserves the original storage failure and queue when SQLite rolls back a full disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tupa-full-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'cache.sqlite');
  const { provider } = feed();
  const db = open(path);
  const replica = new OfflineReplica(sqliteDriver(db), scope, provider);
  const note = replica.create('tupa.note', { title: 'saved', content: '' });
  const before = replica.pending();
  db.exec('PRAGMA max_page_count=' + String(db.prepare('PRAGMA page_count').get()!.page_count));
  expect(() => replica.update(note.id, { content: 'x'.repeat(8192) })).toThrow(/full/);
  db.close();
  const copy = new OfflineReplica(sqliteDriver(open(path)), scope, provider);
  expect(copy.pending()).toEqual(before);
  expect(copy.get(note.id)).toEqual(note);
  copy.update(note.id, { content: 'retry' });
  expect(copy.pending()).toHaveLength(2);
});

it('persists the visible view, immutable operations and monotonic device clock across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tupa-offline-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'cache.sqlite');
  const { provider, pushes } = feed();
  const db = open(path);
  const before = new OfflineReplica(sqliteDriver(db), scope, provider);
  const note = before.create('tupa.note', { title: 'Local', content: '', tag: 'work' }, 'source');
  before.update(note.id, { content: 'draft' }, ['tag']);
  const removed = before.delete(note.id);
  const saved = before.pending();
  expect(before.list()).toEqual([]);
  db.close();
  const after = new OfflineReplica(sqliteDriver(open(path)), scope, provider);
  expect(after.get(note.id)).toEqual(removed);
  expect(after.pending()).toEqual(saved);
  vi.useFakeTimers();
  vi.setSystemTime(Date.now() - 60000);
  const restored = after.restore(note.id);
  expect(after.list({ type: 'tupa.note' })).toEqual([restored]);
  expect(restored.payload).toEqual({ title: 'Local', content: 'draft' });
  expect(restored.updatedAt > removed.updatedAt).toBe(true);
  expect(restored.updatedAt.slice(21)).toBe(note.updatedAt.slice(21));
  expect(after.status()).toEqual({ cursor: 0, pending: 4 });
  expect(pushes).toEqual([]);
});

it('isolates origins, accounts, grants and zones and checks provider scope before opening', () => {
  const db = sqliteDriver(open());
  const { provider } = feed();
  const replica = new OfflineReplica(db, scope, provider);
  const { id } = replica.create('tupa.task', { title: 'Private' });
  for (const extra of [
    { origin: 'https://elsewhere.example' },
    { accountId: 'other' },
    { grantId: 'read' },
    { zoneId: otherZone },
  ]) {
    const other = new OfflineReplica(db, { ...scope, ...extra }, provider);
    expect(other.get(id)).toBeUndefined();
    expect(other.pending()).toEqual([]);
    expect(() => other.delete(id)).toThrow('record_not_found');
  }
  expect(
    new OfflineReplica(db, { ...scope, origin: scope.origin + ':443/' }, provider).get(id),
  ).toBeDefined();
  expect(
    () => new OfflineReplica(db, { ...scope, origin: scope.origin + '/path' }, provider),
  ).toThrow('invalid_scope');
  expect(
    () =>
      new OfflineReplica(db, scope, {
        ...provider,
        assertScope() {
          throw Error('scope_mismatch');
        },
      }),
  ).toThrow('scope_mismatch');
});

it('rolls back a failed edit and rejects invalid patches before writing', () => {
  const db = open();
  const replica = new OfflineReplica(sqliteDriver(db), scope, feed().provider);
  const first = replica.create('tupa.task', { title: 'keep' });
  expect(() => replica.update(first.id, { title: 'new' }, ['title'])).toThrow('invalid_patch');
  const keys = Array.from({ length: 257 }, (_, i) => 'key' + i);
  const large = Object.fromEntries(keys.map((k) => [k, 'draft']));
  expect(() => replica.update(first.id, large)).toThrow('invalid_patch');
  expect(() => replica.update(first.id, {}, keys.slice(0, 129))).toThrow();
  expect(() => replica.update(first.id, {}, ['title'])).toThrow();
  expect(() => replica.update(first.id, { memo: 'a'.repeat(131072) })).toThrow('record_too_large');
  db.exec(
    "CREATE TRIGGER fail BEFORE UPDATE ON tupa_docs_v1 BEGIN SELECT RAISE(ABORT,'disk full'); END;",
  );
  expect(() => replica.delete(first.id)).toThrow('disk full');
  expect(replica.pending()).toHaveLength(1);
  expect(replica.get(first.id)).toEqual(first);
});

it('treats a feed page and its cursor as one transaction and checks the zone before push', async () => {
  const { provider, records, pushes } = feed();
  const db = sqliteDriver(open());
  const replica = new OfflineReplica(db, scope, provider);
  const foreign = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const first = foreign.create('tupa.task', { title: 'first' });
  const second = foreign.create('tupa.task', { title: 'second' });
  records.push(first, { ...second, zoneId: otherZone });
  replica.create('tupa.task', { title: 'local' });
  await expect(replica.sync()).rejects.toThrow('zone_mismatch');
  expect(replica.get(first.id)).toBeUndefined();
  records[1] = second;
  const pull = provider.pull.bind(provider);
  provider.pull = async () => ({ ...(await pull()), cursor: 99 });
  await expect(replica.sync()).rejects.toThrow('invalid_feed');
  provider.pull = async () => ({ ...(await pull()), zoneId: otherZone });
  await expect(replica.sync()).rejects.toThrow('zone_mismatch');
  expect(replica.status()).toEqual({ pending: 1, cursor: 0 });
  expect(pushes).toEqual([]);
  provider.pull = pull;
  await expect(replica.sync()).rejects.toThrow('offline');
  const reopened = new OfflineReplica(db, scope, provider);
  expect(reopened.status()).toEqual({ pending: 1, cursor: 4 });
  expect(reopened.get(second.id)).toEqual(second);
});

it('replays identical IDs after partial commit and uses the latest feed over a stale receipt', async () => {
  const { provider, records, pushes } = feed();
  const db = sqliteDriver(open());
  const replica = new OfflineReplica(db, scope, provider);
  const first = replica.create('tupa.task', { title: 'local' });
  const second = replica.create('tupa.task', { title: 'second' });
  provider.push = async (operations) => {
    pushes.push(operations);
    records.push(first);
    throw Error('disconnected');
  };
  await expect(replica.sync()).rejects.toThrow('disconnected');
  const remoteClock = Date.now() + 10000 + '-999999-' + otherZone;
  const latest = {
    ...first,
    updatedAt: remoteClock,
    updatedBy: 'other',
    payload: { title: 'winner' },
    clocks: { 'p:title': remoteClock },
  };
  records.push(latest);
  const reopened = new OfflineReplica(db, scope, provider);
  provider.push = async (operations) => {
    pushes.push(operations);
    expect(reopened.get(first.id)?.payload.title).toBe('local');
    records.push(second);
    return { items: [first, second] };
  };
  await reopened.sync();
  expect(pushes[1]).toEqual(pushes[0]);
  expect(reopened.get(first.id)).toEqual(latest);
  expect(reopened.status()).toEqual({ cursor: 6, pending: 0 });
  const edited = reopened.update(first.id, { done: true });
  expect(edited.updatedAt > remoteClock).toBe(true);
  expect(edited.updatedAt.slice(14, 20)).toBe('000000');
});

it('retains edits on invalid receipts and on a stale feed after a successful push', async () => {
  const { provider, records } = feed();
  const replica = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const source = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const first = source.create('tupa.task', { title: 'remote' });
  records.push(first);
  await replica.sync();
  const edited = replica.update(first.id, { done: true });
  provider.push = async () => ({ items: [{ ...edited, zoneId: '' }] });
  await expect(replica.sync()).rejects.toThrow('invalid_receipt');
  provider.push = async () => ({ items: [{ ...edited, zoneId: otherZone }] });
  await expect(replica.sync()).rejects.toThrow('invalid_receipt');
  provider.push = async () => ({ items: [edited] });
  await expect(replica.sync()).rejects.toThrow('unconfirmed_write');
  expect(replica.pending()).toHaveLength(1);
  expect(replica.get(first.id)).toEqual(edited);
  records.push(edited);
  await replica.sync();
  expect(replica.pending()).toEqual([]);
});

it('reviews the latest local write per field and requires coverage across clock chunks', async () => {
  const { provider, records } = feed();
  const db = sqliteDriver(open());
  const replica = new OfflineReplica(db, scope, provider);
  const note = replica.create('tupa.note', { title: 'original', content: '', tag: 'old' });
  records.push(note);
  provider.push = async () => ({ items: [note] });
  await replica.sync();
  const patch = Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['key' + i, 'draft']));
  replica.update(note.id, patch, ['tag']);
  const removed = replica.delete(note.id);
  const clock = Number(removed.updatedAt.slice(0, 13)) + 1 + removed.updatedAt.slice(13);
  const changes = Object.fromEntries(
    ['p:tag', 'p:key0', 'p:key30', 'deleted'].map((key) => [key, clock]),
  );
  records.push({
    ...note,
    updatedBy: 'other',
    updatedAt: clock,
    clocks: { ...note.clocks, ...changes },
  });
  const original = replica.pending();
  provider.push = async () => ({ items: [removed, removed] });
  await expect(replica.sync()).rejects.toThrow('unconfirmed_write');
  const again = new OfflineReplica(db, scope, provider);
  expect(again.pending()).toEqual(original);
  expect(again.get(note.id)).toMatchObject({ deleted: true, updatedBy: 'other', updatedAt: clock });
  expect(again.reviewPending(note.id)).toMatchObject({
    superseded: ['key0', 'key30', 'tag'],
    deletionSuperseded: true,
  });
  expect(again.pendingReviews().items[0]).toMatchObject({
    supersededFields: 3,
    deletionSuperseded: true,
  });
  expect(again.restore(note.id)).toMatchObject({ deleted: false, updatedBy: scope.accountId });
  again.update(note.id, { key0: 'new' });
  expect(again.pendingReviews().items[0]).toMatchObject({
    supersededFields: 2,
    deletionSuperseded: false,
  });
});

it('requires every unset and tombstone before releasing a batch on the same record', async () => {
  const { provider, records } = feed();
  const replica = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const first = replica.create('tupa.note', { title: 'Draft', content: '', tag: 'work' });
  const edited = replica.update(first.id, { content: 'saved' }, ['tag']);
  const removed = replica.delete(first.id);
  const batch = replica.pending();
  provider.push = async () => ({ items: [first, edited, removed] });
  for (const key of ['p:tag', 'deleted', 'p:content']) {
    const clocks = { ...removed.clocks };
    delete clocks[key];
    records.push({ ...removed, clocks });
    await expect(replica.sync()).rejects.toThrow('unconfirmed_write');
    expect(replica.pending()).toEqual(batch);
  }
  records.push(removed);
  await replica.sync();
  expect(replica.pending()).toEqual([]);
});

it('shares an in-flight sync and keeps newer edits over a remote delete until the next batch', async () => {
  const { provider, records } = feed();
  const replica = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const task = replica.create('tupa.task', { title: 'created' });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  provider.push = async () => {
    entered.resolve();
    await release.promise;
    const clock = Date.now() + 1000 + '-000000-' + otherZone;
    records.push(task, {
      ...task,
      updatedAt: clock,
      deleted: true,
      clocks: { ...task.clocks, deleted: clock },
    });
    return { items: [task] };
  };
  const running = replica.sync();
  await entered.promise;
  expect(replica.sync()).toBe(running);
  const updated = replica.update(task.id, { title: 'more' });
  release.resolve();
  await running;
  expect(replica.status()).toEqual({ cursor: 4, pending: 1 });
  expect(replica.list()).toEqual([]);
  expect(replica.get(task.id)).toMatchObject({ payload: updated.payload, deleted: true });
});

it('follows multiple pages and bounds push batches and local query pages', async () => {
  const { provider, records, pushes } = feed();
  const replica = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const source = new OfflineReplica(sqliteDriver(open()), scope, provider);
  for (let i = 0; i < 35; i++) records.push(source.create('tupa.task', { title: String(i) }));
  for (let i = 0; i < 11; i++) replica.create('tupa.trip', { title: String(i) });
  provider.push = async (operations) => {
    pushes.push(operations);
    const items = operations.map((m) => replica.get(m.id)!);
    records.push(...items);
    return { items };
  };
  await replica.sync();
  expect(pushes.map((batch) => batch.length)).toEqual([10, 1]);
  expect(replica.status()).toEqual({ cursor: 92, pending: 0 });
  const tasks = replica.list({ type: 'tupa.task', limit: 30 });
  expect(tasks).toHaveLength(30);
  expect(replica.list({ type: 'tupa.task', after: tasks.at(-1)!.id })).toHaveLength(5);
});

it('retries on foreground timers, wakes for edits and stops without extra polling', async () => {
  vi.useFakeTimers();
  const { provider, records } = feed();
  const replica = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const task = replica.create('tupa.task', { title: 'first' });
  const onError = vi.fn();
  const pull = vi.spyOn(provider, 'pull');
  replica.start({ intervalMs: 500, onError });
  await vi.advanceTimersByTimeAsync(0);
  expect(onError).toHaveBeenCalledOnce();
  provider.push = async () => {
    records.push(task);
    return { items: [task] };
  };
  await vi.advanceTimersByTimeAsync(500);
  expect(replica.pending()).toEqual([]);
  const edited = replica.delete(task.id);
  provider.push = async () => {
    records.push(edited);
    return { items: [edited] };
  };
  await vi.advanceTimersByTimeAsync(0);
  expect(replica.pending()).toEqual([]);
  await replica.stop();
  pull.mockClear();
  await vi.advanceTimersByTimeAsync(1000);
  expect(pull).not.toHaveBeenCalled();
});

it('rolls back an attachment failure and never uploads paused or damaged bytes', async () => {
  const db = open();
  const { provider } = feed();
  const upload = vi.fn(async () => {});
  const replica = new OfflineReplica(sqliteDriver(db), scope, { ...provider, upload });
  const data = new TextEncoder().encode('document').buffer;
  await expect(
    replica.createWithAsset('tupa.file', { title: 'A', assetId: '0'.repeat(64) }, data),
  ).rejects.toThrow('hash_mismatch');
  db.exec(
    "CREATE TRIGGER fail_insert BEFORE INSERT ON tupa_pending_files_v1 BEGIN SELECT RAISE(ABORT,'no_space'); END;",
  );
  await expect(replica.createWithAsset('tupa.file', { title: 'A' }, data)).rejects.toThrow(
    'no_space',
  );
  expect(replica.pending()).toEqual([]);
  expect(replica.list()).toEqual([]);
  db.exec('DROP TRIGGER fail_insert');
  const record = await replica.createWithAsset('tupa.file', { title: 'A' }, data);
  replica.pauseRecord(record.id, [replica.pending()[0]!.op]);
  await replica.sync();
  expect(upload).not.toHaveBeenCalled();
  replica.resumeRecord(record.id);
  db.exec("UPDATE tupa_pending_files_v1 SET body=x'00'");
  await expect(replica.sync()).rejects.toThrow('asset_corrupt');
  expect(upload).not.toHaveBeenCalled();
  expect(replica.status().pending).toBe(1);
});

it('backfills new types across restarts without rewinding the committed cursor or replacing newer edits', async () => {
  const { provider, records } = feed();
  const upstream = new OfflineReplica(sqliteDriver(open()), scope, provider);
  const task = upstream.create('tupa.task', { title: 'before' });
  records.push(task);
  for (let i = 0; i < 102; i++)
    records.push(upstream.create('tupa.note', { title: 'note ' + i, content: '' }));
  records.push(upstream.update(task.id, { title: 'after' }));
  const db = sqliteDriver(open());
  const project = (...read: string[]) =>
    new OfflineReplica(db, scope, provider, undefined, { read, write: read });
  const narrow = project('tupa.task');
  await narrow.sync();
  expect(narrow.list().map((row) => row.payload.title)).toEqual(['after']);
  expect(db.all('SELECT type FROM tupa_docs_v1')).toEqual([{ type: 'tupa.task' }]);
  expect(narrow.status().cursor).toBe(208);
  const local = narrow.create('tupa.task', { title: 'draft' });
  const queued = narrow.pending();
  const expanded = project('tupa.note', 'tupa.task');
  expect(expanded.needsBackfill()).toBe(true);
  expect(() => narrow.update(local.id, { title: 'stale' })).toThrow('projection_changed');
  expect(await expanded.catchUp(1)).toMatchObject({ more: true, cursor: 208, pending: 1 });
  expect(expanded.get(task.id)?.payload.title).toBe('after');
  const again = project('tupa.task', 'tupa.note');
  const after = records.splice(100);
  await expect(again.catchUp()).rejects.toThrow('invalid_feed');
  expect(again.status().cursor).toBe(208);
  records.push(...after);
  expect(await again.catchUp()).toMatchObject({ more: false, cursor: 208, pending: 1 });
  expect(again.list({ type: 'tupa.note', limit: 200 })).toHaveLength(102);
  expect(again.pending()).toEqual(queued);
  expect(again.needsBackfill()).toBe(false);
});

it('narrows an old full cache atomically and never uploads excluded drafts or their bytes', async () => {
  const { provider, records, pushes } = feed();
  const upload = vi.fn(async () => {});
  provider.upload = upload;
  const upstream = new OfflineReplica(sqliteDriver(open()), scope, provider);
  records.push(upstream.create('tupa.note', { title: 'private', content: '' }));
  const db = sqliteDriver(open());
  const full = new OfflineReplica(db, scope, provider);
  await full.sync();
  await full.createWithAsset(
    'tupa.file',
    { title: 'source' },
    new TextEncoder().encode('ticket').buffer,
  );
  const pending = full.pending();
  const narrow = () =>
    new OfflineReplica(db, scope, provider, undefined, {
      read: ['tupa.task'],
      write: ['tupa.task'],
    });
  db.exec(
    "CREATE TRIGGER fail BEFORE DELETE ON tupa_docs_v1 BEGIN SELECT RAISE(ABORT,'disk full'); END;",
  );
  expect(narrow).toThrow('disk full');
  expect(db.all('SELECT * FROM tupa_selection_v1')).toEqual([]);
  expect(full.list()).toHaveLength(2);
  db.exec('DROP TRIGGER fail');
  const tasks = narrow();
  expect(() => full.list()).toThrow('projection_changed');
  expect(tasks.list()).toEqual([]);
  expect(tasks.get(pending[0]!.id)).toBeUndefined();
  const readOnly = new OfflineReplica(db, scope, provider, undefined, {
    read: ['tupa.task'],
    write: [],
  });
  expect(() => tasks.create('tupa.task', { title: 'old handle' })).toThrow('projection_changed');
  expect(() => readOnly.create('tupa.task', { title: 'blocked' })).toThrow('not_writable');
  narrow();
  await expect(tasks.sync()).rejects.toThrow('not_writable');
  expect(pushes).toHaveLength(0);
  expect(upload).not.toHaveBeenCalled();
  expect(tasks.pending()).toEqual(pending);
  expect(db.all('SELECT type FROM tupa_docs_v1')).toEqual([{ type: 'tupa.file' }]);
  expect(db.all('SELECT op FROM tupa_pending_files_v1')).toEqual([{ op: pending[0]!.op }]);
  const restored = new OfflineReplica(db, scope, provider, undefined, {
    read: ['tupa.file'],
    write: ['tupa.file'],
  });
  await expect(restored.sync()).rejects.toThrow('offline');
  expect(pushes[0]).toEqual(pending);
  expect(upload).toHaveBeenCalledTimes(1);
});
