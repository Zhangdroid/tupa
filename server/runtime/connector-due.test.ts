import { mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, it, expect, vi } from 'vite-plus/test';
import { CloudError } from '@tupa/sdk';
import { ConnectorRunner } from '@tupa/sdk/connector';
import { sqliteDriver } from '@tupa/sdk/offline';
import { fixture } from './test-installation';
import { fileConnector } from './connector-files';
import { scanInterval, scanWhenDue } from './connector-schedule';

const close: Array<() => void> = [];
afterEach(() => {
  vi.useRealTimers();
  while (close.length) close.pop()!();
});
function storage() {
  const root = mkdtempSync(join(tmpdir(), 'due-'));
  close.push(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'notes');
  mkdirSync(path);
  function open() {
    const db = new DatabaseSync(join(root, 'state.sqlite'));
    close.push(() => {
      if (db.isOpen) db.close();
    });
    return db;
  }
  return { path, open };
}

const settings = {
  origin: 'https://example.test',
  accountId: 'owner',
  zoneId: 'zone',
  source: 'private-source',
  kind: 'markdown.v1',
  type: 'tupa.note',
  interval: 10000,
  resume: false,
};
const signal = new AbortController().signal;
const report = { created: 1, updated: 0, stale: 0, unchanged: 0, conflicts: [] };

it('persists delays, isolates profiles, pauses permanent failures and resumes only explicitly', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  expect(scanInterval(['--due', '60'])).toBe(60000);
  expect(scanInterval(['--resume', '60'])).toBe(60000);
  expect(() => scanInterval(['--due', '1'])).toThrow('invalid_interval');
  const { open } = storage();
  const first = open();
  const fail = vi.fn(async () => {
    throw new CloudError(503, 'private-error');
  });
  expect(await scanWhenDue(first, settings, signal, fail)).toEqual({
    exit: 1,
    summary: { failures: 1, nextInMs: 20000 },
  });
  first.close();
  const db = open();
  expect(await scanWhenDue(db, settings, signal, fail)).toEqual({
    exit: 0,
    summary: { skipped: true, nextInMs: 20000 },
  });
  expect(fail).toHaveBeenCalledTimes(1);
  for (const field of ['accountId', 'zoneId', 'source', 'origin', 'kind', 'type']) {
    const other = {
      ...settings,
      [field]: field === 'origin' ? 'https://different.test' : 'another',
    };
    expect((await scanWhenDue(db, other, signal, async () => report)).summary.created).toBe(1);
  }
  vi.setSystemTime(Date.now() + 20000);
  expect((await scanWhenDue(db, settings, signal, fail)).summary).toEqual({
    failures: 2,
    nextInMs: 40000,
  });
  vi.setSystemTime(Date.now() + 40000);
  const denied = await scanWhenDue(db, settings, signal, async () => {
    throw new CloudError(403, 'private-error');
  });
  expect(denied.summary.paused).toBe(true);
  expect((await scanWhenDue(db, settings, signal, fail)).summary).toEqual({
    paused: true,
    skipped: true,
  });
  expect(fail).toHaveBeenCalledTimes(2);
  expect(
    (await scanWhenDue(db, { ...settings, resume: true }, signal, async () => report)).summary
      .created,
  ).toBe(1);
  expect(JSON.stringify(db.prepare('SELECT * FROM connector_schedule_v1').all())).not.toContain(
    'private',
  );
  vi.setSystemTime(Date.now() - 1);
  expect((await scanWhenDue(db, settings, signal, fail)).summary.failures).toBe(1);
});

it('leaves an interrupted scan eligible and bounds repeated failures', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const db = storage().open();
  const controller = new AbortController();
  const stop = await scanWhenDue(db, settings, controller.signal, async () => {
    controller.abort();
    return report;
  });
  expect(stop.summary).toEqual({ interrupted: true });
  for (let n = 1; n <= 6; n++) {
    const failure = await scanWhenDue(db, settings, signal, async () => {
      throw new TypeError('offline');
    });
    expect(failure.summary.failures).toBe(n);
    if (n === 6) expect(failure.summary.paused).toBe(true);
    vi.setSystemTime(Date.now() + 300000);
  }
});

it('resumes a lost acknowledgment and bounded Markdown pages across process wakes without inferring deletes', async () => {
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const config = { ...settings, ...scope };
  const { open, path } = storage();
  for (let n = 1; n <= 18; n++)
    writeFileSync(join(path, String(n).padStart(2, '0') + '.md'), '# Note ' + n);
  const adapter = fileConnector('markdown', path, undefined, true);
  const provider = client.syncProvider(scope);
  const push = vi.fn(provider.push.bind(provider));
  let interrupted = true;
  function tick(resume = false) {
    const db = open();
    const runner = new ConnectorRunner(
      sqliteDriver(db),
      scope,
      {
        syncProvider: () => ({
          ...provider,
          async push(batch) {
            const receipt = await push(batch);
            if (interrupted) {
              interrupted = false;
              throw new TypeError('lost');
            }
            return receipt;
          },
        }),
      },
      settings.source,
      adapter,
    );
    return scanWhenDue(db, { ...config, resume }, signal, () =>
      runner.run({ maxWrites: 10 }),
    ).finally(() => db.close());
  }
  expect((await tick()).summary.failures).toBe(1);
  expect((await tick()).summary.skipped).toBe(true);
  expect((await tick(true)).summary).toMatchObject({ created: 10, more: true, nextInMs: 0 });
  expect(push.mock.calls[0]).toEqual(push.mock.calls[1]);
  expect((await tick()).summary).toMatchObject({ created: 6, more: true, nextInMs: 0 });
  expect((await tick()).summary).toMatchObject({ created: 2, nextInMs: 10000 });
  expect((await client.zoneRecords(zoneId)).items).toHaveLength(18);
  renameSync(path, path + '-away');
  expect((await tick(true)).summary).toEqual({ failures: 1, nextInMs: 20000 });
  mkdirSync(path);
  expect((await tick(true)).summary.created).toBe(0);
  expect((await client.zoneRecords(zoneId)).items).toHaveLength(18);
  expect(push).toHaveBeenCalledTimes(19);
});
