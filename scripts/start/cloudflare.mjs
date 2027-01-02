import { addWebApps } from '../build/web-assets.mjs';
import { objectBindings } from '../../server/storage/config.ts';
import { modelBindings } from '../../server/ai/config.ts';
import { smallModel } from '../../server/ai/workers-ai-config.ts';
import { environment } from '../../server/runtime/environment.ts';
import { unlinkSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';

const configPath = 'server/wrangler.generated.json';
const secretPath = 'server/.wrangler/install-secrets.json';
const originPath = 'server/.wrangler/verified-origin';
const dashboard = 'https://dash.cloudflare.com/?to=/:account/';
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
/** The account to install in, and its name under workers.dev. */
function signedInAccount(run, account) {
  const info = run(['whoami', '--json'], account);
  if (!info.ok) throw Error('Sign in using pnpm exec wrangler login and try again.');
  const identity = parse(info.out);
  if (!account && identity.accounts?.length === 1) account = identity.accounts[0].id;
  if (!account || !identity.accounts?.some((a) => a.id === account))
    throw Error('Select a signed-in account using CLOUDFLARE_ACCOUNT_ID.');
  return account;
}
/** Completes the address when the person gave only a name. */
export async function addressOf(
  spec,
  { run = cli, request = fetch, account = environment().CLOUDFLARE_ACCOUNT_ID } = {},
) {
  if (spec.origin) return spec.origin;
  account = signedInAccount(run, account);
  const { ok, out } = run(['auth', 'token'], account);
  const token = out?.trim().split(/\s+/).at(-1);
  if (!ok || !token) throw Error('Sign in using pnpm exec wrangler login and try again.');
  const response = await request(
    `https://api.cloudflare.com/client/v4/accounts/${account}/workers/subdomain`,
    { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15_000) },
  );
  const { result } = await response.json().catch(() => ({}));
  if (!/^[a-z0-9-]+$/.test(result?.subdomain ?? ''))
    throw Error(
      `Your account has no workers.dev address yet. Open ${dashboard}workers-and-pages once, choose one there and run this again.`,
    );
  return `https://${spec.resources.worker}.${result.subdomain}.workers.dev`;
}
/**
 * Waits until the new database keeps answering for two minutes. In one installation it accepted the setup
 * link and then failed from one to two minutes after publishing, just when the owner made the account.
 */
export async function settle(origin, { request = fetch, wait = delay, log = console.log } = {}) {
  const needed = 12;
  let good = 0;
  log('Making sure that the new database keeps answering. This takes two minutes.');
  for (let attempt = 0; attempt < 36 && good < needed; attempt++) {
    // A sign-in for an account that cannot exist reads and writes, and leaves nothing behind.
    const response = await request(origin + '/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `check-${attempt}@example.invalid`,
        password: 'not-a-password',
      }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    good = response?.status === 401 ? good + 1 : 0;
    if (good < needed) await wait(10_000);
  }
  if (good < needed)
    log('The database still fails at times. Wait some minutes before you open the link.');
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
  if (!external && env.TUPA_FILES_LIMIT_GB) bindings.TUPA_FILES_LIMIT_GB = env.TUPA_FILES_LIMIT_GB;
  // Where Claude and ChatGPT ask the person for access. Nothing is connected before a yes there.
  bindings.TUPA_CONNECT_PAGE = spec.origin + '/connect';
  for (const key of [
    'TUPA_CONNECT_PAGE',
    'TUPA_TIME_ZONE',
    'TUPA_MEMORY_MODELS',
    'TUPA_MEMORY_REMOTE',
    'TUPA_MEMORY_POLICY',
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
  account = signedInAccount(run, account);
  const check = run(['deployments', 'list', '--name', worker, '--json'], account);
  if (check.ok) throw Error('Worker already exists. Choose a fresh name.');
  if (!/\b10007\b/.test(check.err + ' ' + check.out))
    throw Error('Could not prove the Worker is absent. Check Wrangler permissions.');
  const databases = () => parse(command(['d1', 'list', '--json'], 'Reading D1 databases'));
  if (databases().some((d) => d.name === database))
    throw Error('D1 database already exists. Choose a fresh name.');
  const listed = external ? { ok: true, out: '' } : run(['r2', 'bucket', 'list'], account);
  // Cloudflare answers with this code until someone accepts R2 in the dashboard.
  if (!listed.ok && /\b10042\b/.test(listed.err + ' ' + listed.out))
    throw Error(
      `Turn on R2, which keeps your files, at ${dashboard}r2/overview and run this again. Cloudflare asks for a payment method. The first 10 GB are free.`,
    );
  if (!listed.ok) throw Error('Reading R2 buckets failed. Inspect the account before retrying.');
  const buckets = listed.out;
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
  log('Preparing the database. This takes about a minute.');
  command(
    ['d1', 'migrations', 'apply', database, '--remote', '--config', config],
    'Applying migrations',
  );
  log('Publishing Tupa.');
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
  writeFileSync(join(root, originPath), spec.origin, {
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
    cost: 'Usually $0 a month. The free allowances cover a family, and Tupa stops taking files at 9 GB, before Cloudflare charges for them. See https://tupa.one/docs/cost',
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
      question: 'Which new name should the address begin with?',
      example: 'tupa',
    },
  },
  plan({ worker }) {
    const match =
      /^([a-z][a-z0-9-]{1,45}[a-z0-9])(?:\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.workers\.dev)?$/.exec(
        worker,
      );
    if (!match)
      throw Error(
        'Use a new name such as tupa, or a hostname such as tupa.example.workers.dev without a scheme or path.',
      );
    const [, name, subdomain] = match;
    const known = existsSync(originPath) ? readFileSync(originPath, 'utf8') : '';
    return {
      origin: subdomain
        ? 'https://' + worker
        : known.startsWith(`https://${name}.`)
          ? known
          : undefined,
      address: subdomain ? undefined : `https://${name}.<your subdomain>.workers.dev`,
      resources: { worker: name, database: name, bucket: name + '-files' },
    };
  },
  async apply(spec, { install, execute }) {
    install();
    // Everything that could stop the installation comes before the long build.
    spec.origin = await addressOf(spec);
    console.log('Building the web apps for ' + spec.origin + '. This takes a few minutes.');
    execute(process.execPath, ['scripts/build-web.mjs']);
    provision(spec);
  },
  settle,
  ownerArgs: ['--worker'],
  retries: 25,
};
