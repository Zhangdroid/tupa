import { test } from 'node:test';
import assert from 'node:assert/strict';
import { available } from './review.mjs';

const apps = ['home', 'trip', 'new'].map((id) => ({
  id,
  attributes: { bundleId: 'one.tupa.' + id },
}));
const query = (states, family = apps) =>
  available(async (method, path) => {
    assert.equal(method, 'GET');
    if (path.startsWith('/v1/apps?')) return family;
    assert.match(path, /^\/v1\/apps\/\w+\/reviewSubmissions\?/);
    if (!path.includes('/new/')) return [];
    return states.map((state) => ({ attributes: { state } }));
  });

void test('a single active submission freezes the entire reviewer server', async () => {
  assert.equal(await query(['COMPLETE', 'READY_FOR_REVIEW']), true);
  for (const state of [
    'IN_REVIEW',
    'WAITING_FOR_REVIEW',
    'CANCELING',
    'UNRESOLVED_ISSUES',
    'COMPLETING',
    'UNKNOWN',
    undefined,
  ])
    assert.equal(await query(['COMPLETE', state]), false);
});
void test('never infer clearance from partial results or an unavailable Apple API', async () => {
  assert.equal(await query([], apps.slice(1)), false);
  assert.equal(await query(Array(200).fill('COMPLETE')), false);
  await assert.rejects(
    available(async () => {
      throw Error('unavailable');
    }),
    /unavailable/,
  );
});
