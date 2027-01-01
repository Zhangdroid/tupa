/// <reference types="node" />
import { serve } from '@hono/node-server';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { ConnectorRunner, icsConnector, tableConnector, type TableMapping } from './connector';
import { fileConnector } from '../../../../server/runtime/connector-files';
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

it('reviews exact source and cloud revisions, preserves a hold across restart and keeps user-only fields', async () => {
  const { scope, client } = await install();
  const db = sqliteDriver(database());
  let text = calendar(event('work', 'Appointment'));
  const open = () =>
    new ConnectorRunner(
      db,
      scope,
      client,
      'calendar',
      icsConnector(async () => text),
    );
  const runner = open();
  await runner.run();
  const [task] = (await client.zoneRecords(scope.zoneId)).items;
  await client.update(task!.id, { title: 'Owner', memo: 'private' });
  text = calendar(event('work', 'External', 1));
  const { source } = (await runner.run()).conflicts[0]!;
  const shown = await runner.review(source);
  expect(shown.current.payload.title).toBe('Owner');
  expect(shown.proposed.title).toBe('External');
  text = calendar(event('work', 'External two', 2));
  await expect(runner.resolve(shown, 'use-source')).rejects.toThrow('review_changed');
  const shownAgain = await runner.review(source);
  await client.update(task!.id, { memo: 'still private' });
  await expect(runner.resolve(shownAgain, 'use-source')).rejects.toThrow('review_changed');
  await runner.resolve(await runner.review(source), 'keep-cloud');
  const reopened = open();
  expect(reopened.holds()).toEqual([{ source, reason: 'ignored' }]);
  text = calendar(event('work', 'External three', 3));
  expect(await reopened.run()).toMatchObject({ ignored: 1, updated: 0, conflicts: [] });
  expect((await client.get(task!.id)).payload.title).toBe('Owner');
  const resumed = await reopened.review(source);
  await reopened.resolve(resumed, 'use-source');
  expect((await client.get(task!.id)).payload).toMatchObject({
    title: 'External three',
    memo: 'still private',
  });
  expect(reopened.holds()).toEqual([]);
  expect((await reopened.run()).unchanged).toBe(1);
  await client.delete(task!.id);
  text = calendar(event('work', 'Another', 4));
  await reopened.run();
  await expect(reopened.resolve(await reopened.review(source), 'use-source')).rejects.toThrow(
    'record_deleted',
  );
  expect((await client.get(task!.id)).deleted).toBe(true);
});

it('adopts a reviewed duplicate without a redundant write and replays a lost resolution receipt', async () => {
  const { scope, client } = await install();
  let text = calendar(event('same', 'Meeting', 1));
  const adapter = icsConnector(async () => text);
  await new ConnectorRunner(sqliteDriver(database()), scope, client, 'calendar', adapter).run();
  const db = sqliteDriver(database());
  const runner = new ConnectorRunner(db, scope, client, 'calendar', adapter);
  const { source } = (await runner.run()).conflicts[0]!;
  const duplicate = await runner.review(source);
  expect(duplicate.reason).toBe('duplicate');
  await runner.resolve(duplicate, 'use-source');
  const id = duplicate.current.id;
  expect((await client.history(id)).items).toHaveLength(1);
  text = calendar(event('same', 'Ambiguous', 1));
  expect((await runner.run()).conflicts[0]?.reason).toBe('ambiguous');
  const broken = new TupaClient(scope.origin, client.credentials, async (url, init) => {
    const result = await fetch(url, init);
    if (init?.method === 'POST' && result.ok) {
      await result.body?.cancel();
      throw Error('lost_resolution_receipt');
    }
    return result;
  });
  const retry = new ConnectorRunner(db, scope, broken, 'calendar', adapter);
  await expect(retry.resolve(await retry.review(source), 'use-source')).rejects.toThrow(
    'lost_resolution_receipt',
  );
  expect(runner.status().pending).toBe(1);
  await runner.run();
  expect((await client.history(id)).items).toHaveLength(2);
  expect((await client.get(id)).payload.title).toBe('Ambiguous');
});

