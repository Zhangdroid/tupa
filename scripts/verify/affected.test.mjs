import assert from 'node:assert/strict';
import { test } from 'node:test';
import { affected, serverPackages } from './affected.mjs';

const app = (name, needs, isApp = true) => ({
  folder: `${isApp ? 'apps' : 'services'}/${name}`,
  name,
  needs,
  isApp,
});
const part = (folder, name, needs = []) => ({ folder, name, needs });
const PROJECTS = {
  projects: [
    part('server', 'server', ['schemas']),
    part('packages/shared/schemas', 'schemas'),
    part('packages/web', 'app-web', ['schemas', 'web']),
    part('packages/shared/messages', 'messages'),
    part('packages/web/chess', 'chess'),
    part('packages/web/controls', 'web'),
    app('home', ['app-web']),
    app('trip', ['app-web', 'messages']),
    app('games', ['app-web', 'chess']),
    app('demo', ['app-web'], false),
    app('dev', ['demo', 'web'], false),
    app('site', ['web'], false),
    { folder: 'scripts/new-app/template', name: 'sample', needs: ['app-web'], isApp: true },
  ],
  android: ['apps/trip', 'scripts/new-app/template'],
  ios: ['apps/home', 'apps/trip'],
};
const NOTHING = { backend: false, tools: false, web: [], demo: [], site: false, dev: false };
const EVERY_APP = ['home', 'trip', 'games', 'sample'];
const after = (...files) => affected(files, PROJECTS);
const like = (files, expected) => {
  const result = after(...files);
  const { tests: _, unknown: __, ...rest } = result;
  assert.deepEqual(rest, { ...NOTHING, android: [], ios: [], ...expected }, files.join());
  return result;
};

void test('a change in one app checks this app only', () => {
  const { tests } = like(['apps/trip/web/ui/home/home.tsx'], { web: ['trip'], demo: ['trip'] });
  // These two look at every app, and take a second.
  assert.deepEqual(tests, ['apps/trip', 'packages/shared/design', 'services/demo', 'services/dev']);
  like(['apps/trip/android/app/Main.kt'], { android: ['apps/trip'] });
  like(['apps/trip/ios/Trip/App.swift'], { ios: ['apps/trip'] });
  const texts = like(['apps/trip/shared/messages/en.json'], {
    ...{ web: ['trip'], demo: ['trip'], android: ['apps/trip'], ios: ['apps/trip'] },
  });
  assert.ok(texts.tests.includes('packages/web'));
  like(['apps/trip/package.json'], { web: ['trip'], demo: ['trip'], site: true });
  like(['apps/trip/flows/new.yaml'], { web: ['trip'], demo: ['trip'], dev: true });
});

void test('a unit test runs the unit tests only', () => {
  const { tests } = like(['apps/trip/web/core/money.test.ts'], {});
  assert.deepEqual(tests, ['apps/trip', 'packages/shared/design']);
  like(['packages/shared/schemas/src/trip.test.ts'], {
    ...{ backend: true, tools: true, demo: ['home', 'sample'] },
  });
});

void test('a package checks the apps that are built from it', () => {
  like(['scripts/build/web-app.ts'], { web: EVERY_APP, demo: EVERY_APP, dev: true });
  like(['services/site/src/apps/plugin.ts'], { site: true });
  like(['packages/web/chess/src/board.ts'], { web: ['games'], demo: ['games'] });
  for (const path of [
    'core/records/index.ts',
    'ui/forms/index.tsx',
    'map/index.tsx',
    'package.json',
  ])
    like(['packages/web/' + path], { web: EVERY_APP, demo: EVERY_APP, dev: true });
  const unit = like(['packages/web/core/time/calendar.test.ts'], {});
  assert.deepEqual(unit.tests, ['packages/shared/design', 'packages/web']);
  like(['packages/web/controls/src/button.tsx'], {
    web: EVERY_APP,
    demo: EVERY_APP,
    site: true,
    dev: true,
  });
  like(['packages/shared/design/tokens/colors.ts'], {
    ...{ web: EVERY_APP, demo: EVERY_APP, site: true, dev: true },
    ...{ android: PROJECTS.android, ios: PROJECTS.ios },
  });
  like(['packages/shared/schemas/src/trip.ts'], {
    ...{ backend: true, tools: true, web: EVERY_APP, demo: EVERY_APP, dev: true },
  });
  like(['packages/shared/upload-formats/formats.json'], {
    web: EVERY_APP,
    demo: EVERY_APP,
    site: true,
    dev: true,
    ios: PROJECTS.ios,
  });
  like(['packages/android/ui/Button.kt'], { android: PROJECTS.android });
  like(['packages/apple/ui/Button.swift'], { ios: PROJECTS.ios });
});

