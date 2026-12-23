import { createSetup } from './registry.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
  existsSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { plan } from './targets.mjs';
import { addressOf, provision, settle } from './cloudflare.mjs';
import { provision as provisionAws } from './aws.mjs';

const hostname = 'tupa.example.workers.dev';
const spec = plan('cloudflare', { worker: hostname });
const start = (...args) =>
  spawnSync(process.execPath, ['scripts/start.mjs', ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      TUPA_AI: 'off',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: 'fixture-anthropic',
      TUPA_BOOTSTRAP: 'fixture-never-print',
      TUPA_PEPPER: 'private-value',
    },
  });
await test('a noninteractive run only describes options and never prints secrets', () => {
  const menu = start('--plan', '--json');
  assert.equal(menu.status, 0);
  assert.deepEqual(Object.keys(JSON.parse(menu.stdout).targets), [
    'local',
    'nas',
    'cloudflare',
    'aws',
  ]);
  for (const target of ['local', 'nas', 'cloudflare']) {
    const result = start(target, '--json');
    assert.equal(result.status, 0);
    assert.doesNotMatch(result.stdout + result.stderr, /fixture-never-print|private-value/);
    assert.equal(JSON.parse(result.stdout).target, target);
  }
  assert.equal(start('nas', '--apply', '--json').status, 1);
  assert.equal(start('--apply').status, 1);
  assert.equal(start('cloudflare', '--apply').status, 1);
  assert.match(start('local').stdout, /To continue/);
});
await test('only implemented targets and canonical Worker hosts can be planned', () => {
  for (const target of ['azure', 'constructor', 'toString', '__proto__'])
    assert.throws(() => plan(target));
  for (const worker of [
    'tupa.example.com',
    hostname + '/path',
    'foo@' + hostname,
    hostname + '.example.org',
    '--bad.invalid.workers.dev',
    'https://' + hostname,
  ]) {
    assert.throws(() => plan('cloudflare', { worker }));
  }
  assert.equal(spec.origin, 'https://' + hostname);
  assert.deepEqual(spec.resources, { worker: 'tupa', database: 'tupa', bucket: 'tupa-files' });
  assert.equal(plan('nas').dockerCommand, 'docker compose up -d --build --wait --wait-timeout 120');
});

