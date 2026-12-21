import { mkdirSync, mkdtempSync, rmSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { ConnectorRunner } from '@tupa/sdk/connector';
import { sqliteDriver } from '@tupa/sdk/offline';
import { fixture } from './test-installation';
import { fileConnector } from './connector-files';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'maildir-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  for (const folder of ['cur', 'new', 'tmp']) mkdirSync(join(root, folder));
  function write(i: number, title = 'Letter ' + i) {
    writeFileSync(
      join(root, 'new', String(i).padStart(3, '0')),
      [
        'Message-ID: <m' + i + '@example.test>',
        'From: sender@example.test',
        'Subject: ' + title,
        'Content-Type: text/plain; charset=utf-8',
        '',
        'Hello',
      ].join('\r\n'),
    );
  }
  function open() {
    const db = new DatabaseSync(join(root, 'checkpoints.sqlite'));
    cleanups.push(() => {
      if (db.isOpen) db.close();
    });
    return db;
  }
  return { root, write, open };
}

it('resumes Maildir pages across restarts and previews only missing confirmed messages without writing', async () => {
  const { root, open, write } = setup();
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const factory = vi.spyOn(client, 'syncProvider');
  const adapter = fileConnector('maildir', root);
  const runner = (db: DatabaseSync) =>
    new ConnectorRunner(sqliteDriver(db), scope, client, 'inbox', adapter);
  for (let i = 1; i <= 19; i++) write(i);
  writeFileSync(join(root, 'tmp', 'unfinished'), 'no headers');
  const db = open();
  const first = runner(db);
  expect(await first.run({ maxWrites: 4 })).toMatchObject({ more: true, created: 4 });
  expect(await first.run()).toMatchObject({ more: true, created: 12, unchanged: 4 });
  db.close();
  const next = runner(open());
  expect(await next.run()).toEqual({
    created: 3,
    updated: 0,
    unchanged: 0,
    stale: 0,
    conflicts: [],
  });
  const messages = (await client.zoneRecords(zoneId)).items;
  expect(messages).toHaveLength(19);
  renameSync(join(root, 'new', '001'), join(root, 'cur', '001:2,S'));
  renameSync(join(root, 'new', '002'), join(root, 'tmp', 'removed'));
  const provider = factory.mock.results.at(-1)!.value;
  const push = vi.spyOn(provider, 'push');
  const target = vi.spyOn(provider, 'connectorTarget');
  let after = '';
  const missing = [];
  do {
    const preview = await next.previewMissing({ after, limit: 5 });
    missing.push(...preview.missing);
    after = preview.next ?? '';
  } while (after);
  const omitted = messages.find((message) => message.payload.subject === 'Letter 2')!;
  expect(missing).toEqual([{ id: omitted.id, source: omitted.source }]);
  expect(push).not.toHaveBeenCalled();
  expect(target).not.toHaveBeenCalled();
  expect((await client.get(omitted.id)).deleted).toBe(false);
  expect(await next.run()).toMatchObject({ unchanged: 16, more: true });
  write(19, 'Changed');
  const conflict = await next.run();
  expect(conflict.conflicts[0]?.reason).toBe('ambiguous');
  const review = await next.review(conflict.conflicts[0]!.source);
  expect(review.current.payload.subject).toBe('Letter 19');
  expect(review.proposed.subject).toBe('Changed');
  expect(push).not.toHaveBeenCalled();
});

it('does not advance a failed page, follow links or treat tmp as mail', async () => {
  const { root, write, open } = setup();
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const runner = new ConnectorRunner(
    sqliteDriver(open()),
    { origin: platform.origin, accountId, zoneId },
    client,
    'mail',
    fileConnector('maildir', root),
  );
  for (let i = 1; i <= 16; i++) write(i);
  writeFileSync(join(root, 'new', '017'), 'incomplete');
  expect(await runner.run()).toMatchObject({ created: 16, more: true });
  await expect(runner.run()).rejects.toThrow('missing_sender');
  write(17);
  expect(await runner.run()).toMatchObject({ created: 1, unchanged: 0 });
  symlinkSync(join(root, 'new', '017'), join(root, 'cur', '018'));
  await expect(runner.previewMissing()).rejects.toThrow('invalid_source_file');
  expect(runner.status()).toEqual({ confirmed: 17, pending: 0, blocked: 0 });
});
