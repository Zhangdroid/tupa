import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cp,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { backup, repair, restore, upgrade, verify } from './recovery-core.mjs';

const migrations = fileURLToPath(new URL('../../server/storage/migrations/', import.meta.url));
const cli = fileURLToPath(new URL('./recovery.mjs', import.meta.url));
const zone = '01900000-0000-7000-8000-000000000001';
const bytes = Buffer.from([0, 255, 4, 1]);
const hash = createHash('sha256').update(bytes).digest('hex');
const key = 'assets/' + zone + '/' + hash + '/' + '1'.repeat(64);

async function fixture(t, old = false) {
  const root = await mkdtemp(join(tmpdir(), 'tupa-recovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const archive = join(root, 'archive');
  const target = join(root, 'target');
  await mkdir(join(source, 'outbox'), { recursive: true });
  await writeFile(join(source, 'bootstrap'), 'disposable');
  await writeFile(join(source, 'outbox', 'message.json'), '{}');
  const object = join(source, 'files', old ? zone + '/' + hash : key);
  await mkdir(dirname(object), { recursive: true });
  await writeFile(object, bytes);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  try {
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE migrations(name TEXT PRIMARY KEY)');
    for (const name of (await readdir(migrations)).filter((n) => n.endsWith('.sql')).sort()) {
      db.exec(await readFile(join(migrations, name), 'utf8'));
      db.prepare('INSERT INTO migrations VALUES(?)').run(name);
      if (old) break;
    }
    db.exec(`
      INSERT INTO users(id,email,pass,name,quota,created) VALUES('user','a@example.test','x','A',0,0);
      INSERT INTO spaces VALUES('space','user');
      INSERT INTO zones VALUES('${zone}','space','Personal');
    `);
    db.prepare('INSERT INTO blobs(zone,hash,size,created) VALUES(?,?,?,0)').run(
      zone,
      hash,
      bytes.length,
    );
    if (!old) {
      db.prepare('INSERT INTO asset_objects VALUES(?,?,0,0)').run(key, zone);
      db.prepare('UPDATE blobs SET storage_key=?').run(key);
    }
    db.prepare(
      "INSERT INTO records VALUES(?, 'id', 'tupa.note', ?, 'op', '1', '1', 0, 'needle', NULL)",
    ).run(zone, JSON.stringify({ payload: { title: 'Needle' } }));
  } finally {
    db.close();
  }
  return { source, root, archive, target, object };
}

for (const missing of [true, false]) {
  await test(
    'repairs a ' + (missing ? 'missing' : 'damaged') + ' object without rolling records back',
    async (t) => {
      const { source, archive, target, object } = await fixture(t);
      await backup(source, archive);
      const db = new DatabaseSync(join(source, 'cloud.sqlite'));
      db.exec("UPDATE records SET op='newer',stamp='2',doc='{}'");
      db.close();
      await writeFile(join(source, 'bootstrap'), 'new-secret');
      if (missing) await rm(join(source, 'files'), { recursive: true });
      else await writeFile(object, Buffer.from('oops'));
      const before = await readFile(join(source, 'cloud.sqlite'));
      const run = spawnSync(process.execPath, [cli, 'repair', source, archive, target], {
        encoding: 'utf8',
      });
      assert.equal(run.status, 0, run.stderr);
      const result = JSON.parse(run.stdout);
      assert.equal(result.missing, Number(missing));
      assert.equal(result.corrupt, Number(!missing));
      for (const value of [source, archive, target, zone, hash, 'new-secret'])
        assert.ok(!run.stdout.includes(value));
      assert.deepEqual(await readFile(join(target, 'cloud.sqlite')), before);
      assert.deepEqual(await readFile(join(source, 'cloud.sqlite')), before);
      assert.equal(await readFile(join(target, 'bootstrap'), 'utf8'), 'new-secret');
      assert.deepEqual(await readFile(join(target, 'files', key)), bytes);
      if (missing) await assert.rejects(lstat(object), { code: 'ENOENT' });
      else assert.equal(await readFile(object, 'utf8'), 'oops');
      await verify(archive);
      await assert.rejects(repair(source, target, archive), /destination_exists/);
      await assert.rejects(repair(source, join(archive, 'copy'), archive), /nested_destination/);
    },
  );
}

await test('publishes nothing for a mismatched, incomplete or damaged donor', async (t) => {
  const { source, archive, target, object } = await fixture(t);
  await backup(source, archive);
  await assert.rejects(repair(source, target, archive), /no_damaged_objects/);
  await rm(object);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  const another = key.slice(0, -1) + '2';
  db.prepare('INSERT INTO asset_objects VALUES(?,?,0,0)').run(another, zone);
  db.prepare('UPDATE blobs SET storage_key=?').run(another);
  db.close();
  await assert.rejects(repair(source, target, archive), /repair_source_incomplete/);
  await assert.rejects(lstat(target), { code: 'ENOENT' });
  await writeFile(join(archive, 'data', 'files', key), 'oops');
  await assert.rejects(repair(source, target, archive), /archive_mismatch/);
  await assert.rejects(lstat(target), { code: 'ENOENT' });
});

await test('refuses to certify a database with a missing checkpoint trigger', async (t) => {
  const { source, archive } = await fixture(t);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  db.exec('DROP TRIGGER change_mark');
  db.close();
  await assert.rejects(backup(source, archive), /incompatible_migrations/);
  await assert.rejects(lstat(archive), { code: 'ENOENT' });
});

function query(root, sql) {
  const db = new DatabaseSync(join(root, 'cloud.sqlite'), { readOnly: true });
  try {
    return db.prepare(sql).get();
  } finally {
    db.close();
  }
}

await test('CLI round trip preserves users, history, FTS, files and private state', async (t) => {
  const { source, archive, target } = await fixture(t);
  for (const args of [
    ['backup', source, archive],
    ['verify', archive],
    ['restore', archive, target],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).files, 4);
    assert.ok(!result.stdout.includes('disposable'));
  }
  assert.deepEqual(await readFile(join(target, 'files', key)), bytes);
  assert.equal(await readFile(join(target, 'bootstrap'), 'utf8'), 'disposable');
  assert.equal(await readFile(join(target, 'outbox/message.json'), 'utf8'), '{}');
  assert.equal(query(target, 'SELECT id FROM users').id, 'user');
  assert.equal(query(target, 'SELECT op FROM changes').op, 'op');
  assert.equal(
    query(target, "SELECT search FROM record_fts WHERE record_fts MATCH 'needle'").search,
    'needle',
  );
  assert.deepEqual((await readdir(join(archive, 'data'))).sort(), [
    'bootstrap',
    'cloud.sqlite',
    'files',
    'outbox',
  ]);
  if (process.platform !== 'win32') {
    assert.equal((await lstat(archive)).mode & 0o077, 0);
    assert.equal((await lstat(join(target, 'bootstrap'))).mode & 0o077, 0);
  }
});

await test('upgrade applies real append-only migrations to a copy and preserves the source', async (t) => {
  const { source, target } = await fixture(t, true);
  const before = await readFile(join(source, 'cloud.sqlite'));
  await upgrade(source, target);
  assert.deepEqual(await readFile(join(source, 'cloud.sqlite')), before);
  assert.equal(
    query(target, 'SELECT count(*) n FROM migrations').n,
    (await readdir(migrations)).filter((n) => n.endsWith('.sql')).length,
  );
  assert.equal(
    query(target, "SELECT search FROM record_fts WHERE record_fts MATCH 'needle'").search,
    'needle',
  );
  assert.deepEqual(await readFile(join(target, 'files', zone, hash)), bytes);
});

await test('bad migration or history gap cannot replace or mutate the previous installation', async (t) => {
  const { source, root, target } = await fixture(t);
  const before = await readFile(join(source, 'cloud.sqlite'));
  const scripts = join(root, 'migrations');
  await cp(migrations, scripts, { recursive: true });
  await writeFile(join(scripts, '9999_test.sql'), "UPDATE users SET name='Changed'; INVALID;");
  await assert.rejects(upgrade(source, target, scripts));
  await writeFile(
    join(scripts, '9999_test.sql'),
    "DELETE FROM migrations WHERE name='0002_auth.sql';",
  );
  await assert.rejects(upgrade(source, target, scripts), /incompatible_migrations/);
  await writeFile(join(scripts, '9999_test.sql'), 'DROP TABLE changes;');
  await assert.rejects(upgrade(source, target, scripts), /missing_table/);
  await rm(join(scripts, '0002_auth.sql'));
  await assert.rejects(upgrade(source, target, scripts), /incompatible_migrations/);
  assert.deepEqual(await readFile(join(source, 'cloud.sqlite')), before);
  assert.deepEqual((await readdir(root)).sort(), ['migrations', 'source']);
});

await test('refuses existing targets, nested copies and symlinks in any path', async (t) => {
  const { source, root, archive, target } = await fixture(t);
  await backup(source, archive);
  await assert.rejects(backup(source, archive), /destination_exists/);
  await assert.rejects(restore(archive, source), /destination_exists/);
  await assert.rejects(upgrade(source, source), /destination_exists/);
  await assert.rejects(backup(source, join(source, 'files', 'nested')), /nested_destination/);
  const alias = join(root, 'alias');
  await symlink(source, alias, 'dir');
  await assert.rejects(backup(alias, target), /unsafe_directory/);
  await assert.rejects(backup(source, join(alias, 'nested')), /unsafe_directory/);
  await symlink(source, join(archive, 'data', 'linked'), 'dir');
  await assert.rejects(restore(archive, target), /unsafe_entry/);
  await link(join(source, 'bootstrap'), join(source, 'linked'));
  await assert.rejects(backup(source, target), /unsafe_entry/);
});

await test('corruption, extra files and manifest traversal fail before publishing a restore', async (t) => {
  const { source, archive, target } = await fixture(t);
  await backup(source, archive);
  const extra = join(archive, 'data', 'extra');
  await writeFile(extra, 'extra');
  await assert.rejects(verify(archive), /archive_mismatch/);
  await rm(extra);
  const path = join(archive, 'manifest.json');
  const original = await readFile(path, 'utf8');
  await writeFile(path, original.replace('bootstrap', '../bootstrap'));
  await assert.rejects(restore(archive, target), /archive_mismatch/);
  await writeFile(path, original);
  await writeFile(join(archive, 'data', 'bootstrap'), 'tamper');
  await assert.rejects(restore(archive, target), /archive_mismatch/);
  await assert.rejects(lstat(target), { code: 'ENOENT' });
});

await test('a dirty WAL, missing local object or corrupt database cannot produce a backup', async (t) => {
  const { source, archive, object } = await fixture(t);
  const wal = join(source, 'cloud.sqlite-wal');
  await writeFile(wal, 'pending');
  await assert.rejects(backup(source, archive), /unclean_database/);
  await rm(wal);
  await writeFile(object, Buffer.alloc(bytes.length));
  await assert.rejects(backup(source, archive), /missing_or_corrupt_object/);
  await rm(object);
  await assert.rejects(backup(source, archive), /missing_or_corrupt_object/);
  await writeFile(join(source, 'cloud.sqlite'), 'broken');
  await assert.rejects(backup(source, archive));
  await assert.rejects(lstat(archive), { code: 'ENOENT' });
});

await test('preserves pending upload parts and excludes empty WAL sidecars', async (t) => {
  const { source, archive, target } = await fixture(t);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  const partKey = key.slice(0, -64) + '2'.repeat(64);
  try {
    db.prepare('INSERT INTO asset_objects VALUES(?,?,0,0)').run(partKey, zone);
    db.prepare('INSERT INTO asset_uploads VALUES(?,?,?,?,?)').run(
      'upload',
      zone,
      hash,
      bytes.length,
      1,
    );
    db.prepare('INSERT INTO asset_parts VALUES(?,?,?,?)').run('upload', 0, hash, partKey);
  } finally {
    db.close();
  }
  await assert.rejects(backup(source, archive), /missing_or_corrupt_object/);
  await writeFile(join(source, 'files', partKey), bytes);
  await writeFile(join(source, 'cloud.sqlite-wal'), '');
  await writeFile(join(source, 'cloud.sqlite-shm'), 'transient');
  await backup(source, archive);
  await restore(archive, target);
  assert.deepEqual(await readFile(join(target, 'files', partKey)), bytes);
  assert.deepEqual((await readdir(target)).sort(), [
    'bootstrap',
    'cloud.sqlite',
    'files',
    'outbox',
  ]);
  assert.equal(query(target, 'SELECT hash FROM asset_parts').hash, hash);
});

await test('collects remote objects and refuses to overwrite or publish unverifiable restores', async (t) => {
  const { source, object, archive, target, root } = await fixture(t);
  const { restoreRemote } = await import('./recovery-core.mjs');
  await rm(object);
  const part = Buffer.from('unfinished');
  const partHash = createHash('sha256').update(part).digest('hex');
  const partKey = 'assets/' + zone + '/' + partHash + '/' + '2'.repeat(64);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  db.prepare('INSERT INTO asset_objects VALUES(?,?,0,0)').run(partKey, zone);
  db.prepare('INSERT INTO asset_uploads VALUES(?,?,?,?,?)').run(
    'upload',
    zone,
    partHash,
    part.length,
    99999,
  );
  db.prepare('INSERT INTO asset_parts VALUES(?,?,?,?)').run('upload', 1, partHash, partKey);
  db.close();
  const objects = new Map([
    [key, bytes],
    [partKey, part],
  ]);
  const store = {
    get: async (key) => objects.get(key) ?? null,
    put: async (key, data) => {
      assert.ok(!objects.has(key));
      objects.set(key, Buffer.from(data));
    },
  };
  objects.delete(partKey);
  await assert.rejects(backup(source, archive, store), /missing_or_corrupt_object/);
  objects.set(partKey, part);
  await backup(source, archive, store);
  await verify(archive);
  await restore(archive, join(root, 'local-copy'));
  assert.deepEqual(await readFile(join(root, 'local-copy', 'files', partKey)), part);
  objects.clear();
  objects.set(partKey, bytes);
  await assert.rejects(restoreRemote(archive, target, store), /missing_or_corrupt_object/);
  assert.equal(objects.get(partKey), bytes);
  await assert.rejects(lstat(target), { code: 'ENOENT' });
  objects.delete(partKey);
  await restoreRemote(archive, target, store);
  assert.deepEqual(objects.get(key), bytes);
  assert.deepEqual(objects.get(partKey), part);
  await restoreRemote(archive, join(root, 'repeat'), store);
  assert.equal(query(target, 'SELECT count(*) AS n FROM changes').n, 1);
});

await test('signed S3 recovery uses conditional writes and re-reads every restored object', async (t) => {
  const { source, root, archive, target, object } = await fixture(t);
  await rm(object);
  const { build } = await import('esbuild');
  const outfile = join(root, 'adapter.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../../server/storage/s3.ts', import.meta.url))],
    platform: 'node',
    format: 'esm',
    bundle: true,
    outfile,
  });
  const { pathToFileURL } = await import('node:url');
  const { s3 } = await import(pathToFileURL(outfile).href);
  let value = bytes;
  const methods = [];
  const adapter = s3(
    {
      TUPA_OBJECTS: 's3',
      TUPA_S3_BUCKET: 'fixture',
      TUPA_S3_ACCESS_KEY_ID: 'fixture',
      TUPA_S3_SECRET_ACCESS_KEY: 'fixture',
      TUPA_S3_REGION: 'us-west-2',
    },
    async (req) => {
      assert.equal(new URL(req.url).pathname, '/fixture/' + key);
      assert.match(req.headers.get('authorization'), /^AWS4-HMAC-SHA256 /);
      methods.push(req.method);
      if (req.method === 'PUT') {
        assert.equal(req.headers.get('if-none-match'), '*');
        assert.equal(value, null);
        value = Buffer.from(await req.arrayBuffer());
        return new Response();
      }
      return value ? new Response(value) : new Response(null, { status: 404 });
    },
    true,
  );
  const { restoreRemote } = await import('./recovery-core.mjs');
  await backup(source, archive, adapter.storage);
  value = null;
  await restoreRemote(archive, target, adapter.storage);
  assert.deepEqual(methods, ['GET', 'GET', 'PUT', 'GET']);
  assert.deepEqual(value, bytes);
});

