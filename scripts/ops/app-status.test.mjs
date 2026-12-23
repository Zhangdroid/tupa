import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, lookUp } from '../../apps/dev/src/worker/store.ts';
import { findApps, lookInside, readStatus } from './app-status.mjs';

const APP = { id: 'trip', ios: { bundle: 'one.tupa.trip', version: '2.0' }, android: true };
const url = 'https://apps.apple.com/app/id7';
const FIRST = { version: '1.0', url };
const now = Date.parse('2027-01-02T10:00:00Z');
const phone = async (options, before) => {
  const last = before && { apps: { trip: { ios: before } } };
  const { status, problems } = await readStatus([APP], last, { now, ...options });
  const { store, next } = status.apps.trip.ios;
  return { store, next, problems: problems.length };
};
const fails = async () => {
  throw Error('no answer');
};

void test('Versions compare as numbers', () => {
  assert.ok(compare('2.10', '2.9') > 0);
  assert.equal(compare('2.0', '2'), 0);
  assert.ok(compare('1.0', '2.0.1') < 0);
});

void test('Finds every app of this repository, and no website', () => {
  const apps = findApps();
  const trip = apps.find(({ id }) => id === 'trip');
  assert.equal(trip.ios.bundle, 'one.tupa.trip');
  assert.match(trip.ios.version, /^\d+(\.\d+)+$/);
  assert.equal(apps.find(({ id }) => id === 'home').ios.bundle, 'one.tupa.home');
  assert.equal(
    apps.some(({ id }) => id === 'site'),
    false,
  );
});

void test('Without a key it says what is for sale and what is on its way', async () => {
  assert.deepEqual(await phone({ look: async () => FIRST }), {
    store: FIRST,
    next: { version: '2.0', state: 'coming' },
    problems: 0,
  });
  const sold = await phone({ look: async () => ({ version: '2.0', url }) });
  assert.equal(sold.next, null);
  const none = await phone({ look: async () => null });
  assert.deepEqual([none.store, none.next.state], [null, 'coming']);
});

void test('With a key it says how far the review is, until that version is for sale', async () => {
  const inside = async () => [{ version: '2.0', state: 'review' }];
  const { next } = await phone({ look: async () => FIRST, inside });
  assert.deepEqual(next, { version: '2.0', state: 'review' });
  assert.equal((await phone({ look: async () => ({ version: '2.0', url }), inside })).next, null);
});

void test('What does not answer keeps its last result', async () => {
  const before = { store: FIRST, next: { version: '2.0', state: 'waiting' } };
  const both = await phone({ look: fails, inside: fails }, before);
  assert.deepEqual(both, { ...before, problems: 2 });
  // Never read before, so nothing is claimed.
  const { status } = await readStatus([APP], undefined, { look: fails, now });
  assert.equal(status.apps.trip.ios, undefined);
});

void test('An app that the store misses stays for a day', async () => {
  const before = { store: FIRST, next: null };
  const { store } = await phone({ look: async () => null }, before);
  assert.equal(store.version, '1.0');
  const later = now + 25 * 60 * 60 * 1000;
  assert.equal(
    (await phone({ look: async () => null, now: later }, { store, next: null })).store,
    null,
  );
});

void test('A refused version is only on its way, and the reason stays private', async () => {
  const version = (versionString, appVersionState) => ({
    attributes: { versionString, appVersionState },
  });
  const api = async (method, path) => {
    assert.equal(method, 'GET');
    return path.startsWith('/v1/apps?')
      ? [{ id: '7' }]
      : [version('2.0', 'REJECTED'), version('1.0', 'READY_FOR_DISTRIBUTION')];
  };
  assert.deepEqual(await lookInside(api, 'one.tupa.trip'), []);
  const { next } = await phone({
    look: async () => FIRST,
    inside: (bundle) => lookInside(api, bundle),
  });
  assert.deepEqual(next, { version: '2.0', state: 'coming' });
  assert.equal(await lookInside(async () => [], 'one.tupa.new'), null);
});

void test('Reads the answer of the store', async () => {
  const answer =
    (body, status = 200) =>
    () =>
      Promise.resolve(Response.json(body, { status }));
  const app = { bundleId: 'one.tupa.trip', version: '1.0', trackId: 7 };
  assert.deepEqual(await lookUp('one.tupa.trip', answer({ results: [app] })), FIRST);
  assert.equal(await lookUp('one.tupa.trip', answer({ results: [] })), null);
  // Apple answers an address from before with the version from before, so each look has its own.
  let asked;
  const note = (url) => ((asked = new URL(url)), answer({ results: [app] })());
  await lookUp('one.tupa.trip', note);
  assert.ok(Math.abs(Date.now() - Number(asked.searchParams.get('t'))) < 60_000);
  await assert.rejects(lookUp('one.tupa.trip', answer({}, 503)));
  await assert.rejects(lookUp('one.tupa.trip', answer({ error: 1 })));
});
