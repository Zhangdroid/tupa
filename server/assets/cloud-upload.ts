import { SHA256 } from '@stablelib/sha256';
import { day, digest, hex, random, requireThat, type DB, type Storage } from '../core/platform';
import { partSize } from './limits';

interface Progress {
  id: string;
  tags: string[];
  state: number[];
}

interface Assembly {
  key: string;
  state: string;
}

// Four protocol parts form one 16 MiB provider part, keeping 128 GiB below 10,000 parts.
// Never hold the whole file in a request, or require one Worker to finish the entire upload.
const group = 4;
const batch = 4;
const leaseTime = 5 * 60_000;

export async function finishCloud(
  db: DB,
  storage: Storage,
  zone: string,
  upload: { id: string; size: number; hash: string },
  signal: AbortSignal,
) {
  const provider = storage.multipart!;
  const now = Date.now();
  const lease = random();
  const candidate = `assets/${zone}/${upload.hash}/${random()}`;
  await db.batch([
    [
      `INSERT INTO asset_objects(key,zone,expires,pending)
      SELECT ?,zone,?,0 FROM asset_uploads WHERE id=? AND zone=? AND expires>?
      AND NOT EXISTS (SELECT 1 FROM asset_assemblies WHERE upload=?)`,
      candidate,
      now + day,
      upload.id,
      zone,
      now,
      upload.id,
    ],
    [
      `INSERT OR IGNORE INTO asset_assemblies(upload,key,state,lease,until_ms)
      SELECT ?,key,'','',0 FROM asset_objects WHERE key=?`,
      upload.id,
      candidate,
    ],
    [
      `UPDATE asset_assemblies SET lease=?,until_ms=? WHERE upload=? AND until_ms<=?`,
      lease,
      now + leaseTime,
      upload.id,
      now,
    ],
  ]);
  const [row] = await db.all<Assembly>(
    'SELECT key,state FROM asset_assemblies WHERE upload=? AND lease=?',
    upload.id,
    lease,
  );
  requireThat(row, 409, 'assembly_busy');
  const { key } = row;
  let progress: Progress | undefined;
  let completed = false;
  try {
    progress = row.state
      ? (JSON.parse(row.state) as Progress)
      : { id: await provider.start(key), tags: [], state: [] };
    const first = progress.tags.length * group;
    const count = Math.ceil(upload.size / partSize);
    const parts = await db.all<{ part: number; hash: string; storage_key: string }>(
      'SELECT part,hash,storage_key FROM asset_parts WHERE upload=? AND part>? ORDER BY part LIMIT ?',
      upload.id,
      first,
      batch * group,
    );
    requireThat(parts.length === Math.min(batch * group, count - first), 409, 'upload_incomplete');
    const sum = new SHA256();
    // Only full groups are checkpointed, always on a SHA-256 block boundary.
    if (first)
      sum.restoreState({
        state: Int32Array.from(progress.state),
        buffer: undefined,
        bufferLength: 0,
        bytesHashed: first * partSize,
      });
    for (let i = 0; i < parts.length; i += group) {
      const bytes = new Uint8Array(
        Math.min(group * partSize, upload.size - (first + i) * partSize),
      );
      for (let j = i; j < Math.min(i + group, parts.length); j++) {
        signal.throwIfAborted();
        const part = parts[j]!;
        const data = await storage.get(part.storage_key);
        requireThat(
          part.part === first + j + 1 &&
            data &&
            data.byteLength === Math.min(partSize, upload.size - (first + j) * partSize) &&
            (await digest(data)) === part.hash,
          409,
          'invalid_part',
        );
        const input = new Uint8Array(data);
        sum.update(input);
        bytes.set(input, (j - i) * partSize);
      }
      progress.tags.push(await provider.part(key, progress.id, progress.tags.length + 1, bytes));
    }
    const received = first + parts.length;
    if (received < count) {
      progress.state = Array.from(sum.saveState().state);
      requireThat(
        await db.run(
          "UPDATE asset_assemblies SET state=?,lease='',until_ms=0 WHERE upload=? AND lease=?",
          JSON.stringify(progress),
          upload.id,
          lease,
        ),
        409,
        'assembly_interrupted',
      );
      return { received };
    }
    requireThat(hex(sum.digest()) === upload.hash, 422, 'hash_mismatch');
    requireThat(
      await db.run(
        'UPDATE asset_assemblies SET until_ms=? WHERE upload=? AND lease=?',
        Date.now() + leaseTime,
        upload.id,
        lease,
      ),
      409,
      'assembly_interrupted',
    );
    // Account deletion checks pending writes before erasing provider keys.
    requireThat(
      await db.run(
        `UPDATE asset_objects SET pending=1, expires=? WHERE key=? AND EXISTS (
          SELECT 1 FROM asset_assemblies a JOIN zones z ON z.id=asset_objects.zone
          JOIN spaces s ON s.id=z.space JOIN users u ON u.id=s.owner
          WHERE a.key=asset_objects.key AND a.lease=? AND u.deleting=0
        )`,
        Date.now() + leaseTime,
        key,
        lease,
      ),
      409,
      'assembly_interrupted',
    );
    await provider.complete(key, progress.id, progress.tags);
    completed = true;
    const published = await db.run(
      `INSERT INTO blobs(zone,hash,size,created,storage_key)
        SELECT u.zone,u.hash,u.size,?,a.key FROM asset_uploads u JOIN asset_assemblies a ON a.upload=u.id
        WHERE u.id=? AND u.zone=? AND u.expires>? AND a.lease=? ON CONFLICT(zone,hash) DO NOTHING`,
      Date.now(),
      upload.id,
      zone,
      Date.now(),
      lease,
    );
    requireThat(published, 409, 'assembly_interrupted');
    await db.batch([
      ['UPDATE asset_objects SET pending=0, expires=0 WHERE key=?', key],
      ['DELETE FROM asset_uploads WHERE id=? AND zone=?', upload.id, zone],
    ]);
    return { received: count };
  } catch (error) {
    // The input parts remain immutable and resumable, even if a provider upload has expired.
    const owned = await db.run(
      'DELETE FROM asset_assemblies WHERE upload=? AND lease=?',
      upload.id,
      lease,
    );
    if (owned) {
      if (progress && !completed) await provider.abort(key, progress.id).catch(() => {});
    }
    await db.run(
      `UPDATE asset_objects SET pending=0, expires=0 WHERE key=?
         AND NOT EXISTS (SELECT 1 FROM asset_assemblies WHERE key=?)`,
      key,
      key,
    );
    throw error;
  }
}