await test('operator doctor checks a stopped copy and archive, redacts output and detects missing originals', async (t) => {
  const { source, archive, root, object } = await fixture(t);
  const control = fileURLToPath(new URL('../tupa.mjs', import.meta.url));
  const config = join(root, 'private.env');
  await writeFile(config, 'TUPA_OBJECTS=s3\nTUPA_S3_SECRET_ACCESS_KEY=do-not-emit\n');
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [control, 'doctor', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(result.status, status, result.stderr);
    assert.ok(!result.stdout.includes(root) && !result.stderr.includes(root));
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /do-not-emit|example\.test|disposable|bootstrap|needle/i,
    );
    return JSON.parse(result.stdout);
  }
  await backup(source, archive);
  const previous = await readdir(source);
  const good = run(0, '--data', source, '--archive', archive, '--json');
  assert.equal(good.ok, true);
  assert.equal(good.checks[0].pendingMigrations, 0);
  assert.equal(good.checks[0].queue.pending, 1);
  assert.equal(good.checks[0].storage.objects, 1);
  assert.equal(good.checks[0].storage.unreferencedBytes, bytes.length);
  const extra = join(source, 'files', 'do-not-emit');
  await writeFile(extra, bytes);
  const untracked = run(1, '--data', source).checks[0];
  assert.deepEqual(untracked.issues, ['untracked_objects']);
  assert.equal(untracked.storage.untracked, 1);
  assert.deepEqual(await readFile(extra), bytes);
  await rm(extra);
  assert.deepEqual(good.checks[0].jobs, { pending: 0, failed: 0 });
  assert.equal(good.checks[1].status, 'ok');
  assert.deepEqual(await readdir(source), previous);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  db.prepare(
    "INSERT INTO jobs(id, zone, kind, key, state, created, updated) VALUES(?, ?, 'memory.reindex', ?, 'failed', 0, 0)",
  ).run('one', zone, 'do-not-emit');
  db.close();
  const check = run(1, '--data', source).checks[0];
  assert.deepEqual(check.jobs, { pending: 0, failed: 1 });
  assert.deepEqual(check.issues, ['failed_background_jobs']);
  assert.equal(run(1, '--config', config).checks[0].status, 'error');
  assert.equal(run(1, '--origin', 'http://do-not-emit@example.test').checks[0].status, 'error');
  await writeFile(config, 'TUPA_OBJECTS=default\n');
  assert.equal(run(0, '--config', config).checks[0].objects, 'local');
  await writeFile(object, 'broken');
  const failed = run(1, '--data', source, '--archive', archive);
  assert.deepEqual(failed.checks[0].issues, ['missing_or_corrupt_object']);
  assert.equal(failed.checks[0].storage.corrupt, 1);
  await rm(object);
  assert.equal(run(1, '--data', source).checks[0].storage.missing, 1);
  assert.equal(failed.checks[1].status, 'ok');
  assert.equal(run(2, '--bad-secret').ok, false);
});

