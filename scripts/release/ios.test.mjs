import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  lastReviewer,
  makeProfile,
  nextBuild,
  obstacle,
  processed,
  readApp,
  readTag,
  signedProject,
  staleNews,
} from './ios.mjs';

const version = (versionString, appVersionState) => ({
  id: versionString,
  attributes: { versionString, appVersionState },
});

void test('A tag names the app and its version', () => {
  assert.deepEqual(readTag('trip-ios-v2.0.1'), { app: 'trip', version: '2.0.1', test: false });
  assert.deepEqual(readTag('two-words-ios-v1.0-test'), {
    app: 'two-words',
    version: '1.0',
    test: true,
  });
  for (const tag of ['trip-v2.0', 'trip-ios-v2', 'trip-ios-v2.0-beta', '../x-ios-v1.0', undefined])
    assert.throws(() => readTag(tag), /not a tag/);
});

void test('Every iPhone app of the repository can be released', () => {
  const apps = globSync('apps/*/ios').map((path) => path.split('/')[1]);
  assert.ok(apps.includes('trip') && apps.includes('home'));
  for (const app of apps) {
    const { project, scheme, bundle } = readApp(app);
    assert.match(bundle, /^one\.tupa\./);
    assert.ok(existsSync(`apps/${app}/ios/${scheme}`), app);
    const signed = signedProject(readFileSync(project, 'utf8'), {
      version: '9.8.7',
      build: 65,
      profile: 'A profile',
    });
    // Debug and Release of the app, and nothing else.
    for (const part of [
      'PROVISIONING_PROFILE_SPECIFIER = "A profile";',
      'MARKETING_VERSION = 9.8.7;',
      'CURRENT_PROJECT_VERSION = 65;',
    ])
      assert.equal(signed.split(part).length, 3, `${app}: ${part}`);
  }
  assert.throws(() => readApp('site'), /no iPhone app/);
});

void test('A build number is never used twice', () => {
  const builds = ['20', '9', '1.2'].map((name) => ({ attributes: { version: name } }));
  assert.equal(nextBuild(22, builds), 23);
  assert.equal(nextBuild(1, builds), 21);
  assert.equal(nextBuild(1, []), 2);
});

void test('A version that Apple would refuse is found before the build', () => {
  const live = version('1.0', 'READY_FOR_DISTRIBUTION');
  assert.equal(obstacle([live], '2.0'), '');
  assert.equal(obstacle([live, version('2.0', 'REJECTED')], '2.0'), '');
  assert.match(obstacle([live, version('2.0', 'IN_REVIEW')], '2.0'), /2\.0 is IN_REVIEW/);
  assert.match(obstacle([live, version('2.0', 'WAITING_FOR_REVIEW')], '2.0.1'), /one new version/);
  assert.match(obstacle([live], '1.0'), /READY_FOR_DISTRIBUTION/);
});

void test('The news of the last version is not told again', async () => {
  const api = async () => [
    { attributes: { locale: 'en-US', whatsNew: 'Old news\n' } },
    { attributes: { locale: 'ja', whatsNew: 'Old' } },
  ];
  const texts = { 'en-US': { whatsNew: 'Old news' }, ja: { whatsNew: 'New' } };
  const all = [version('1.0', 'READY_FOR_DISTRIBUTION')];
  assert.deepEqual(await staleNews(api, all, texts), ['en-US']);
  assert.deepEqual(await staleNews(api, all, { ...texts, ja: {} }), ['en-US', 'ja']);
  assert.deepEqual(await staleNews(api, [], texts), []);
});

void test('Only the profile of this app is replaced', async () => {
  const calls = [];
  const api = async (method, path, data) => {
    calls.push([method, path]);
    if (path.startsWith('/v1/certificates'))
      return [{ id: 'c', attributes: { serialNumber: '0AB1' } }];
    if (path.startsWith('/v1/bundleIds'))
      return [
        { id: 'next', attributes: { identifier: 'one.tupa.trip.next' } },
        { id: 'trip', attributes: { identifier: 'one.tupa.trip' } },
      ];
    if (method === 'GET')
      return [
        { id: 'old', attributes: { name: 'Tupa GitHub one.tupa.trip' } },
        { id: 'other', attributes: { name: 'Tupa GitHub one.tupa.trip.next' } },
      ];
    return { ...data, attributes: { ...data?.attributes, bundle: data?.relationships.bundleId } };
  };
  const made = await makeProfile(api, 'one.tupa.trip', 'ab1');
  assert.equal(made.bundle.data.id, 'trip');
  assert.deepEqual(
    calls.filter(([method]) => method === 'DELETE'),
    [['DELETE', '/v1/profiles/old']],
  );
  await assert.rejects(makeProfile(api, 'one.tupa.trip', 'ff'), /Renew it/);
});

void test('A build that Apple refuses stops the release', async () => {
  const states = [undefined, 'PROCESSING', 'VALID'];
  const api = async () => {
    const state = states.shift();
    return state ? [{ attributes: { processingState: state } }] : [];
  };
  await processed(api, { id: 'app' }, '2.0', '23', async () => {});
  assert.equal(states.length, 0);
  states.push('INVALID');
  await assert.rejects(
    processed(api, { id: 'app' }, '2.0', '23', async () => {}),
    /INVALID/,
  );
});

void test('The reviewer is the one of the last version that names one', async () => {
  const api = async (_, path) => {
    if (path.includes('/new/')) throw Error('404');
    return { attributes: { demoAccountName: 'a@example.com', demoAccountPassword: 'fixture' } };
  };
  assert.deepEqual(await lastReviewer(api, [{ id: 'new' }, { id: 'old' }]), {
    email: 'a@example.com',
    password: 'fixture',
  });
  await assert.rejects(lastReviewer(api, [{ id: 'new' }]), /by hand/);
});
