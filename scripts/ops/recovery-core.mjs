import { buffered, maximum, readLarge, restoreLarge, indexLarge } from './media-recovery.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const defaultMigrations = fileURLToPath(
  new URL('../../server/storage/migrations/', import.meta.url),
);
const database = 'cloud.sqlite';
const format = 'tupa.local.v1';
const sidecar = /^cloud\.sqlite-(wal|shm|journal)(?:\/|$)/i;

function check(condition, error) {
  if (!condition) throw Error(error);
}

// Validate parent components too. macOS provides these system aliases for temporary files.
async function directory(path, outside) {
  check(typeof path === 'string' && path.length, 'invalid_path');
  const top = resolve(path);
  for (let entry = top; ; entry = dirname(entry)) {
    const info = await lstat(entry);
    const alias =
      process.platform === 'darwin' &&
      ['/var', '/tmp'].includes(entry) &&
      (await realpath(entry)) === '/private' + entry;
    check(info.isDirectory() || alias, 'unsafe_directory');
    if (outside) check(info.dev !== outside.dev || info.ino !== outside.ino, 'nested_destination');
    if (dirname(entry) === entry) break;
  }
  return realpath(top);
}

async function fresh(source, destination, build) {
  const root = await directory(source);
  check(typeof destination === 'string' && destination.length, 'invalid_destination');
  const path = resolve(destination);
  const parent = await directory(dirname(path), await lstat(root));
  const target = join(parent, basename(path));
  async function unused() {
    const current = await lstat(target).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    check(!current, 'destination_exists');
  }
  await unused();
  const temp = await mkdtemp(join(parent, '.tupa-stage-'));
  try {
    const result = await build(root, temp);
    await unused();
    await rename(temp, target);
    return result;
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }
}

// Use only discovered names. Never interpret paths supplied by a manifest or SQL row.
async function tree(root) {
  const entries = [];
  async function walk(prefix) {
    for (const name of (await readdir(join(root, prefix))).sort()) {
      check(!name.includes('\\') && !name.includes('\uFFFD'), 'invalid_filename');
      const path = prefix + name;
      const info = await lstat(join(root, path), { bigint: true });
      const dir = info.isDirectory();
      check(dir || (info.isFile() && info.nlink === 1n), 'unsafe_entry');
      entries.push({ path, dir, size: info.size, stamp: info.ctimeNs, inode: info.ino });
      if (dir) await walk(path + '/');
    }
  }
  await walk('');
  return entries;
}

async function copy(source, target, entries) {
  for (const { path, dir } of entries) {
    const out = join(target, path);
    if (dir) await mkdir(out, { mode: 0o700 });
    else {
      await copyFile(join(source, path), out, constants.COPYFILE_EXCL);
      await chmod(out, 0o600);
    }
  }
}

async function snapshot(source, target) {
  const entries = await tree(source);
  check(
    entries.some((e) => e.path === database && !e.dir && e.size > 0n),
    'missing_database',
  );
  const files = entries.filter(({ path, size, dir }) => {
    if (!sidecar.test(path)) return true;
    check(
      !dir && (path === database + '-shm' || (path === database + '-wal' && size === 0n)),
      'unclean_database',
    );
    return false;
  });
  await copy(source, target, files);
  check(isDeepStrictEqual(entries, await tree(source)), 'source_changed');
}

async function inventory(root) {
  const files = [];
  for (const { path, size, dir } of await tree(root)) {
    if (dir) continue;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(join(root, path))) hash.update(chunk);
    files.push({ path, bytes: Number(size), sha256: hash.digest('hex') });
  }
  return files;
}

// Compare two private scratch copies before opening either database. A valid
// backup from the wrong point in time may still pass its own manifest checks.
export async function sameInstallation(reference, restored) {
  const original = await inventory(await directory(reference));
  return isDeepStrictEqual(original, await inventory(await directory(restored)));
}

function summary(files) {
  return { files: files.length, bytes: files.reduce((n, f) => n + f.bytes, 0) };
}

function migrationNames(db) {
  return db
    .prepare('SELECT name FROM migrations ORDER BY name')
    .all()
    .map((row) => row.name);
}