await test('doctor reports release drift without changing the original installation', async (t) => {
  const { source } = await fixture(t, true);
  const control = fileURLToPath(new URL('../tupa.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [control, 'doctor', '--data', source], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  const [first] = JSON.parse(result.stdout).checks;
  assert.deepEqual(first.issues, ['pending_migrations']);
  assert.ok(first.pendingMigrations > 0);
  assert.equal(query(source, 'SELECT COUNT(*) n FROM migrations').n, 1);
});

await test('refuses a large pending upload before restoring any objects to a bounded adapter', async (t) => {
  const { source, archive, target } = await fixture(t);
  const { restoreRemote } = await import('./recovery-core.mjs');
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  db.prepare('INSERT INTO asset_uploads VALUES(?,?,?,?,?)').run(
    'upload',
    zone,
    'a'.repeat(64),
    32 * 1024 * 1024 + 1,
    99999,
  );
  db.close();
  await backup(source, archive);
  await assert.rejects(restoreRemote(archive, target, {}), /remote_asset_too_large/);
  await assert.rejects(lstat(target), { code: 'ENOENT' });
  await restore(archive, target);
});

for (const table of ['projection_index', 'entity_keys', 'entity_key_jobs'])
  await test('rejects an installation missing ' + table, async (t) => {
    const { source, archive } = await fixture(t);
    const db = new DatabaseSync(join(source, 'cloud.sqlite'));
    db.exec('DROP TABLE ' + table);
    db.close();
    await assert.rejects(backup(source, archive), /missing_table/);
    await assert.rejects(lstat(archive), { code: 'ENOENT' });
  });

await test('storage preview verifies bytes without leaking names, counting history or active writes as orphans', async (t) => {
  const { source, object } = await fixture(t);
  const { storageReport } = await import('./storage-report.mjs');
  const original = await storageReport(source);
  assert.equal(original.ok, true);
  assert.equal(original.summary.unreferencedBytes, bytes.length);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  try {
    const doc = JSON.stringify({ payload: { assetId: hash } });
    db.prepare("INSERT INTO changes(zone,id,doc,op) VALUES(?, 'prior',?, 'old')").run(zone, doc);
    db.exec(`INSERT INTO zones VALUES('other','space','Other');
      INSERT INTO blobs(zone,hash,size,created) VALUES('other','${hash}',4,0);
      INSERT INTO asset_objects VALUES('pending', '${zone}',0,1);`);
  } finally {
    db.close();
  }
  await mkdir(join(source, 'files/other'));
  await writeFile(join(source, 'files/other', hash), bytes);
  await writeFile(join(source, 'files/pending'), bytes);
  const before = await readFile(join(source, 'cloud.sqlite'));
  const report = await storageReport(source);
  assert.equal(report.ok, true);
  assert.equal(report.summary.historicalOnly, 1);
  assert.equal(report.summary.reservedOrRetired, 1);
  assert.equal(report.summary.unreferenced, 1);
  assert.equal(report.summary.duplicateCopies, 1);
  assert.equal(report.summary.duplicateBytes, 4);
  assert.equal(report.summary.bytes, 12);
  await writeFile(object, Buffer.from([99, 98, 97, 96]));
  await rm(join(source, 'files/other', hash));
  await writeFile(join(source, 'files/private-receipt'), bytes);
  const result = spawnSync(
    process.execPath,
    [join(dirname(cli), '../tupa.mjs'), 'storage', '--data', source],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 1, result.stderr);
  const { summary } = JSON.parse(result.stdout);
  assert.equal(summary.missing, 1);
  assert.equal(summary.corrupt, 1);
  assert.equal(summary.untracked, 1);
  assert.equal(summary.duplicateCopies, 0);
  for (const privateValue of [source, hash, 'private-receipt', zone])
    assert.ok(!result.stdout.includes(privateValue));
  assert.deepEqual(await readFile(join(source, 'cloud.sqlite')), before);
  assert.deepEqual(await readFile(join(source, 'files/private-receipt')), bytes);
});
await test('storage preview supports legacy keys and refuses unsafe files', async (t) => {
  const { source, object } = await fixture(t, true);
  const { storageReport } = await import('./storage-report.mjs');
  assert.equal((await storageReport(source)).ok, true);
  await link(object, join(source, 'unsafe-link'));
  await assert.rejects(storageReport(source), /unsafe_entry/);
});

await test('backup rejects an active login with a missing public session identifier', async (t) => {
  const { source, archive } = await fixture(t);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  db.exec(
    "INSERT INTO sessions(token,user,device,expires,until_ms,scope,created) VALUES('one','user','same',12,34,'session',1); UPDATE sessions SET session_id=NULL",
  );
  db.close();
  await assert.rejects(backup(source, archive), /database_corrupt/);
  await assert.rejects(lstat(archive), { code: 'ENOENT' });
});

await test('bucket comparison keeps partial evidence and transport failures distinct', async (t) => {
  const { compareBucket } = await import('./storage-report.mjs');
  const { root, source, archive } = await fixture(t);
  await backup(source, archive);
  const inventory = join(root, 'inventory.json');
  async function compare(objects, complete = true) {
    await writeFile(inventory, JSON.stringify({ version: 1, complete, objects }));
    return compareBucket(archive, { inventory });
  }
  const item = { key, bytes: bytes.length, sha256: hash };
  const pass = await compare([item]);
  assert.equal(pass.ok, true);
  assert.equal(pass.summary.verified, 1);
  assert.equal((await compare([])).summary.missing, 1);
  assert.equal((await compare([{ ...item, bytes: 0 }])).summary.mismatch, 1);
  assert.equal((await compare([{ ...item, sha256: '2'.repeat(64) }])).summary.mismatch, 1);
  const limited = await compare([
    { key, bytes: bytes.length },
    { key: 'private/name', bytes: 1 },
  ]);
  assert.equal(limited.ok, false);
  assert.equal(limited.summary.sizeOnly, 1);
  assert.equal(limited.summary.extra, 1);
  assert.doesNotMatch(JSON.stringify(limited), /private|assets|01900000/);
  await assert.rejects(compare([], false), /incomplete_inventory/);
  await assert.rejects(compare([item, item]), /invalid_inventory/);
  const cli = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('../tupa.mjs', import.meta.url)),
      'storage',
      '--archive',
      archive,
      '--inventory',
      inventory,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(cli.status, 2);
  assert.equal(cli.stderr, '');
  assert.doesNotMatch(cli.stdout, /private|assets|01900000|inventory/);
  const live = await compareBucket(archive, {
    read: async (name) => (name === key ? new Uint8Array(bytes).buffer : null),
  });
  assert.equal(live.ok, true);
  assert.equal(live.summary.extra, null);
  for (const [kind, read] of [
    [
      'unreadable',
      async () => {
        throw Error('private');
      },
    ],
    ['mismatch', async () => new ArrayBuffer(4)],
    ['missing', async () => null],
  ]) {
    const report = await compareBucket(archive, { read });
    assert.equal(report.ok, false);
    assert.equal(report.summary[kind], 1);
    assert.doesNotMatch(JSON.stringify(report), /private|assets/);
  }
  await writeFile(join(archive, 'manifest.json'), '{}');
  let calls = 0;
  await assert.rejects(
    compareBucket(archive, {
      read: async () => {
        calls++;
      },
    }),
    /archive_mismatch/,
  );
  assert.equal(calls, 0);
});

await test('built-in S3 comparison signs only GET requests to the selected bucket', async (t) => {
  const { build } = await import('esbuild');
  const { createServer } = await import('node:http');
  const { pathToFileURL } = await import('node:url');
  const { compareBucket, readOnlyFetch } = await import('./storage-report.mjs');
  const { root, archive, source } = await fixture(t);
  await backup(source, archive);
  const outfile = join(root, 'driver.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../../server/storage/s3.ts', import.meta.url))],
    platform: 'node',
    bundle: true,
    format: 'esm',
    outfile,
  });
  const { s3 } = await import(pathToFileURL(outfile).href);
  const calls = [];
  const fixtureServer = createServer((req, res) => {
    calls.push([req.method, req.url, !!req.headers.authorization]);
    if (calls.length === 2) res.writeHead(302, { Location: '/must-not-follow' });
    res.end(bytes);
  });
  await new Promise((resolve) => fixtureServer.listen(0, '127.0.0.1', resolve));
  t.after(() => fixtureServer.close());
  const read = s3(
    {
      TUPA_OBJECTS: 's3',
      TUPA_S3_REGION: 'local',
      TUPA_S3_BUCKET: 'test-bucket',
      TUPA_S3_ENDPOINT: 'http://127.0.0.1:' + fixtureServer.address().port,
      TUPA_S3_ACCESS_KEY_ID: 'fixture',
      TUPA_S3_SECRET_ACCESS_KEY: 'fixture',
    },
    readOnlyFetch,
  ).storage.get;
  assert.equal((await compareBucket(archive, { read })).summary.verified, 1);
  assert.equal((await compareBucket(archive, { read })).summary.unreadable, 1);
  assert.deepEqual(calls, Array(2).fill(['GET', '/test-bucket/' + key, true]));
});

