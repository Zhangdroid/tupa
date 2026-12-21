/// <reference types="node" />
import { serve } from '@hono/node-server';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../server/runtime/test-installation';
import { ConnectorRunner, icsConnector } from './connector';
import { TupaClient } from './index';
import { sqliteDriver } from './offline';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

function database(path = ':memory:') {
  const db = new DatabaseSync(path);
  cleanups.push(() => {
    if (db.isOpen) db.close();
  });
  return db;
}

async function install() {
  const { app, client: owner } = await fixture();
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  cleanups.push(async () => {
    server.close();
    await once(server, 'close');
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('missing_listener');
  const origin = 'http://127.0.0.1:' + address.port;
  const transport = vi.fn(fetch);
  const client = new TupaClient(origin, owner.credentials, transport);
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin, accountId, zoneId };
  return { client, scope, transport };
}

function event(uid: string, title: string, sequence = 0, fields: string[] = []) {
  return [
    'BEGIN:VEVENT',
    'UID:' + uid,
    'SEQUENCE:' + sequence,
    'DTSTART:20270201T100000Z',
    'SUMMARY:' + title,
    ...fields,
    'END:VEVENT',
  ].join('\r\n');
}
function calendar(...events: string[]) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n');
}

it('reopens a local calendar, skips identical snapshots and applies only newer entries without deleting omissions', async () => {
  const { client, scope, transport } = await install();
  const root = mkdtempSync(join(tmpdir(), 'connector-'));
  cleanups.push(() => rmSync(root, { force: true, recursive: true }));
  const file = join(root, 'events.ics');
  const path = join(root, 'checkpoints.sqlite');
  const adapter = icsConnector(() => readFile(file, 'utf8'));
  const open = (db: DatabaseSync) =>
    new ConnectorRunner(sqliteDriver(db), scope, client, 'calendar', adapter);
  const first = event('train', 'Express', 1, [
    'DESCRIPTION:Railway',
    'BEGIN:VALARM',
    'DESCRIPTION:Alarm',
    'END:VALARM',
  ]);
  const other = event('bus', 'Bus');
  writeFileSync(file, calendar(first, other));
  const db = database(path);
  const runner = open(db);
  const running = runner.run();
  expect(runner.run()).toBe(running);
  expect(await running).toMatchObject({ created: 2, conflicts: [] });
  const records = (await client.zoneRecords(scope.zoneId)).items;
  const train = records.find((record) => record.payload.title === 'Express')!;
  expect(train.payload.description).toEqual('Railway');
  db.close();
  const reopened = open(database(path));
  expect(reopened.status()).toEqual({ confirmed: 2, pending: 0, blocked: 0 });
  transport.mockClear();
  writeFileSync(file, calendar(other, first));
  expect(await reopened.run()).toMatchObject({ unchanged: 2 });
  expect(transport).not.toHaveBeenCalled();
  writeFileSync(file, calendar(event('train', 'Delayed', 2, ['STATUS:CANCELLED'])));
  expect(await reopened.run()).toMatchObject({ updated: 1 });
  const next = await client.get(train.id);
  expect(next.payload.title).toBe('Delayed');
  expect(next.payload.description).toBeUndefined();
  expect(next.payload.status).toBe('CANCELLED');
  expect(next.deleted).toBe(false);
  expect((await client.zoneRecords(scope.zoneId)).items).toHaveLength(2);
  writeFileSync(file, calendar(first));
  expect(await reopened.run()).toMatchObject({ stale: 1 });
  writeFileSync(file, calendar(event('train', 'Ambiguous', 2)));
  expect((await reopened.run()).conflicts[0]?.reason).toBe('ambiguous');
  expect(await client.get(train.id)).toEqual(next);
});

it('recovers a committed response lost mid-snapshot with the original operation, then applies a newer source', async () => {
  const { client, scope } = await install();
  const db = sqliteDriver(database());
  const sent: string[] = [];
  const interrupted = new TupaClient(scope.origin, client.credentials, async (url, init) => {
    const result = await fetch(url, init);
    if (init?.method === 'POST') {
      if (typeof init.body !== 'string') throw Error('unexpected_body');
      sent.push(init.body);
      if (sent.length === 2) {
        await result.text();
        throw Error('lost_response');
      }
    }
    return result;
  });
  let text = calendar(event('one', 'First'), event('two', 'Second'));
  const open = () =>
    new ConnectorRunner(
      db,
      scope,
      interrupted,
      'calendar',
      icsConnector(async () => text),
    );
  const original = open();
  await expect(original.run()).rejects.toThrow('lost_response');
  expect(original.status()).toEqual({ confirmed: 1, pending: 1, blocked: 0 });
  text = calendar(event('two', 'Revised', 1));
  const retry = open();
  expect(await retry.run()).toMatchObject({ created: 1, updated: 1 });
  expect(sent[2]).toEqual(sent[1]);
  expect(retry.status()).toEqual({ confirmed: 2, pending: 0, blocked: 0 });
  const items = (await client.zoneRecords(scope.zoneId)).items;
  expect(items).toHaveLength(2);
  const revised = items.find((r) => r.payload.title === 'Revised')!;
  expect((await client.history(revised.id)).items).toHaveLength(2);
});