function validateMetadata(db, expected) {
  check(db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', 'database_corrupt');
  check(!db.prepare('PRAGMA foreign_key_check').get(), 'broken_foreign_key');
  const applied = migrationNames(db);
  check(applied[0] === '0001_cloud.sql', 'unknown_database');
  if (expected) check(isDeepStrictEqual(applied, expected), 'incompatible_migrations');
  const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?");
  for (const name of ['users', 'spaces', 'zones', 'sessions', 'records', 'changes', 'blobs']) {
    check(table.get(name), 'missing_table');
  }
  for (const [migration, tables] of [
    ['0003_assets.sql', ['asset_parts', 'asset_objects']],
    ['0012_access_audit.sql', ['access_audit']],
    ['0013_proposals.sql', ['proposals']],
    ['0014_projection_index.sql', ['projection_heads', 'projection_index']],
    ['0016_jobs.sql', ['jobs']],
    ['0019_entity_keys.sql', ['entity_keys', 'entity_key_jobs']],
    ['0020_personal_memory.sql', ['memory_rules', 'personal_memories']],
    ['0021_identity_isolation.sql', ['identity_isolation']],
    ['0022_apps.sql', ['apps']],
    ['0023_connections.sql', ['connection_tokens']],
    ['0026_assistant.sql', ['assistant_settings', 'assistant_conversations', 'assistant_messages']],
    ['0027_profile.sql', ['user_settings', 'user_photos']],
    ['0030_app_defaults.sql', ['app_default_writes']],
    ['0031_app_asset_uploads.sql', ['app_asset_uploads']],
    ['0033_zone_members.sql', ['zone_invites', 'zone_members']],
    ['0034_thumbnails.sql', ['thumbnails']],
    ['0039_assistant_agreements.sql', ['assistant_agreements']],
    ['0040_problems.sql', ['problems']],
    ['0044_change_marks.sql', ['change_marks']],
    ['0045_background_usage.sql', ['background_usage']],
    ['0046_background_steps.sql', ['background_steps']],
    ['0047_media.sql', ['asset_blocks', 'asset_assemblies']],
    ['0048_copies.sql', ['copy_plans', 'copy_runs', 'copy_receipts']],
  ]) {
    if (applied.includes(migration))
      for (const name of tables) check(table.get(name), 'missing_table');
  }
  if (applied.includes('0044_change_marks.sql')) {
    check(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='change_mark' AND tbl_name='changes'",
        )
        .get(),
      'incompatible_migrations',
    );
    check(
      !db
        .prepare(
          "SELECT 1 FROM change_marks WHERE length(mark) <> 32 OR mark GLOB '*[^0-9a-f]*' LIMIT 1",
        )
        .get(),
      'database_corrupt',
    );
  }
  if (applied.includes('0028_app_memory.sql')) {
    check(
      db.prepare("SELECT 1 FROM pragma_table_info('memory_rules') WHERE name='field'").get(),
      'incompatible_migrations',
    );
    for (const trigger of [
      'personal_add',
      'personal_refresh',
      ...(applied.includes('0030_app_defaults.sql') ? ['personal_default_write'] : []),
      'app_memory_changed',
      'app_memory_removed',
    ])
      check(
        db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name=?").get(trigger),
        'incompatible_migrations',
      );
  }
  if (applied.includes('0018_login_sessions.sql')) {
    check(
      db.prepare("SELECT 1 FROM pragma_table_info('sessions') WHERE name='session_id'").get(),
      'incompatible_migrations',
    );
    check(
      !db
        .prepare("SELECT 1 FROM sessions WHERE scope='session' AND session_id IS NULL LIMIT 1")
        .get(),
      'database_corrupt',
    );
  }
  return applied;
}

function validateDatabase(db, files, expected, objects, damage) {
  validateFiles(db, files, validateMetadata(db, expected), objects, damage);
}

function validateFiles(db, files, applied, objects, damage) {
  const byPath = new Map(files.map((f) => [f.path, f]));
  function asset(key, hash, size) {
    const file = byPath.get('files/' + key);
    if (!file || file.sha256 !== hash || (size !== undefined && file.bytes !== size)) {
      check(damage, 'missing_or_corrupt_object');
      damage.set(key, { hash, size, exists: !!file });
      return;
    }
    objects?.set(key, { bytes: file.bytes, sha256: file.sha256 });
  }
  for (const row of db.prepare('SELECT * FROM blobs').iterate()) {
    asset(row.storage_key ?? row.zone + '/' + row.hash, row.hash, row.size);
  }
  if (applied.includes('0003_assets.sql')) {
    for (const row of db.prepare('SELECT storage_key,hash FROM asset_parts').iterate()) {
      asset(row.storage_key, row.hash);
    }
  }
}

