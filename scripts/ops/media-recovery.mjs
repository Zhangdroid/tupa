// Transfer large originals without trusting a provider checksum or buffering a whole video.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

export const buffered = 32 * 1024 ** 2;
export const maximum = 128 * 1024 ** 3;
const block = 4 * 1024 ** 2;

export async function readLarge(storage, row, path) {
  const stream = await storage.range(row.key, row.size, 0, row.size, new AbortController().signal);
  if (!stream) return false;
  const existing =
    path &&
    (await lstat(path).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    }));
  const file = path && !existing ? await open(path, 'wx', 0o600) : undefined;
  const sum = createHash('sha256');
  let n = 0;
  try {
    for await (const data of stream) {
      n += data.length;
      if (n > row.size) throw Error('missing_or_corrupt_object');
      sum.update(data);
      if (file) await file.writeFile(data);
    }
    if (n !== row.size || sum.digest('hex') !== row.hash) throw Error('missing_or_corrupt_object');
    return true;
  } finally {
    await file?.close();
  }
}

export async function restoreLarge(storage, row, path) {
  if (await readLarge(storage, row)) return;
  const provider = storage.multipart;
  const id = await provider.start(row.key);
  const tags = [];
  const sum = createHash('sha256');
  let size = 0;
  try {
    const file = await open(path, 'r');
    try {
      while (size < row.size) {
        const bytes = new Uint8Array(Math.min(block * 4, row.size - size));
        let filled = 0;
        while (filled < bytes.length) {
          const { bytesRead } = await file.read(
            bytes,
            filled,
            bytes.length - filled,
            size + filled,
          );
          if (!bytesRead) throw Error('missing_or_corrupt_object');
          filled += bytesRead;
        }
        sum.update(bytes);
        tags.push(await provider.part(row.key, id, tags.length + 1, bytes));
        size += bytes.length;
      }
    } finally {
      await file.close();
    }
    if (sum.digest('hex') !== row.hash) throw Error('missing_or_corrupt_object');
    await provider.complete(row.key, id, tags);
  } catch (error) {
    await provider.abort(row.key, id).catch(() => {});
    throw error;
  }
  if (!(await readLarge(storage, row))) throw Error('missing_or_corrupt_object');
}

// Older local snapshots have whole-file digests only. Rebuild the seek index after verification.
export async function indexLarge(db, row, path) {
  const count = db
    .prepare('SELECT count(*) AS n FROM asset_blocks WHERE zone=? AND hash=?')
    .get(row.zone, row.hash);
  const insert = db.prepare('INSERT INTO asset_blocks(zone,hash,part,digest) VALUES(?,?,?,?)');
  const lookup = db.prepare('SELECT digest FROM asset_blocks WHERE zone=? AND hash=? AND part=?');
  let part = 0,
    used = 0,
    hash = createHash('sha256');
  function commit() {
    const value = hash.digest('hex');
    part++;
    if (!count.n) insert.run(row.zone, row.hash, part, value);
    else if (lookup.get(row.zone, row.hash, part)?.digest !== value)
      throw Error('invalid_block_receipts');
    hash = createHash('sha256');
    used = 0;
  }
  for await (const data of createReadStream(path)) {
    let offset = 0;
    while (offset < data.length) {
      const length = Math.min(block - used, data.length - offset);
      hash.update(data.subarray(offset, offset + length));
      used += length;
      offset += length;
      if (used === block) commit();
    }
  }
  if (used) commit();
  if (count.n && count.n !== part) throw Error('invalid_block_receipts');
}
