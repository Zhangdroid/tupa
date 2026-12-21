import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compareRelease, updateCheck } from './update-check.mjs';

await test('compares only forward history with strictly appended migrations', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'tupa-update-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'user.name=fixture',
        '-c',
        'user.email=test@example.org',
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    ).trim();
  git('init', '-q');
  function commit() {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  const folder = join(cwd, 'server/storage/migrations');
  mkdirSync(folder, { recursive: true });
  const first = join(folder, '0001_initial.sql');
  writeFileSync(first, 'SELECT 1;');
  const installed = commit();
  assert.equal(compareRelease(cwd, installed).updateAvailable, false);
  writeFileSync(join(folder, '0002_extra.sql'), 'SELECT 2;');
  writeFileSync(join(cwd, 'pnpm-lock.yaml'), 'fixture');
  mkdirSync(join(cwd, 'conformance/v1'), { recursive: true });
  writeFileSync(join(cwd, 'conformance/v1/example'), 'fixture');
  const candidate = commit();
  assert.deepEqual(compareRelease(cwd, installed), {
    installed,
    candidate,
    updateAvailable: true,
    dependenciesChanged: true,
    contractChanged: true,
    addedMigrations: 1,
  });
  writeFileSync(first, 'SELECT 3;');
  commit();
  assert.throws(() => compareRelease(cwd, installed), /rewritten_migrations/);
  git('checkout', '-q', '--detach', installed);
  assert.throws(() => compareRelease(cwd, candidate), /not_forward/);
  writeFileSync(join(folder, '0003_skipped.sql'), 'SELECT 4;');
  commit();
  assert.throws(() => compareRelease(cwd, candidate), /not_forward/);
  assert.throws(() => compareRelease(cwd, installed), /invalid_migrations/);
});
await test('rejects revision expressions and repeated options', async () => {
  await assert.rejects(updateCheck(['--installed', 'HEAD~1']), /invalid_options/);
  await assert.rejects(
    updateCheck(['--installed', 'a'.repeat(40), '--installed', 'a'.repeat(40)]),
    /invalid_options/,
  );
});
