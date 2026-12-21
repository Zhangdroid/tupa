import { expect, it } from 'vite-plus/test';
import { TupaClient } from '@tupa/sdk';
import { policyEvidence, resolveGrantedEvidence } from './evidence';
import { fixture } from '../runtime/test-installation';
import type { Arg } from '../core/platform';

async function example() {
  const context = await fixture();
  const { client, transport } = context;
  const record = await client.create('tupa.booking', {
    title: 'Secret hotel',
    start: '2026-12-21T10:12:00+03:00',
    confirmationId: 'Private',
  });
  const grant = await client.createAppGrant({
    appId: 'example.trips',
    zoneId: record.zoneId,
    policy: { kind: 'event.time', recordTypes: ['tupa.booking'] },
  });
  const reader = new TupaClient('https://example.test', { accessToken: grant.token }, transport);
  return { ...context, record, grant, reader };
}

it('serves only the current indexed revision and never follows an unapproved source type', async () => {
  const { client, record, reader } = await example();
  expect((await reader.listEvidence()).items).toEqual([]);
  await client.processMemory();
  const hit = (await client.searchMemory({ q: 'hotel' })).items[0]!;
  const time = hit.evidence!.find((item) => item.ref.kind === 'event.time')!;
  expect(await reader.listEvidence()).toEqual({ version: 1, items: [time] });
  await client.update(record.id, { start: '2026-12-21T15:12:00Z' });
  expect((await reader.listEvidence()).items).toEqual([]);
  await client.processMemory();
  const revised = (await reader.listEvidence()).items[0]!;
  expect(revised.value).toBe('2026-12-21T15:12:00.000Z');
  expect(revised.ref.revision).not.toBe(time.ref.revision);
  await client.create('tupa.email', {
    subject: 'Rescheduled',
    from: 'host@example.test',
    confirmationId: 'Private',
    sentAt: '2099-01-01T00:00:00Z',
    start: '2099-01-02T00:00:00Z',
  });
  await client.processMemory();
  expect((await reader.listEvidence()).items).toEqual([]);
});

it('fails closed when a policy is revoked during a read', async () => {
  const { client, grant, platform, reader } = await example();
  await client.processMemory();
  const all = platform.db.all.bind(platform.db);
  platform.db.all = async <T>(sql: string, ...args: Arg[]) => {
    const rows = await all<T>(sql, ...args);
    if (sql.includes('JOIN memory_docs')) {
      platform.db.all = all;
      await client.revokeAppGrant(grant.id);
    }
    return rows;
  };
  await expect(reader.listEvidence()).rejects.toMatchObject({ status: 401 });
});

it('limits the page size, uses the last visible record as cursor and honors expiry', async () => {
  const { client, grant, platform, reader } = await example();
  for (let i = 0; i < 20; i++) {
    await client.create('tupa.booking', { title: 'Private', start: '2026-12-21T00:00:00Z' });
  }
  for (let i = 0; i < 3; i++) await client.processMemory(10);
  const first = await reader.listEvidence();
  expect(first.items).toHaveLength(20);
  expect(first.next).toBe(first.items[19]!.ref.recordId);
  const last = await reader.listEvidence({ after: first.next!, limit: 1 });
  expect(last.items).toHaveLength(1);
  expect(last.next).toBeUndefined();
  const ids = [...first.items, ...last.items].map((item) => item.ref.recordId);
  expect(ids).toEqual([...new Set(ids)].sort());
  await platform.db.run('UPDATE sessions SET expires=0 WHERE device=?', grant.id);
  await expect(reader.listEvidence({ after: first.next! })).rejects.toMatchObject({ status: 401 });
});

it('checks the exact selection and live policy when resolving a single reference', async () => {
  const {
    client,
    platform: { db },
  } = await fixture();
  const book = await client.create('tupa.book', { title: 'Atlas', author: 'Private' });
  const second = await client.create('tupa.book', { title: 'Museum' });
  const task = await client.create('tupa.task', { title: 'Private', done: false });
  const base = { zoneId: book.zoneId, appId: 'example.books' };
  const books = await client.createAppGrant({
    ...base,
    policy: { kind: 'book.title', recordTypes: ['tupa.book'] },
  });
  const results = await policyEvidence(
    db,
    book.zoneId,
    { kind: 'book.title', recordTypes: ['tupa.book'] },
    20,
  );
  const chosen = results.items.find((item) => item.ref.recordId === book.id)!;
  const other = results.items.find((item) => item.ref.recordId === second.id)!;
  const fixed = await client.createAppGrant({ ...base, sources: [chosen.ref] });
  const flag = (
    await policyEvidence(db, task.zoneId, { kind: 'task.done', recordTypes: ['tupa.task'] }, 1)
  ).items[0]!;
  expect(flag.value).toBe('false');
  expect(await resolveGrantedEvidence(db, books, flag.ref)).toBeUndefined();
  expect(await resolveGrantedEvidence(db, fixed, other.ref)).toBeUndefined();
  expect(await resolveGrantedEvidence(db, books, other.ref)).toEqual(other);
  for (const grant of [fixed, books]) {
    expect(await resolveGrantedEvidence(db, grant, chosen.ref)).toEqual(chosen);
    for (const change of [
      { anchor: 'payload.author' },
      { digest: '0'.repeat(64) },
      { zoneId: book.id },
    ]) {
      expect(await resolveGrantedEvidence(db, grant, { ...chosen.ref, ...change })).toBeUndefined();
    }
  }
  await client.update(book.id, { author: 'Another' });
  expect(await resolveGrantedEvidence(db, fixed, chosen.ref)).toBeUndefined();
  expect(await resolveGrantedEvidence(db, books, chosen.ref)).toBeUndefined();
  await client.delete(second.id);
  expect(await resolveGrantedEvidence(db, books, other.ref)).toBeUndefined();
});

it('rejects references to valid times of another type or inferred from text', async () => {
  const {
    client,
    grant,
    platform: { db },
    record,
  } = await example();
  await client.create('tupa.event', { title: 'Concert', start: '2027-07-01T00:00:00Z' });
  await client.create('tupa.booking', { title: 'Dinner reservation on March 2, 2027 at 7 PM' });
  await client.processMemory(10);
  const allowed = (
    await policyEvidence(
      db,
      record.zoneId,
      { kind: 'event.time', recordTypes: ['tupa.booking'] },
      10,
    )
  ).items[0]!;
  expect(await resolveGrantedEvidence(db, grant, allowed.ref)).toEqual(allowed);
  for (const q of ['Concert', 'Dinner']) {
    const hit = (await client.searchMemory({ q })).items[0]!;
    const time = hit.evidence!.find((item) => item.ref.kind === 'event.time')!;
    expect(await resolveGrantedEvidence(db, grant, time.ref)).toBeUndefined();
  }
});
