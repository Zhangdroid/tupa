import {
  serverStatus,
  type ServerIssue,
  type ServerServiceId,
  type ServerStatus,
} from '@tupa/schemas/server-status';
import type { CloudApp } from '../api/types';
import { quotaOf } from '../assets/quota';
import { localModel } from '../assistant/understand';
import { requireThat, type Platform } from './platform';

/** Said while there is still room to act. The last 2 GB of a disk take no files. */
const lowDisk = 4e9;
const lowAccount = 2e9;
/** Reading a small file is enough to know that the storage answers. */
const smallFile = 1024 * 1024;
const patience = 5000;

type Sample = { key: string; size: number };

async function readable({ db, storage }: Platform): Promise<ServerStatus['files']['state']> {
  const smallest = () =>
    db.all<Sample>(
      `SELECT coalesce(storage_key,zone||'/'||hash) AS key,size FROM blobs
       WHERE size<=? ORDER BY size,zone,hash LIMIT 1`,
      smallFile,
    );
  const [sample] = await smallest();
  if (!sample) return 'untested';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const file = await Promise.race([
      storage.get(sample.key),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('storage_timeout')), patience);
      }),
    ]);
    if (file?.byteLength === sample.size) return 'ok';
    // It may have been erased in the meantime.
    const [now] = await smallest();
    return now?.key === sample.key ? 'failing' : 'untested';
  } catch {
    return 'failing';
  } finally {
    clearTimeout(timer);
  }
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
    source('model', model ? { name: model.model } : smallModel && { name: smallModel.model }),
    source('assistants', connectPage && origin ? {} : undefined),
  ];
}

/** How the server is doing, for its administrator. The host says what only it can know. */
export function serverStatusRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.get('/server', async (c) => {
    const p = c.get('principal');
    requireThat(p.admin, 403, 'admin_required');
    const { host } = platform;
    const [state, disk, recordBytes, [files], [account], quota] = await Promise.all([
      readable(platform),
      host?.disk?.().catch(() => null) ?? null,
      platform.recordBytes?.().catch(() => null) ?? null,
      db.all<{ bytes: number; count: number }>(
        'SELECT coalesce(sum(size),0) AS bytes,count(*) AS count FROM blobs',
      ),
      db.all<{ used: number; quota: number }>(
        `SELECT u.quota,(SELECT coalesce(sum(b.size),0) FROM spaces s JOIN zones z ON z.space=s.id
         JOIN blobs b ON b.zone=z.id WHERE s.owner=u.id) AS used FROM users u WHERE u.id=?`,
        p.user,
      ),
      quotaOf(platform, p.user),
    ]);
    const { records: recordRoom = null, files: fileRoom = null } = platform.included ?? {};
    const issues: ServerIssue[] = [];
    if (state === 'failing') issues.push('files_unavailable');
    if (disk && disk.free < Math.min(lowDisk, disk.total / 10)) issues.push('disk_low');
    const { used, quota: fixed } = account!;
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
