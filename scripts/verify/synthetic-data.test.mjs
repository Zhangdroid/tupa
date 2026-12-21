import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSynthetic, syntheticBatches } from './synthetic-data.mjs';
import { readArchive } from '../ops/archive.mjs';
import { inspectArchive } from '../ops/check-integrity.mjs';

await test('same seed reproduces archive bytes and dependency-ordered sync batches', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tupa-synthetic-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = { groups: 50, seed: 0 };
  const archive = join(root, 'archive');
  const first = await generateSynthetic(archive, config);
  assert.deepEqual(first, await generateSynthetic(join(root, 'again'), config));
  assert.equal(first.count, 6 + 23 * 50 + Math.ceil(50 / 7));
  const { records } = await readArchive(archive);
  const report = await inspectArchive(archive);
  assert.deepEqual(report.findings, []);
  assert.equal(report.records, first.count);
  const sync = join(root, 'sync');
  const result = await generateSynthetic(sync, { ...config, format: 'sync' });
  assert.equal(result.count, first.count);
  const batches = (await readFile(join(sync, 'sync.ndjson'), 'utf8'))
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.deepEqual(batches, [...syntheticBatches(config)]);
  const operations = batches.flatMap((batch) => batch.operations);
  assert.equal(new Set(operations.map((row) => row.op)).size, first.count);
  assert.deepEqual(
    operations.map(({ id, type, clock, source, patch }) => [id, type, clock, source, patch]),
    records.map(({ id, type, updatedAt, source, payload }) => [
      id,
      type,
      updatedAt,
      source,
      payload,
    ]),
  );
  assert.notEqual(
    operations[0].id,
    syntheticBatches({ ...config, seed: 1 }).next().value.operations[0].id,
  );
  const small = [...syntheticBatches({ groups: 2, seed: 0 })].flatMap((batch) => batch.operations);
  assert.deepEqual(small, operations.slice(0, small.length));
  await assert.rejects(generateSynthetic(archive, config), { code: 'EEXIST' });
  assert.equal((await readArchive(archive)).records.length, first.count);
});

await test('invalid sizes, seeds and formats fail before writing anything', async () => {
  for (const bad of [
    { groups: 0 },
    { groups: -1 },
    { groups: 1.1 },
    { groups: 1000001 },
    { seed: -1 },
    { seed: 2 ** 32 },
    { format: 'sql' },
  ])
    assert.throws(() => syntheticBatches(bad).next(), /invalid_synthetic_options/);
});