await test('a fresh B2 migration gives an original and a pending part new addresses and keeps the archive intact', async (t) => {
  const { source, archive, target, object } = await fixture(t);
  const { restoreRemote } = await import('./recovery-core.mjs');
  const part = Buffer.from('a pending part');
  const digest = createHash('sha256').update(part).digest('hex');
  const partKey = 'assets/' + zone + '/' + digest + '/' + '9'.repeat(64);
  await mkdir(dirname(join(source, 'files', partKey)), { recursive: true });
  await writeFile(join(source, 'files', partKey), part);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  db.prepare('INSERT INTO asset_objects VALUES(?,?,0,0)').run(partKey, zone);
  db.prepare("INSERT INTO asset_uploads VALUES('u',?,?,?,?)").run(
    zone,
    digest,
    part.length,
    Date.now() + 60000,
  );
  db.prepare("INSERT INTO asset_parts VALUES('u',1,?,?)").run(digest, partKey);
  db.close();
  await backup(source, archive);
  const untouched = Buffer.from('do not replace');
  const bucket = new Map([
    [key, untouched],
    [partKey, untouched],
  ]);
  await restoreRemote(
    archive,
    target,
    {
      get: async (k) => bucket.get(k) ?? null,
      put: async (k, data) => {
        assert.ok(!bucket.has(k));
        bucket.set(k, Buffer.from(data));
      },
    },
    true,
  );
  assert.deepEqual(bucket.get(key), untouched);
  assert.deepEqual(bucket.get(partKey), untouched);
  assert.deepEqual(bucket.get(query(target, 'SELECT storage_key k FROM blobs').k), bytes);
  assert.deepEqual(bucket.get(query(target, 'SELECT storage_key k FROM asset_parts').k), part);
  assert.equal(query(target, 'SELECT count(*) n FROM asset_objects').n, 2);
  assert.deepEqual(await readFile(object), bytes);
  await verify(archive);
});

