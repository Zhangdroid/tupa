import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { defaultBackupPolicy } from '@tupa/schemas/backups';
import { TupaClient } from '@tupa/sdk';
import {
  claim,
  configure,
  exclusive,
  finish,
  report,
  requestJob,
  type Destination,
} from './backup-state';
import { parsePlan } from './backup-plan';
import { fixture } from './test-installation';
import { workerReport } from './backup-report';
import { machine } from './host';

const locations: Destination[] = ['disk', 'away'].map((id, i) => ({
  id,
  kind: i ? 'r2' : 'local',
  policy: defaultBackupPolicy,
  binding: String(i + 1).repeat(64),
  repositoryId: String(i + 3).repeat(64),
}));
const saved = { snapshot: 'a'.repeat(64), bytes: 333, files: 4 };
const dirs: string[] = [];
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'tupa-backup-state-'));
  dirs.push(dir);
  configure(dir, locations);
  return dir;
}
afterEach(() => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it('limits admin commands to registered targets and keeps a remote failure visible in the legacy summary', async () => {
  const dir = setup();
  const { platform, client, transport, app } = await fixture();
  const host = (control: boolean) =>
    Object.assign(platform, { host: machine(tmpdir(), 'local', dir, control) });
  host(false);
  const guest = new TupaClient(platform.origin, undefined, transport);
  await expect(guest.backups()).rejects.toMatchObject({ status: 401 });
  await guest.register('reader@example.test', 'disposable test fixture');
  await expect(guest.backups()).rejects.toMatchObject({ status: 403 });
  const first = await client.backups();
  expect(first.mode).toBe('readOnly');
  expect(first.targets.map((t) => t.kind)).toEqual(['local', 'r2']);
  const queue = { action: 'backup', revision: first.revision } as const;
  await expect(client.manageBackups(queue)).rejects.toMatchObject({ status: 409 });
  host(true);
  await expect(guest.manageBackups(queue)).rejects.toMatchObject({ status: 403 });
  const rejected = await app.request('/v1/me/server/backups', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + client.credentials.accessToken,
    },
    body: JSON.stringify({ ...queue, repository: '/private/path' }),
  });
  expect(rejected.status).toBe(400);
  const queued = await client.manageBackups(queue);
  expect(queued.targets.map((t) => t.queued)).toEqual(['backup', 'backup']);
  await expect(client.manageBackups(queue)).rejects.toMatchObject({ status: 409 });
  expect(claim(dir, locations, 'tick')).toHaveLength(2);
  finish(dir, 'away', 'backup', 'destination');
  finish(dir, 'disk', 'backup', null, saved);
  const outcome = await client.backups();
  expect(outcome.targets[0]).toMatchObject({ bytes: 333, files: 4, backup: { state: 'verified' } });
  expect(outcome.targets[1]?.backup).toMatchObject({ state: 'failed', problem: 'destination' });
  expect((await client.recoveryStatus()).backup).toEqual({ state: 'failed', success: null });
  for (const value of [dir, locations[0]!.binding, locations[0]!.repositoryId, saved.snapshot])
    expect(JSON.stringify(outcome)).not.toContain(value);
  const policy = { ...defaultBackupPolicy, enabled: false, everyHours: 12 };
  const changed = await client.manageBackups({
    action: 'configure',
    revision: outcome.revision,
    id: 'away',
    policy,
  });
  expect(changed.targets[1]?.nextBackup).toBeNull();
  expect((await client.recoveryStatus()).backup.state).toBe('verified');
  await expect(
    client.manageBackups({ action: 'backup', revision: changed.revision, id: 'away' }),
  ).rejects.toMatchObject({ status: 409 });
  writeFileSync(join(dir, 'backups.sqlite'), 'bad secret');
  expect((await client.backups()).mode).toBe('unreadable');
  expect((await client.recoveryStatus()).backup.state).toBe('unreadable');
});

