import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkApps, checkProduct, checkWorkspace } from './apps.mjs';
import { createApp } from '../new-app/create.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'tupa-apps-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

void test('all products and the generator use the same contract', (t) => {
  assert.doesNotThrow(() => checkApps());
  const apps = fixture(t);
  assert.throws(() => checkApps({ apps }), /Missing root/);
  const folder = createApp({ apps, path: 'my-notes', name: 'Notes' });
  assert.doesNotThrow(() => checkProduct(folder));
  assert.throws(() => checkProduct(folder, { release: 'ios' }), /development/);
  renameSync(join(folder, 'web/ui'), join(folder, 'web/app'));
  assert.throws(() => checkProduct(folder), /web.*app/);
  renameSync(join(folder, 'web/app'), join(folder, 'web/ui'));
  const config = join(folder, 'store/release.json');
  writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config)), ios: 'ready' }));
  assert.throws(() => checkProduct(folder), /store/);
});

void test('a missing language, moved store or empty review notes fail for that app alone', (t) => {
  const folder = join(fixture(t), 'trip');
  for (const entry of [
    'package.json',
    'APP.md',
    'tsconfig.json',
    'vite.config.ts',
    'public',
    'store',
    'ios',
    'flows',
    'shared/messages',
    'shared/samples.en.json',
    'shared/samples.zh-Hans.json',
    'android/app/build.gradle.kts',
    'android/gradlew',
    'android/app/src/main/AndroidManifest.xml',
    'web',
  ])
    cpSync('apps/trip/' + entry, join(folder, entry), { recursive: true });
  const store = join(folder, 'store');
  assert.doesNotThrow(() => checkProduct(folder, { release: 'ios' }));
  renameSync(store, join(folder, 'listing'));
  assert.throws(() => checkProduct(folder), /store|listing/);
  renameSync(join(folder, 'listing'), store);
  const ja = join(store, 'texts/ja.md');
  const text = readFileSync(ja);
  rmSync(ja);
  assert.throws(() => checkProduct(folder), /ja.md/);
  writeFileSync(ja, text);
  const pictures = join(store, 'pictures.json');
  const content = JSON.parse(readFileSync(pictures));
  delete content.pictures[0].words.ko;
  writeFileSync(pictures, JSON.stringify(content));
  assert.throws(() => checkProduct(folder), /ko/);
  cpSync('apps/trip/store/pictures.json', pictures);
  writeFileSync(join(store, 'review-notes.txt'), ' ');
  assert.throws(() => checkProduct(folder), /review-notes/);
});

void test('no silent opt-out, duplicate Android IDs, unexpected folders or missing platform', (t) => {
  const apps = fixture(t);
  const folder = createApp({ apps, path: 'day-book', name: 'Book' });
  createApp({ apps, path: 'daybook', name: 'Other' });
  assert.throws(() => checkApps({ apps }), /one.tupa.daybook/);
  mkdirSync(join(folder, 'listing'));
  assert.throws(() => checkProduct(folder), /listing/);
  rmSync(join(folder, 'listing'), { recursive: true });
  rmSync(join(folder, 'ios'), { recursive: true });
  assert.throws(() => checkProduct(folder), /ios/);
  writeFileSync(join(folder, 'package.json'), '{"tupa":false}');
  assert.throws(() => checkApps({ apps }), /day-book/);
});

void test('only products go in apps and libraries must have a scope', (t) => {
  const services = fixture(t);
  const packages = fixture(t);
  mkdirSync(join(services, 'site'));
  const file = join(services, 'site/package.json');
  writeFileSync(file, '{"tupa":{"name":"Site"}}');
  assert.throws(() => checkWorkspace({ services, packages }), /tupa: false/);
  writeFileSync(file, '{"tupa":false}');
  mkdirSync(join(packages, 'web'));
  checkWorkspace({ services, packages });
  for (const path of ['typescript', 'design', 'web/app', 'web/app-ui', 'web/map-ui']) {
    const misplaced = join(packages, path);
    mkdirSync(misplaced);
    assert.throws(() => checkWorkspace({ services, packages }), /Unexpected path|responsibility/);
    rmSync(misplaced, { recursive: true });
  }
  mkdirSync(join(packages, 'account'));
  assert.throws(() => checkWorkspace({ services, packages }), /account/);
  const apps = fixture(t);
  for (const path of ['site', 'dev-site', 'account', 'sdk'])
    assert.throws(() => createApp({ apps, path, name: 'Example' }), /Choose another name/);
});
