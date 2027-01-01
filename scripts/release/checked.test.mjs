import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checked } from './checked.mjs';

const commit = 'a'.repeat(40);
const run = { id: 42, head_branch: 'main', head_sha: commit, event: 'push', status: 'completed' };
const gate = { head_sha: commit, name: 'Release what passed', conclusion: 'success' };
const result = (change, job = gate) =>
  checked(commit, async (path) => {
    if (path === `/actions/workflows/report.yml/runs?branch=main&head_sha=${commit}`)
      return { workflow_runs: [{ ...run, ...change }] };
    assert.equal(path, '/actions/runs/42/jobs?per_page=100');
    return { jobs: [job] };
  });
void test('only the release gate of the tagged main commit can authorize mobile builds', async () => {
  assert.equal(await result({ conclusion: 'failure' }), true);
  assert.equal(await result({ head_sha: 'b'.repeat(40) }), false);
  assert.equal(await result({ head_branch: 'other' }), false);
  assert.equal(await result({ event: 'pull_request' }), false);
  assert.equal(await result({ status: 'in_progress' }, { ...gate, conclusion: null }), false);
  for (const conclusion of ['failure', 'cancelled', 'skipped'])
    await assert.rejects(result({ conclusion }, { ...gate, conclusion }), /No successful/);
  await assert.rejects(result({}, { ...gate, head_sha: 'other' }), /No successful/);
  await assert.rejects(result({}, { ...gate, name: 'Plan' }), /No successful/);
});
