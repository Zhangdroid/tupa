// One private database per installation. The serving process never opens the operator configuration.
import { checkedReport } from './backup-report.ts';
import { DatabaseSync } from 'node:sqlite';
import { join, isAbsolute } from 'node:path';
import { lstatSync, closeSync, openSync } from 'node:fs';
import { z } from 'zod';
import {
  backupReport,
  backupTarget,
  emptyBackupReport,
  type BackupAttempt,
  type BackupCommand,
  type BackupJob,
  type BackupReport,
} from '@tupa/schemas/backups';

const hour = 3600000;
const day = 24 * hour;
const target = backupTarget.omit({ nextBackup: true, nextDrill: true }).extend({
  scheduledFrom: z.int().positive(),
  repositoryId: z.string().regex(/^[a-f0-9]{64}$/),
  binding: z.string().regex(/^[a-f0-9]{64}$/),
  snapshot: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});
const schema = backupReport
  .pick({ version: true, revision: true, lastPoll: true })
  .extend({ targets: z.array(target) });
type State = z.infer<typeof schema>;
type Target = z.infer<typeof target>;
export type Destination = Pick<Target, 'id' | 'kind' | 'policy' | 'binding' | 'repositoryId'>;
const unknown: BackupAttempt = { state: 'unknown', started: null, success: null, problem: null };
const roles: BackupJob[] = ['backup', 'drill', 'check'];

function safe(path: string, directory = false) {
  const f = lstatSync(path, { throwIfNoEntry: false });
  if (!f && !directory) return false;
  if (
    !f ||
    !(directory ? f.isDirectory() : f.isFile() && f.nlink === 1) ||
    (process.platform !== 'win32' && f.mode & 0o077)
  )
    throw Error('unsafe_status');
  return true;
}

function open(dir: string, write: boolean, create = false) {
  if (!isAbsolute(dir)) throw Error('unsafe_status');
  safe(dir, true);
  const path = join(dir, 'backups.sqlite');
  if (!safe(path)) {
    if (!create) return;
    closeSync(openSync(path, 'wx', 0o600));
  }
  return new DatabaseSync(path, { readOnly: !write, timeout: 1000 });
}

