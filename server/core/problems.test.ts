import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProblemReport } from '@tupa/schemas/problems';
import type { CloudError } from '@tupa/sdk';
import { TupaClient } from '@tupa/sdk';
import { expect, it, vi } from 'vite-plus/test';
import { watchCrashes } from '../runtime/crashes';
import { fixture } from '../runtime/test-installation';
import { keepProblems, serverReport } from './problems';

const report = (change: Partial<ProblemReport> = {}): ProblemReport => ({
  app: 'trip',
  platform: 'web',
  version: '2026-12-23 31e02bb6',
  system: 'Chrome 143, Mac',
  kind: 'error',
  name: 'TypeError',
  message: 'Cannot read properties of undefined',
  frames: ['apps/trip/web/ui/plan/sight.tsx:120:8'],
  at: Date.now(),
  count: 1,
  ...change,
});
const status = (work: Promise<unknown>) =>
  work.then(
    () => 200,
    (error: unknown) => (error as CloudError).status,
  );

it('counts the same problem together, and shows it as it was the last time', async () => {
  const { client } = await fixture();
  const at = Date.now();
  await client.reportProblems([report({ at: at - 5000, count: 2 }), report({ kind: 'crash' })]);
  await client.reportProblems([report({ at, version: '2026-12-24 aaaaaaaa' })]);
  // A phone that was away for a week does not bring the old version back.
  await client.reportProblems([report({ at: at - 9000, version: 'old' })]);
  const { items } = await client.problems();
  expect(items).toHaveLength(2);
  expect(items.find(({ report }) => report.kind === 'error')).toMatchObject({
    count: 4,
    firstAt: at - 9000,
    lastAt: at,
    report: { version: '2026-12-24 aaaaaaaa' },
  });
  for (const { id } of items) await client.forgetProblem(id);
  expect((await client.problems()).items).toEqual([]);
});

it('lets every account report, and only the administrator read', async () => {
  const { client, platform, transport } = await fixture();
  const guest = new TupaClient(platform.origin, undefined, transport);
  expect(await status(guest.reportProblems([report()]))).toBe(401);
  await guest.register('guest@example.test', 'only a disposable fixture');
  await guest.reportProblems([report()]);
  expect(await status(guest.problems())).toBe(403);
  const { id } = (await client.problems()).items[0]!;
  expect(await status(guest.forgetProblem(id))).toBe(403);
  expect(await status(guest.reportProblems([report({ app: 'server' })]))).toBe(400);
  for (let i = 0; i < 12; i++) await guest.reportProblems([report()]).catch(() => {});
  expect(await status(guest.reportProblems([report()]))).toBe(429);
});

it('takes no text that a person could have written', async () => {
  const { client, post } = await fixture();
  for (const bad of [
    { message: 'Unexpected token in "Dinner with Mia"' },
    { frames: ['https://home.example/trip/?token=abc%20d'] },
    { frames: ['晚饭'] },
    { name: 'mia@example.test' },
    { note: 'more' },
  ])
    await expect(post('me/problems', { items: [{ ...report(), ...bad }] })).rejects.toThrow();
  expect((await client.problems()).items).toEqual([]);
});

it('keeps the list short', async () => {
  const { client, platform } = await fixture();
  const old = report({ app: 'old', at: Date.now() - 1000 });
  await keepProblems(platform.db, [old]);
  const many = Array.from({ length: 205 }, (_, i) => report({ frames: [`a.ts:${i}:1`] }));
  await keepProblems(platform.db, many);
  const { items } = await client.problems();
  expect(items).toHaveLength(200);
  expect(items.some((one) => one.report.app === 'old')).toBe(false);
});

it('writes down what fails in the server, without what it was about', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { client, platform } = await fixture();
  const all = platform.db.all.bind(platform.db);
  platform.db.all = async (sql: string, ...args) => {
    if (sql.includes('FROM changes')) throw TypeError(`cannot find Mia in /home/dana/tupa`);
    return all(sql, ...args);
  };
  for (let i = 0; i < 3; i++)
    expect(await status(client.history('01980000-0000-7000-8000-000000000001'))).toBe(500);
  log.mockRestore();
  await vi.waitFor(async () => expect((await client.problems()).items).toHaveLength(1));
  const { report: found, count } = (await client.problems()).items[0]!;
  // The next two wait, so that a request in a loop does not write each time.
  expect(count).toBe(1);
  expect(found).toMatchObject({ app: 'server', name: 'TypeError', message: null });
  expect(found.frames.at(-1)).toBe('GET /v1/records/:id/history');
  expect(found.frames[0]).toContain('problems.test.ts:');
  expect(JSON.stringify(found)).not.toMatch(/Mia|dana|0198/);
});

it('still answers when the problem cannot be written down', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { client, platform } = await fixture();
  const { batch } = platform.db;
  platform.db.all = async () => {
    throw Error('D1_ERROR: private');
  };
  platform.db.batch = async () => {
    throw Error('D1_ERROR: private');
  };
  expect(await status(client.problems())).toBe(500);
  expect(log).toHaveBeenCalledTimes(1);
  platform.db.batch = batch;
  log.mockRestore();
});

it('remembers a crash until the next start', async () => {
  const { client, platform } = await fixture();
  const folder = mkdtempSync(join(tmpdir(), 'tupa-crash-'));
  const file = join(folder, 'crash.json');
  const before = process.listeners('uncaughtExceptionMonitor');
  await watchCrashes(platform.db, file);
  const [watch] = process
    .listeners('uncaughtExceptionMonitor')
    .filter((one) => !before.includes(one));
  watch!(RangeError('Maximum call stack size exceeded'), 'uncaughtException');
  await watchCrashes(platform.db, file);
  expect((await client.problems()).items).toMatchObject([
    { count: 1, report: { kind: 'crash', app: 'server', name: 'RangeError' } },
  ]);
  writeFileSync(file, '{"app":');
  await watchCrashes(platform.db, file);
  expect((await client.problems()).items).toHaveLength(1);
  for (const one of process.listeners('uncaughtExceptionMonitor'))
    if (!before.includes(one)) process.off('uncaughtExceptionMonitor', one);
  rmSync(folder, { recursive: true });
});

it('names a known error and quotes nothing else', () => {
  const named = (error: unknown) => {
    const { name, message } = serverReport(error);
    return [name, message];
  };
  expect(named(TypeError("Cannot read properties of undefined (reading 'Mia')"))).toEqual([
    'TypeError',
    'Cannot read properties of undefined',
  ]);
  expect(named(SyntaxError(`Unexpected token 'D', "Dinner" is not valid JSON`))).toEqual([
    'SyntaxError',
    'Invalid JSON',
  ]);
  expect(named(Error('storage_unavailable'))).toEqual(['Error', 'storage_unavailable']);
  expect(named(Object.assign(Error('Dinner'), { name: 'Mia' }))).toEqual(['Error', null]);
  expect(named(Object.assign(Error('x'), { code: 'ERR_SQLITE_ERROR' }))[1]).toBe(
    'ERR_SQLITE_ERROR',
  );
  expect(named('Dinner with Mia')).toEqual(['Error', null]);
  expect(named(null)).toEqual(['Error', null]);
});
