import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { exportArchive } from './archive.mjs';
import { portableExport, verifyPortable } from './portable-export.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const id = (i) => '01900000-0000-7000-8000-00000000000' + i;

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'tupa-portable-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const zone = id(1);
  const input = join(temp, 'archive'),
    out = join(temp, 'open');
  const active = Buffer.from([0, 255, 228, 22]),
    hidden = Buffer.from('unlinked');
  const record = (n, payload, extra) => ({
    id: id(n),
    zoneId: zone,
    type: 'tupa.note',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '1767225600000-000000-' + zone,
    updatedBy: zone,
    deleted: false,
    clocks: {},
    schemaVersion: 1,
    payload,
    ...extra,
  });
  const records = [
    record(
      3,
      { title: 'DeletedMarker', content: 'Trash', assetId: sha(hidden) },
      { deleted: true },
    ),
    record(
      2,
      {
        title: ' \t＝SUM(A1:A3),"duplicate"',
        content: '行1\r\n![link](https://example.test)\n~~~\n<html>',
        assetId: sha(active),
      },
      { source: '@hidden' },
    ),
  ];
  const assets = [active, hidden]
    .map((b) => ({ hash: sha(b), size: b.length }))
    .sort((a, b) => a.hash.localeCompare(b.hash));
  await exportArchive(input, {
    url: 'https://example.test',
    zone,
    token: 'fixture',
    fetch: async (url) => {
      if (url.pathname === '/v1/sync')
        return Response.json({
          cursor: 2,
          hasMore: false,
          items: records.map((row, index) => ({ seq: index + 1, record: row })),
        });
      if (url.pathname === '/v1/assets') return Response.json({ items: assets });
      return new Response(url.pathname.endsWith(sha(active)) ? active : hidden);
    },
  });
  return { temp, input, out, active, hidden, records };
}

await test('portable formats preserve JSON, contain untrusted markup, guard formula cells and select live assets', async (t) => {
  const { input, out, active, records } = await fixture(t);
  const expected = { records: 1, assets: 1, includeDeleted: false };
  assert.deepEqual(await portableExport(input, out, { withAssets: true }), expected);
  assert.deepEqual(await verifyPortable(out, input), expected);
  assert.deepEqual(JSON.parse(await readFile(join(out, 'records.json'), 'utf8')), [records[1]]);
  const csv = await readFile(join(out, 'records.csv'), 'utf8');
  assert.ok(csv.includes('"\'@hidden"'));
  assert.ok(csv.includes('"\' \t＝SUM(A1:A3),""duplicate"""'));
  const markdown = await readFile(join(out, 'records.md'), 'utf8');
  assert.match(markdown, /\n    !\[link\]/);
  assert.doesNotMatch(markdown, /DeletedMarker|^<html>|^~~~/m);
  assert.deepEqual(await readdir(join(out, 'assets')), [sha(active)]);
  assert.deepEqual(await readFile(join(out, 'assets', sha(active))), active);
  await assert.rejects(portableExport(input, out));
  await assert.rejects(portableExport(input, join(input, 'bad')));
  await writeFile(join(out, 'assets', sha(active)), Buffer.alloc(active.length));
  await assert.rejects(verifyPortable(out));
});

await test('the CLI handles explicit tombstones, verifies the source and detects altered content even with updated file digests', async (t) => {
  const { input, out } = await fixture(t);
  function run(...args) {
    return spawnSync(process.execPath, ['scripts/ops/portable-export.mjs', ...args], {
      encoding: 'utf8',
    });
  }
  assert.equal(run('export', input, out, '--include-deleted').status, 0);
  assert.equal(run('verify', out, '--archive', input).status, 0);
  assert.equal(JSON.parse(await readFile(join(out, 'records.json'), 'utf8')).length, 2);
  const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
  const changed = 'Not the CSV';
  await writeFile(join(out, 'records.csv'), changed);
  manifest.files['records.csv'] = { size: changed.length, hash: sha(changed) };
  await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest));
  assert.equal(run('verify', out).status, 1);
  assert.equal(run('verify', out, '--archive', input).status, 1);
});

await test('corrupt unselected assets block generation and a symlink cannot replace output data', async (t) => {
  const { input, out, hidden } = await fixture(t);
  await portableExport(input, out);
  const path = join(out, 'records.md');
  await rename(path, path + '.original');
  await symlink(path + '.original', path);
  await assert.rejects(verifyPortable(out));
  await writeFile(join(input, 'assets', sha(hidden)), Buffer.alloc(hidden.length));
  await assert.rejects(portableExport(input, out + '-retry'));
  await assert.rejects(readdir(out + '-retry'));
  await assert.rejects(verifyPortable(out, input));
});