it('persists schedules and retries only the failed destination across restarts', () => {
  const dir = setup();
  const due = report(dir, false).targets[0]!.nextBackup!;
  vi.useFakeTimers({ toFake: ['Date'], now: due + 90001000 });
  expect(new Date(due).getUTCHours()).toBe(2);
  expect(claim(dir, locations, 'tick', undefined, due - 1)).toHaveLength(0);
  expect(claim(dir, locations, 'tick', undefined, due)).toHaveLength(2);
  for (const t of locations) finish(dir, t.id, 'backup', null, saved);
  expect(claim(dir, locations, 'tick', undefined, due + 1).map((j) => j.job)).toEqual([
    'drill',
    'drill',
  ]);
  for (const t of locations) finish(dir, t.id, 'drill', null);
  expect(claim(dir, locations, 'tick', undefined, due + 2)).toHaveLength(0);
  const tomorrow = due + 86400000;
  expect(claim(dir, locations, 'tick', undefined, tomorrow)).toHaveLength(2);
  finish(dir, 'disk', 'backup', null, saved);
  finish(dir, 'away', 'backup', 'destination');
  expect(report(dir, false).targets[1]?.backup.success).toBe(due);
  expect(claim(dir, locations, 'tick', undefined, tomorrow + 3599999)).toHaveLength(0);
  expect(claim(dir, locations, 'tick', undefined, tomorrow + 3600000).map((j) => j.id)).toEqual([
    'away',
  ]);
  // Simulate process death before publishing any success.
  expect(claim(dir, locations, 'tick', undefined, tomorrow + 3600001)).toHaveLength(0);
  expect(report(dir, false).targets[1]?.backup).toMatchObject({
    problem: 'interrupted',
    success: due,
  });
  expect(() => claim(dir, [locations[0]!], 'tick')).toThrow('plan_changed');
  configure(
    dir,
    locations.map((t) => ({ ...t, repositoryId: (t.id === 'disk' ? 'f' : 'e').repeat(64) })),
  );
  expect(report(dir, false).targets[0]?.backup.success).toBeNull();
});

it('keeps overdue slots on reconfiguration and cancels queued work on disable', () => {
  const dir = setup();
  const { revision, targets } = report(dir, true);
  requestJob(dir, { action: 'backup', revision, id: 'away' });
  const due = targets[0]!.nextBackup!;
  vi.useFakeTimers({ toFake: ['Date'], now: due + 1000 });
  configure(
    dir,
    locations.map((t) => (t.id === 'away' ? { ...t, policy: { ...t.policy, enabled: false } } : t)),
  );
  const updated = report(dir, true);
  expect(updated.targets[1]?.queued).toBeNull();
  expect(updated.targets[0]?.nextBackup).toBe(due);
  expect(claim(dir, locations, 'tick').map((j) => j.id)).toEqual(['disk']);
});

it('keeps an overdue capture due when only limits and drill settings change', () => {
  const dir = setup();
  const { targets, revision } = report(dir, true);
  const due = targets[0]!.nextBackup!;
  vi.useFakeTimers({ toFake: ['Date'], now: due + 300000 });
  const policy = { ...defaultBackupPolicy, uploadKiB: 500, retryMinutes: 15, drillDays: 5 };
  const changed = requestJob(dir, { action: 'configure', revision, id: 'disk', policy });
  expect(changed.targets[0]?.nextBackup).toBe(due);
  configure(
    dir,
    locations.map((t) => ({ ...t, policy })),
  );
  expect(report(dir, false).targets.map((t) => t.nextBackup)).toEqual([due, due]);
  expect(claim(dir, locations, 'tick').map((job) => job.id)).toEqual(['disk', 'away']);
});