void test('changes to the common policy and generated bindings check all clients', () => {
  for (const file of [
    'packages/shared/sync-core/src/lib.rs',
    'packages/shared/sync-core/src/sync/conflict.rs',
    'packages/shared/sync-core/personal.json',
    'packages/apple/core/Sources/TupaRecords/PersonalTypes.swift',
    'packages/shared/sync-core/history.sql',
    'packages/apple/core/Sources/TupaRecords/SyncPlan.swift',
    'packages/android/core/src/test/kotlin/one/tupa/records/SyncPlanTest.kt',
  ]) {
    const { tests } = like([file], {
      web: EVERY_APP,
      demo: EVERY_APP,
      dev: true,
      android: PROJECTS.android,
      ios: PROJECTS.ios,
    });
    assert.ok(tests.includes('packages/web'));
  }
});

void test('a change of the server opens two apps only', () => {
  like(['server/api/app.ts', 'conformance/v1/README.md'], {
    ...{ backend: true, tools: true, demo: ['home', 'sample'], dev: true },
  });
  for (const file of [
    'server/api/app.ts',
    'scripts/verify/copies.mjs',
    'scripts/verify/copy-drives.mjs',
  ])
    like([file], { backend: true, tools: true, demo: ['home', 'sample'] });
});

void test('what nobody knows checks everything', () => {
  const everything = after('pnpm-lock.yaml');
  assert.deepEqual(affected(undefined, PROJECTS), everything);
  assert.ok(everything.backend && everything.site && everything.dev);
  assert.deepEqual(everything.web, EVERY_APP);
  for (const file of [
    'tools/new.ts',
    'apps/later/web/main.tsx',
    'packages/later/a.ts',
    'scripts/verify/new.mjs',
  ]) {
    const { unknown, ...rest } = after(file);
    assert.deepEqual(unknown, [file]);
    assert.deepEqual({ ...rest, unknown: [] }, everything, file);
  }
});

void test('guides and tools check what reads them', () => {
  like(['docs/data/jobs.md', 'README.md'], { dev: true });
  like(['LICENSE'], {});
  for (const file of [
    '.github/workflows/ci.yml',
    '.github/workflows/iphone.yml',
    'apps/trip/store/texts/ja.md',
    'apps/home/store/release.json',
    'scripts/release/store/render.mjs',
    'scripts/verify/apps.mjs',
    'scripts/verify/animations.test.mjs',
    'scripts/verify/container.test.mjs',
    'scripts/verify/serve.test.mjs',
  ])
    like([file], { tools: true });
  like(['scripts/verify/serve.mjs'], {
    web: EVERY_APP,
    demo: EVERY_APP,
    tools: true,
    site: true,
    dev: true,
  });
  like(['scripts/release/targets.mjs'], { tools: true });
  like(['scripts/deploy/site.mjs'], { site: true });
  like(['scripts/deploy/dev-site.mjs'], { dev: true });
  like(['scripts/deploy.mjs'], { backend: true, tools: true, demo: ['home', 'sample'] });
  like([], {});
});

void test('the packages of the server are known, those behind them too', () => {
  assert.deepEqual(serverPackages(PROJECTS), ['packages/shared/schemas']);
});
