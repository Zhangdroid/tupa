import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lifecycle } from './app-lifecycle';
import { appUpgrade, read } from './app-upgrade';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { appDeclaration } from '@tupa/schemas/apps';
import { appManifest, type AppManifest } from '@tupa/schemas/app-manifests';
import { defaultCatalog } from '@tupa/schemas/catalog';
import { payload, type Payload } from '@tupa/schemas';

const samples = new Map<string, Payload>([
  ['tupa.note', { title: 'Reading list', content: 'Example note' }],
  ['tupa.task', { title: 'Reserve a room', done: false }],
  ['tupa.collection', { title: 'Reading list' }],
  ['tupa.book', { title: 'Example book' }],
  ['tupa.bookmark', { title: 'Example', url: 'https://example.test/' }],
  ['tupa.place', { name: 'Museum' }],
  ['tupa.contact', { name: 'Test contact' }],
  ['tupa.person', { name: 'Test person' }],
  ['tupa.organization', { name: 'Test group' }],
  ['tupa.event', { title: 'Meeting', start: '2027-01-01T12:00:00Z' }],
  ['tupa.reminder', { title: 'Pick up tickets', due: '2027-01-01T11:30:00Z' }],
  ['tupa.booking', { title: 'Reservation' }],
  ['tupa.trip', { title: 'Weekend' }],
]);

function describe(manifest: AppManifest) {
  if (manifest.appId.startsWith('tupa.') || !manifest.recordTypes.length) throw Error('invalid_id');
  return manifest.recordTypes.map((type) => {
    const schema = defaultCatalog.describe(type);
    if (schema && !samples.has(type)) throw Error('requires_domain_fixture');
    if (!schema && !type.startsWith(manifest.appId + '.')) throw Error('invalid_namespace');
    return (
      schema ?? { type, schemaVersion: 1, payload: { type: 'object', additionalProperties: true } }
    );
  });
}

async function starter(folder: string) {
  const manifest = appManifest.parse(await read(folder, 'manifest.json'));
  const schemas = describe(manifest);
  if (!isDeepStrictEqual(schemas, await read(folder, 'schemas.json'))) throw Error('schema_drift');
  const fixtures = payload.parse(await read(folder, 'examples.json'));
  if (Object.keys(fixtures).length !== schemas.length) throw Error('unexpected_fixture');
  for (const { type } of schemas) defaultCatalog.validate(type, payload.parse(fixtures[type]));
  return { manifest, examples: fixtures };
}

async function check(folder: string, sandbox = false) {
  const input = await starter(folder);
  if (sandbox) exercise(input);
  return {
    ok: true,
    version: 1,
    types: input.manifest.recordTypes.length,
    requests: input.manifest.requests.length,
    ...(sandbox ? { sandbox: 'loopback', python: true } : {}),
  };
}

