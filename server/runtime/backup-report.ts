import {
  backupReport,
  emptyBackupReport,
  type BackupJob,
  type BackupReport,
} from '@tupa/schemas/backups';

const hour = 3600000;
const jobs: BackupJob[] = ['backup', 'drill', 'check'];

// Remote reports must age even when the operator's timer has stopped publishing.
export function checkedReport(value: unknown, now = Date.now()): BackupReport {
  const plan = backupReport.parse(value);
  const ids = new Set<string>();
  if (plan.lastPoll && plan.lastPoll > now) throw Error('invalid_report');
  for (const t of plan.targets) {
    if (ids.has(t.id)) throw Error('invalid_report');
    ids.add(t.id);
    const limit: Record<BackupJob, number> = {
      backup: t.policy.everyHours * 1.5 * hour,
      drill: (t.policy.drillDays + 1) * 24 * hour,
      check: 24 * hour,
    };
    for (const job of jobs) {
      const attempt = t[job];
      const { started, success, state, problem } = attempt;
      if (state === 'unknown') {
        if (started || success || problem) throw Error('invalid_report');
        continue;
      }
      if (
        !started ||
        started > now ||
        (success && success > started) ||
        (state === 'verified' && success !== started) ||
        (state === 'failed') !== !!problem
      )
        throw Error('invalid_report');
      if (
        (state === 'running' || state === 'verified') &&
        now - started > (state === 'running' ? 6 * hour : limit[job])
      )
        attempt.state = 'stale';
    }
  }
  return plan;
}

interface ReportBucket {
  get(key: string): Promise<{ size: number; json(): Promise<unknown> } | null>;
}

/** A separate private R2 binding holds only the redacted output of the operator's status command. */
export async function workerReport(bucket: ReportBucket): Promise<BackupReport> {
  const object = await bucket.get('tupa-backups-v1.json');
  if (!object) return emptyBackupReport('unconfigured');
  if (object.size > 1024 * 1024) throw Error('invalid_report');
  const report = checkedReport(await object.json());
  if (report.mode !== 'readOnly') throw Error('invalid_report');
  return report;
}