function fixture(t, opts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tupa-provision-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'server'));
  copyFileSync('server/wrangler.json', join(root, 'server/wrangler.json'));
  const calls = [],
    logs = [];
  const run = (args, account) => {
    const key = args.slice(0, 2).join(' ');
    calls.push(args);
    const ok = (out) => ({ ok: true, out, err: '' });
    if (key === 'whoami --json')
      return ok(JSON.stringify({ accounts: opts.accounts ?? [{ id: 'owner' }] }));
    assert.equal(account, 'owner');
    if (key === 'deployments list')
      return opts.exists
        ? ok('[]')
        : { ok: false, out: '', err: opts.error ?? 'Worker missing [code: 10007]' };
    if (key === 'd1 list')
      return ok(
        opts.db || calls.some((c) => c[0] === 'd1' && c[1] === 'create')
          ? '[{"name":"tupa","uuid":"fixture-id"}]'
          : '[]',
      );
    if (key === 'r2 bucket' && args[2] === 'list' && opts.noFiles)
      return { ok: false, out: '', err: 'Please enable R2 [code: 10042]' };
    if (key === 'r2 bucket' && args[2] === 'list') return ok(opts.bucket ?? 'Listing buckets...');
    if (args[0] === 'deploy' && opts.inspect)
      opts.inspect(JSON.parse(readFileSync(args[args.indexOf('--secrets-file') + 1], 'utf8')));
    if (args[0] === 'deploy') return ok(opts.output ?? '  https://tupa.example.workers.dev\n');
    if (
      key === 'd1 create' ||
      key === 'd1 migrations' ||
      (key === 'r2 bucket' && args[2] === 'create')
    )
      return ok('');
    throw Error('Unexpected operation ' + key);
  };
  return {
    root,
    calls,
    logs,
    apply: () =>
      provision(spec, { root, run, log: (v) => logs.push(v), account: '', env: opts.env ?? {} }),
  };
}
await test('new Cloudflare install provisions only its own bindings and gates setup on the published URL', (t) => {
  const { root, apply, logs, calls } = fixture(t);
  apply();
  const config = JSON.parse(readFileSync(join(root, 'server/wrangler.generated.json'), 'utf8'));
  assert.equal(config.d1_databases[0].database_id, 'fixture-id');
  assert.equal(config.r2_buckets[0].bucket_name, 'tupa-files');
  assert.equal(config.vars.TUPA_ORIGIN, spec.origin);
  assert.equal(config.account_id, 'owner');
  // Without it nothing fills the search index, and assistants find nothing.
  assert.deepEqual(config.triggers, { crons: ['* * * * *'] });
  const file = join(root, 'server/.wrangler/install-secrets.json');
  const secrets = JSON.parse(readFileSync(file, 'utf8'));
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.notEqual(secrets.TUPA_PEPPER, secrets.TUPA_BOOTSTRAP);
  for (const value of Object.values(secrets)) {
    assert.match(value, /^[a-f0-9]{64}$/);
    assert.equal(JSON.stringify({ calls, logs }).includes(value), false);
  }
  assert.equal(readFileSync(join(root, 'server/.wrangler/verified-origin'), 'utf8'), spec.origin);
  assert.throws(apply, /already has deployment state/);
  assert.equal(calls.filter((c) => c[0] === 'deploy').length, 1);
});
await test('a name is enough, and the account completes the address', async () => {
  const short = plan('cloudflare', { worker: 'tupa' });
  assert.equal(short.origin, undefined);
  assert.match(short.address, /^https:\/\/tupa\.<your subdomain>\.workers\.dev$/);
  const run = (args) => ({
    ok: true,
    err: '',
    out: args[0] === 'whoami' ? '{"accounts":[{"id":"owner"}]}' : 'fixture-token\n',
  });
  const answer =
    (result) =>
    async (url, { headers }) => {
      assert.match(url, /\/accounts\/owner\/workers\/subdomain$/);
      assert.equal(headers.Authorization, 'Bearer fixture-token');
      return Response.json({ result });
    };
  assert.equal(
    await addressOf(short, { run, account: '', request: answer({ subdomain: 'example' }) }),
    'https://' + hostname,
  );
  await assert.rejects(
    addressOf(short, { run, account: '', request: answer(null) }),
    /no workers\.dev address yet/,
  );
});
await test('an account without R2 is told where to turn it on before anything exists', (t) => {
  const f = fixture(t, { noFiles: true });
  assert.throws(f.apply, /Turn on R2.*dash\.cloudflare\.com/);
  assert.equal(
    f.calls.some((c) => c.includes('create')),
    false,
  );
});
await test('ambiguous accounts, existing resources and provider failures stop before writes', (t) => {
  for (const opts of [
    { accounts: [] },
    { accounts: [{ id: 'one' }, { id: 'two' }] },
    { exists: true },
    { error: 'Not authorized' },
    { db: true },
    { bucket: 'name: tupa-files' },
  ]) {
    const f = fixture(t, opts);
    assert.throws(f.apply);
    assert.equal(
      f.calls.some((args) => args.includes('create') || args.includes('deploy')),
      false,
    );
    assert.equal(existsSync(join(f.root, 'server/.wrangler/install-secrets.json')), false);
  }
});
await test('a mismatched Worker URL cannot receive the first-owner credential', (t) => {
  const f = fixture(t, { output: 'https://tupa.other.workers.dev' });
  assert.throws(f.apply, /URL differs/);
  assert.equal(existsSync(join(f.root, 'server/.wrangler/verified-origin')), false);
});

await test('a third-party deployment target supplies its own options and plan', async () => {
  const driver = {
    id: 'example',
    version: 1,
    about: { title: 'Example' },
    fields: { region: { question: 'Which region?', example: 'west' } },
    plan: ({ region }) => ({ region, origin: 'https://example.test' }),
    apply: async (spec) => spec.region,
  };
  const setup = createSetup([driver]);
  assert.equal(setup.plan().targets.example.title, 'Example');
  assert.equal(setup.plan('example').question, 'Which region?');
  const planned = setup.plan('example', { region: 'west' });
  assert.deepEqual(planned.apply.slice(-3), ['--region', 'west', '--apply']);
  assert.equal(await setup.select('example').apply(planned), 'west');
  assert.throws(() => createSetup([driver, driver]));
});

