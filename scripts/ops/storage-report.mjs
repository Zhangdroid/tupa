import { readLarge, buffered, maximum } from './media-recovery.mjs';
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { inspectLocalObjects, verifiedObjects } from './recovery-core.mjs';

// Only previously enumerated files are read. SQL object keys are never paths.
function analyze(db, files, applied) {
  const multipart = applied.includes('0003_assets.sql');
  const disk = new Map();
  const counts = {
    objects: 0,
    bytes: 0,
    blobs: 0,
    parts: 0,
    missing: 0,
    corrupt: 0,
    untracked: 0,
    untrackedBytes: 0,
    reservedOrRetired: 0,
    unreferenced: 0,
    unreferencedBytes: 0,
    historicalOnly: 0,
    duplicateCopies: 0,
    duplicateBytes: 0,
  };
  for (const file of files) {
    if (!file.path.startsWith('files/')) continue;
    counts.objects++;
    counts.bytes += file.bytes;
    disk.set(file.path.slice(6), file);
  }
  function verify(key, hash, size) {
    const file = disk.get(key);
    if (!file) {
      counts.missing++;
      return false;
    }
    disk.delete(key);
    if (file.sha256 !== hash || (size !== undefined && file.bytes !== size)) {
      counts.corrupt++;
      return false;
    }
    return true;
  }
  const seen = new Set();
  // Keep the reference rules identical to DELETE /assets, including old revisions.
  const blobs = db.prepare(`SELECT b.*,
      EXISTS(SELECT 1 FROM records WHERE zone=b.zone AND json_extract(doc,'$.payload.assetId')=b.hash AND deleted=0) AS live,
      EXISTS(SELECT 1 FROM records WHERE zone=b.zone AND json_extract(doc,'$.payload.assetId')=b.hash)
        OR EXISTS(SELECT 1 FROM changes WHERE zone=b.zone AND json_extract(doc,'$.payload.assetId')=b.hash) AS retained
      FROM blobs b`);
  for (const blob of blobs.iterate()) {
    counts.blobs++;
    if (!verify(blob.storage_key ?? blob.zone + '/' + blob.hash, blob.hash, blob.size)) continue;
    if (seen.has(blob.hash)) {
      counts.duplicateCopies++;
      counts.duplicateBytes += blob.size;
    }
    seen.add(blob.hash);
    if (!blob.retained) {
      counts.unreferenced++;
      counts.unreferencedBytes += blob.size;
    } else if (!blob.live) counts.historicalOnly++;
  }
  if (multipart) {
    for (const row of db.prepare('SELECT storage_key,hash FROM asset_parts').iterate()) {
      counts.parts++;
      verify(row.storage_key, row.hash);
    }
    for (const { key } of db.prepare('SELECT key FROM asset_objects').iterate()) {
      if (disk.delete(key)) counts.reservedOrRetired++;
    }
  }
  for (const file of disk.values()) {
    counts.untracked++;
    counts.untrackedBytes += file.bytes;
  }
  return {
    version: 1,
    ok: !counts.corrupt && !counts.missing && !counts.untracked,
    summary: counts,
  };
}

export function storageReport(source) {
  return inspectLocalObjects(source, analyze);
}

export function inspectInstallationStorage(source) {
  return inspectLocalObjects(source, analyze, true);
}

// An inventory is one complete offline listing of a dedicated bucket.
// Do not count unlisted objects as deleted or publish keys in diagnostics.
async function listing(file) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error('invalid_inventory');
    const data = await handle.readFile();
    if (data.length !== stat.size) throw Error('changed_inventory');
    const { version, complete, objects } = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(data),
    );
    if (version !== 1 || complete !== true || !Array.isArray(objects))
      throw Error('incomplete_inventory');
    const entries = new Map();
    for (const { key, bytes, sha256 } of objects) {
      if (
        typeof key !== 'string' ||
        !key ||
        entries.has(key) ||
        !Number.isSafeInteger(bytes) ||
        bytes < 0 ||
        (sha256 !== undefined && (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)))
      )
        throw Error('invalid_inventory');
      entries.set(key, { bytes, sha256 });
    }
    return entries;
  } finally {
    await handle.close();
  }
}
export async function compareBucket(archive, { inventory, read, storage }) {
  if ((inventory !== undefined) === (read !== undefined)) throw Error('select_one');
  const expected = await verifiedObjects(archive);
  const entries = inventory !== undefined ? await listing(inventory) : undefined;
  const counts = {
    expected: expected.size,
    verified: 0,
    sizeOnly: 0,
    missing: 0,
    mismatch: 0,
    unreadable: 0,
    extra: entries ? 0 : null,
  };
  if (!entries) {
    for (const [key, row] of expected) {
      if (
        row.bytes > (storage?.range ? maximum : buffered) ||
        !/^(assets\/)?[a-f0-9-]{36}\/[a-f0-9]{64}(\/[a-f0-9]{64})?$/.test(key)
      )
        throw Error('incompatible_storage');
    }
  }
  for (const [key, target] of expected) {
    let item;
    if (entries) {
      item = entries.get(key);
      entries.delete(key);
    } else {
      try {
        if (target.bytes > buffered) {
          const present = await readLarge(storage, {
            key,
            size: target.bytes,
            hash: target.sha256,
          });
          if (present) counts.verified++;
          else counts.missing++;
          continue;
        }
        const body = await read(key);
        if (body !== null) {
          if (!(body instanceof ArrayBuffer)) throw Error('invalid_body');
          item = {
            bytes: body.byteLength,
            sha256: createHash('sha256').update(new Uint8Array(body)).digest('hex'),
          };
        }
      } catch (error) {
        if (error.message === 'missing_or_corrupt_object') {
          counts.mismatch++;
          continue;
        }
        counts.unreadable++;
        continue;
      }
    }
    if (!item) counts.missing++;
    else if (
      item.bytes !== target.bytes ||
      (item.sha256 !== undefined && item.sha256 !== target.sha256)
    )
      counts.mismatch++;
    else if (item.sha256 === undefined) counts.sizeOnly++;
    else counts.verified++;
  }
  if (entries) counts.extra = entries.size;
  return {
    version: 1,
    mode: entries ? 'inventory' : 'read',
    ok: counts.verified === expected.size && !counts.extra,
    summary: counts,
  };
}
// Enforce the buffered driver limit even when an object changed size or
// the service omitted Content-Length. An interrupted read is inconclusive.
export async function readOnlyFetch(request, init) {
  if (request.method !== 'GET') throw Error('unexpected_method');
  const response = await fetch(request, init);
  if (!response.ok || !response.body || request.headers.has('range')) return response;
  let total = 0;
  const body = response.body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > 32 * 1024 * 1024) throw Error('remote_asset_too_large');
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, { status: response.status });
}

export async function storageCommand(args) {
  let report;
  if (args.length === 2 && args[0] === '--data') report = await storageReport(args[1]);
  else if (args.length === 4 && args[0] === '--archive' && args[2] === '--inventory')
    report = await compareBucket(args[1], { inventory: args[3] });
  else if (args.length === 3 && args[0] === '--archive' && args[2] === '--verify-s3') {
    const { s3 } = await import(new URL('../../dist/recovery-s3.mjs', import.meta.url).href);
    const storage = s3(process.env, readOnlyFetch).storage;
    report = await compareBucket(args[1], { read: storage.get, storage });
  } else throw Error('invalid_arguments');
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
}
