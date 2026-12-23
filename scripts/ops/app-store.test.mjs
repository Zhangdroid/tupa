import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  openVersion,
  pageOf,
  parseTexts,
  pictureLanguage,
  readReviewer,
  submit,
} from './app-store.mjs';

const app = { id: 'app' };
const version = (state, releaseType = 'MANUAL') => ({
  id: 'v2',
  attributes: { versionString: '2.0', appVersionState: state, releaseType },
});
/** Answers like the store, and keeps what was asked to change. */
function store({ versions = [], build = 'VALID' } = {}) {
  const changes = [];
  const api = async (method, path, data) => {
    if (method !== 'GET') {
      changes.push([method, path, data]);
      return { id: 'new', ...data, attributes: { state: 'WAITING_FOR_REVIEW' } };
    }
    if (path.includes('/appStoreVersions')) return versions;
    if (path.startsWith('/v1/builds'))
      return [{ id: 'b20', attributes: { processingState: build } }];
    return [];
  };
  return { api, changes };
}

await test('every text of every app fits the store', () => {
  const files = globSync('apps/*/store/texts/*.md');
  assert.ok(files.length >= 8);
  for (const file of files) assert.doesNotThrow(() => parseTexts(readFileSync(file, 'utf8')), file);
});

// The package that all iPhone apps share contains dictation, and Apple refuses a build without these,
// also when the app never starts it.
await test('every iPhone app says why it contains dictation', () => {
  const plists = globSync(['apps/*/ios/*/Info.plist', 'scripts/new-app/template/ios/*/Info.plist']);
  assert.ok(plists.length >= 3);
  for (const plist of plists) {
    assert.match(readFileSync(plist, 'utf8'), /NSSpeechRecognitionUsageDescription/, plist);
    const texts = globSync(join(dirname(plist), '*.lproj/InfoPlist.strings'));
    assert.equal(texts.length, 8, plist);
    for (const file of texts)
      assert.match(readFileSync(file, 'utf8'), /^NSSpeechRecognitionUsageDescription = /m, file);
    const privacy = readFileSync(join(dirname(plist), 'PrivacyInfo.xcprivacy'), 'utf8');
    assert.match(privacy, /ActiveKeyboards/, plist);
  }
});

await test('a text that is too long or missing stops before anything changes', () => {
  const page = (subtitle) =>
    `# English\n\n## Subtitle\n\n${subtitle}\n\n## Promotional text\n\na\n\n## Keywords\n\na\n\n## What's new\n\na\n\n## Description\n\na\n`;
  assert.equal(parseTexts(page('Short')).subtitle, 'Short');
  assert.throws(() => parseTexts(page('x'.repeat(31))), /31 characters/);
  assert.throws(() => parseTexts('## Subtitle\n\na\n'), /promotionalText is missing/);
});

await test('the first version has no news, and every later one needs them', () => {
  const text = { subtitle: 'a', description: 'b' };
  assert.ok(!('whatsNew' in pageOf({ ...text, whatsNew: 'c' }, true, 'en-US')));
  assert.throws(() => pageOf(text, false, 'en-US'), /en-US: whatsNew is missing/);
  assert.equal(pageOf({ ...text, whatsNew: 'c' }, false, 'en-US').whatsNew, 'c');
});

await test('pictures use the languages of the app', () => {
  assert.deepEqual(['en-US', 'zh-Hant', 'ja'].map(pictureLanguage), ['en', 'zh-Hant', 'ja']);
});

await test('the reviewer is never the account that runs the server', () => {
  const reviewer = { email: 'reviewer@example.com', password: 'fixture' };
  const owner = { email: 'owner@example.com', password: 'other' };
  assert.deepEqual(readReviewer(JSON.stringify({ reviewer, owner })), reviewer);
  assert.deepEqual(readReviewer(JSON.stringify(reviewer)), reviewer);
  assert.throws(() => readReviewer(JSON.stringify({ owner })), /needs "email"/);
});

await test('a new version waits for a person after the approval', async () => {
  const { api, changes } = store();
  await openVersion(api, app, '2.0');
  assert.equal(changes[0][2].attributes.releaseType, 'MANUAL');
  await openVersion(api, app, '2.0', 'AFTER_APPROVAL');
  assert.equal(changes[1][2].attributes.releaseType, 'AFTER_APPROVAL');
});

await test('a live version is never changed', async () => {
  const { api, changes } = store({ versions: [version('READY_FOR_DISTRIBUTION')] });
  await assert.rejects(openVersion(api, app, '2.0'), /can't be changed/);
  assert.equal(changes.length, 0);
});

await test('only a ready build of a version with a manual release is submitted', async () => {
  const wanted = { version: '2.0', build: '20' };
  for (const [state, text] of [
    [{ versions: [version('PREPARE_FOR_SUBMISSION')], build: 'PROCESSING' }, /PROCESSING/],
    [{ versions: [version('PREPARE_FOR_SUBMISSION', 'AFTER_APPROVAL')] }, /release itself/],
    [{ versions: [version('IN_REVIEW')] }, /not ready/],
  ]) {
    const { api, changes } = store(state);
    await assert.rejects(submit(api, app, wanted), text);
    assert.equal(changes.length, 0);
  }
  const { api, changes } = store({ versions: [version('PREPARE_FOR_SUBMISSION')] });
  await submit(api, app, wanted);
  assert.equal(changes.at(-1)[2].attributes.submitted, true);
});