await test('plans expose required names only and never infer a provider from ambient keys', () => {
  const local = JSON.parse(start('local', '--json').stdout);
  assert.equal(local.ai.mode, 'off');
  const remote = JSON.parse(start('local', '--ai', 'openai', '--json').stdout);
  assert.deepEqual(remote.ai.missing, ['OPENAI_API_KEY']);
  assert.equal(remote.apply, undefined);
  const result = start('nas', '--ai', 'anthropic', '--json');
  assert.doesNotMatch(result.stdout + result.stderr, /fixture-anthropic/);
  assert.deepEqual(JSON.parse(result.stdout).ai.missing, []);
  assert.equal(
    JSON.parse(start('cloudflare', '--worker', hostname, '--ai', 'local', '--json').stdout).apply,
    undefined,
  );
  assert.equal(start('local', '--ai', 'unknown', '--json').status, 1);
});
await test('Cloudflare deploys only the selected secret and removes the temporary secret file', (t) => {
  let inspected = false;
  const f = fixture(t, {
    env: { TUPA_AI: 'openai', OPENAI_API_KEY: 'fixture-only', DEEPSEEK_API_KEY: 'unrelated' },
    inspect(values) {
      assert.equal(values.OPENAI_API_KEY, 'fixture-only');
      assert.equal(values.TUPA_AI, 'openai');
      assert.equal(values.DEEPSEEK_API_KEY, undefined);
      inspected = true;
    },
  });
  f.apply();
  assert.equal(inspected, true);
  const args = f.calls.find((c) => c[0] === 'deploy');
  assert.equal(existsSync(args[args.indexOf('--secrets-file') + 1]), false);
  assert.doesNotMatch(
    JSON.stringify([f.calls, f.logs]) +
      readFileSync(join(f.root, 'server/wrangler.generated.json'), 'utf8') +
      readFileSync(join(f.root, 'server/.wrangler/install-secrets.json'), 'utf8'),
    /fixture-only|unrelated/,
  );
});

await test('the small model at Cloudflare is bound only after a yes', (t) => {
  const deployed = (env) => {
    const f = fixture(t, { env });
    f.apply();
    return JSON.parse(readFileSync(join(f.root, 'server/wrangler.generated.json'), 'utf8'));
  };
  const without = deployed({});
  assert.equal(without.ai, undefined);
  assert.equal(without.vars.TUPA_CLOUDFLARE_AI_DAILY, undefined);
  const on = deployed({ TUPA_CLOUDFLARE_AI: 'on' });
  assert.deepEqual(on.ai, { binding: 'AI' });
  assert.equal(on.vars.TUPA_CLOUDFLARE_AI_DAILY, '8000');
  const refused = fixture(t, {
    env: { TUPA_CLOUDFLARE_AI: 'on', TUPA_CLOUDFLARE_AI_DAILY: 'all' },
  });
  assert.throws(refused.apply, /TUPA_CLOUDFLARE_AI_DAILY/);
  assert.deepEqual(refused.calls, []);
  const planned = JSON.parse(start('cloudflare', '--worker', hostname, '--json').stdout);
  assert.equal(planned.smallModel.on, false);
  assert.match(planned.smallModel.question, /Cloudflare/);
});

