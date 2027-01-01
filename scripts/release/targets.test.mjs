import assert from 'node:assert/strict';
import test from 'node:test';
import { commitIn, note } from './note.mjs';
import { execFileSync } from 'node:child_process';
import { affected } from '../verify/affected.mjs';
import { affects, targets } from './targets.mjs';

const changed = (...files) =>
  Object.entries(targets)
    .filter(([, target]) => affects(target, files))
    .map(([name]) => name);

void test('A change reaches the sites that show it', () => {
  assert.deepEqual(changed('services/site/src/content.ts'), ['site']);
  assert.deepEqual(changed('docs/operate/agent-setup.md'), ['site']);
  assert.deepEqual(changed('scripts/build/web-app.ts'), ['demo', 'sandbox', 'review', 'my']);
  assert.deepEqual(changed('scripts/deploy/site.mjs'), ['site']);
  assert.deepEqual(changed('apps/trip/web/start.tsx'), ['demo', 'sandbox', 'review', 'my']);
  assert.deepEqual(changed('apps/an-app-of-tomorrow/web/start.tsx'), [
    'demo',
    'sandbox',
    'review',
    'my',
  ]);
  assert.deepEqual(changed('apps/an-app-of-tomorrow/package.json'), [
    'site',
    'demo',
    'sandbox',
    'review',
    'my',
  ]);
  assert.deepEqual(changed('packages/web/controls/src/index.ts'), [
    'site',
    'demo',
    'sandbox',
    'relay',
    'review',
    'my',
  ]);
  assert.deepEqual(changed('server/storage/migrations/0099_new.sql'), [
    'demo',
    'sandbox',
    'review',
    'my',
  ]);
  assert.deepEqual(changed('server/runtime/demo.ts'), ['demo', 'sandbox', 'review', 'my']);
  assert.deepEqual(changed('services/demo/public/preview-trip.jpg'), ['demo']);
  assert.deepEqual(changed('services/demo/src/worker.ts'), ['demo']);
  assert.deepEqual(changed('services/dev/src/worker/index.ts'), ['dev']);
  assert.deepEqual(changed('services/counts/src/client.ts'), ['site', 'demo', 'counts']);
  assert.deepEqual(changed('services/counts/src/store.ts'), ['counts']);
  assert.deepEqual(changed('services/relay/src/relay.ts'), ['relay']);
  assert.deepEqual(changed('pnpm-lock.yaml'), ['site', 'demo', 'sandbox', 'relay', 'review', 'my']);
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
      'scripts/release/store/render.mjs',
      'packages/web/controls-preview/src/index.tsx',
      'packages/shared/scenes/apple/Sources/TupaScenes/Views/arch.webp',
      'packages/android/controls/build.gradle.kts',
      ...['apps/trip/flows/plan.yaml', 'server/api/app.test.ts', 'services/dev/src/App.tsx'],
    ),
    [],
  );
});

void test('automatic personal and reviewer releases retain separate guards and resource bindings', () => {
  assert.equal(targets.my.guard, 'recovery');
  assert.equal(targets.review.guard, 'apple');
  for (const name of ['sandbox', 'my', 'review']) {
    assert.equal(targets[name].env.TUPA_CLOUD_NAME, targets[name].worker);
    assert.deepEqual(targets[name].build, ['node', 'scripts/build-web.mjs']);
  }
  assert.equal(targets.my.env.TUPA_BUCKET, 'tupa-cloud-assets-dev');
});

void test('A deployment remembers its commit, and a rollback forgets it', () => {
  const commit = 'a'.repeat(40);
  assert.equal(commitIn(note(commit)[1]), commit);
  assert.equal(commitIn('Went back from aaaaaaa'), undefined);
  assert.equal(commitIn(undefined), undefined);
  assert.deepEqual(note(''), []);
});
