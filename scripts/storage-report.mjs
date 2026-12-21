import { inspectLocalObjects } from './recovery-core.mjs';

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

export async function storageCommand(args) {
  if (args.length !== 2 || args[0] !== '--data') throw Error('invalid_arguments');
  const report = await storageReport(args[1]);
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
}
