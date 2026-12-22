import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportArchive, importArchive, verifyArchive } from './archive.mjs';

const uuid = (last) => `01900000-0000-7000-8000-00000000000${last}`;
const origin = 'https://cloud.example';
const token = 'test-token';
const zone = uuid(1);
const targetZone = uuid(2);
const device = uuid(3);
const clock = `1740000000000-000000-${device}`;
const options = { url: origin, token, zone };
const makeRecord = (last, type, payload, overrides) => ({
  id: uuid(last),
  zoneId: zone,
  type,
  schemaVersion: 1,
  createdAt: '2025-02-19T21:20:00.000Z',
  updatedAt: clock,
  updatedBy: device,
  clocks: {},
  deleted: false,
  payload,
  ...overrides,
});
const binary = Buffer.from([0, 255, 22, 10, 0]);
const otherBinary = Buffer.from([5, 4, 3, 2, 1]);
const sha = (data) => createHash('sha256').update(data).digest('hex');
const assets = [binary, otherBinary]
  .map((bytes) => ({ bytes, hash: sha(bytes), size: bytes.length }))
  .sort((a, b) => a.hash.localeCompare(b.hash));
const note = makeRecord(
  4,
  'tupa.note',
  { title: '旅行', content: 'New\ntext' },
  { updatedBy: 'imported-author' },
);
const old = makeRecord(4, 'tupa.note', { title: 'Old', content: 'Old' });
const photo = makeRecord(5, 'tupa.photo', { assetId: sha(binary) });
const relation = makeRecord(6, 'tupa.relation', {
  from: note.id,
  to: photo.id,
  kind: 'illustrates',
  origin: 'manual',
});
const deleted = makeRecord(
  7,
  'tupa.file',
  { title: 'Removed', assetId: sha(otherBinary) },
  { deleted: true },
);

function sourceFetch(url, request) {
  assert.equal(url.origin, origin);
  assert.equal(request.method, 'GET');
  assert.equal(request.headers.authorization, `Bearer ${token}`);
  assert.equal(request.headers['x-zone-id'], zone);
  assert.equal(request.redirect, 'error');
  if (url.pathname === '/v1/sync') {
    const first = url.searchParams.get('cursor') === '0';
    return Response.json({
      items: first
        ? [
            { seq: 1, record: relation },
            { seq: 2, record: old },
          ]
        : [
            { seq: 4, record: note },
            { seq: 5, record: photo },
            { seq: 6, record: deleted },
          ],
      cursor: first ? 2 : 6,
      hasMore: first,
    });
  }
  if (url.pathname === '/v1/assets') {
    const [first, second] = assets;
    const after = url.searchParams.get('after');
    if (after) {
      assert.equal(after, first.hash);
      return Response.json({ items: [{ hash: second.hash, size: second.size }] });
    }
    return Response.json({ items: [{ hash: first.hash, size: first.size }], next: first.hash });
  }
  const asset = assets.find(({ hash }) => url.pathname === `/v1/assets/${hash}`);
  assert.ok(asset, 'Expected a known API route and asset hash');
  return new Response(asset.bytes);
}

