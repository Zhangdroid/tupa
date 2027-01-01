import { readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canDeployReview,
  clear,
  checkMigrations,
  protectMy,
  queryTag,
  queryCommit,
} from './guards.mjs';
import { selected, requestFrom } from './request.mjs';

const now = Date.now();
const request = '1234-1';
const run = {
  head_sha: queryCommit,
  head_branch: queryTag,
  display_title: 'Review check ' + request,
  path: '.github/workflows/review-query.yml',
  event: 'workflow_dispatch',
  conclusion: 'success',
  created_at: new Date(now - 20000).toISOString(),
};
const job = {
  head_sha: queryCommit,
  name: 'Read Apple review state',
  conclusion: 'success',
  steps: [
    {
      name: 'Review server available',
      completed_at: new Date(now - 5000).toISOString(),
      conclusion: 'success',
    },
  ],
};

void test('only a fresh positive decision from the pinned reader applies to this run', async () => {
  assert.ok(clear(run, job, request, now));
  assert.ok(!clear(run, job, request, now + 900000));
  assert.ok(!clear(run, job, 'different', now));
  for (const field of ['head_sha', 'head_branch', 'event', 'path', 'conclusion'])
    assert.ok(!clear({ ...run, [field]: 'other' }, job, request, now));
  assert.ok(
    !clear(run, { ...job, steps: [{ ...job.steps[0], conclusion: 'skipped' }] }, request, now),
  );
  for (const status of ['in_progress', 'completed']) {
    const ask = async (path) =>
      path.endsWith('/jobs')
        ? { jobs: [job] }
        : path.includes('iphone.yml')
          ? { workflow_runs: [{ status, updated_at: new Date(now).toISOString() }] }
          : run;
    assert.equal(await canDeployReview({ id: 1, request }, ask), false);
  }
});
void test('approval for one deployment never releases an unchecked target', () => {
  const data = {
    source: 'a'.repeat(40),
    date: '2026-12-31',
    request,
    demo: 'success',
    server: 'failure',
    id: 3,
  };
  const message = 'deploy: ' + JSON.stringify(data);
  assert.throws(() => requestFrom(message, 'tree', 'other'));
  assert.throws(() => requestFrom('other', 'tree', 'tree'));
  assert.deepEqual([...selected(requestFrom(message, 'tree', 'tree'))], ['demo']);
  assert.deepEqual([...selected({ server: 'success' })], ['sandbox', 'my']);
  assert.deepEqual([...selected({ server: 'success', id: 1 })], ['sandbox', 'my', 'review']);
  assert.equal(selected({}).size, 0);
});

void test('My needs a matching D1 ledger, additive SQL and a recoverable bookmark', () => {
  const applied = ['001.sql'];
  const files = { '001.sql': '', '002.sql': 'CREATE TABLE new_data(id TEXT);' };
  checkMigrations(applied, files);
  assert.throws(() => checkMigrations([], files));
  assert.throws(() => checkMigrations(['missing.sql'], files));
  for (const sql of [
    'DELETE FROM users',
    'DROP TABLE users',
    'CREATE TABLE a(x); DROP TABLE users;',
  ])
    assert.throws(() => checkMigrations(applied, { ...files, '002.sql': sql }));
  const calls = [];
  assert.throws(
    () =>
      protectMy((...args) => {
        calls.push(args);
        return args[1] === 'execute'
          ? [
              {
                results: readdirSync('server/storage/migrations')
                  .filter((name) => name.endsWith('.sql'))
                  .sort()
                  .map((name) => ({ name })),
              },
            ]
          : {};
      }),
    /recovery point/,
  );
  assert.equal(calls[1][1], 'time-travel');
  assert.equal(calls[0][2], 'tupa-cloud-dev');
});
