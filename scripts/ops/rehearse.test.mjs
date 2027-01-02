import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { cp, mkdtemp, readdir, mkdir, readFile, writeFile, utimes, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { backup } from './recovery-core.mjs';

const script = fileURLToPath(new URL('../tupa.mjs', import.meta.url));
const migrations = fileURLToPath(new URL('../../server/storage/migrations/', import.meta.url));

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'tupa-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const archives = join(root, 'copies');
  const scratch = join(root, 'work');
  const path = join(source, 'cloud.sqlite');
  for (const dir of [source, archives, scratch]) await mkdir(dir);
  const names = (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort();
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE migrations(name TEXT PRIMARY KEY);');
    db.exec(await readFile(join(migrations, names[0]), 'utf8'));
    db.prepare('INSERT INTO migrations VALUES(?)').run(names[0]);
    db.exec(`INSERT INTO users(id,email,pass,name,quota,created)
      VALUES('one','private@example.test','sensitive','person',0,0);
      INSERT INTO spaces VALUES('home','one');
      INSERT INTO zones VALUES('zone','home','Personal');
      INSERT INTO records VALUES('zone','id','tupa.note','{"payload":{"title":"Private"}}','op','0','0',0,'Private',NULL)`);
  } finally {
    db.close();
  }
  const env = { PATH: process.env.PATH, HOME: root, TMPDIR: scratch, TEMP: scratch, TMP: scratch };
  function run(status, ...args) {
    const r = spawnSync(process.execPath, [script, 'rehearse', ...args], { encoding: 'utf8', env });
    assert.equal(r.status, status, r.stdout);
    assert.ok(!r.stdout.includes(root) && !r.stderr.includes(root));
    assert.doesNotMatch(r.stdout + r.stderr, /sensitive|private|password|secret/i);
    return JSON.parse(r.stdout);
  }
  return { root, source, archives, path, scratch, env, run, pending: names.length - 1 };
}

await test('checks a prefix then restores and migrates copies without touching the original', async (t) => {
  const { run, source, path, scratch, pending } = await fixture(t);
  const original = await readFile(path);
  for (const mode of ['check', 'rehearsal']) {
    assert.deepEqual(run(0, '--data', source, ...(mode === 'check' ? ['--check'] : [])), {
      version: 1,
      ok: true,
      stage: 'complete',
      mode,
      appliedMigrations: 1,
      pendingMigrations: pending,
    });
    assert.deepEqual(await readFile(path), original);
    assert.deepEqual(await readdir(source), ['cloud.sqlite']);
    assert.deepEqual(await readdir(scratch), []);
  }
});

await test('detects schema drift and refuses unsafe or ambiguous staging', async (t) => {
  const { run, path, source, env, scratch } = await fixture(t);
  const db = new DatabaseSync(path);
  db.exec('DROP TRIGGER changed');
  db.close();
  assert.equal(run(1, '--data', source, '--check').issue, 'schema_drift');
  assert.deepEqual(await readdir(scratch), []);
  run(2, '--archive', source, '--data', source);
  run(2, '--data', source, '--data', source);
  run(2, '--latest-archive', source);
  env.TMPDIR = env.TMP = env.TEMP = source;
  assert.equal(run(1, '--data', source).issue, 'unsafe_staging');
  assert.deepEqual(await readdir(source), ['cloud.sqlite']);
});

await test('scheduled rehearsal refuses stale or corrupt latest snapshots without falling back', async (t) => {
  const { run, source, archives, scratch } = await fixture(t);
  const args = ['--latest-archive', archives, '--max-age-hours', '1'];
  assert.equal(run(1, ...args).issue, 'no_snapshot');
  const old = join(archives, 'old');
  const fresh = join(archives, 'new');
  await backup(source, old);
  await utimes(join(old, 'manifest.json'), new Date(0), new Date(0));
  assert.equal(run(1, ...args).issue, 'stale_snapshot');
  await backup(source, fresh);
  assert.equal(run(0, ...args).ok, true);
  await writeFile(join(fresh, 'data', 'bootstrap'), 'secret');
  assert.equal(run(1, ...args).issue, 'archive_mismatch');
  assert.deepEqual(await readdir(scratch), []);
});

