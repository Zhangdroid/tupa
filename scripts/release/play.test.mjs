import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { plan, publish, trackFor, versioned } from './play.mjs';

const release = plan('trip-android-v0.9.2');
const file = Buffer.from('aab');
const sha256 = createHash('sha256').update(file).digest('hex');
const token = 'fake';

void test('Trip versions increase at each boundary and version only the build checkout', () => {
  assert.deepEqual(release, {
    app: 'trip',
    packageName: 'one.tupa.trip',
    version: '0.9.2',
    code: 9002,
    test: false,
  });
  assert.ok(plan('trip-android-v1.0.0-test').test);
  assert.ok(plan('trip-android-v1.0.0').code > plan('trip-android-v0.999.999').code);
  for (const bad of [
    'unknown-app-android-v1.0.0',
    '../trip-android-v1.0.0',
    'trip-ios-v1.0.0',
    'trip-android-v0.0.0',
    'trip-android-v0.9.1',
    'trip-android-v1.01.0',
    'trip-android-v1.0.1000',
    'trip-android-v1.0.0-prod',
  ])
    assert.throws(() => plan(bad));
  const source = readFileSync('apps/trip/android/app/build.gradle.kts', 'utf8');
  const result = versioned(source, plan('trip-android-v999.1.0'));
  assert.match(result, /versionCode = 999001000/);
  assert.match(result, /versionName = "999\.1\.0"/);
  assert.throws(() => versioned(result, release));
  assert.throws(() => versioned(source.replace('one.tupa.trip"', 'other"'), release));
});

function play(track, options = {}) {
  const calls = [];
  const request = async (url, { method, body, headers }) => {
    assert.equal(headers.Authorization, 'Bearer ' + token);
    const path = new URL(url).pathname;
    const base =
      '/androidpublisher/v3/applications/' + (options.packageName ?? 'one.tupa.trip') + '/edits';
    calls.push(method + ' ' + url.split(base)[1]);
    if (path === base) return Response.json({ id: '123' });
    if (method === 'DELETE') return new Response(null, { status: 204 });
    if (path === base + '/123/tracks/' + track) {
      if (method === 'GET') return Response.json({ track, releases: options.releases ?? [] });
      assert.equal(method, 'PUT');
      assert.deepEqual(JSON.parse(body), {
        track,
        releases: [{ name: '0.9.2', status: 'completed', versionCodes: ['9002'] }],
      });
      return Response.json(JSON.parse(body));
    }
    if (path === '/upload' + base + '/123/bundles') {
      assert.equal(body, file);
      return Response.json({ versionCode: 9002, sha256: options.hash ?? sha256 });
    }
    if (path.endsWith(':validate')) return Response.json({});
    assert.ok(url.endsWith('/123:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW'));
    if (options.busy) return Response.json({ error: { message: 'In review' } }, { status: 409 });
    return Response.json({});
  };
  return { calls, request };
}

void test('Only a real tag and an explicit track can access Play', async () => {
  const { request, calls } = play('alpha');
  await assert.rejects(publish({ ...release, test: true }, 'alpha', file, token, request));
  await assert.rejects(publish(release, '', file, token, request));
  await assert.rejects(publish(release, 'internal', file, token, request));
  assert.deepEqual(calls, []);
});

void test('Verify the upload and validate the exact release before committing', async () => {
  for (const track of ['alpha', 'production']) {
    const { request, calls } = play(track);
    await publish(release, track, file, token, request);
    assert.deepEqual(calls, [
      'POST ',
      'GET /123/tracks/' + track,
      'POST /123/bundles?uploadType=media',
      'PUT /123/tracks/' + track,
      'POST /123:validate',
      'POST /123:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW',
    ]);
  }
});

void test('Leave pending releases intact and discard invalid uploads', async () => {
  for (const options of [
    { hash: 'wrong' },
    { releases: [{ status: 'inProgress' }] },
    { releases: [{ status: 'completed', versionCodes: ['9002'] }] },
  ]) {
    const { request, calls } = play('alpha', options);
    await assert.rejects(publish(release, 'alpha', file, token, request));
    assert.equal(calls.at(-1), 'DELETE /123');
    assert.ok(!calls.some((call) => call.startsWith('PUT')));
  }
  const { request, calls } = play('alpha', { busy: true });
  await assert.rejects(publish(release, 'alpha', file, token, request), /In review/);
  assert.equal(calls.length, 6);
});

void test('The app, package and release track stay paired across tags', async () => {
  const another = plan('daily-notes-android-v0.9.2', (selection) => {
    assert.deepEqual(selection, { app: 'daily-notes', release: 'android' });
    return [
      { id: 'trip', android: 'one.tupa.trip' },
      { id: 'daily-notes', android: 'one.tupa.dailynotes' },
    ];
  });
  const source = readFileSync('apps/trip/android/app/build.gradle.kts', 'utf8');
  assert.throws(() => versioned(source, another));
  assert.match(
    versioned(
      source
        .replaceAll('one.tupa.trip', 'one.tupa.dailynotes')
        .replace(/versionCode = [0-9]+/, 'versionCode = 1'),
      another,
    ),
    /versionCode = 9002/,
  );
  const tracks = '{"trip":"alpha","daily-notes":"production"}';
  assert.equal(trackFor(release.app, tracks), 'alpha');
  assert.equal(trackFor(another.app, tracks), 'production');
  for (const invalid of ['', 'null', 'oops', '{"trip":"production"}', '{"daily-notes":"beta"}'])
    assert.throws(() => trackFor(another.app, invalid));
  const { request, calls } = play('production', { packageName: 'one.tupa.dailynotes' });
  await publish(another, trackFor(another.app, tracks), file, token, request);
  assert.equal(calls.length, 6);
});

void test('A new app can start below Trip’s first release', () => {
  const products = () => [{ id: 'book', android: 'one.tupa.book' }];
  assert.equal(plan('book-android-v0.0.1', products).code, 1);
  assert.throws(() => plan('book-android-v0.0.0', products));
  assert.throws(() => plan('missing-android-v1.0.0', products));
});
