import assert from 'node:assert/strict';
import test from 'node:test';
import { commitIn, note } from './note.mjs';
import { execFileSync } from 'node:child_process';
import { affected } from '../verify/affected.mjs';
import { affects, targets } from './targets.mjs';

const changed = (...files) =>
  Object.entries(targets)
    .filter(([, target]) => !target.byName && affects(target, files))
    .map(([name]) => name);

void test('A change reaches the sites that show it', () => {
  assert.deepEqual(changed('apps/site/src/content.ts'), ['site']);
  assert.deepEqual(changed('docs/operate/agent-setup.md'), ['site']);
  assert.deepEqual(changed('apps/trip/src/start.tsx'), ['demo', 'sandbox']);
  assert.deepEqual(changed('apps/an-app-of-tomorrow/src/start.tsx'), ['demo', 'sandbox']);
  assert.deepEqual(changed('apps/an-app-of-tomorrow/package.json'), ['site', 'demo', 'sandbox']);
  assert.deepEqual(changed('design/web/src/index.ts'), ['site', 'demo', 'sandbox', 'relay']);
  assert.deepEqual(changed('server/storage/migrations/0099_new.sql'), ['demo', 'sandbox']);
  assert.deepEqual(changed('server/runtime/demo.ts'), ['demo', 'sandbox']);
  assert.deepEqual(changed('apps/dev/src/worker/index.ts'), ['dev']);
  assert.deepEqual(changed('apps/counts/src/client.ts'), ['site', 'demo', 'counts']);
  assert.deepEqual(changed('apps/counts/src/store.ts'), ['counts']);
  assert.deepEqual(changed('apps/relay/src/relay.ts'), ['relay']);
  assert.deepEqual(changed('pnpm-lock.yaml'), ['site', 'demo', 'sandbox', 'relay']);
});

void test('Whatever changes the website starts its checks', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).trim().split('\n');
  const ofSite = files.filter((file) => affects(targets.site, [file]));
  assert.ok(ofSite.length > 100);
  assert.deepEqual(
    ofSite.filter((file) => !affected([file]).site),
    [],
  );
});

void test('Guides, tests and the apps for phones reach none', () => {
  assert.deepEqual(
    changed(
      ...['README.md', 'docs/README.md', 'conformance/v1/README.md', '.github/workflows/ci.yml'],
      ...['apps/trip/ios/App/Trip.swift', 'apps/trip/android/app/build.gradle.kts'],
      'apps/trip/store/texts/en-US.md',
      'apps/home/store/release.json',
      'design/store/render.mjs',
      ...['apps/trip/flows/plan.yaml', 'server/api/app.test.ts', 'apps/dev/src/App.tsx'],
    ),
    [],
  );
});

void test('The server with real records and the one for reviewers go out only by name', () => {
  assert.deepEqual(
    Object.keys(targets).filter((name) => targets[name].byName),
    ['review', 'my'],
  );
  assert.equal(targets.my.worker, 'tupa-cloud-dev');
});

void test('A deployment remembers its commit, and a rollback forgets it', () => {
  const commit = 'a'.repeat(40);
  assert.equal(commitIn(note(commit)[1]), commit);
  assert.equal(commitIn('Went back from aaaaaaa'), undefined);
  assert.equal(commitIn(undefined), undefined);
  assert.deepEqual(note(''), []);
});
