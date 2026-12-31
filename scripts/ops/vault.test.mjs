import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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
