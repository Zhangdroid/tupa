import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { requestJob } from '../../server/runtime/backup-state.ts';

const cli = fileURLToPath(new URL('./vault.mjs', import.meta.url));
const migrations = fileURLToPath(new URL('../../server/storage/migrations/', import.meta.url));

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'tupa-vault-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'data');
  const password = join(root, 'password');
  const repository = join(root, 'repo');
  await mkdir(source);
  await writeFile(password, 'disposable-test-only', { mode: 0o600 });
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  try {
    db.exec('CREATE TABLE migrations(name TEXT PRIMARY KEY)');
    for (const name of (await readdir(migrations)).filter((n) => n.endsWith('.sql')).sort()) {
      db.exec(await readFile(join(migrations, name), 'utf8'));
      db.prepare('INSERT INTO migrations VALUES (?)').run(name);
    }
  } finally {
    db.close();
  }
  await writeFile(join(source, 'bootstrap'), 'restore-me');
  const env = {
    HOME: root,
    PATH: process.env.PATH,
    TMPDIR: root,
    RESTIC_REPOSITORY: repository,
    RESTIC_PASSWORD_FILE: password,
  };
  return { source, root, env, password };
}

await test('encrypted backup, independent verification, safe restore and failure redaction', async (t) => {
  const { source, root, env, password } = await fixture(t);
  const invoke = (...args) =>
    spawnSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' });
  const ok = (...args) => {
    const r = invoke(...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const init = spawnSync('restic', ['init'], { env, encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  const { snapshot } = ok('save', source);
  assert.match(snapshot, /^[a-f0-9]{64}$/);
  assert.equal(ok('list').items[0].id, snapshot);
  assert.equal(ok('verify', snapshot).snapshot, snapshot);
  const target = join(root, 'fresh');
  ok('restore', snapshot, target);
  assert.equal(await readFile(join(target, 'bootstrap'), 'utf8'), 'restore-me');
  assert.notEqual(invoke('restore', snapshot, target).status, 0);
  assert.notEqual(invoke('restore', 'latest', target).status, 0);
  await writeFile(password, 'wrong-secret');
  const bad = invoke('verify', snapshot);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /restic_failed/);
  assert.ok(!bad.stderr.includes(root) && !bad.stderr.includes('wrong-secret'));
  assert.deepEqual(
    (await readdir(root)).filter((x) => x.startsWith('tupa-vault-')),
    [],
  );
  env.RESTIC_PASSWORD_FILE = join(source, 'key');
  await writeFile(env.RESTIC_PASSWORD_FILE, 'unsafe', { mode: 0o600 });
  assert.match(invoke('save', source).stderr, /unsafe_staging/);
});

await test('scheduled jobs restart a running user service even on failure and preserve stopped state', async (t) => {
  const { source, root, env } = await fixture(t);
  const state = join(root, 'state');
  for (const [cmd, body] of [
    [
      'systemctl',
      'case "$2" in show) cat "$HOME/state";; stop) echo inactive >"$HOME/state";; start) echo active >"$HOME/state";; *) exit 2;; esac',
    ],
    ['restic', 'exit 1'],
    [
      'node',
      'test "$(cat "$HOME/state")" = inactive || exit 100\necho "$2" > "$HOME/mode"\nexit 17',
    ],
    ['flock', 'exit 0'],
  ]) {
    await writeFile(join(root, cmd), '#!/bin/sh\n' + body + '\n', { mode: 0o700 });
  }
  for (const value of ['active', 'inactive']) {
    await writeFile(state, value);
    const result = spawnSync(
      '/bin/sh',
      [fileURLToPath(new URL('./backup-job.sh', import.meta.url))],
      {
        env: {
          ...env,
          PATH: root + ':' + env.PATH,
          XDG_RUNTIME_DIR: root,
          TUPA_DATA: source,
          TUPA_OBJECTS: 's3',
        },
        encoding: 'utf8',
      },
    );
    assert.equal(result.status, 17, result.stderr);
    assert.equal((await readFile(state, 'utf8')).trim(), value);
    assert.equal((await readFile(join(root, 'mode'), 'utf8')).trim(), 'save-s3');
  }
});

await test('reports only a verified backup, rehearses it and keeps the last success on failure', async (t) => {
  const { source, root, env, password } = await fixture(t);
  const script = fileURLToPath(new URL('./care.mjs', import.meta.url));
  const dir = join(root, 'state');
  await mkdir(dir, { mode: 0o700 });
  env.TUPA_RECOVERY_STATUS = dir;
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
  const state = async (name) => JSON.parse(await readFile(join(dir, name + '.json'), 'utf8'));
  assert.equal(spawnSync('restic', ['init'], { env }).status, 0);
  const first = run('save', source);
  assert.equal(first.status, 0, first.stderr);
  const receipt = await state('backup');
  assert.deepEqual(receipt, {
    state: 'verified',
    started: receipt.started,
    success: receipt.started,
  });
  assert.equal(run('drill').status, 0);
  assert.equal((await state('drill')).state, 'verified');
  const dest = join(root, 'restored');
  const { snapshot } = JSON.parse(first.stdout);
  assert.equal(run('restore', snapshot, dest).status, 0);
  assert.equal(await readFile(join(dest, 'bootstrap'), 'utf8'), 'restore-me');
  assert.notEqual(run('restore', snapshot, dest).status, 0);
  const connected = env.RESTIC_REPOSITORY;
  env.RESTIC_REPOSITORY = join(root, 'disconnected');
  assert.notEqual(run('save', source).status, 0);
  assert.equal((await state('backup')).state, 'failed');
  assert.equal((await state('backup')).success, receipt.success);
  env.RESTIC_REPOSITORY = connected;
  await writeFile(password, 'broken');
  const bad = run('save', source);
  assert.notEqual(bad.status, 0);
  assert.ok(!bad.stderr.includes(root));
  const failed = await state('backup');
  assert.deepEqual(failed, { state: 'failed', started: failed.started, success: receipt.success });
  assert.notEqual(run('drill').status, 0);
  assert.equal((await state('drill')).state, 'failed');
});

await test('one capture feeds independent encrypted destinations and a failed destination stays visible', async (t) => {
  const { root, env, password, source } = await fixture(t);
  const status = join(root, 'status');
  const plan = join(root, 'plan.json');
  const disk = join(root, 'disk');
  const spare = join(root, 'spare');
  const remoteKey = join(root, 'remote-pass');
  const credentialsFile = join(root, 's3.env');
  for (const dir of [disk, spare, status]) await mkdir(dir, { mode: 0o700 });
  await writeFile(remoteKey, 'other-test-only', { mode: 0o600 });
  await writeFile(
    credentialsFile,
    'AWS_ACCESS_KEY_ID=backup-test\nAWS_SECRET_ACCESS_KEY=disposable\n',
    { mode: 0o600 },
  );
  const endpoint = process.env.TUPA_TEST_BACKUP_S3;
  if (endpoint) assert.match(endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
  const targets = [
    { id: 'disk', kind: 'local', directory: disk, passwordFile: password },
    {
      id: 'away',
      passwordFile: remoteKey,
      ...(endpoint
        ? { kind: 's3', endpoint, region: 'us-east-1', bucket: 'tupa-backup-test', credentialsFile }
        : { kind: 'local', directory: spare }),
    },
  ];
  const policy = { startHourUTC: (new Date().getUTCHours() + 2) % 24 };
  const config = { version: 1, source: 'local', targets: targets.map((t) => ({ ...t, policy })) };
  await writeFile(plan, JSON.stringify(config), { mode: 0o600 });
  const command = fileURLToPath(new URL('./backups.mjs', import.meta.url));
  const vars = {
    ...env,
    TUPA_RECOVERY_STATUS: status,
    TUPA_DATA: source,
    TUPA_BACKUP_PLAN: plan,
    TUPA_BACKUP_STOPPED: '1',
  };
  const run = (...args) =>
    spawnSync(process.execPath, [command, ...args], {
      env: vars,
      encoding: 'utf8',
      timeout: 90000,
    });
  const ok = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, args[0] + ' ' + result.stderr + ' ' + result.stdout);
    return JSON.parse(result.stdout);
  };
  for (const { id } of targets) ok('init', id);
  const initial = ok('configure');
  assert.equal(initial.targets.length, 2);
  assert.ok(!JSON.stringify(initial).includes(root));
  const state = join(root, 'service');
  await writeFile(state, 'active');
  await writeFile(
    join(root, 'systemctl'),
    '#!/bin/sh\ncase "$2" in show) cat "$HOME/service";; stop) echo inactive >"$HOME/service";; start) echo active >"$HOME/service";; *) exit 2;; esac\n',
    { mode: 0o700 },
  );
  vars.PATH = root + ':' + env.PATH;
  const zone = '01900000-0000-7000-8000-000000000001';
  const hash = createHash('sha256').update('ticket').digest('hex');
  const db = new DatabaseSync(join(source, 'cloud.sqlite'));
  try {
    db.exec(`
      INSERT INTO users(id,email,pass,name,quota,created) VALUES('user','a@example.test','x','A',0,0);
      INSERT INTO spaces VALUES('space','user');
      INSERT INTO zones VALUES('${zone}','space','Personal');
    `);
    db.prepare('INSERT INTO blobs(zone,hash,size,created) VALUES(?,?,6,0)').run(zone, hash);
  } finally {
    db.close();
  }
  const folder = join(source, 'files', zone);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, hash), 'ticket');
  const saved = ok('backup', '--systemd-user');
  assert.equal((await readFile(state, 'utf8')).trim(), 'active');
  assert.equal(saved.results.length, 2);
  const before = ok('status');
  assert.equal(before.targets[0].backup.success, before.targets[1].backup.success);
  assert.ok(before.targets.every((t) => t.backup.state === 'verified' && t.bytes > 0));
  for (const { id, snapshot } of saved.results) {
    assert.match(snapshot, /^[a-f0-9]{64}$/);
    const target = join(root, 'restored-' + id);
    ok('restore', id, snapshot, target);
    assert.equal(await readFile(join(target, 'bootstrap'), 'utf8'), 'restore-me');
    assert.notEqual(run('restore', id, snapshot, target).status, 0);
  }
  await rm(join(folder, hash));
  await writeFile(join(source, 'bootstrap'), 'newer');
  const candidate = join(root, 'repaired');
  const away = saved.results.find((result) => result.id === 'away');
  const args = ['repair', 'away', away.snapshot, candidate];
  vars.TUPA_BACKUP_STOPPED = '0';
  assert.notEqual(run(...args).status, 0);
  vars.TUPA_BACKUP_STOPPED = '1';
  assert.equal(ok(...args).missing, 1);
  assert.equal(await readFile(join(candidate, 'files', zone, hash), 'utf8'), 'ticket');
  assert.equal(await readFile(join(candidate, 'bootstrap'), 'utf8'), 'newer');
  await assert.rejects(readFile(join(folder, hash)), { code: 'ENOENT' });
  await writeFile(join(folder, hash), 'ticket');
  // The first drill is due. A fresh queued capture should also rehearse its restored copy.
  requestJob(status, { action: 'backup', id: 'disk', revision: before.revision });
  const collision = ok('tick', 'disk');
  assert.deepEqual(
    collision.results.map((item) => item.job),
    ['backup', 'drill'],
  );
  assert.equal(collision.results[1].snapshot, undefined);
  assert.equal(ok('status').targets[0].drill.state, 'verified');
  assert.equal(ok('status').targets[1].drill.state, 'unknown');
  ok('drill', 'away');
  assert.ok(ok('status').targets.every((t) => t.drill.state === 'verified'));
  await writeFile(remoteKey, 'wrong-password');
  const partial = run('backup');
  assert.equal(partial.status, 1);
  assert.equal(
    JSON.parse(partial.stdout).results.find((t) => t.id === 'away').problem,
    'destination',
  );
  assert.ok(!partial.stderr.includes(root));
  const [a, b] = ok('status').targets;
  assert.equal(a.backup.state, 'verified');
  assert.equal(b.backup.state, 'failed');
  assert.equal(b.backup.success, before.targets[1].backup.success);
  assert.deepEqual(ok('tick').results, []);
  await writeFile(remoteKey, 'other-test-only');
  assert.equal(ok('backup', 'away').results.length, 1);
  assert.equal(ok('status').targets[0].backup.success, a.backup.success);
  assert.equal(ok('status').targets[1].backup.state, 'verified');
  assert.equal(ok('list', 'disk').items.length, 3);
  delete vars.TUPA_BACKUP_STOPPED;
  assert.equal(run('backup').status, 1);
  await writeFile(join(source, 'cloud.sqlite-wal'), 'unsafe');
  for (const before of ['active', 'inactive']) {
    await writeFile(state, before);
    assert.equal(run('backup', '--systemd-user').status, 1);
    assert.equal((await readFile(state, 'utf8')).trim(), before);
  }
  assert.ok(ok('status').targets.every((t) => t.backup.problem === 'source'));
  assert.ok(!(await readdir(root)).some((n) => n.startsWith('tupa-backups-')));
  await writeFile(
    plan,
    JSON.stringify({ ...config, targets: [targets[0], { ...targets[0], id: 'alias' }] }),
  );
  assert.notEqual(run('configure').status, 0);
});
