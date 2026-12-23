import { addWebApps } from '../web-assets.mjs';
import { objectBindings } from '../../server/storage/config.ts';
import { modelBindings } from '../../server/ai/config.ts';
import { smallModel } from '../../server/ai/workers-ai-config.ts';
import { environment } from '../../server/runtime/environment.ts';
import { unlinkSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const configPath = 'server/wrangler.generated.json';
const secretPath = 'server/.wrangler/install-secrets.json';
function cli(args, account) {
  const require = createRequire(import.meta.url);
  const file = require.resolve('wrangler/package.json');
  const bin = join(file, '..', require(file).bin.wrangler);
  const result = spawnSync(process.execPath, [bin, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 180000,
    env: {
      ...process.env,
      ...(account ? { CLOUDFLARE_ACCOUNT_ID: account } : {}),
      NO_COLOR: '1',
      WRANGLER_HIDE_BANNER: 'true',
      WRANGLER_SEND_METRICS: 'false',
    },
  });
  if (result.error) throw Error('Wrangler did not finish. Check your account before retrying.');
  return { ok: result.status === 0, out: result.stdout, err: result.stderr };
}
function parse(output) {
  try {
    return JSON.parse(output);
  } catch {
    throw Error('Unexpected Wrangler response. Check the installed version.');
  }
}
export function provision(
  spec,
  {
    run = cli,
    log = console.log,
    root = '.',
    env = environment(),
    account = env.CLOUDFLARE_ACCOUNT_ID,
  } = {},
) {
  const bindings = { ...modelBindings(env), ...objectBindings(env) };
  const small = smallModel(env);
  const external = bindings.TUPA_OBJECTS === 's3';
  for (const key of [
    'TUPA_CONNECT_PAGE',
    'TUPA_TIME_ZONE',
    'TUPA_MEMORY_MODELS',
    'TUPA_MEMORY_REMOTE',
    'TUPA_MEMORY_TERMS',
    'TUPA_MEMORY_REGIONS',
  ])
    if (env[key]) bindings[key] = env[key];
  if (bindings.TUPA_AI === 'local') throw Error('Choose a reachable service for Cloudflare.');
  const { worker, database, bucket } = spec.resources;
  const config = resolve(root, configPath),
    secrets = resolve(root, secretPath);
  if (existsSync(config) || existsSync(secrets))
    throw Error(
      'This checkout already has deployment state. Follow docs/operate/setup.md for existing installations.',
    );
  function command(args, action) {
    const response = run(args, account);
    if (!response.ok)
      throw Error(
        action + ' failed. Inspect the account before retrying. No resources were deleted.',
      );
    return response.out;
  }
  const info = run(['whoami', '--json'], account);
  if (!info.ok) throw Error('Sign in using pnpm exec wrangler login and try again.');
  const identity = parse(info.out);
  if (!account && identity.accounts?.length === 1) account = identity.accounts[0].id;
  if (!account || !identity.accounts?.some((a) => a.id === account))
    throw Error('Select a signed-in account using CLOUDFLARE_ACCOUNT_ID.');
  const check = run(['deployments', 'list', '--name', worker, '--json'], account);
  if (check.ok) throw Error('Worker already exists. Choose a fresh name.');
  if (!/\b10007\b/.test(check.err + ' ' + check.out))
    throw Error('Could not prove the Worker is absent. Check Wrangler permissions.');
  const databases = () => parse(command(['d1', 'list', '--json'], 'Reading D1 databases'));
  if (databases().some((d) => d.name === database))
    throw Error('D1 database already exists. Choose a fresh name.');
  const buckets = external ? '' : command(['r2', 'bucket', 'list'], 'Reading R2 buckets');
  if (!external && buckets.includes(bucket))
    throw Error('Possible R2 name collision. Choose a fresh name.');
  const binding = parse(readFileSync(join(root, 'server/wrangler.json'), 'utf8'));
  const key = () => randomBytes(32).toString('hex');
  mkdirSync(join(root, 'server/.wrangler'), { recursive: true, mode: 0o700 });
  writeFileSync(secrets, JSON.stringify({ TUPA_PEPPER: key(), TUPA_BOOTSTRAP: key() }), {
    mode: 0o600,
    flag: 'wx',
  });
  log(
    'Keep a private encrypted backup of ' +
      secretPath +
      '. Never replace the pepper on an existing server.',
  );
  command(['d1', 'create', database, '--update-config=false'], 'Creating D1');
  log('Created D1 ' + database);
  const db = databases().find((row) => row.name === database);
  if (!db?.uuid)
    throw Error('New D1 database is not visible yet. Inspect the account before retrying.');
  if (!external)
    command(['r2', 'bucket', 'create', bucket, '--update-config=false'], 'Creating R2');
  if (!external) log('Created R2 ' + bucket);
  binding.name = worker;
  binding.account_id = account;
  binding.vars = { TUPA_ORIGIN: spec.origin, ...small?.vars };
  if (small) binding.ai = small.ai;
  Object.assign(binding.d1_databases[0], { database_name: database, database_id: db.uuid });
  if (external) delete binding.r2_buckets;
  else binding.r2_buckets[0].bucket_name = bucket;
  addWebApps(binding, root);
  writeFileSync(config, JSON.stringify(binding), { mode: 0o600, flag: 'wx' });
  command(
    ['d1', 'migrations', 'apply', database, '--remote', '--config', config],
    'Applying migrations',
  );
  let output;
  const temporary = join(root, 'server/.wrangler/deploy-' + key() + '.json');
  writeFileSync(
    temporary,
    JSON.stringify({ ...parse(readFileSync(secrets, 'utf8')), ...bindings }),
    { mode: 0o600, flag: 'wx' },
  );
  try {
    output = command(
      ['deploy', '--config', config, '--secrets-file', temporary, '--keep-vars', '--strict'],
      'Deploying the Worker',
    );
  } finally {
    unlinkSync(temporary);
  }
  const published = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(line));
  if (!published.includes(spec.origin))
    throw Error(
      'Worker URL differs from the plan. Verify the workers.dev subdomain in the Cloudflare dashboard. Owner setup is disabled.',
    );
  writeFileSync(join(root, 'server/.wrangler/verified-origin'), spec.origin, {
    mode: 0o600,
    flag: 'wx',
  });
  log('Published ' + spec.origin);
}

