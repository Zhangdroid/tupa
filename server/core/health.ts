import { backupReport, emptyBackupReport, type BackupReport } from '@tupa/schemas/backups';
import {
  jobReceipt,
  type RecoveryStatus,
  type ServerCheck,
  type ServerServiceId,
} from '@tupa/schemas/server-status';
import { digest, random, type Platform } from './platform';
import { measure } from './measurement';

const hour = 3600000;
type Job = RecoveryStatus['backup'];
export async function backups({ host }: Platform): Promise<BackupReport> {
  if (!host?.backups) return emptyBackupReport('unsupported');
  const result = backupReport.safeParse(await measure(() => host.backups!()));
  return result.success ? result.data : emptyBackupReport('unreadable');
}

export async function recovery(platform: Platform): Promise<RecoveryStatus> {
  // Older Home clients only understand one receipt. A healthy disk cannot mask a failed remote job.
  const plan = await backups(platform);
  if (plan.mode === 'managed' || plan.mode === 'readOnly' || plan.mode === 'unreadable') {
    const summary = (name: 'backup' | 'drill'): Job => {
      const jobs = plan.targets.filter((t) => t.policy.enabled).map((t) => t[name]);
      const state =
        plan.mode === 'unreadable'
          ? 'unreadable'
          : ((['failed', 'stale', 'unknown', 'running'] as const).find((s) =>
              jobs.some((j) => j.state === s),
            ) ?? (jobs.length ? 'verified' : 'unknown'));
      const times = jobs.flatMap((j) => (j.success === null ? [] : [j.success]));
      return {
        state,
        success: times.length && times.length === jobs.length ? Math.min(...times) : null,
      };
    };
    return { backup: summary('backup'), drill: summary('drill') };
  }
  const read = platform.host?.receipt?.bind(platform.host);
  const status = async (name: 'backup' | 'drill', max: number): Promise<Job> => {
    if (!read) return { state: 'unknown', success: null };
    const value = await measure(() => read(name));
    if (value === undefined) return { state: 'unknown', success: null };
    const result = jobReceipt.safeParse(value);
    const invalid = { state: 'unreadable', success: null } as const;
    if (!result.success) return invalid;
    const { started, success, state } = result.data;
    const age = Date.now() - started;
    if (
      age < 0 ||
      (success !== null && success > started) ||
      (state === 'verified' && success !== started)
    )
      return invalid;
    if (state === 'failed') return { state, success };
    return { state: age > (state === 'running' ? 6 : max) * hour ? 'stale' : state, success };
  };
  const [backup, drill] = await Promise.all([status('backup', 36), status('drill', 8 * 24)]);
  return { backup, drill };
}

const seen = new WeakMap<Platform, Map<ServerServiceId, { at: number; ok: boolean }>>();
/** Only a coarse outcome survives the request. Never keep input, identity or error text. */
export function serviceResult(platform: Platform, id: ServerServiceId, ok: boolean) {
  const history = seen.get(platform) ?? new Map<ServerServiceId, { at: number; ok: boolean }>();
  seen.set(platform, history);
  history.set(id, { at: Date.now(), ok });
}

export async function observed<T>(
  platform: Platform,
  id: ServerServiceId,
  request: () => Promise<T>,
) {
  let ok = false;
  try {
    const value = await request();
    ok = true;
    return value;
  } finally {
    serviceResult(platform, id, ok);
  }
}

/** Request a round trip with random non-personal bytes only on an administrator's action. */
async function probe({ storage }: Platform) {
  const key = '00000000-0000-7000-8000-000000000000/' + random();
  const bytes = crypto.getRandomValues(new Uint8Array(32)).buffer;
  try {
    await storage.put(key, bytes);
    const got = await storage.get(key);
    return got !== null && (await digest(got)) === (await digest(bytes));
  } finally {
    await storage.delete(key);
  }
}

type Sample = { key: string; size: number; hash: string };
export async function check(platform: Platform, ids: ServerServiceId[]): Promise<ServerCheck> {
  const { db, storage } = platform;
  const [rows, writable] = await Promise.all([
    measure(() =>
      db.all<Sample>(
        `SELECT coalesce(storage_key,zone||'/'||hash) AS key,size,hash
      FROM blobs WHERE size<=? ORDER BY created DESC,zone,hash LIMIT 8`,
        1024 * 1024,
      ),
    ),
    measure(() => probe(platform)),
  ]);
  const results = await Promise.all(
    (rows ?? []).map(async (row) => {
      const bytes = await measure(() => storage.get(row.key));
      return bytes?.byteLength === row.size && (await digest(bytes)) === row.hash;
    }),
  );
  const checkedAt = Date.now();
  return {
    checkedAt,
    database: rows !== null,
    storage: writable === true,
    sampled: results.length,
    failed: results.filter((ok) => !ok).length,
    services: ids.map((id) => {
      const last = seen.get(platform)?.get(id);
      return {
        id,
        state: !last || checkedAt - last.at > hour ? 'unknown' : last.ok ? 'ok' : 'failed',
      };
    }),
  };
}
