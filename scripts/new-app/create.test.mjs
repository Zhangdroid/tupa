import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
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
  assert.match(read('vite.config.ts'), /base: '\/reading\/'/);
  assert.match(read('src/core/model.ts'), /'app\.reading\.item'/);
  assert.equal(JSON.parse(read('shared/messages/zh-Hans.json')).home.title, '阅读');
  assert.match(read('shared/Package.swift'), /"ReadingCore".*path: "\.\.\/\.\.\/\.\.\/packages/s);
  assert.match(read('shared/Core/Samples.swift'), /sampleMark = "sample"/);
  assert.match(read('ios/Reading/zh-Hans.lproj/InfoPlist.strings'), /DisplayName = "阅读"/);
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    assert.doesNotMatch(entry.name, /Sample\b|SampleApp/);
    if (!entry.isFile() || /\.png$|^Samples\.swift$/.test(entry.name)) continue;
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
    if (path !== '../shared') assert.match(path, /^\.\.\/\.\.\/\.\.\/(packages|design)\//);
  const icon = 'ios/DailyNotes/Assets.xcassets/AppIcon.appiconset/icon.png';
  assert.equal(readFileSync(join(folder, icon)).subarray(1, 4).toString(), 'PNG');
});

void test('refuses names that would not work', () => {
  for (const path of ['', 'Reading', '../trip', 'settings'])
    assert.throws(() => createApp({ path, name: 'Reading', apps }));
  assert.throws(() => createApp({ path: 'notes', name: "It's", apps }));
});
