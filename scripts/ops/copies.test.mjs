import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { saveCopies } from './copies.mjs';

const zone = '01900000-0000-7000-8000-000000000001';
const bytes = Buffer.from('receipt');
const hash = createHash('sha256').update(bytes).digest('hex');
const record = {
  id: '01900000-0000-7000-8000-000000000002',
  zoneId: zone,
  type: 'tupa.file',
  payload: { title: 'Receipt', assetId: hash },
  updatedAt: '1740000000000-000000-' + zone,
  createdAt: '2026-01-01T00:00:00Z',
  updatedBy: 'device',
  schemaVersion: 1,
  clocks: {},
  deleted: false,
};

function example(kind) {
  const events = [];
  const repo = {
    check: async () => 'pinned',
    save: async () => {
      events.push('saved');
      return 'a'.repeat(64);
    },
    extract: async (_, snapshot, archive) => {
      events.push('extracted');
      return archive;
    },
  };
  const options = {
    url: 'https://test.example',
    token: 'copy_fixture',
    async fetch(url, init) {
      assert.equal(init.redirect, 'error');
      if (init.method === 'POST') {
        events.push(JSON.parse(init.body).state);
        return Response.json({ ok: true });
      }
      if (url.pathname.endsWith(hash)) {
        events.push('original');
        return new Response(bytes);
      }
      if (url.searchParams.has('zone')) {
        events.push('record');
        return Response.json({ items: [{ record, size: bytes.length }], next: null });
      }
      return Response.json({
        kind,
        repository: 'pinned',
        revision: 4,
        zones: [{ id: zone, cursor: 18, pending: true }],
      });
    },
  };
  return { repo, events, save: (budget) => saveCopies(async () => repo, options, budget) };
}

await test('accepts only a restored and rehashed original', async () => {
  const f = example();
  assert.equal((await f.save()).ok, true);
  assert.deepEqual(f.events, [
    'copying',
    'record',
    'original',
    'copying',
    'saved',
    'checking',
    'extracted',
    'verified',
  ]);
  const damaged = example();
  damaged.repo.extract = async (_, snapshot, archive) => {
    await writeFile(join(archive, 'assets', hash), 'changed');
    return archive;
  };
  assert.equal((await damaged.save()).ok, false);
  assert.equal(damaged.events.at(-1), 'failed');
  assert.ok(!damaged.events.includes('verified'));
});

await test('blocks a substituted repository before reading data and checks the budget before downloading', async () => {
  const wrong = example();
  wrong.repo.check = async () => 'another';
  await assert.rejects(wrong.save(), /repository_unavailable/);
  assert.deepEqual(wrong.events, ['failed']);
  const expensive = example();
  assert.equal((await expensive.save(1)).ok, false);
  assert.deepEqual(expensive.events, ['copying', 'record', 'failed']);
});

await test('never reads a record when the drive and the confirmed destination disagree', async () => {
  for (const [expected, actual] of [
    ['icloud-drive', 'google-drive'],
    ['google-drive', 'icloud-drive'],
    ['google-drive', undefined],
    ['local', 'icloud-drive'],
    [undefined, 'google-drive'],
  ]) {
    const f = example(expected);
    f.repo.kind = actual;
    await assert.rejects(f.save(), /repository_unavailable/);
    assert.deepEqual(f.events, ['failed']);
  }
});
