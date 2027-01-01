import { z } from 'zod';

export const targetId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const backupKind = z.enum(['local', 'r2', 's3']);
export const backupPolicy = z.strictObject({
  enabled: z.boolean(),
  everyHours: z.int().min(1).max(8760),
  startHourUTC: z.int().min(0).max(23),
  retryMinutes: z.int().min(5).max(1440),
  drillDays: z.int().min(1).max(365),
  uploadKiB: z.int().min(0).max(10000000),
});
export const defaultBackupPolicy: BackupPolicy = {
  enabled: true,
  everyHours: 24,
  startHourUTC: 2,
  retryMinutes: 60,
  drillDays: 7,
  uploadKiB: 0,
};
export const backupJob = z.enum(['backup', 'drill', 'check']);
const time = z.int().positive().nullable();
export const backupAttempt = z.strictObject({
  state: z.enum(['unknown', 'running', 'verified', 'failed', 'stale']),
  started: time,
  success: time,
  problem: z.enum(['source', 'destination', 'verification', 'interrupted', 'rehearsal']).nullable(),
});
const revision = z.int().nonnegative();
export const backupCommand = z.union([
  z.strictObject({ action: z.literal('configure'), revision, id: targetId, policy: backupPolicy }),
  z.strictObject({ action: backupJob, revision, id: targetId.optional() }),
]);
export const backupTarget = z.strictObject({
  id: targetId,
  kind: backupKind,
  policy: backupPolicy,
  queued: backupJob.nullable(),
  backup: backupAttempt,
  drill: backupAttempt,
  check: backupAttempt,
  nextBackup: time,
  nextDrill: time,
  bytes: z.int().nonnegative().nullable(),
  files: z.int().nonnegative().nullable(),
});
export const backupReport = z.strictObject({
  version: z.literal(1),
  mode: z.enum(['unsupported', 'unconfigured', 'unreadable', 'readOnly', 'managed']),
  revision,
  lastPoll: time,
  targets: z.array(backupTarget),
});
export type BackupPolicy = z.infer<typeof backupPolicy>;
export type BackupJob = z.infer<typeof backupJob>;
export type BackupCommand = z.infer<typeof backupCommand>;
export type BackupReport = z.infer<typeof backupReport>;
export type BackupAttempt = z.infer<typeof backupAttempt>;
export type BackupTarget = z.infer<typeof backupTarget>;
export const emptyBackupReport = (mode: BackupReport['mode']): BackupReport => ({
  version: 1,
  mode,
  revision: 0,
  lastPoll: null,
  targets: [],
});
