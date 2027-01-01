import {
  serverStatus,
  type ServerIssue,
  type ServerServiceId,
  type ServerStatus,
} from '@tupa/schemas/server-status';
import type { CloudApp } from '../api/types';
import { administratorQuota } from '../assets/quota';
import { backupCommand, backupReport } from '@tupa/schemas/backups';
import { json, session } from '../api/request';
import { backups, check, recovery } from './health';
import { rateLimit, recheckPrincipal } from '../auth/credentials';
import { measure } from './measurement';
import { localModel } from '../assistant/understand';
import { digest, Failure, requireThat, type Platform } from './platform';

/** Said while there is still room to act. The last 2 GB of a disk take no files. */
const lowDisk = 4e9;
const lowAccount = 2e9;
/** Reading a small file is enough to know that the storage answers. */
const smallFile = 1024 * 1024;

type Sample = { key: string; size: number; hash: string };

async function readable({ db, storage }: Platform): Promise<ServerStatus['files']['state']> {
  const smallest = () =>
    db.all<Sample>(
      `SELECT coalesce(storage_key,zone||'/'||hash) AS key,size,hash FROM blobs
       WHERE size<=? ORDER BY size,zone,hash LIMIT 1`,
      smallFile,
    );
  const [sample] = await smallest();
  if (!sample) return 'untested';
  const file = await measure(() => storage.get(sample.key));
  if (file?.byteLength === sample.size && (await digest(file)) === sample.hash) return 'ok';
  // A concurrent removal makes this sample inconclusive.
  const [now] = await smallest();
  return now?.key === sample.key ? 'failing' : 'untested';
}

function services({ world = {}, smallModel, connectPage, origin, models }: Platform) {
  const model = localModel(models);
  const source = (id: ServerServiceId, found?: { name?: string }) => ({
    id,
    name: found?.name ?? null,
    on: Boolean(found),
  });
  return [
    source('photos', world.photos),
    source('places', world.places),
    source('weather', world.weather),
    source('landmarks', world.landmarks),
    source('rates', world.rates),
    source('flights', world.flights),
    source('pages', world.pages),
    source('model', model ? { name: model.model } : smallModel && { name: smallModel.model }),
    source('assistants', connectPage && origin ? {} : undefined),
  ];
}

/** How the server is doing, for its administrator. The host says what only it can know. */
export function serverStatusRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.get('/server/backups', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(p.admin, 403, 'admin_required');
    const result = await backups(platform);
    await recheckPrincipal(platform, p);
    return c.json(result);
  });
  me.post('/server/backups', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(p.admin, 403, 'admin_required');
    const input = backupCommand.parse(await json(c));
    const host = platform.host;
    requireThat(typeof host?.requestBackup === 'function', 409, 'backup_control_unavailable');
    await rateLimit(platform, 'backup-control', p.user, 12);
    await recheckPrincipal(platform, p);
    const report = await host.requestBackup(input).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'backup_conflict')
        throw new Failure(409, 'backup_conflict');
      if (error instanceof Error && error.message === 'not_configured')
        throw new Failure(409, 'backup_control_unavailable');
      throw error;
    });
    await recheckPrincipal(platform, p);
    return c.json(backupReport.parse(report));
  });
  me.get('/server/recovery', async (c) => {
    const p = c.get('principal');
    requireThat(p.admin, 403, 'admin_required');
    const summary = await recovery(platform);
    await recheckPrincipal(platform, p);
    return c.json(summary);
  });
  me.post('/server/check', async (c) => {
    const p = c.get('principal');
    requireThat(p.admin, 403, 'admin_required');
    await rateLimit(platform, 'server-check', p.user, 6);
    const report = await check(
      platform,
      services(platform)
        .filter((s) => s.on)
        .map((s) => s.id),
    );
    await recheckPrincipal(platform, p);
    return c.json(report);
  });
  me.get('/server', async (c) => {
    const p = c.get('principal');
    requireThat(p.admin, 403, 'admin_required');
    const { host } = platform;
    // Count the files once. Report the administrator's usage and estimate the
    // available space from that same snapshot, even during concurrent uploads.
    const capacity = async () => {
      const [stats] = await db.all<{
        bytes: number;
        count: number;
        used: number;
        fixed: number | null;
      }>(
        `SELECT coalesce(sum(b.size),0) AS bytes,count(*) AS count,
          coalesce(sum(CASE WHEN z.space=? THEN b.size END),0) AS used,
          (SELECT quota FROM users WHERE id=? AND admin=1 AND deleting=0) AS fixed
          FROM blobs b JOIN zones z ON z.id=b.zone`,
        p.space,
        p.user,
      );
      requireThat(stats && stats.fixed !== null, 403, 'admin_required');
      const { bytes, count, used, fixed } = stats;
      const quota = await administratorQuota(platform, fixed, used, bytes);
      return { files: { bytes, count }, used, fixed, quota };
    };
    const [state, sampleDisk, sampleBytes, { files, used, fixed, quota }] = await Promise.all([
      readable(platform),
      host?.disk ? measure(() => host.disk!()) : null,
      platform.recordBytes ? measure(() => platform.recordBytes!()) : null,
      capacity(),
    ]);
    await recheckPrincipal(platform, p);
    const diskRead = serverStatus.shape.disk.safeParse(sampleDisk);
    const disk =
      diskRead.success && diskRead.data && diskRead.data.free <= diskRead.data.total
        ? diskRead.data
        : null;
    const bytesRead = serverStatus.shape.records.shape.bytes.safeParse(sampleBytes);
    const recordBytes = bytesRead.success ? bytesRead.data : null;
    const { records: recordRoom = null, files: fileRoom = null } = platform.included ?? {};
    const issues: ServerIssue[] = [];
    if (state === 'failing') issues.push('files_unavailable');
    if (disk && disk.free < Math.min(lowDisk, disk.total / 10)) issues.push('disk_low');
    // A full disk is said once, and as what it is.
    const heldByDisk = quota > fixed && issues.includes('disk_low');
    if (quota - used < Math.min(lowAccount, quota / 10) && !heldByDisk) issues.push('account_low');
    // Whoever is beyond it has a paid plan, where the limit is another one.
    if (recordRoom && recordBytes && recordBytes >= recordRoom * 0.9 && recordBytes < recordRoom)
      issues.push('records_low');
    return c.json(
      serverStatus.parse({
        version: 1,
        place: host?.place ?? 'local',
        issues,
        records: {
          name: platform.names?.records ?? null,
          bytes: recordBytes,
          included: recordRoom,
        },
        files: { name: platform.names?.files ?? null, state, ...files, included: fileRoom },
        disk,
        account: { used, quota },
        services: services(platform),
      }),
    );
  });
}