it('reports changed or deleted targets and still syncs independent events', async () => {
  const { client, scope } = await install();
  const db = sqliteDriver(database());
  let snapshot = calendar(event('a', 'First'), event('b', 'Second'));
  const runner = new ConnectorRunner(
    db,
    scope,
    client,
    'events',
    icsConnector(async () => snapshot),
  );
  await runner.run();
  const [a, b] = (await client.zoneRecords(scope.zoneId)).items;
  const edit = await client.update(a!.id, { title: 'Manual' });
  const deleted = await client.delete(b!.id);
  snapshot = calendar(event('a', 'Changed', 2), event('b', 'Changed', 2), event('c', 'New'));
  const report = await runner.run();
  expect(report.conflicts.map((c) => c.reason)).toEqual(['edited', 'edited']);
  expect(report.created).toBe(1);
  expect(await client.get(a!.id)).toEqual(edit);
  expect(await client.get(b!.id)).toEqual(deleted);
  expect(runner.status()).toEqual({ confirmed: 3, pending: 0, blocked: 2 });
  expect((await runner.run()).conflicts).toEqual(report.conflicts);
});

it('isolates source IDs, accounts and zones and refuses to adopt an existing source after checkpoint loss', async () => {
  const { scope, client } = await install();
  const driver = sqliteDriver(database());
  const adapter = icsConnector(async () => calendar(event('same', 'Title')));
  const first = new ConnectorRunner(driver, scope, client, 'a', adapter);
  await first.run();
  const other = new ConnectorRunner(driver, scope, client, 'b', adapter);
  expect((await other.run()).created).toBe(1);
  expect((await client.zoneRecords(scope.zoneId)).items).toHaveLength(2);
  const zoneId = (await client.createZone('Second')).id;
  expect(
    (await new ConnectorRunner(driver, { ...scope, zoneId }, client, 'a', adapter).run()).created,
  ).toBe(1);
  const wrong = new ConnectorRunner(driver, { ...scope, accountId: 'other' }, client, 'a', adapter);
  expect(wrong.status().confirmed).toBe(0);
  await expect(wrong.run()).rejects.toThrow('account_mismatch');
  expect(
    () => new ConnectorRunner(driver, { ...scope, grantId: 'guest' }, client, 'a', adapter),
  ).toThrow('invalid_connector_scope');
  const lost = new ConnectorRunner(sqliteDriver(database()), scope, client, 'a', adapter);
  expect((await lost.run()).conflicts[0]?.reason).toBe('duplicate');
  expect((await client.zoneRecords(scope.zoneId)).items).toHaveLength(2);
});

it('validates the entire snapshot before any write', async () => {
  const { scope, client, transport } = await install();
  transport.mockClear();
  const driver = sqliteDriver(database());
  const valid = event('one', 'One');
  for (const bad of [
    valid,
    event('two', 'Broken', 0, ['RRULE:FREQ=DAILY']),
    event('two', 'Broken', 0, ['DESCRIPTION:' + 'x'.repeat(131072)]),
    event('two', 'Broken').replace('20270201', '20270231'),
    event('two', 'Broken').replace('UID:two', ''),
    event('two', 'Broken').replace('T100000Z', 'T100000'),
    event('two', 'Broken').replace('DTSTART', 'DTSTART;TZID=Europe/Berlin'),
  ]) {
    const runner = new ConnectorRunner(
      driver,
      scope,
      client,
      'calendar',
      icsConnector(async () => calendar(valid, bad)),
    );
    await expect(runner.run()).rejects.toThrow();
    expect(runner.status()).toEqual({ confirmed: 0, pending: 0, blocked: 0 });
  }
  expect(transport).not.toHaveBeenCalled();
});

it('protects a concurrent field addition even when its lower clock leaves updatedAt unchanged', async () => {
  const { scope, client } = await install();
  let text = calendar(event('shared', 'Summary'));
  const runner = new ConnectorRunner(
    sqliteDriver(database()),
    scope,
    client,
    'calendar',
    icsConnector(async () => text),
  );
  await runner.run();
  const [original] = (await client.zoneRecords(scope.zoneId)).items;
  const { items } = await client.push([
    {
      op: '01900000-0000-7000-8000-000000000001',
      id: original!.id,
      patch: { memo: 'Personal note' },
      clock: '1000000000000-000000-01900000-0000-7000-8000-000000000002',
    },
  ]);
  expect(items[0]!.updatedAt).toBe(original!.updatedAt);
  text = calendar(event('shared', 'External change', 1));
  expect((await runner.run()).conflicts[0]?.reason).toBe('edited');
  expect(await client.get(original!.id)).toEqual(items[0]);
});
