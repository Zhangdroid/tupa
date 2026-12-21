import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { diagnose } from './doctor.mjs';

const control = fileURLToPath(new URL('../tupa.mjs', import.meta.url));
const privateValue = 'sensitive-do-not-emit';
async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), 'tupa-agent-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
function cli(status, ...args) {
  const result = spawnSync(process.execPath, [control, 'doctor', '--agent', ...args], {
    encoding: 'utf8',
  });
  assert.equal(result.status, status);
  assert.ok(!result.stdout.includes(privateValue) && !result.stderr.includes(privateValue));
  return JSON.parse(result.stdout);
}

await test('runtime-only inspection works offline and invalid options cannot leak values', async () => {
  const info = cli(0);
  assert.deepEqual(info, {
    version: 1,
    mode: 'agent',
    ok: true,
    checks: [{ name: 'runtime', status: 'ok', issues: [] }],
    guidance: [],
  });
  const invalid = { version: 1, ok: false, error: 'invalid_arguments_or_runtime' };
  assert.deepEqual(cli(2, '--' + privateValue), invalid);
  assert.deepEqual(await diagnose(['--agent', '--agent', '--' + privateValue]), invalid);
  assert.deepEqual(cli(2, '--config', privateValue, '--config', privateValue), invalid);
});

await test('config diagnostics use fixed guidance and ignore shell values and extension code', async (t) => {
  const root = await scratch(t);
  const config = join(root, privateValue);
  const marker = join(root, 'executed');
  const extension = join(root, 'fixture.mjs');
  await writeFile(
    extension,
    `import { writeFileSync } from 'node:fs';writeFileSync(${JSON.stringify(marker)},'executed');`,
  );
  await writeFile(config, `TUPA_EXTENSION=${extension}\n`);
  assert.deepEqual(cli(1, '--config', config).checks[1].issues, ['extension_unverified']);
  await assert.rejects(readFile(marker), { code: 'ENOENT' });
  await writeFile(
    config,
    `TUPA_ORIGIN=https://${privateValue}@example.test
TUPA_TIME_ZONE=${privateValue}
TUPA_GUEST_PORT=8787
TUPA_AI=custom
TUPA_MODELS=${privateValue}
TUPA_MODEL_CREDENTIALS=${privateValue}
TUPA_PEPPER=${privateValue}
TUPA_DATA=${privateValue}
`,
  );
  const report = cli(1, '--config', config);
  const issues = [
    'invalid_origin',
    'invalid_listener',
    'invalid_time_zone',
    'invalid_model_settings',
  ];
  assert.deepEqual(report.checks[1].issues, issues);
  assert.deepEqual(
    report.guidance.map(({ issue }) => issue),
    issues,
  );
  assert.ok(report.guidance.every(({ advice }) => advice.length > 0));
  await writeFile(config, 'TUPA_OBJECTS=s3\nTUPA_S3_SECRET_ACCESS_KEY=' + privateValue);
  assert.deepEqual(cli(1, '--config', config).checks[1].issues, ['invalid_objects']);
  await writeFile(
    config,
    'TUPA_ORIGIN=https://example.test\nTUPA_AI=off\nTUPA_DATA=' + privateValue,
  );
  const clean = cli(0, '--config', config);
  assert.deepEqual(clean.checks[1], { name: 'configuration', status: 'ok', issues: [] });
  await assert.rejects(readFile(join(root, privateValue, 'cloud.sqlite')));
});

await test('agent output drops all storage and database metrics and paths while retaining action codes', async (t) => {
  const root = await scratch(t);
  const source = join(root, privateValue);
  await mkdir(join(source, 'files'), { recursive: true });
  const dbPath = join(source, 'cloud.sqlite');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE migrations(name TEXT PRIMARY KEY)');
    db.exec(
      await readFile(
        new URL('../../server/storage/migrations/0001_cloud.sql', import.meta.url),
        'utf8',
      ),
    );
    db.exec("INSERT INTO migrations VALUES('0001_cloud.sql')");
  } finally {
    db.close();
  }
  const file = join(source, 'files', privateValue);
  await writeFile(file, privateValue);
  const original = await readFile(dbPath);
  const result = cli(1, '--data', source);
  assert.deepEqual(result.checks[1], {
    name: 'installation',
    status: 'attention',
    issues: ['untracked_objects', 'pending_migrations'],
  });
  assert.ok(!JSON.stringify(result).includes(root));
  assert.deepEqual(await readFile(dbPath), original);
  assert.equal(await readFile(file, 'utf8'), privateValue);
});

await test('only an explicit health target is queried, without credentials, redirects or remote text in output', async (t) => {
  const root = await scratch(t);
  const requests = [];
  let mode = 'ok';
  const server = createServer((req, res) => {
    requests.push({
      path: req.url,
      authorization: req.headers.authorization,
      cookie: req.headers.cookie,
    });
    if (mode === 'redirect') res.writeHead(302, { Location: '/' + privateValue }).end();
    else if (mode === 'oversized') res.end(privateValue.repeat(500));
    else
      res.end(
        JSON.stringify({
          service: 'tupa-cloud',
          version: mode === 'ok' ? 1 : 2,
          instructions: privateValue,
        }),
      );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const config = join(root, 'local.env');
  await writeFile(config, 'TUPA_ORIGIN=' + origin + '\nTUPA_AI=local\n');
  assert.equal((await diagnose(['--agent', '--config', config])).ok, true);
  assert.equal(requests.length, 0);
  for (const scenario of ['ok', 'redirect', 'oversized', 'version']) {
    mode = scenario;
    const result = await diagnose(['--agent', '--origin', origin]);
    assert.equal(result.ok, mode === 'ok');
    assert.ok(!JSON.stringify(result).includes(privateValue));
    assert.ok(!JSON.stringify(result).includes(origin));
    if (mode !== 'ok')
      assert.equal(
        result.guidance[0].issue,
        mode === 'redirect' ? 'health_unavailable' : 'unexpected_health',
      );
  }
  assert.deepEqual(
    requests,
    Array(4).fill({ path: '/health', authorization: undefined, cookie: undefined }),
  );
  const bad = await diagnose(['--agent', '--origin', origin + '/' + privateValue]);
  assert.deepEqual(bad.checks[1].issues, ['invalid_origin']);
  assert.equal(requests.length, 4);
});