function exercise(input: unknown) {
  // Only validated JSON crosses into the private test directory. Never
  // import code, run commands or inherit configuration from a starter.
  const helper = fileURLToPath(new URL('../scripts/app-kit/app-sandbox.py', import.meta.url));
  const result = spawnSync('python3', ['-I', '-B', helper, process.execPath], {
    input: JSON.stringify(input),
    env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, LANG: process.env.LANG },
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  if (result.status !== 0) throw Error('sandbox_failed');
}

// Generated apps share this JSON between Web and iPhone. Never import the
// project, consult its environment or use records from a person's server.
async function testTypes(folder: string) {
  const info = (await read(folder, 'package.json')) as {
    tupa?: { path?: unknown; revision?: unknown };
  };
  const path = info?.tupa?.path;
  if (typeof path !== 'string' || !/^[a-z][a-z0-9-]*$/.test(path)) throw Error('invalid_path');
  const manifest = appDeclaration.parse({
    version: 2,
    appId: 'app.' + path,
    revision: info?.tupa?.revision,
    types: await read(join(folder, 'shared'), 'types.json'),
  });
  const examples: Record<string, Payload> = {};
  const sample = {
    text: 'Cadenza',
    boolean: true,
    number: 1.5,
    integer: 2,
    date: '2026-01-01',
    datetime: '2026-01-01T00:00:00Z',
    uuid: '01890a5d-ac96-774b-bcce-000000000001',
  };
  for (const [type, spec] of Object.entries(manifest.types)) {
    const value: Payload = {};
    for (const [key, rule] of Object.entries(spec.fields ?? {})) value[key] = sample[rule.type];
    if (spec.title) value[spec.title] = sample.text;
    if (spec.start) value[spec.start] = sample.datetime;
    if (spec.timeZone) value[spec.timeZone] = 'UTC';
    if (spec.memory) value[spec.memory] = sample.text;
    for (const name of spec.shares) value[name] ??= sample.text;
    examples[type] = value;
  }
  exercise({ manifest, examples });
  return {
    ok: true,
    version: 2,
    types: Object.keys(examples).length,
    sandbox: 'loopback',
    python: true,
  };
}

async function init(folder: string, appId: string, types: string[]) {
  const manifest = appManifest.parse({ appId, version: 1, recordTypes: types, requests: [] });
  const schemas = describe(manifest);
  const examples = Object.fromEntries(
    types.map((t) => [t, samples.get(t) ?? { title: 'Example' }]),
  );
  const files = new Map<string, string>([
    ['manifest.json', JSON.stringify(manifest, null, 2)],
    [
      'release.json',
      JSON.stringify({ version: 1, appId, release: '0.1.0', api: { min: 1, max: 1 } }, null, 2),
    ],
    ['schemas.json', JSON.stringify(schemas, null, 2)],
    ['examples.json', JSON.stringify(examples, null, 2)],
    [
      'domain.ts',
      `import type { OfflineReplica } from '@tupa/sdk/offline';
import { validate, type Payload } from '@tupa/schemas';

export const recordTypes = ${JSON.stringify(types)} as const;
export type RecordType = (typeof recordTypes)[number];

export function createRecord(replica: OfflineReplica, type: RecordType, fields: Payload) {
  if (!recordTypes.includes(type)) throw Error('undeclared_record_type');
  validate(type, fields);
  return replica.create(type, fields);
}`,
    ],
    [
      'wire.py',
      (await readFile(new URL('../conformance/v1/wire.py', import.meta.url), 'utf8')).trimEnd(),
    ],
    [
      'tupa_client.py',
      (
        await readFile(new URL('../scripts/app-kit/tupa_client.py', import.meta.url), 'utf8')
      ).trimEnd(),
    ],
    [
      'test_app.py',
      (
        await readFile(new URL('../scripts/app-kit/app-contract.py', import.meta.url), 'utf8')
      ).trimEnd(),
    ],
    [
      'AGENTS.md',
      `# ${appId}

Use the app owner's SQLite replica for this zone. Preserve pending edits on restart. A manifest describes requested access and never authorizes it. Keep credentials outside the app sources and test fixtures.

Review the synthetic fixtures and add domain assertions in test_app.py. On a fresh disposable server only, privately provide TUPA_TEST_URL and TUPA_TEST_BOOTSTRAP. Run TUPA_DISPOSABLE=1 python3 -I -B test_app.py. This consumes first setup and writes test data. Never run it on a personal installation.`,
    ],
  ]);
  // A fresh directory prevents overwriting hand-written application code.
  await mkdir(folder, { mode: 0o700 });
  for (const [file, content] of files)
    await writeFile(join(folder, file), content + '\n', { mode: 0o600, flag: 'wx' });
  return check(folder);
}

try {
  const [mode, folder, appId, ...types] = process.argv.slice(2);
  if (!folder) throw Error('missing_destination');
  if (mode === 'test-types' && appId === undefined)
    console.log(JSON.stringify(await testTypes(folder)));
  else if (mode === 'lifecycle') {
    const report = await lifecycle(process.argv.slice(3));
    console.log(JSON.stringify(report));
    if (report.blocked.length) process.exitCode = 2;
  } else if (mode === 'init' && appId)
    console.log(JSON.stringify(await init(folder, appId, types)));
  else if ((mode === 'check' || mode === 'sandbox') && appId === undefined)
    console.log(JSON.stringify(await check(folder, mode === 'sandbox')));
  else if ((mode === 'plan' || mode === 'stage') && !types.length) {
    if (mode === 'stage' && !appId) throw Error('missing_destination');
    if (mode === 'plan' && appId) await check(appId);
    const report = await appUpgrade(
      folder,
      describe,
      appId ? (mode === 'plan' ? { candidate: appId } : { stage: appId }) : {},
    );
    console.log(JSON.stringify(report));
    if (report.status === 'migration_required') process.exitCode = 2;
  } else throw Error('invalid_options');
} catch {
  console.error(
    'App setup failed. Check the app ID, supported types, fixtures and destination. See docs/build/app-kit.md.',
  );
  process.exitCode = 1;
}