it('reads UTF-8 CSV with quoted newlines, maps only selected fields and resumes bounded runs after reordering', async () => {
  const { scope, client } = await install();
  const root = mkdtempSync(join(tmpdir(), 'connector-csv-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'tasks.csv');
  const state = join(root, 'checkpoints.sqlite');
  const mapping: TableMapping = {
    type: 'tupa.task',
    key: 'id',
    revision: 'version',
    fields: {
      title: 'name',
      done: { column: 'complete', as: 'boolean' },
      rank: { column: 'rank', as: 'number' },
      memo: { column: 'memo', omitEmpty: true },
    },
  };
  const header = '\uFEFFid,version,name,complete,rank,memo,private';
  const rows = [
    'a,2,"Kyoto, ""day 1""",true,1,"line 1\r\nline 2",secret',
    'b,3,東京,false,2,,secret',
    'c,4,Paris,false,3,,secret',
  ];
  const save = () => writeFileSync(path, [header, ...rows].join('\r\n'));
  const open = (db: DatabaseSync) =>
    new ConnectorRunner(
      sqliteDriver(db),
      scope,
      client,
      'file',
      fileConnector('csv', path, mapping),
    );
  save();
  const first = database(state);
  expect(await open(first).run({ maxWrites: 1 })).toMatchObject({ created: 1, more: true });
  first.close();
  rows.reverse();
  save();
  const db = database(state);
  const replica = open(db);
  expect(await replica.run({ maxWrites: 2 })).toMatchObject({ created: 2, unchanged: 1 });
  const records = (await client.zoneRecords(scope.zoneId)).items;
  const kyoto = records.find((r) => r.payload.rank === 1)!;
  expect(kyoto.payload).toEqual({
    title: 'Kyoto, "day 1"',
    done: true,
    rank: 1,
    memo: 'line 1\r\nline 2',
  });
  rows[2] = 'a,10,Kyoto,false,1,,secret';
  save();
  expect((await replica.run()).updated).toBe(1);
  expect((await client.get(kyoto.id)).payload).toEqual({ title: 'Kyoto', done: false, rank: 1 });
  rows[2] = 'a,9,Stale,false,1,,secret';
  save();
  expect((await replica.run()).stale).toBe(1);
  expect(
    () =>
      new ConnectorRunner(
        sqliteDriver(db),
        scope,
        client,
        'file',
        fileConnector('csv', path, { ...mapping, fields: { title: 'private' } }),
      ),
  ).toThrow('connector_mapping_changed');
});

it('uses canonical JSON payloads and rejects malformed tables before writing', async () => {
  const { scope, client, transport } = await install();
  let text = '[{"uid":"a","title":"A","content":"item","metadata":{"b":2,"a":1},"extra":"hidden"}]';
  const adapter = tableConnector('json', async () => text, {
    type: 'tupa.note',
    key: 'uid',
    fields: {
      title: 'title',
      content: 'content',
      meta: { column: 'metadata', as: 'json' },
    },
  });
  const runner = new ConnectorRunner(sqliteDriver(database()), scope, client, 'json', adapter);
  await runner.run();
  expect((await client.zoneRecords(scope.zoneId)).items[0]?.payload).toEqual({
    title: 'A',
    content: 'item',
    meta: { a: 1, b: 2 },
  });
  transport.mockClear();
  text = text.replace('"b":2,"a":1', '"a":1,"b":2');
  expect((await runner.run()).unchanged).toBe(1);
  for (const invalid of [
    'uid,title,title\na,b,c',
    'uid,title,content\na,b,c\nd,e',
    'uid,title,content\na,"title"x,c',
    'uid,title,content\na,b,"unclosed',
    'uid,title,content\na,b,c\na,d,e',
  ]) {
    const bad = tableConnector('csv', async () => invalid);
    await expect(
      new ConnectorRunner(sqliteDriver(database()), scope, client, 'bad', bad).run(),
    ).rejects.toThrow();
  }
  expect(transport).not.toHaveBeenCalled();
});
