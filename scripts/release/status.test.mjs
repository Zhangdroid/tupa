import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStatus, checkSandbox, probe, revision, verdict } from './status.mjs';
import { targets } from './targets.mjs';

const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const version = '2026-12-31 ' + head.slice(0, 8);
const ids = ['home', 'trip'];
function fixture(overrides = {}) {
  return async (url) => {
    const { pathname } = new URL(url);
    if (pathname in overrides) return overrides[pathname];
    if (pathname === '/web-apps.json') return JSON.stringify({ version, apps: ids });
    if (pathname === '/health') return '{"service":"tupa-cloud"}';
    const app = pathname === '/' ? 'home' : 'trip';
    return (
      '<meta name="tupa-version" content="' +
      version +
      '"/><meta name="tupa-app" content="' +
      app +
      '"/>'
    );
  };
}

void test('a 200 response cannot substitute Home, a stale build or a broken API for the expected app', async () => {
  const healthy = await probe('my', ids, fixture());
  assert.equal(healthy.checked, 2);
  assert.equal(verdict(healthy), 'current');
  assert.equal(verdict(healthy, 'blocked'), 'checks failed');
  await checkSandbox(ids, head, fixture());
  for (const overrides of [
    { '/trip/': await fixture()('https://example.org/') },
    { '/trip/': (await fixture()('https://example.org/trip/')).replace(version, 'older') },
    { '/health': '{}' },
    { '/web-apps.json': '{}' },
  ]) {
    await assert.rejects(checkSandbox(ids, head, fixture(overrides)), /did not verify/);
    assert.equal(verdict(await probe('review', ids, fixture(overrides)), 'frozen'), 'failed');
  }
});
void test('an older frozen installation can omit a new app but a normal release cannot', async () => {
  const report = await probe('review', [...ids, 'new'], fixture(), () => 'behind');
  assert.equal(verdict(report), 'failed');
  assert.equal(verdict(report, 'frozen'), 'frozen');
  assert.equal(verdict(await probe('my', ids, fixture(), () => 'behind')), 'behind');
  assert.equal(revision(targets.my, '2026-12-31 HEAD'), 'unknown');
  assert.equal(revision(targets.my, '2026-12-31 ' + '0'.repeat(40)), 'unknown');
});
void test('only local app IDs are visited, including with unexpected inventory', async () => {
  const urls = [];
  const get = fixture({ '/web-apps.json': JSON.stringify({ version, apps: [...ids, 'other'] }) });
  const report = await probe('demo', ids, (url) => {
    urls.push(url);
    return get(url);
  });
  assert.deepEqual(
    urls.map((url) => new URL(url).pathname),
    ['/web-apps.json', '/', '/trip/'],
  );
  assert.equal(verdict(report), 'failed');
});
void test('deployment confirmation follows the exact request and provider, including failures', async () => {
  const run = {
    app: { id: 85455, slug: 'cloudflare-workers-and-pages' },
    head_sha: head,
    name: 'Workers Builds: tupa-demo',
    status: 'completed',
    conclusion: 'success',
  };
  let n = 0;
  const ask = async (path) => {
    assert.equal(path, '/commits/' + head + '/check-runs');
    n++;
    return {
      check_runs: [
        { ...run, app: { ...run.app, id: 1 } },
        { ...run, head_sha: 'old' },
        { ...run, name: 'Workers Builds: other' },
        n === 1 ? { ...run, status: 'in_progress' } : { ...run, conclusion: 'failure' },
      ],
    };
  };
  assert.equal(await buildStatus(head, ask, async () => {}), 'failure');
  assert.equal(n, 2);
  assert.equal(
    await buildStatus(
      head,
      async () => ({ check_runs: [] }),
      async () => {},
    ),
    'timed out',
  );
  await assert.rejects(buildStatus('main', ask), /Invalid deployment request/);
});