await test('root environment uses an allowlist and shell overrides without printing private values', async (t) => {
  const { environment } = await import('../../server/runtime/environment.ts');
  const { modelBindings } = await import('../../server/ai/config.ts');
  const { writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'tupa-dotenv-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, '.env');
  writeFileSync(
    file,
    'TUPA_AI=openai\nOPENAI_API_KEY=from-file\nANTHROPIC_API_KEY=unrelated\nNODE_OPTIONS=unsafe\nPORT=9020\n',
    { mode: 0o600 },
  );
  const config = environment(file, { OPENAI_API_KEY: 'override' });
  assert.equal(config.NODE_OPTIONS, undefined);
  assert.equal(config.PORT, '9020');
  assert.deepEqual(modelBindings(config), { TUPA_AI: 'openai', OPENAI_API_KEY: 'override' });
  assert.deepEqual(modelBindings(environment(file, { TUPA_AI: 'off' })), {});
});

await test('a Worker can use an existing S3 bucket without provisioning or inspecting R2', (t) => {
  const env = {
    TUPA_OBJECTS: 's3',
    TUPA_S3_BUCKET: 'private-test-bucket',
    TUPA_S3_REGION: 'us-west-2',
    TUPA_S3_ACCESS_KEY_ID: 'fixture',
    TUPA_S3_SECRET_ACCESS_KEY: 'fixture-storage-secret',
  };
  let deployed = false;
  const f = fixture(t, {
    env,
    inspect(bindings) {
      deployed = true;
      assert.equal(bindings.TUPA_S3_BUCKET, env.TUPA_S3_BUCKET);
      assert.equal(bindings.TUPA_S3_SECRET_ACCESS_KEY, env.TUPA_S3_SECRET_ACCESS_KEY);
    },
  });
  f.apply();
  assert.ok(deployed);
  assert.equal(
    f.calls.some((args) => args[0] === 'r2'),
    false,
  );
  const config = JSON.parse(readFileSync(join(f.root, 'server/wrangler.generated.json'), 'utf8'));
  assert.equal(config.r2_buckets, undefined);
  assert.doesNotMatch(JSON.stringify([config, f.calls, f.logs]), /fixture-storage-secret/);
  const missing = fixture(t, { env: { TUPA_OBJECTS: 's3' } });
  assert.throws(missing.apply, /TUPA_S3_BUCKET/);
  assert.equal(missing.calls.length, 0);
});

await test('Backblaze B2 needs a bucket, a region and a key, and is told apart in the plan', (t) => {
  const keys = {
    TUPA_S3_BUCKET: 'private-test-bucket',
    TUPA_S3_REGION: 'us-east-005',
    TUPA_S3_ACCESS_KEY_ID: 'fixture',
    TUPA_S3_SECRET_ACCESS_KEY: 'fixture-storage-secret',
  };
  const run = (env) =>
    spawnSync(
      process.execPath,
      ['scripts/start.mjs', 'cloudflare', '--worker', hostname, '--files', 'b2', '--json'],
      { encoding: 'utf8', env: { ...process.env, TUPA_AI: 'off', ...env } },
    );
  const ready = run(keys);
  assert.equal(ready.status, 0);
  assert.doesNotMatch(ready.stdout + ready.stderr, /fixture-storage-secret/);
  const b2 = JSON.parse(ready.stdout);
  assert.match(b2.storage, /Backblaze B2/);
  assert.equal(b2.resources.bucket, undefined);
  assert.ok(!b2.requires.includes('R2 enabled'));
  assert.equal(b2.objects.limitGB, 9);
  assert.equal(
    JSON.parse(run({ ...keys, TUPA_FILES_LIMIT_GB: '200' }).stdout).objects.limitGB,
    200,
  );
  assert.equal(run({ ...keys, TUPA_FILES_LIMIT_GB: 'lots' }).status, 1);
  assert.deepEqual(b2.apply.slice(-3), ['--files', 'b2', '--apply']);
  const waiting = JSON.parse(run({ ...keys, TUPA_S3_SECRET_ACCESS_KEY: '' }).stdout);
  assert.deepEqual(waiting.objects.missing, ['TUPA_S3_SECRET_ACCESS_KEY']);
  assert.equal(waiting.apply, undefined);

  let deployed;
  const f = fixture(t, {
    env: { TUPA_OBJECTS: 'b2', ...keys },
    inspect(bindings) {
      deployed = bindings;
    },
  });
  f.apply();
  assert.equal(deployed.TUPA_OBJECTS, 's3');
  assert.equal(deployed.TUPA_S3_ENDPOINT, 'https://s3.us-east-005.backblazeb2.com');
  assert.equal(deployed.TUPA_FILES_LIMIT_GB, '9');
  assert.throws(
    fixture(t, {
      env: { TUPA_OBJECTS: 'b2', ...keys, TUPA_S3_ENDPOINT: 'https://elsewhere.example' },
    }).apply,
    /TUPA_S3_ENDPOINT/,
  );
});

const awsPlace = { region: 'us-west-2', address: 'tupa.example.com' };
function awsFixture(t, opts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tupa-aws-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const calls = [];
  let instance = opts.instance;
  let staticIp;
  const answers = {
    'get-regions': () => ({
      regions: [
        {
          name: 'us-west-2',
          availabilityZones: [
            { zoneName: 'us-west-2a', state: 'unavailable' },
            { zoneName: 'us-west-2b', state: 'available' },
          ],
        },
      ],
    }),
    'get-bundles': () => ({
      bundles: [
        // Cheaper, but without an address that every network can reach.
        { bundleId: 'v6', price: 5, publicIpv4AddressCount: 0 },
        { bundleId: 'fits', price: opts.price ?? 7, publicIpv4AddressCount: 1 },
      ].map((b) => ({
        ...b,
        ramSizeInGb: 1,
        isActive: true,
        supportedPlatforms: ['LINUX_UNIX'],
      })),
    }),
    'get-instance': () => instance && { instance },
    'create-instances': ({ tags }) => {
      instance = { tags, state: { name: 'running' } };
      return {};
    },
    'get-static-ip': () => staticIp && { staticIp },
    'allocate-static-ip': () => {
      staticIp = { ipAddress: '203.0.113.7', isAttached: false };
      return {};
    },
  };
  const runner = async (name, args) => {
    calls.push([name, ...args]);
    if (name !== 'aws') return { ok: true, out: '', err: '' };
    if (opts.error) return { ok: false, out: '', err: opts.error };
    const answer = answers[args[1]] ?? (() => ({}));
    const out = answer(JSON.parse(args.at(-1)));
    return out
      ? { ok: true, out: JSON.stringify(out), err: '' }
      : { ok: false, out: '', err: 'An error occurred (NotFoundException) when calling' };
  };
  return {
    root,
    calls,
    did: (operation) => calls.filter((c) => c[2] === operation),
    apply: (place = awsPlace, env = {}) =>
      provisionAws(plan('aws', place), {
        root,
        runner,
        env,
        log() {},
        lookup: async () => opts.points ?? [],
        wait: async () => {},
      }),
  };
}
await test('an AWS plan names its price and accepts only a hostname of the person', () => {
  const planned = JSON.parse(
    start('aws', '--region', 'us-west-2', '--address', 'tupa.example.com', '--json').stdout,
  );
  assert.equal(planned.origin, 'https://tupa.example.com');
  assert.equal(planned.monthly.machine, 7);
  assert.match(planned.changes.join(), /\$7 a month/);
  for (const address of [
    'https://tupa.example.com',
    'tupa.example.com/path',
    '203.0.113.7',
    'tupa',
    'Tupa.example.com',
    'tupa.example.com;reboot',
    'ec2-203-0-113-7.us-west-2.compute.amazonaws.com',
  ])
    assert.throws(() => plan('aws', { ...awsPlace, address }), /hostname/);
  assert.throws(() => plan('aws', { ...awsPlace, region: 'us-west-2a' }), /region/);
});
await test('AWS creates one machine and waits for the hostname before it installs', async (t) => {
  const f = awsFixture(t);
  await assert.rejects(f.apply(), /203\.0\.113\.7/);
  const created = JSON.parse(f.did('create-instances')[0].at(-1));
  assert.equal(created.bundleId, 'fits');
  assert.equal(created.availabilityZone, 'us-west-2b');
  assert.deepEqual(created.addOns, [{ addOnType: 'AutoSnapshot' }]);
  assert.equal(f.did('put-instance-public-ports').length, 0);
  await assert.rejects(f.apply(), /203\.0\.113\.7/);
  assert.equal(f.did('create-instances').length, 1);
  assert.equal(f.did('allocate-static-ip').length, 1);
  await assert.rejects(f.apply({ ...awsPlace, region: 'eu-west-1' }), /new folder/);
});
await test('AWS stops before it spends more, or touches a machine it did not make', async (t) => {
  const other = { tags: [], state: { name: 'running' } };
  for (const [opts, reason] of [
    [{ price: 9 }, /\$9/],
    [{ instance: other }, /already exists/],
    [{ error: 'Unable to locate credentials' }, /aws login/],
    [{ error: 'An error occurred (AccessDeniedException) when calling' }, /AccessDenied/],
  ]) {
    const f = awsFixture(t, opts);
    await assert.rejects(f.apply(), reason);
    assert.deepEqual(
      f.calls.map((c) => c[2]).filter((name) => !name.startsWith('get-')),
      [],
    );
    assert.equal(existsSync(join(f.root, 'server/.aws/install.json')), false);
  }
});

await test('a new Cloudflare installation waits until its database answers every time', async () => {
  const answers = [401, 500, null, 401, 500];
  const tries = [];
  const logs = [];
  const request = async (url, { body }) => {
    tries.push([url, JSON.parse(body).email]);
    const status = answers.length ? answers.shift() : 401;
    if (!status) throw Error('timeout');
    return { status };
  };
  const wait = async () => {};
  await settle('https://tupa.example.workers.dev', { request, wait, log: (v) => logs.push(v) });
  assert.equal(tries.length, 5 + 12);
  assert.equal(new Set(tries.map(([, email]) => email)).size, tries.length);
  assert.equal(logs.length, 1);

  await settle('https://tupa.example.workers.dev', {
    request: async () => ({ status: 500 }),
    ...{ wait, log: (v) => logs.push(v) },
  });
  assert.match(logs.at(-1), /Wait some minutes/);
});