// Even read-only SQLite opens can create WAL sidecars. Inspect only an isolated copy.
async function validate(root, files, expected, objects, damage) {
  check(
    files.some((f) => f.path === database && f.bytes > 0),
    'missing_database',
  );
  const temp = await mkdtemp(join(tmpdir(), 'tupa-verify-'));
  try {
    const path = join(temp, database);
    await copyFile(join(root, database), path, constants.COPYFILE_EXCL);
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      validateDatabase(db, files, expected, objects, damage);
    } finally {
      db.close();
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

// Read only object keys referenced by this database. Stale objects pending
// garbage collection are not part of the restore set.
// Buffered adapters must be able to serve every blob and resume every reservation.
async function remoteRows(root, storage) {
  const limit = storage.multipart && storage.range ? maximum : buffered;
  const db = new DatabaseSync(join(root, database), { readOnly: true });
  try {
    const rows = db
      .prepare('SELECT * FROM blobs')
      .all()
      .map((row) => ({
        key: row.storage_key ?? row.zone + '/' + row.hash,
        zone: row.zone,
        hash: row.hash,
        size: row.size,
      }));
    if (migrationNames(db).includes('0003_assets.sql')) {
      check(
        !db.prepare('SELECT 1 FROM asset_uploads WHERE size > ? LIMIT 1').get(limit),
        'remote_asset_too_large',
      );
      rows.push(
        ...db.prepare('SELECT storage_key AS key,hash,NULL AS size FROM asset_parts').all(),
      );
    }
    for (const { key, hash, size } of rows) {
      check(size === null || size <= limit, 'remote_asset_too_large');
      check(
        /^(assets\/)?[a-f0-9-]{36}\/[a-f0-9]{64}(\/[a-f0-9]{64})?$/.test(key) &&
          /^[a-f0-9]{64}$/.test(hash),
        'invalid_object_key',
      );
      if (size === null) {
        const part = await lstat(join(root, 'files', key)).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
        });
        check(!part || part.size <= buffered, 'remote_asset_too_large');
      }
    }
    return rows;
  } finally {
    db.close();
    // Read-only SQLite can create transient sidecars inside this private staging copy.
    for (const suffix of ['-wal', '-shm']) await rm(join(root, database + suffix), { force: true });
  }
}

function checkObject(bytes, row) {
  check(
    bytes &&
      (row.size === null || bytes.byteLength === row.size) &&
      createHash('sha256').update(new Uint8Array(bytes)).digest('hex') === row.hash,
    'missing_or_corrupt_object',
  );
}

async function hydrate(data, storage) {
  for (const row of await remoteRows(data, storage)) {
    if (row.size > buffered) {
      const path = join(data, 'files', row.key);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      check(await readLarge(storage, row, path), 'missing_or_corrupt_object');
      continue;
    }
    const bytes = await storage.get(row.key);
    checkObject(bytes, row);
    const file = join(data, 'files', row.key);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const prior = await readFile(file).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (prior) checkObject(prior, row);
    else await writeFile(file, new Uint8Array(bytes), { flag: 'wx', mode: 0o600 });
  }
}

