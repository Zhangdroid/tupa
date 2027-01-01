import assert from 'node:assert/strict';
import { test } from 'node:test';
import { affected, serverPackages } from './affected.mjs';

const app = (name, needs, isApp = true) => ({ folder: `apps/${name}`, name, needs, isApp });
const part = (folder, name, needs = []) => ({ folder, name, needs });
const PROJECTS = {
  projects: [
    part('server', 'server', ['schemas']),
    part('packages/schemas', 'schemas'),
    part('packages/app-web', 'app-web', ['schemas', 'web']),
    part('packages/messages', 'messages'),
    part('packages/chess', 'chess'),
    part('design/web', 'web'),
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
  const { tests } = like(['apps/trip/src/home/home.tsx'], { web: ['trip'], demo: ['trip'] });
  // These two look at every app, and take a second.
  assert.deepEqual(tests, ['apps/demo', 'apps/dev', 'apps/trip', 'design']);
  like(['apps/trip/android/app/Main.kt'], { android: ['apps/trip'] });
  like(['apps/trip/ios/Trip/App.swift'], { ios: ['apps/trip'] });
  const texts = like(['apps/trip/shared/messages/en.json'], {
    ...{ web: ['trip'], demo: ['trip'], android: ['apps/trip'], ios: ['apps/trip'] },
  });
  assert.ok(texts.tests.includes('packages/app-web'));
  like(['apps/trip/package.json'], { web: ['trip'], demo: ['trip'], site: true });
  like(['apps/trip/flows/new.yaml'], { web: ['trip'], demo: ['trip'], dev: true });
});

void test('a unit test runs the unit tests only', () => {
  const { tests } = like(['apps/trip/src/core/money.test.ts'], {});
  assert.deepEqual(tests, ['apps/trip', 'design']);
  like(['packages/schemas/src/trip.test.ts'], {
    ...{ backend: true, tools: true, demo: ['home', 'sample'] },
  });
});

void test('a package checks the apps that are built from it', () => {
  like(['packages/chess/src/board.ts'], { web: ['games'], demo: ['games'] });
  like(['packages/app-web/src/form.tsx'], { web: EVERY_APP, demo: EVERY_APP, dev: true });
  like(['design/web/src/button.tsx'], { web: EVERY_APP, demo: EVERY_APP, site: true, dev: true });
  like(['design/tokens/colors.ts'], {
    ...{ web: EVERY_APP, demo: EVERY_APP, site: true, dev: true },
    ...{ android: PROJECTS.android, ios: PROJECTS.ios },
  });
  like(['packages/schemas/src/trip.ts'], {
    ...{ backend: true, tools: true, web: EVERY_APP, demo: EVERY_APP, dev: true },
  });
  like(['packages/app-android/ui/Button.kt'], { android: PROJECTS.android });
  like(['packages/app-apple-ui/Button.swift'], { ios: PROJECTS.ios });
});

void test('changes to the common policy and generated bindings check all clients', () => {
  for (const file of [
    'packages/sync-core/src/lib.rs',
    'packages/sync-core/personal.json',
    'packages/app-apple/Sources/TupaRecords/PersonalTypes.swift',
    'packages/sync-core/history.sql',
    'packages/app-apple/Sources/TupaRecords/SyncPlan.swift',
    'packages/app-android/core/src/test/kotlin/one/tupa/records/SyncPlanTest.kt',
  ]) {
    const { tests } = like([file], {
      web: EVERY_APP,
      demo: EVERY_APP,
      dev: true,
      android: PROJECTS.android,
      ios: PROJECTS.ios,
    });
    assert.ok(tests.includes('packages/app-web'));
  }
});

void test('a change of the server opens two apps only', () => {
  like(['server/api/app.ts', 'conformance/v1/README.md'], {
    ...{ backend: true, tools: true, demo: ['home', 'sample'], dev: true },
  });
  like(['server/api/app.ts'], { backend: true, tools: true, demo: ['home', 'sample'] });
});

void test('what nobody knows checks everything', () => {
  const everything = after('pnpm-lock.yaml');
  assert.deepEqual(affected(undefined, PROJECTS), everything);
  assert.ok(everything.backend && everything.site && everything.dev);
  assert.deepEqual(everything.web, EVERY_APP);
  for (const file of [
    'tools/new.ts',
    'apps/later/src/main.tsx',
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
    'design/store/render.mjs',
    'scripts/verify/apps.mjs',
  ])
    like([file], { tools: true });
  like(['scripts/release/targets.mjs'], { tools: true });
  like([], {});
});

void test('the packages of the server are known, those behind them too', () => {
  assert.deepEqual(serverPackages(PROJECTS), ['packages/schemas']);
});