function transaction<T>(dir: string, action: (state: State) => T, create = false): T {
  const db = open(dir, true, create);
  if (!db) throw Error('not_configured');
  try {
    db.exec('BEGIN IMMEDIATE');
    if (create)
      db.exec(
        'CREATE TABLE IF NOT EXISTS plan (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL)',
      );
    const row = db.prepare('SELECT data FROM plan WHERE id=1').get();
    if (!row && !create) throw Error('not_configured');
    const state: State = row
      ? schema.parse(JSON.parse(String(row.data)))
      : { version: 1, revision: 0, lastPoll: null, targets: [] };
    const result = action(state);
    db.prepare('INSERT OR REPLACE INTO plan VALUES (1,?)').run(JSON.stringify(schema.parse(state)));
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}

// A separate transaction holds the runner lease across capture and transfer. Process exit releases it.
export async function exclusive<T>(dir: string, work: () => Promise<T>) {
  if (!isAbsolute(dir)) throw Error('unsafe_status');
  safe(dir, true);
  const lock = join(dir, 'backup-runner.sqlite');
  if (!safe(lock)) closeSync(openSync(lock, 'wx', 0o600));
  const db = new DatabaseSync(lock);
  try {
    db.exec('BEGIN IMMEDIATE');
    return await work();
  } finally {
    db.close();
  }
}

// Transfer limits, retries and drill frequency must not move a missed capture to tomorrow.
function scheduleStart(t: Target, policy: Target['policy']) {
  const prior = t.policy;
  return prior.enabled !== policy.enabled ||
    prior.startHourUTC !== policy.startHourUTC ||
    prior.everyHours !== policy.everyHours
    ? Date.now()
    : t.scheduledFrom;
}

export function configure(dir: string, destinations: Destination[]) {
  transaction(
    dir,
    (state) => {
      state.targets = destinations.map((d) => {
        const old = state.targets.find(
          (t) => t.id === d.id && t.binding === d.binding && t.repositoryId === d.repositoryId,
        );
        return old
          ? {
              ...old,
              policy: d.policy,
              queued: d.policy.enabled ? old.queued : null,
              scheduledFrom: scheduleStart(old, d.policy),
            }
          : {
              ...d,
              scheduledFrom: Date.now(),
              queued: null,
              backup: unknown,
              drill: unknown,
              check: unknown,
              snapshot: null,
              bytes: null,
              files: null,
            };
      });
      state.revision++;
    },
    true,
  );
}

function next(t: Target, job: 'backup' | 'drill') {
  if (!t.policy.enabled || (job === 'drill' && !t.snapshot)) return null;
  const record = t[job];
  if (record.state === 'failed' && record.started)
    return record.started + t.policy.retryMinutes * 60000;
  if (job === 'drill')
    return record.success ? record.success + t.policy.drillDays * day : t.backup.success;
  const first = t.policy.startHourUTC * hour;
  const period = t.policy.everyHours * hour;
  // Always use the same UTC slots, even when the timer runs a few minutes late.
  const midnight = Math.floor(t.scheduledFrom / day) * day;
  const anchor = midnight + first;
  const base = Math.max(record.success ?? 0, t.scheduledFrom - 1);
  return anchor + (Math.floor((base - anchor) / period) + 1) * period;
}

function present(state: State, managed: boolean): BackupReport {
  const targets = state.targets.map((t) => {
    const { id, kind, policy, queued, backup, drill, check, bytes, files } = t;
    const visible = { id, kind, policy, queued, backup, drill, check, bytes, files };
    return { ...visible, nextBackup: next(t, 'backup'), nextDrill: next(t, 'drill') };
  });
  return checkedReport({ ...state, targets, mode: managed ? 'managed' : 'readOnly' });
}

export function report(dir: string, managed: boolean): BackupReport {
  const db = open(dir, false);
  if (!db) return emptyBackupReport('unconfigured');
  try {
    const row = db.prepare('SELECT data FROM plan WHERE id=1').get();
    return present(schema.parse(JSON.parse(String(row?.data))), managed);
  } finally {
    db.close();
  }
}

export function requestJob(dir: string, command: BackupCommand) {
  return transaction(dir, (state) => {
    if (command.revision !== state.revision) throw Error('backup_conflict');
    const targets = state.targets.filter((t) =>
      command.id ? t.id === command.id : t.policy.enabled,
    );
    if (
      !targets.length ||
      targets.some((t) => t.queued || roles.some((j) => t[j].state === 'running'))
    )
      throw Error('backup_conflict');
    for (const t of targets) {
      if (command.action === 'configure') {
        t.scheduledFrom = scheduleStart(t, command.policy);
        t.policy = command.policy;
      } else {
        if (!t.policy.enabled || (command.action === 'drill' && !t.snapshot))
          throw Error('backup_conflict');
        t.queued = command.action;
      }
    }
    state.revision++;
    return present(state, true);
  });
}

export function claim(
  dir: string,
  destinations: Pick<Destination, 'id' | 'binding'>[],
  action: BackupJob | 'tick',
  id?: string,
  now = Date.now(),
) {
  return transaction(dir, (state) => {
    if (
      state.targets.length !== destinations.length ||
      state.targets.some((t) => !destinations.some((d) => d.id === t.id && d.binding === t.binding))
    )
      throw Error('plan_changed');
    if (id && !state.targets.some((t) => t.id === id && t.policy.enabled))
      throw Error('invalid_target');
    if (action === 'tick') state.lastPoll = now;
    const work = [];
    for (const t of state.targets) {
      // Only the holder of the runner lease gets here. A running receipt belongs to a dead runner.
      for (const job of roles)
        if (t[job].state === 'running') {
          t[job] = { ...t[job], state: 'failed', problem: 'interrupted' };
          state.revision++;
        }
      if (!t.policy.enabled || (id && t.id !== id)) continue;
      const due = (job: 'backup' | 'drill') => (next(t, job) ?? Infinity) <= now;
      const job =
        action !== 'tick'
          ? action
          : (t.queued ?? (due('backup') ? 'backup' : due('drill') ? 'drill' : null));
      if (!job) continue;
      if (job === 'drill' && !t.snapshot) throw Error('invalid_target');
      if (t.queued === job) t.queued = null;
      t[job] = { ...t[job], state: 'running', problem: null, started: now };
      state.revision++;
      work.push({
        id: t.id,
        job,
        policy: t.policy,
        snapshot: t.snapshot,
        drillAfter: action === 'tick' && job === 'backup' && due('drill'),
        repositoryId: t.repositoryId,
      });
    }
    return work;
  });
}

export function finish(
  dir: string,
  id: string,
  job: BackupJob,
  problem: BackupAttempt['problem'],
  saved?: { snapshot: string; bytes: number; files: number },
  startDrill = false,
) {
  transaction(dir, (state) => {
    const t = state.targets.find((t) => t.id === id)!;
    const run = t[job];
    if (run.state !== 'running' || (!problem && job === 'backup' && !saved))
      throw Error('invalid_job');
    t[job] = {
      ...run,
      state: problem ? 'failed' : 'verified',
      problem,
      success: problem ? run.success : run.started,
    };
    if (saved && !problem) Object.assign(t, saved);
    // Commit the verified copy and claim its rehearsal together. A crash from here on
    // interrupts only the drill. The backup has already been restored and verified.
    if (startDrill) {
      if (job !== 'backup' || problem || t.drill.state === 'running') throw Error('invalid_job');
      t.drill = { ...t.drill, state: 'running', started: Date.now(), problem: null };
    }
    state.revision++;
  });
}
