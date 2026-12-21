import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test, expect } from 'vite-plus/test';
import { defaultCatalog } from '@tupa/schemas/catalog';
import { compareSchemas } from '@tupa/schemas/evolution';
import { appUpgrade } from './app-upgrade';

test('schema review distinguishes additions, nested removals, constraints and version jumps', () => {
  const schemas = (properties: object, required: string[] = [], schemaVersion = 1) => [
    {
      type: 'example.list',
      schemaVersion,
      payload: {
        type: 'object',
        properties: { rows: { type: 'array', items: { type: 'object', required, properties } } },
      },
    },
  ];
  const title = { type: 'string' };
  const old = schemas({ title }, ['title']);
  expect(compareSchemas(old, schemas({ title, details: title }, ['title']))).toEqual([
    {
      type: 'example.list',
      path: '/rows/*/details',
      kind: 'optional_added',
      level: 'review',
    },
  ]);
  expect(
    compareSchemas(old, schemas({ title, qty: { type: 'integer' } }, ['qty', 'title']))[0],
  ).toMatchObject({ kind: 'required_added', level: 'migration_required' });
  expect(
    compareSchemas(old, schemas({ title: { ...title, maxLength: 128 } }, ['title']))[0],
  ).toMatchObject({ kind: 'constraint_changed' });
  expect(compareSchemas(old, schemas({}, [])).some((row) => row.kind === 'field_removed')).toBe(
    true,
  );
  expect(compareSchemas(old, schemas({}, [], 2))[0]).toMatchObject({ kind: 'version_changed' });
  expect(compareSchemas(old, [])[0]).toMatchObject({ kind: 'type_removed' });
  expect(() => compareSchemas([...old, ...old], [])).toThrow();
});

test('review fixtures and requested access, stage safe metadata without overwriting application code', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'tupa-compat-'));
  try {
    const baseline = join(temp, 'old'),
      candidate = join(temp, 'candidate'),
      out = join(temp, 'staged');
    const manifest = {
      appId: 'example.library',
      version: 1,
      recordTypes: ['tupa.task'],
      requests: [],
    };
    const examples = { 'tupa.task': { title: 'privateFixtureMarker' } };
    const describe = () => [defaultCatalog.describe('tupa.task')!];
    const previous = describe();
    const schema = previous[0]!.payload as { properties: Record<string, unknown> };
    delete schema.properties.done;
    const write = (folder: string, file: string, data: unknown) =>
      writeFile(join(folder, file), JSON.stringify(data));
    for (const folder of [baseline, candidate]) {
      await mkdir(folder);
      await write(
        folder,
        'manifest.json',
        folder === baseline
          ? manifest
          : { ...manifest, requests: [{ kind: 'projection', purpose: 'places.visits.v1' }] },
      );
      await write(folder, 'schemas.json', folder === baseline ? previous : describe());
      await write(folder, 'examples.json', examples);
    }
    await writeFile(join(baseline, 'domain.ts'), 'throw Error("never execute me")');
    const report = await appUpgrade(baseline, describe, { candidate });
    expect(report.status).toBe('review');
    expect(report.access.added).toEqual(['places.visits.v1']);
    expect(JSON.stringify(report)).not.toContain('privateFixtureMarker');
    await appUpgrade(baseline, describe, { stage: out });
    expect((await appUpgrade(out, describe)).status).toBe('unchanged');
    expect(await readFile(join(baseline, 'domain.ts'), 'utf8')).toBe(
      'throw Error("never execute me")',
    );
    await expect(appUpgrade(baseline, describe, { stage: out })).rejects.toThrow();
    await expect(
      appUpgrade(baseline, describe, { stage: join(baseline, 'child') }),
    ).rejects.toThrow('invalid_output');
    await symlink(baseline, join(temp, 'alias'));
    await expect(appUpgrade(join(temp, 'alias'), describe)).rejects.toThrow('invalid_input');
    await write(baseline, 'examples.json', { 'tupa.task': { title: '', done: 'wrong' } });
    const blocked = join(temp, 'blocked');
    expect(await appUpgrade(baseline, describe, { stage: blocked })).toMatchObject({
      status: 'migration_required',
      invalidExamples: ['tupa.task'],
    });
    await expect(readFile(join(blocked, 'schemas.json'))).rejects.toThrow();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