await test('a large original is readable after restoring an older archive without block receipts', async (t) => {
  const { source, archive, target } = await fixture(t);
  const { restoreRemote } = await import('./recovery-core.mjs');
  const original = Buffer.alloc(32 * 1024 ** 2 + 1, 7);
  original[original.length - 1] = 42;
  const digest = createHash('sha256').update(original).digest('hex');
  const film = key.replace(hash, digest);
  await mkdir(dirname(join(source, 'files', film)), { recursive: true });
  await writeFile(join(source, 'files', film), original);
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  db.prepare('INSERT INTO asset_objects VALUES(?,?,0,0)').run(film, zone);
  db.prepare('INSERT INTO blobs(zone,hash,size,created,storage_key) VALUES(?,?,?,0,?)').run(
    zone,
    digest,
    original.length,
    film,
  );
  db.close();
  await backup(source, archive);
  const parts = [];
  let published = false;
  const store = {
    get: async (k) => (k === key ? bytes : null),
    range: async (k, size, start, end) => {
      assert.deepEqual([k, size, start, end], [film, original.length, 0, original.length]);
      return published ? new Blob(parts).stream() : null;
    },
    multipart: {
      start: async () => 'resume',
      async part(k, id, n, data) {
        assert.deepEqual([k, id, n], [film, 'resume', parts.length + 1]);
        parts.push(data);
        return String(n);
      },
      async complete(k, id, tags) {
        assert.deepEqual(tags, ['1', '2', '3']);
        published = true;
      },
      async abort() {},
    },
  };
  await restoreRemote(archive, target, store);
  assert.equal(published, true);
  assert.equal(query(target, 'SELECT COUNT(*) n FROM asset_blocks').n, 9);
  assert.equal(
    query(target, 'SELECT digest FROM asset_blocks WHERE part=9').digest,
    createHash('sha256')
      .update(Buffer.from([42]))
      .digest('hex'),
  );
  parts[2][0] = 0;
  await assert.rejects(
    restoreRemote(archive, target + '-broken', store),
    /missing_or_corrupt_object/,
  );
  await assert.rejects(lstat(target + '-broken'), { code: 'ENOENT' });
});