await test(
  'vault drills pin the newest full snapshot ID and redact restic failure output',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { run, source, archives, root, env, scratch } = await fixture(t);
    env.RESTIC_REPOSITORY = archives;
    env.RESTIC_PASSWORD_FILE = join(root, 'password');
    await writeFile(env.RESTIC_PASSWORD_FILE, 'sensitive', { mode: 0o600 });
    await backup(source, join(archives, 'one'));
    env.PATH = root + ':' + env.PATH;
    const chosen = 'a'.repeat(64);
    const list = JSON.stringify([
      { id: chosen, time: new Date().toISOString(), tags: ['tupa-installation-v1'] },
    ]);
    await writeFile(
      join(root, 'restic'),
      `#!/bin/sh
set -eu
case "$3" in
  snapshots) echo '${list}' ;;
  restore)
    test "$4" = '${chosen}'
    test "$5" = '--target'
    test "$7" = '--verify'
    if test -n "${'$'}{FAIL:-}"; then echo 'secret' >&2; exit 1; fi
    cp -R "$RESTIC_REPOSITORY/one" "$6" ;;
  *) exit 1 ;;
esac
`,
      { mode: 0o700 },
    );
    const args = ['--vault-latest', '--max-age-hours', '24'];
    assert.equal(run(0, ...args).ok, true);
    env.FAIL = '1';
    assert.equal(run(1, ...args).issue, 'restore_failed');
    assert.deepEqual(await readdir(scratch), []);
  },
);

await test(
  'the timer requires an explicit source and skips overlapping backups',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { env, root, source, archives } = await fixture(t);
    const job = fileURLToPath(new URL('./rehearsal-job.sh', import.meta.url));
    const invoke = () => spawnSync('/bin/sh', [job], { env, encoding: 'utf8' });
    env.XDG_RUNTIME_DIR = root;
    env.TUPA_MAX_BACKUP_AGE_HOURS = '24';
    env.PATH = root + ':' + env.PATH;
    env.TUPA_ARCHIVE_DIR = archives;
    assert.equal(invoke().status, 2);
    await backup(source, join(archives, 'archive'));
    await writeFile(
      join(root, 'flock'),
      '#!/bin/sh\ntest "$1" = -n && test "$2" = 9 && test -z "${BUSY:-}"\n',
      { mode: 0o700 },
    );
    env.TUPA_REHEARSAL_SOURCE = 'archives';
    const result = invoke();
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).ok, true);
    env.BUSY = '1';
    const skipped = invoke();
    assert.equal(skipped.status, 1);
    assert.equal(skipped.stdout, '');
  },
);

await test('document backfills add work without changing any old job or lease', async (t) => {
  const { root, path, run, env, source } = await fixture(t);
  const names = (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort();
  const end = names.indexOf('0015_memory_documents.sql');
  assert.ok(end > 0);
  const db = new DatabaseSync(path);
  try {
    for (const name of names.slice(1, end)) {
      db.exec(await readFile(join(migrations, name), 'utf8'));
      db.prepare('INSERT INTO migrations VALUES(?)').run(name);
    }
    db.exec(`UPDATE memory_jobs SET lease='running',due=100,attempts=3;
      INSERT INTO records VALUES('zone','file','tupa.file','{}','file-op','0','0',0,'',NULL);
      INSERT INTO memory_docs(zone,id,op,changed,details) VALUES('zone','file','file-op',0,'{}');
      DELETE FROM memory_jobs WHERE id='file';`);
  } finally {
    db.close();
  }
  assert.equal(run(0, '--data', source).ok, true);

  // Simulate an incompatible candidate without modifying the release.
  const cli = join(root, 'scripts');
  const folder = join(root, 'server/storage/migrations');
  await mkdir(join(cli, 'ops'), { recursive: true });
  for (const name of [
    'ops/rehearse.mjs',
    'ops/recovery-core.mjs',
    'ops/media-recovery.mjs',
    'tupa.mjs',
  ]) {
    await cp(fileURLToPath(new URL('../' + name, import.meta.url)), join(cli, name));
  }
  await cp(migrations, folder, { recursive: true });
  for (const sql of [
    "UPDATE memory_jobs SET attempts=0 WHERE id='id'",
    "DELETE FROM memory_jobs WHERE id='id'",
  ]) {
    await writeFile(join(folder, '9999_test.sql'), sql);
    const result = spawnSync(
      process.execPath,
      [join(cli, 'tupa.mjs'), 'rehearse', '--data', source],
      { encoding: 'utf8', env },
    );
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).issue, 'changed_data');
  }
});

