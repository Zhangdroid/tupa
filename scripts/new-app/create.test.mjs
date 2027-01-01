import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { unfinished } from '../verify/app.mjs';
import { createApp } from './create.mjs';

const apps = mkdtempSync(join(tmpdir(), 'tupa-new-app-'));
after(() => rmSync(apps, { recursive: true, force: true }));

void test('makes an app under its own name', () => {
  const folder = createApp({ path: 'reading', name: 'Reading', zh: '阅读', apps });
  const read = (file) => readFileSync(join(folder, file), 'utf8');
  const { name, tupa } = JSON.parse(read('package.json'));
  assert.equal(name, '@tupa/reading');
  assert.deepEqual(
    [tupa.path, tupa.name, tupa.names],
    ['reading', 'Reading', { 'zh-Hans': '阅读' }],
  );
  assert.match(read('vite.config.ts'), /webApp\(manifest\.tupa\.path\)/);
  assert.ok(read('vite.config.ts').includes('../../scripts/build/web-app.ts'));
  assert.ok(read('APP.md').includes('](../../docs/build/reasons.md)'));
  assert.match(read('web/core/model.ts'), /'app\.reading\.item'/);
  assert.equal(JSON.parse(read('shared/messages/zh-Hans.json')).home.title, '阅读');
  assert.match(read('shared/Package.swift'), /"ReadingCore".*path: "\.\.\/\.\.\/\.\.\/packages/s);
  assert.match(read('shared/Core/Samples.swift'), /sampleMark = "sample"/);
  assert.match(read('ios/Reading/zh-Hans.lproj/InfoPlist.strings'), /DisplayName = "阅读"/);
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    assert.doesNotMatch(entry.name, /Sample\b|SampleApp/);
    if (!entry.isFile() || /\.(png|jar)$|^Samples\.(swift|kt)$/.test(entry.name)) continue;
    const text = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    // Samples, and records marked with `sample`, keep their name.
    assert.doesNotMatch(text, /['"/.]sample['"/.]|\bSample\b|示例/, entry.name);
  }
  assert.throws(() => createApp({ path: 'reading', name: 'Reading', apps }), /exists/);
});

void test('gives the iPhone app a name that code can use', () => {
  const folder = createApp({ path: 'daily-notes', name: 'Daily Notes', zh: '每日笔记', apps });
  const read = (file) => readFileSync(join(folder, 'ios', file), 'utf8');
  assert.match(read('DailyNotes/DailyNotesApp.swift'), /struct DailyNotesApp: App/);
  assert.match(read('DailyNotes/en.lproj/InfoPlist.strings'), /DisplayName = "Daily Notes"/);
  const project = read('DailyNotes.xcodeproj/project.pbxproj');
  assert.match(project, /PRODUCT_BUNDLE_IDENTIFIER = "one\.tupa\.daily-notes"/);
  // Every package that the project names is there.
  for (const [, path] of project.matchAll(/relativePath = "([^"]+)"/g))
    if (path !== '../shared') {
      assert.match(path, /^\.\.\/\.\.\/\.\.\/packages\//);
      assert.ok(existsSync(join('apps/daily-notes/ios', path, 'Package.swift')), path);
    }
  const icon = 'ios/DailyNotes/Assets.xcassets/AppIcon.appiconset/icon.png';
  assert.equal(readFileSync(join(folder, icon)).subarray(1, 4).toString(), 'PNG');
});

void test('gives the Android app a name that Android can use', () => {
  const folder = createApp({ path: 'day-book', name: 'Day Book', zh: '日记', apps });
  const read = (file) => readFileSync(join(folder, 'android', file), 'utf8');
  assert.match(read('app/build.gradle.kts'), /applicationId = "one\.tupa\.daybook"/);
  assert.match(read('app/src/main/res/values/strings.xml'), />Day Book</);
  assert.match(read('app/src/main/res/values-b+zh+Hans/strings.xml'), />日记</);
  assert.match(read('app/src/main/kotlin/one/tupa/daybook/MainActivity.kt'), /class DayBookApp/);
  const model = read('core/src/main/kotlin/one/tupa/daybook/Model.kt');
  assert.match(model, /^package one\.tupa\.daybook$/m);
  // The records keep the names that they have on the web and on the iPhone.
  assert.match(model, /"app\.day-book\.item"/);
  assert.match(model, /"day-book\/messages"/);
  assert.match(read('core/build.gradle.kts'), /into\("day-book"\)/);
  const settings = read('settings.gradle.kts');
  assert.match(settings, /project\(":day-book-core"\)/);
  assert.match(settings, /file\("\.\.\/\.\.\/\.\.\/\$folder"\)/);
  for (const [, path] of settings.matchAll(/to "(packages\/[^"]+)"/g))
    assert.ok(existsSync(join(path, 'build.gradle.kts')), path);
  const jar = 'gradle/wrapper/gradle-wrapper.jar';
  const template = new URL('template/android/' + jar, import.meta.url);
  assert.deepEqual(readFileSync(join(folder, 'android', jar)), readFileSync(template));
});

void test('says what a new app still has of the template', () => {
  const folder = createApp({ path: 'garden', name: 'Garden', apps });
  const found = unfinished(folder, '').join('\n');
  for (const part of ['APP.md', 'icon.svg', 'package.json', 'intro.one.body', 'samples', 'flows/'])
    assert.ok(found.includes(part), part);
  assert.doesNotMatch(found, /intro\.two\.body/);
});

void test('refuses names that would not work', () => {
  for (const path of ['', 'Reading', '../trip', 'settings'])
    assert.throws(() => createApp({ path, name: 'Reading', apps }));
  assert.throws(() => createApp({ path: 'notes', name: "It's", apps }));
});
