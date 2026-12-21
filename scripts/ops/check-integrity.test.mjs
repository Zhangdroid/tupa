import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';

await test('checks a verified archive without writes or leaking data and reports unreadable input separately', async (t) => {
  const path = await mkdtemp(join(tmpdir(), 'tupa-integrity-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  await mkdir(join(path, 'assets'));
  const zoneId = '01900000-0000-7000-8000-000000000001';
  const createdAt = '2026-01-01T00:00:00Z';
  const row = {
    id: '01900000-0000-7000-8000-000000000002',
    type: 'tupa.folder',
    zoneId,
    createdAt,
    schemaVersion: 1,
    updatedAt: '1767225600000-000000-' + zoneId,
    updatedBy: zoneId,
    deleted: false,
    clocks: {},
    payload: { title: 'Private value' },
  };
  const execute = () =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./check-integrity.mjs', import.meta.url)), path],
      { encoding: 'utf8' },
    );
  const file = join(path, 'records.ndjson');
  for (const valid of [true, false]) {
    const records =
      JSON.stringify(valid ? row : { ...row, payload: { ...row.payload, folderId: row.id } }) +
      '\n';
    await writeFile(file, records);
    await writeFile(
      join(path, 'manifest.json'),
      JSON.stringify({
        zoneId,
        format: 'tupa.cloud.archive',
        version: 1,
        cursor: 1,
        exportedAt: createdAt,
        records: { count: 1, sha256: createHash('sha256').update(records).digest('hex') },
        assets: [],
      }),
    );
    const result = execute();
    assert.equal(result.status, valid ? 0 : 1, result.stderr);
    assert.equal(JSON.parse(result.stdout).errors, valid ? 0 : 1);
    assert.doesNotMatch(result.stdout + result.stderr, /Private value|01900000/);
    assert.equal(await readFile(file, 'utf8'), records);
  }
  await writeFile(file, 'Private value');
  const broken = execute();
  assert.equal(broken.status, 2);
  assert.doesNotMatch(broken.stderr, /Private value|01900000/);
});
