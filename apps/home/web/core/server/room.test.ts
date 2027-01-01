import { expect, test } from 'vite-plus/test';
import { costOf, roomOf, stepFor } from './room';

const GB = 1e9;
const cloudflare = {
  place: 'cloudflare',
  files: { name: 'R2', state: 'ok' as const, bytes: GB, count: 3, included: 10 * GB },
  records: { name: 'D1', bytes: 1000, included: 0.5 * GB },
  disk: null,
  account: { used: GB, quota: 9 * GB },
};
const home = {
  ...cloudflare,
  place: 'local',
  files: { ...cloudflare.files, included: null },
  records: { ...cloudflare.records, included: null },
  disk: { free: 5 * GB, total: 100 * GB },
};

test('the room is what the account and the disk both allow', () => {
  expect(roomOf(cloudflare)).toBe(8 * GB);
  expect(roomOf(home)).toBe(5 * GB);
  expect(roomOf({ account: { used: 2, quota: 1 }, disk: null })).toBe(0);
});

test('it is called free only while the free plan covers all that fits', () => {
  expect(costOf(cloudflare)).toBe('gratis');
  expect(costOf({ ...cloudflare, account: { used: GB, quota: 20 * GB } })).toBeUndefined();
  expect(costOf({ ...cloudflare, records: { ...cloudflare.records, bytes: GB } })).toBeUndefined();
  for (const records of [
    { ...cloudflare.records, bytes: null },
    { ...cloudflare.records, included: null },
  ])
    expect(costOf({ ...cloudflare, records })).toBeUndefined();
  expect(costOf({ ...cloudflare, records: { ...cloudflare.records, bytes: 0, included: 0 } })).toBe(
    'gratis',
  );
  expect(costOf(home)).toBe('own');
  expect(costOf({ ...home, disk: null })).toBeUndefined();
  expect(costOf({ ...home, place: 'aws' })).toBe('aws');
});

test('the slider has round steps, and few enough to reach each of them', () => {
  expect([1, 150, 201, 2586, 60_000].map(stepFor)).toEqual([1, 1, 2, 20, 500]);
});