export async function backup(source, destination, storage) {
  return fresh(source, destination, async (root, stage) => {
    const data = join(stage, 'data');
    await mkdir(data, { mode: 0o700 });
    await snapshot(root, data);
    if (storage) await hydrate(data, storage);
    const files = await inventory(data);
    await validate(data, files);
    await writeFile(join(stage, 'manifest.json'), JSON.stringify({ format, files }) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
    return summary(files);
  });
}

async function checkedArchive(root, target, objects) {
  const entries = await tree(root);
  check(
    entries.every(
      ({ path }) => path === 'data' || path.startsWith('data/') || path === 'manifest.json',
    ),
    'unexpected_archive_entry',
  );
  const data = await directory(join(root, 'data'));
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  if (target) await copy(data, target, await tree(data));
  const files = await inventory(target ?? data);
  check(isDeepStrictEqual(manifest, { format, files }), 'archive_mismatch');
  check(
    !entries.some(({ path }) => path.startsWith('data/') && sidecar.test(path.slice(5))),
    'unexpected_sidecar',
  );
  await validate(target ?? data, files, undefined, objects);
  return summary(files);
}

// Private operator data. Never print the keys or trust an unverified manifest.
export async function verifiedObjects(archive) {
  const objects = new Map();
  await checkedArchive(await directory(archive), undefined, objects);
  return objects;
}

export async function verify(archive) {
  return checkedArchive(await directory(archive));
}

// Preserve newer records and secrets from a stopped installation. Only
// verified objects at the exact same storage key may fill gaps in the copy.
export async function repair(source, destination, archive) {
  const donor = await directory(archive);
  await directory(dirname(resolve(destination)), await lstat(donor));
  return fresh(source, destination, async (root, stage) => {
    await snapshot(root, stage);
    const damage = new Map();
    await validate(stage, await inventory(stage), undefined, undefined, damage);
    check(damage.size, 'no_damaged_objects');
    const before = await tree(donor);
    const verified = await verifiedObjects(donor);
    let missing = 0;
    for (const [key, { hash, size, exists }] of damage) {
      const file = verified.get(key);
      check(
        file && file.sha256 === hash && (size === undefined || size === file.bytes),
        'repair_source_incomplete',
      );
      // A manifest entry alone is insufficient. verifiedObjects checked the
      // actual archive tree, donor database and file digest for this key.
      const path = join(stage, 'files', key);
      if (exists) await rm(path);
      else missing++;
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await copyFile(join(donor, 'data', 'files', key), path, constants.COPYFILE_EXCL);
      await chmod(path, 0o600);
    }
    check(isDeepStrictEqual(before, await tree(donor)), 'archive_changed');
    const files = await inventory(stage);
    await validate(stage, files);
    return { ...summary(files), missing, corrupt: damage.size - missing };
  });
}

export async function restore(archive, destination) {
  return fresh(archive, destination, async (root, stage) => {
    const result = await checkedArchive(root, stage);
    await prepareTarget(stage, []);
    return result;
  });
}

// An upload ID belongs to the source bucket only. Verified input parts can resume everywhere.
async function prepareTarget(stage, rows) {
  const db = new DatabaseSync(join(stage, database));
  try {
    if (!migrationNames(db).includes('0047_media.sql')) {
      check(!rows.some((row) => row.size > buffered), 'upgrade_before_remote_restore');
      return;
    }
    if (
      !rows.some((row) => row.size > buffered) &&
      !db.prepare('SELECT 1 FROM asset_assemblies LIMIT 1').get()
    )
      return;
    db.exec('BEGIN; DELETE FROM asset_assemblies');
    for (const row of rows)
      if (row.size > buffered) await indexLarge(db, row, join(stage, 'files', row.key));
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

// An exclusive destination that lacks conditional writes (B2) needs fresh names. Never
// carry retired source keys into a target where a cleanup job might delete unrelated bytes.
async function relocate(stage, rows) {
  const db = new DatabaseSync(join(stage, database));
  try {
    check(migrationNames(db).includes('0047_media.sql'), 'upgrade_before_remote_restore');
    db.exec('PRAGMA foreign_keys=ON; BEGIN');
    const reserve = db.prepare(
      'INSERT INTO asset_objects(key,zone,expires,pending) VALUES(?,?,0,0)',
    );
    const original = db.prepare('UPDATE blobs SET storage_key=? WHERE zone=? AND hash=?');
    const input = db.prepare('UPDATE asset_parts SET storage_key=? WHERE storage_key=?');
    const source = db.prepare('SELECT zone FROM asset_objects WHERE key=?');
    for (const row of rows) {
      const zone = row.zone ?? source.get(row.key)?.zone;
      check(typeof zone === 'string' && /^[a-f0-9-]{36}$/.test(zone), 'invalid_object_key');
      const key = 'assets/' + zone + '/' + row.hash + '/' + randomBytes(32).toString('hex');
      reserve.run(key, zone);
      const updated = row.zone ? original.run(key, zone, row.hash) : input.run(key, row.key);
      check(updated.changes === 1, 'invalid_object_key');
      const path = join(stage, 'files', key);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await rename(join(stage, 'files', row.key), path);
      row.key = key;
    }
    db.exec(`DELETE FROM asset_objects WHERE NOT EXISTS(SELECT 1 FROM asset_parts WHERE storage_key=asset_objects.key)
      AND NOT EXISTS(SELECT 1 FROM blobs WHERE storage_key=asset_objects.key); COMMIT`);
  } finally {
    db.close();
  }
}

// Never replace existing remote content. The adapter must use conditional creates.
// Retry after interruption against the same new bucket and a fresh local target.
export async function restoreRemote(archive, destination, storage, freshKeys = false) {
  return fresh(archive, destination, async (root, stage) => {
    const result = await checkedArchive(root, stage);
    const rows = await remoteRows(stage, storage);
    await prepareTarget(stage, rows);
    if (freshKeys) await relocate(stage, rows);
    for (const row of rows) {
      if (row.size > buffered) {
        await restoreLarge(storage, row, join(stage, 'files', row.key));
        continue;
      }
      const prior = await storage.get(row.key);
      if (prior === null) {
        const bytes = await readFile(join(stage, 'files', row.key));
        checkObject(bytes, row);
        await storage.put(
          row.key,
          new Uint8Array(bytes).buffer,
          row.size === null ? undefined : 'original',
        );
        checkObject(await storage.get(row.key), row);
      } else checkObject(prior, row);
    }
    return result;
  });
}

export async function upgrade(source, destination, migrations = defaultMigrations) {
  const folder = await directory(migrations);
  const names = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
  for (const name of names) check((await lstat(join(folder, name))).isFile(), 'invalid_migration');
  return fresh(source, destination, async (root, stage) => {
    await snapshot(root, stage);
    const files = await inventory(stage);
    const db = new DatabaseSync(join(stage, database));
    try {
      const applied = validateMetadata(db);
      validateFiles(db, files, applied);
      check(isDeepStrictEqual(applied, names.slice(0, applied.length)), 'incompatible_migrations');
      db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
      for (const name of names.slice(applied.length)) {
        db.exec(await readFile(join(folder, name), 'utf8'));
        db.prepare('INSERT INTO migrations(name) VALUES(?)').run(name);
      }
      db.exec('COMMIT');
    } finally {
      db.close();
    }
    // A clean close must leave all committed changes in the main database.
    const upgraded = await inventory(stage);
    check(!upgraded.some(({ path }) => sidecar.test(path)), 'unclean_database');
    await validate(stage, upgraded, names);
    return summary(upgraded);
  });
}

// Diagnostic mode reads a stopped local installation without opening the source
// database. Return only fixed identifiers and aggregate counts.
export function inspectInstallation(source) {
  return inspectStopped(source);
}

export function inspectLocalObjects(source, summarize, includeInstallation = false) {
  check(typeof summarize === 'function', 'invalid_report');
  return inspectStopped(source, summarize, includeInstallation);
}

async function inspectStopped(source, summarize, includeInstallation) {
  const root = await directory(source);
  const scratch = await directory(tmpdir(), await lstat(root));
  const before = await tree(root);
  check(
    !before.some(
      (e) =>
        sidecar.test(e.path) &&
        (e.dir ||
          (e.path !== database + '-shm' && !(e.path === database + '-wal' && e.size === 0n))),
    ),
    'unclean_database',
  );
  check(
    before.some((e) => e.path === database && !e.dir && e.size > 0n),
    'missing_database',
  );
  const temp = await mkdtemp(join(scratch, 'tupa-inspect-'));
  try {
    const path = join(temp, database);
    await copyFile(join(root, database), path, constants.COPYFILE_EXCL);
    const files = await inventory(root);
    const names = (await readdir(defaultMigrations)).filter((n) => n.endsWith('.sql')).sort();
    check(isDeepStrictEqual(before, await tree(root)), 'source_changed');
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const applied = validateMetadata(db);
      if (!summarize) validateFiles(db, files, applied);
      check(isDeepStrictEqual(applied, names.slice(0, applied.length)), 'incompatible_migrations');
      // Share the same private database copy, file inventory and streaming
      // digests between storage diagnostics and the general health report.
      const report = summarize?.(db, files, applied);
      if (summarize && !includeInstallation) return report;
      const pendingMigrations = names.length - applied.length;
      const queue = applied.includes('0007_memory.sql')
        ? db
            .prepare(
              'SELECT count(*) FILTER (WHERE attempts<4) AS pending,count(*) FILTER (WHERE attempts>=4) AS failed FROM memory_jobs',
            )
            .get()
        : null;
      const jobs = applied.includes('0016_jobs.sql')
        ? db
            .prepare(
              "SELECT count(*) FILTER (WHERE state IN ('queued','running')) AS pending,count(*) FILTER (WHERE state='failed') AS failed FROM jobs",
            )
            .get()
        : null;
      return {
        ...summary(files),
        pendingMigrations,
        queue,
        jobs,
        ...(report ? { storage: report.summary } : {}),
      };
    } finally {
      db.close();
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
