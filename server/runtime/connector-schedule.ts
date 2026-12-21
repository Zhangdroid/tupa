import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { CloudError } from '@tupa/sdk';
import type { ConnectorReport } from '@tupa/sdk/connector';

export function scanInterval(args: string[]) {
  if (args.length === 0) return;
  if (
    args.length !== 2 ||
    !['--watch', '--due', '--resume'].includes(args[0]!) ||
    !/^[1-9]\d{0,4}$/.test(args[1]!)
  )
    throw Error('invalid_interval');
  const seconds = Number(args[1]);
  if (seconds < 10 || seconds > 86400) throw Error('invalid_interval');
  return seconds * 1000;
}

export async function scanSource(
  run: () => Promise<ConnectorReport>,
  interval: number | undefined,
  signal: AbortSignal,
  report: (summary: Record<string, number | boolean>) => void,
  sleep = async (ms: number) => {
    await wait(ms, undefined, { signal });
  },
) {
  let failures = 0;
  while (!signal.aborted) {
    let delay = interval;
    try {
      const { conflicts, ...result } = await run();
      report({ ...result, conflicts: conflicts.length });
      if (!interval) return conflicts.length ? 2 : 0;
      failures = 0;
    } catch (error) {
      if (signal.aborted) break;
      if (!interval || !temporary(error) || failures >= 5) throw error;
      delay = Math.max(interval, Math.min(300000, interval * 2 ** ++failures));
      report({ retry: failures, retryInMs: delay });
    }
    if (delay && !signal.aborted) {
      try {
        await sleep(delay);
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    }
  }
  return 0;
}

function temporary(error: unknown) {
  return error instanceof CloudError
    ? error.status >= 500 || [408, 429].includes(error.status)
    : error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError');
}

interface Schedule {
  origin: string;
  accountId: string;
  zoneId: string;
  source: string;
  kind: string;
  type: string;
  interval: number;
  resume: boolean;
}

// The CLI holds the per-directory process lock throughout this call. A killed
// process cannot mark its own scan complete. Existing item checkpoints survive.
export async function scanWhenDue(
  db: DatabaseSync,
  settings: Schedule,
  signal: AbortSignal,
  run: () => Promise<ConnectorReport>,
): Promise<{ exit: number; summary: Record<string, number | boolean> }> {
  const { origin, accountId, zoneId, source, kind, type, interval, resume } = settings;
  const key = createHash('sha256')
    .update(JSON.stringify([new URL(origin).origin, accountId, zoneId, source, kind, type]))
    .digest('hex');
  db.exec(`CREATE TABLE IF NOT EXISTS connector_schedule_v1 (
    profile TEXT PRIMARY KEY, finished INTEGER NOT NULL, delay INTEGER NOT NULL,
    failures INTEGER NOT NULL, paused INTEGER NOT NULL
  )`);
  const row = db.prepare('SELECT * FROM connector_schedule_v1 WHERE profile=?').get(key);
  if (row && !resume) {
    if (row.paused) return { exit: 1, summary: { paused: true, skipped: true } };
    const elapsed = Date.now() - Number(row.finished);
    if (elapsed >= 0 && elapsed < Number(row.delay))
      return { exit: 0, summary: { skipped: true, nextInMs: Number(row.delay) - elapsed } };
  }
  const save = (delay: number, failures: number, paused = false) => {
    db.prepare('INSERT OR REPLACE INTO connector_schedule_v1 VALUES(?,?,?,?,?)').run(
      key,
      Date.now(),
      delay,
      failures,
      Number(paused),
    );
  };
  const cancelled = { exit: 1, summary: { interrupted: true } };
  if (signal.aborted) return cancelled;
  let result: ConnectorReport;
  try {
    result = await run();
  } catch (error) {
    if (signal.aborted) return cancelled;
    const failures = resume ? 1 : Number(row?.failures ?? 0) + 1;
    const sourceUnavailable =
      error instanceof Error &&
      (error.message === 'source_changed' || ('code' in error && error.code === 'ENOENT'));
    if (failures > 5 || (!sourceUnavailable && !temporary(error))) {
      save(0, failures, true);
      return { exit: 1, summary: { failures, paused: true } };
    }
    const delay = Math.max(interval, Math.min(300000, interval * 2 ** failures));
    save(delay, failures);
    return { exit: 1, summary: { failures, nextInMs: delay } };
  }
  if (signal.aborted) return cancelled;
  // A partial page or exhausted write budget can continue on the next wake.
  // Never spin an inner retry loop or synthesize deletes from missing items.
  const delay = result.more ? 0 : interval;
  save(delay, 0);
  const { conflicts, ...counts } = result;
  return {
    exit: conflicts.length ? 2 : 0,
    summary: { ...counts, conflicts: conflicts.length, nextInMs: delay },
  };
}