async function fixture(t) {
  const scratch = await mkdtemp(join(tmpdir(), 'tupa-archive-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  return join(scratch, 'archive');
}

await test('round trips latest records, tombstones and original binaries across zones', async (t) => {
  const directory = await fixture(t);
  assert.deepEqual(await exportArchive(directory, { ...options, fetch: sourceFetch }), {
    records: 4,
    assets: 2,
  });
  const portableRecords = await readFile(join(directory, 'records.ndjson'), 'utf8');
  assert.ok(portableRecords.includes('旅行'));
  assert.deepEqual(portableRecords.trimEnd().split('\n').map(JSON.parse), [
    relation,
    note,
    photo,
    deleted,
  ]);
  assert.deepEqual(await verifyArchive(directory), { records: 4, assets: 2 });
  const uploaded = [];
  const restored = [];
  assert.deepEqual(
    await importArchive(directory, {
      ...options,
      zone: targetZone,
      fetch(url, request) {
        assert.equal(request.headers['x-zone-id'], targetZone);
        if (request.method === 'PUT') {
          assert.equal(restored.length, 0);
          const asset = assets.find(({ hash }) => url.pathname === `/v1/assets/${hash}`);
          assert.ok(asset);
          assert.deepEqual(request.body, asset.bytes);
          uploaded.push(asset.hash);
        } else {
          assert.equal(request.method, 'POST');
          assert.equal(url.pathname, '/v1/restore');
          assert.equal(uploaded.length, 2);
          restored.push(JSON.parse(request.body).record);
        }
        return new Response(null, { status: 204 });
      },
    }),
    { records: 4, assets: 2 },
  );
  assert.deepEqual(
    uploaded,
    assets.map(({ hash }) => hash),
  );
  assert.deepEqual(restored, [note, photo, deleted, relation]);
});

await test('rejects missing tombstone assets and broken references before restore', async (t) => {
  const directory = await fixture(t);
  await exportArchive(directory, { ...options, fetch: sourceFetch });
  const manifest = join(directory, 'manifest.json');
  const index = JSON.parse(await readFile(manifest, 'utf8'));
  for (const [invalid, message] of [
    [
      { ...deleted, payload: { ...deleted.payload, assetId: sha('missing') } },
      /missing from the archive/,
    ],
    [{ ...relation, payload: { ...relation.payload, to: uuid(9) } }, /invalid endpoints/],
    [
      makeRecord(6, 'tupa.visit', { visit: { participantId: photo.id, placeId: note.id } }),
      /invalid tupa.participant/,
    ],
    [
      makeRecord(6, 'tupa.purchase', {
        purchase: { payers: [{ participant: note.id }], shares: [] },
      }),
      /invalid tupa.participant/,
    ],
    [
      makeRecord(6, 'tupa.repayment', { repayment: { purchaseId: note.id } }),
      /invalid tupa.purchase/,
    ],
  ]) {
    const lines = [relation, note, photo, deleted]
      .map((row) => JSON.stringify(row.id === invalid.id ? invalid : row) + '\n')
      .join('');
    index.records.sha256 = sha(lines);
    await writeFile(join(directory, 'records.ndjson'), lines);
    await writeFile(manifest, JSON.stringify(index));
    await assert.rejects(
      importArchive(directory, {
        ...options,
        fetch: () => assert.fail('No upload should have started'),
      }),
      message,
    );
  }
});

await test('checks all archive bytes and paths before opening a restore connection', async (t) => {
  const directory = await fixture(t);
  await exportArchive(directory, { ...options, fetch: sourceFetch });
  const manifestPath = join(directory, 'manifest.json');
  const assetPath = join(directory, 'assets', assets.at(-1).hash);
  const originalManifest = await readFile(manifestPath, 'utf8');
  const importWithNoNetwork = () =>
    importArchive(directory, {
      ...options,
      fetch() {
        assert.fail('Verification must precede remote writes');
      },
    });
  await writeFile(assetPath, 'tampered');
  await assert.rejects(importWithNoNetwork, /Asset failed integrity check/);
  await rm(assetPath);
  await symlink('../records.ndjson', assetPath);
  await assert.rejects(importWithNoNetwork, /Invalid archive file/);

  const manifest = JSON.parse(originalManifest);
  manifest.assets[0].hash = '../../elsewhere';
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(importWithNoNetwork, /Invalid or unordered asset entry/);

  await writeFile(manifestPath, originalManifest);
  await writeFile(join(directory, 'records.ndjson'), '{}\n');
  await assert.rejects(importWithNoNetwork, /Records failed integrity check/);
});

await test('accepts a missing assets folder only when the zone has no files', async (t) => {
  const directory = await fixture(t);
  await exportArchive(directory, {
    ...options,
    fetch: (url, request) =>
      url.pathname === '/v1/assets'
        ? Response.json({ items: [] })
        : url.searchParams.get('cursor') === '0'
          ? Response.json({ items: [{ seq: 1, record: note }], cursor: 1, hasMore: false })
          : sourceFetch(url, request),
  });
  await rm(join(directory, 'assets'), { recursive: true });
  assert.deepEqual(await verifyArchive(directory), { records: 1, assets: 0 });

  const full = await fixture(t);
  await exportArchive(full, { ...options, fetch: sourceFetch });
  await rm(join(full, 'assets'), { recursive: true });
  await assert.rejects(verifyArchive(full));
});

await test('rejects a stalled synchronization cursor and leaves the archive incomplete', async (t) => {
  const directory = await fixture(t);
  await assert.rejects(
    exportArchive(directory, {
      ...options,
      fetch() {
        return Response.json({ items: [], cursor: 0, hasMore: true });
      },
    }),
    /Invalid sync page or cursor/,
  );
  await assert.rejects(readFile(join(directory, 'manifest.json')), { code: 'ENOENT' });
});

await test('restores participants before purchases, then payments even when feed order differs', async (t) => {
  const directory = await fixture(t);
  const payer = makeRecord(8, 'tupa.participant', { name: 'Payer' });
  const guest = makeRecord(9, 'tupa.participant', { name: 'Guest' });
  const amount = { currency: 'JPY', day: '2026-12-20' };
  const purchase = makeRecord(4, 'tupa.purchase', {
    purchase: {
      ...amount,
      totalMinor: 10,
      payer: payer.id,
      shares: [{ participant: guest.id, minor: 10 }],
    },
  });
  const payment = makeRecord(5, 'tupa.repayment', {
    repayment: { ...amount, purchaseId: purchase.id, from: guest.id, to: payer.id, minor: 8 },
  });
  const earlier = { ...payment, id: uuid(6) };
  const correction = makeRecord(7, 'tupa.repaymentReversal', {
    reversal: { ...earlier.payload.repayment, repaymentId: earlier.id },
  });
  const records = [payment, purchase, payer, guest, correction, earlier];
  await exportArchive(directory, {
    ...options,
    fetch(url) {
      if (url.pathname === '/v1/sync')
        return Response.json({
          items: records.map((record, index) => ({ seq: index + 1, record })),
          cursor: records.length,
          hasMore: false,
        });
      return Response.json({ items: [] });
    },
  });
  const restored = [];
  await importArchive(directory, {
    ...options,
    zone: targetZone,
    fetch(_url, request) {
      restored.push(JSON.parse(request.body).record.id);
      return new Response(null, { status: 204 });
    },
  });
  assert.deepEqual(restored, [
    payer.id,
    guest.id,
    purchase.id,
    earlier.id,
    correction.id,
    payment.id,
  ]);
});

await test('streams a large archive and checks host capacity before any restore writes', async (t) => {
  const directory = await fixture(t);
  const partSize = 4 * 1024 * 1024;
  const full = Buffer.alloc(partSize, 17);
  const tail = Buffer.from([1, 2]);
  const checksum = createHash('sha256');
  for (let i = 0; i < 8; i++) checksum.update(full);
  const large = { hash: checksum.update(tail).digest('hex'), size: 8 * partSize + tail.length };
  const small = { hash: sha(binary), size: binary.length };
  const source = async (url) => {
    if (url.pathname === '/v1/sync') return Response.json({ items: [], cursor: 0, hasMore: false });
    if (url.pathname === '/v1/assets')
      return Response.json({ items: [small, large].sort((a, b) => a.hash.localeCompare(b.hash)) });
    if (url.pathname === '/v1/assets/' + small.hash) return new Response(binary);
    assert.equal(url.pathname, '/v1/assets/' + large.hash);
    let i = 0;
    const response = new Response(
      new ReadableStream({
        pull(controller) {
          if (i < 8) controller.enqueue(full);
          else if (i === 8) controller.enqueue(tail);
          else controller.close();
          i++;
        },
      }),
    );
    response.arrayBuffer = () => assert.fail('Large archive export must stream');
    return response;
  };
  await exportArchive(directory, { ...options, fetch: source });
  assert.deepEqual(await verifyArchive(directory), { assets: 2, records: 0 });
  const calls = [];
  const capabilities = { streaming: true, multipartMaxBytes: large.size, partSize };
  await assert.rejects(
    importArchive(directory, {
      ...options,
      fetch: async (url, init) => {
        calls.push(init.method + ' ' + url.pathname);
        return Response.json({ ...capabilities, streaming: false });
      },
    }),
    /Destination cannot restore/,
  );
  assert.deepEqual(calls, ['GET /v1/assets/capabilities']);
  const uploaded = [];
  const id = uuid(8);
  const target = async (url, init) => {
    const path = url.pathname;
    if (path === '/v1/assets/capabilities') return Response.json(capabilities);
    if (path === '/v1/assets/uploads')
      return Response.json({ ...large, id, parts: [1, 9], partSize });
    if (path === '/v1/assets/uploads/' + id + '/complete') return Response.json(large);
    if (path === '/v1/assets/' + small.hash) return new Response(null, { status: 204 });
    const part = Number(path.split('/').at(-1));
    assert.equal(path, '/v1/assets/uploads/' + id + '/parts/' + part);
    assert.equal(init.body.length, partSize);
    assert.equal(init.headers['x-part-sha256'], sha(full));
    uploaded.push(part);
    return Response.json({ part, hash: sha(init.body) });
  };
  assert.deepEqual(await importArchive(directory, { ...options, fetch: target }), {
    assets: 2,
    records: 0,
  });
  assert.deepEqual(uploaded, [2, 3, 4, 5, 6, 7, 8]);
});