await test('a pre-session-inventory release preserves tokens and isolates same-device logins on upgrade', async (t) => {
  const { path, source, run, root } = await fixture(t);
  const names = (await readdir(migrations)).filter((n) => n.endsWith('.sql')).sort();
  const end = names.indexOf('0018_login_sessions.sql');
  assert.ok(end > 1);
  const db = new DatabaseSync(path);
  try {
    for (const name of names.slice(1, end)) {
      db.exec(await readFile(join(migrations, name), 'utf8'));
      db.prepare('INSERT INTO migrations VALUES(?)').run(name);
    }
    const add = db.prepare(
      "INSERT INTO sessions(token,user,device,refresh,expires,until_ms,scope,created) VALUES(?,'one','same',?,123,456,?,1)",
    );
    add.run('first', 'refresh-one', 'session');
    add.run('second', 'refresh-two', 'session');
    add.run('agent', null, 'read');
  } finally {
    db.close();
  }
  const before = await readFile(path);
  assert.equal(run(0, '--data', source).appliedMigrations, end);
  const destination = join(root, 'candidate');
  const { upgrade } = await import('./recovery-core.mjs');
  await upgrade(source, destination);
  const next = new DatabaseSync(join(destination, 'cloud.sqlite'));
  try {
    const rows = next.prepare('SELECT token,refresh,session_id FROM sessions ORDER BY token').all();
    assert.deepEqual(
      rows.map((r) => [r.token, r.refresh]),
      [
        ['agent', null],
        ['first', 'refresh-one'],
        ['second', 'refresh-two'],
      ],
    );
    assert.equal(rows[0].session_id, null);
    for (const row of rows.slice(1)) assert.match(row.session_id, /^[a-f0-9]{32}$/);
    assert.notEqual(rows[1].session_id, rows[2].session_id);
    next.exec("UPDATE sessions SET token='rotated' WHERE token='first'");
    assert.equal(
      next.prepare("SELECT session_id FROM sessions WHERE token='rotated'").get().session_id,
      rows[1].session_id,
    );
  } finally {
    next.close();
  }
  assert.deepEqual(await readFile(path), before);
});

await test('a rollback drill proves the old release bytes and rejects intact but stale backups', async (t) => {
  const { source, run, archives, scratch, path } = await fixture(t);
  const original = await readFile(path);
  const file = join(source, 'bootstrap');
  const archive = join(archives, 'known-good');
  await writeFile(file, 'first');
  await backup(source, archive);
  const args = ['--data', source, '--rollback-archive', archive];
  const verified = run(0, ...args);
  assert.equal(verified.rollbackVerified, true);
  assert.equal(verified.mode, 'rollback');
  assert.equal(verified.appliedMigrations, 1);
  assert.ok(verified.pendingMigrations > 0);
  assert.deepEqual(await readFile(path), original);
  assert.deepEqual(await readdir(scratch), []);
  run(2, ...args, '--check');
  run(2, '--archive', archive, '--rollback-archive', archive);
  await writeFile(file, 'other');
  const stale = run(1, ...args);
  assert.equal(stale.stage, 'rollback');
  assert.equal(stale.issue, 'rollback_mismatch');
  assert.equal(await readFile(file, 'utf8'), 'other');
  assert.equal(await readFile(join(archive, 'data', 'bootstrap'), 'utf8'), 'first');
  await writeFile(file, 'first');
  const db = new DatabaseSync(path);
  db.exec("UPDATE users SET name='second'");
  db.close();
  assert.equal(run(1, ...args).issue, 'rollback_mismatch');
  await writeFile(join(archive, 'data', 'bootstrap'), 'tampered');
  assert.equal(run(1, ...args).issue, 'archive_mismatch');
  assert.deepEqual(await readdir(scratch), []);
});
