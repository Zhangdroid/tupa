import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { appManifest, type AppManifest } from '@tupa/schemas/app-manifests';
import { compareSchemas, schemaSnapshot } from '@tupa/schemas/evolution';
import { defaultCatalog } from '@tupa/schemas/catalog';
import { payload } from '@tupa/schemas';

export async function read(folder: string, name: string) {
  const file = join(folder, name);
  const stat = await lstat(file);
  if (!(await lstat(folder)).isDirectory() || !stat.isFile() || stat.size > 2 * 1024 * 1024)
    throw Error('invalid_input');
  return JSON.parse(await readFile(file, 'utf8')) as unknown;
}

async function snapshot(folder: string) {
  const manifest = appManifest.parse(await read(folder, 'manifest.json'));
  const schemas = schemaSnapshot.parse(await read(folder, 'schemas.json'));
  const examples = payload.parse(await read(folder, 'examples.json'));
  const types = [...manifest.recordTypes].sort();
  if (
    !isDeepStrictEqual(schemas.map((row) => row.type).sort(), types) ||
    !isDeepStrictEqual(Object.keys(examples).sort(), types)
  )
    throw Error('inconsistent_snapshot');
  return { manifest, schemas, examples };
}

function requests(manifest: AppManifest) {
  return manifest.requests
    .map((r) =>
      r.kind === 'projection'
        ? r.purpose
        : JSON.stringify([r.policy.kind, [...r.policy.recordTypes].sort(), r.allowMcp]),
    )
    .sort();
}
export async function appUpgrade(
  folder: string,
  describe: (manifest: AppManifest) => unknown,
  options: { candidate?: string; stage?: string } = {},
) {
  if (options.candidate && options.stage) throw Error('invalid_options');
  const baseline = await snapshot(folder);
  const { manifest, examples } = baseline;
  const next = options.candidate
    ? await snapshot(options.candidate)
    : {
        manifest,
        schemas: schemaSnapshot.parse(describe(manifest)),
        examples,
      };
  if (manifest.appId !== next.manifest.appId) throw Error('app_id_mismatch');
  const changes = compareSchemas(baseline.schemas, next.schemas);
  const invalidExamples: string[] = [];
  for (const type of manifest.recordTypes) {
    if (!next.manifest.recordTypes.includes(type)) continue;
    try {
      defaultCatalog.validate(type, payload.parse(examples[type]));
    } catch {
      invalidExamples.push(type);
    }
  }
  const prior = requests(manifest),
    current = requests(next.manifest);
  const access = {
    added: current.filter((value) => !prior.includes(value)),
    removed: prior.filter((value) => !current.includes(value)),
  };
  const status =
    invalidExamples.length || changes.some((change) => change.level === 'migration_required')
      ? 'migration_required'
      : changes.length ||
          access.added.length ||
          access.removed.length ||
          !isDeepStrictEqual(baseline.schemas, next.schemas)
        ? 'review'
        : 'unchanged';
  const report = { version: 1, status, changes, invalidExamples, access };
  if (options.stage && status !== 'migration_required') {
    const path = resolve(options.stage);
    const destination = join(await realpath(dirname(path)), basename(path));
    const inside = relative(await realpath(folder), destination);
    if (!inside || (!inside.startsWith('..' + sep) && inside !== '..'))
      throw Error('invalid_output');
    await mkdir(path, { mode: 0o700 });
    for (const [name, value] of Object.entries({
      'manifest.json': next.manifest,
      'schemas.json': next.schemas,
      'examples.json': examples,
      'upgrade-report.json': report,
    }))
      await writeFile(join(path, name), JSON.stringify(value, null, 2) + '\n', {
        flag: 'wx',
        mode: 0o600,
      });
  }
  return report;
}