export const cloudflare = {
  version: 1,
  id: 'cloudflare',
  localAI: false,
  about: {
    title: 'Cloudflare',
    purpose: 'Create a new deployment in your Cloudflare account.',
    requires: [
      'Node.js 24.11+',
      'pnpm 12.30.1',
      'Wrangler login with Workers Scripts Write, D1 Edit and Workers R2 Storage Write access',
      'R2 enabled',
      'workers.dev subdomain',
    ],
    storage: 'D1 for records and a private R2 bucket for files',
    exposure: 'Public HTTPS application with closed registration. Provider charges may apply.',
    changes: [
      'Install locked dependencies',
      'Build the web apps',
      'Create D1 and R2',
      'Generate private keys',
      'Apply migrations',
      'Publish a Worker',
    ],
  },
  fields: {
    worker: {
      question: 'Which new Worker hostname should I use?',
      example: 'tupa.example.workers.dev',
    },
  },
  plan({ worker }) {
    const match =
      /^([a-z][a-z0-9-]{1,45}[a-z0-9])\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.workers\.dev$/.exec(
        worker,
      );
    if (!match)
      throw Error('Use a new hostname such as tupa.example.workers.dev, without a scheme or path.');
    return {
      origin: 'https://' + worker,
      resources: { worker: match[1], database: match[1], bucket: match[1] + '-files' },
    };
  },
  apply(spec, { install, execute }) {
    install();
    execute(process.execPath, ['scripts/build-web.mjs']);
    provision(spec);
  },
  ownerArgs: ['--worker'],
  retries: 25,
};