it('rehearses a due backup even when each poll falls on a backup slot', () => {
  const dir = setup();
  const due = report(dir, true).targets[0]!.nextBackup!;
  vi.useFakeTimers({ toFake: ['Date'], now: due });
  expect(() => claim(dir, locations, 'drill')).toThrow('invalid_target');
  expect(report(dir, false).targets.every((t) => t.drill.state === 'unknown')).toBe(true);
  const first = claim(dir, locations, 'tick');
  for (const t of first) finish(dir, t.id, 'backup', null, saved);
  vi.setSystemTime(due + 86400000);
  const both = claim(dir, locations, 'tick');
  expect(both.map((job) => [job.id, job.job, job.drillAfter])).toEqual([
    ['disk', 'backup', true],
    ['away', 'backup', true],
  ]);
  finish(dir, 'disk', 'backup', null, saved, true);
  finish(dir, 'away', 'backup', 'destination');
  const [disk, away] = report(dir, true).targets;
  expect(disk).toMatchObject({ backup: { state: 'verified' }, drill: { state: 'running' } });
  expect(away).toMatchObject({
    backup: { state: 'failed', success: due },
    drill: { state: 'unknown' },
  });
  // A killed runner must leave the verified capture usable and only retry the interrupted drill.
  expect(claim(dir, locations, 'tick').map((job) => [job.id, job.job])).toEqual([
    ['away', 'drill'],
  ]);
  finish(dir, 'away', 'drill', null);
  expect(report(dir, true).targets[0]).toMatchObject({
    backup: { state: 'verified', success: due + 86400000 },
    drill: { state: 'failed', problem: 'interrupted' },
  });
  vi.advanceTimersByTime(3600000);
  expect(claim(dir, locations, 'tick').map((job) => [job.id, job.job])).toEqual([
    ['disk', 'drill'],
    ['away', 'backup'],
  ]);
});

it('serializes runners and atomically rejects a mixed drill with no verified snapshot', async () => {
  const dir = setup();
  await exclusive(dir, async () => {
    await expect(exclusive(dir, async () => {})).rejects.toThrow();
  });
  await exclusive(dir, async () => {});
  claim(dir, locations, 'backup', 'disk');
  finish(dir, 'disk', 'backup', null, saved);
  const { revision } = report(dir, true);
  expect(() => requestJob(dir, { action: 'drill', revision })).toThrow('backup_conflict');
  expect(report(dir, true).targets[0]?.queued).toBeNull();
});

it('constructs the R2 endpoint from an account id and accepts cleartext S3 only on loopback', () => {
  const t = {
    kind: 'r2',
    account: 'b'.repeat(32),
    bucket: 'my-copy',
    id: 'cloud',
    passwordFile: join(tmpdir(), 'private'),
    credentialsFile: join(tmpdir(), 'keys'),
  };
  const plan = { version: 1, source: 'local', targets: [t] };
  expect(parsePlan(plan).targets[0]?.location).toEqual(
    's3:https://' + 'b'.repeat(32) + '.r2.cloudflarestorage.com/my-copy',
  );
  expect(() => parsePlan({ ...plan, targets: [t, t] })).toThrow('duplicate_destination');
  expect(() => parsePlan({ ...plan, targets: [{ ...t, account: 'not-an-id' }] })).toThrow();
  const s3 = {
    id: t.id,
    bucket: t.bucket,
    kind: 's3',
    endpoint: 'http://example.com',
    region: 'auto',
    passwordFile: t.passwordFile,
    credentialsFile: t.credentialsFile,
  };
  expect(() => parsePlan({ ...plan, targets: [s3] })).toThrow();
});

it('ages remote reports and rejects a writer capability, private fields and future results', async () => {
  const dir = setup();
  claim(dir, locations, 'backup', 'disk');
  finish(dir, 'disk', 'backup', null, saved);
  const value = report(dir, false);
  const bucket = {
    get: async (key: string) =>
      key === 'tupa-backups-v1.json' ? { size: 500, json: async () => value } : null,
  };
  expect((await workerReport(bucket)).targets[0]?.backup.state).toBe('verified');
  const now = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: now + 37 * 3600000 });
  expect((await workerReport(bucket)).targets[0]?.backup.state).toBe('stale');
  vi.setSystemTime(now - 1000);
  await expect(workerReport(bucket)).rejects.toThrow();
  vi.setSystemTime(now);
  value.mode = 'managed';
  await expect(workerReport(bucket)).rejects.toThrow();
  value.mode = 'readOnly';
  Object.assign(value.targets[0]!, { path: '/secret' });
  await expect(workerReport(bucket)).rejects.toThrow();
});
