import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { note } from './release/note.mjs';
import { addWebApps } from './build/web-assets.mjs';
import { smallModel } from '../server/ai/workers-ai-config.ts';
const wrangler = resolve('node_modules/.bin/wrangler');
process.chdir('server');
function run(args, output = 'inherit') {
  return execFileSync(wrangler, args, { stdio: ['ignore', output, 'inherit'], encoding: 'utf8' });
}
if (existsSync('.wrangler/install-secrets.json'))
  throw Error(
    'Use the existing deployment instructions in docs/operate/setup.md for a guided installation.',
  );
const config = JSON.parse(readFileSync('wrangler.json', 'utf8'));
const name = process.env.TUPA_CLOUD_NAME || 'tupa-cloud-dev';
if (!/^[a-z][a-z0-9-]{2,47}$/.test(name)) throw Error('invalid name');
const database = JSON.parse(run(['d1', 'list', '--json'], 'pipe')).find((row) => row.name === name);
if (!database) throw Error('Create a D1 database named ' + name + ' before deploying');
// A sandbox can be erased with one request, so only resources named for it may become one.
const sandbox = name === 'tupa-sandbox';
if (sandbox !== (process.env.TUPA_BUCKET === 'tupa-sandbox'))
  throw Error('Deploy the sandbox with scripts/deploy/sandbox.mjs');
const review = name === 'tupa-review';
if (review !== (process.env.TUPA_BUCKET === 'tupa-review'))
  throw Error('Deploy the server for reviewers with scripts/deploy/review.mjs');
config.name = name;
if (process.env.TUPA_ORIGIN) {
  const origin = new URL(process.env.TUPA_ORIGIN);
  if (origin.protocol !== 'https:' || origin.origin !== process.env.TUPA_ORIGIN)
    throw Error('Use a canonical HTTPS origin');
  // The web apps bring the page where ChatGPT and Claude ask for access.
  const connectPage =
    process.env.TUPA_CONNECT_PAGE || (sandbox || review ? origin.origin + '/connect' : undefined);
  config.vars = {
    TUPA_ORIGIN: origin.origin,
    ...(sandbox ? { TUPA_SANDBOX: 'true' } : {}),
    ...(connectPage ? { TUPA_CONNECT_PAGE: connectPage } : {}),
  };
  // Wrangler creates the DNS record and certificate for an own domain. The
  // zone must already be in the same Cloudflare account.
  if (!origin.hostname.endsWith('.workers.dev'))
    config.routes = [{ pattern: origin.hostname, custom_domain: true }];
}
// Every deployment states this again. Without it the server loses the small model.
const small = smallModel(process.env);
if (small) {
  config.ai = small.ai;
  config.vars = { ...config.vars, ...small.vars };
}
console.log('Small model at Cloudflare: ' + (small ? 'on' : 'off'));
config.d1_databases[0].database_name = name;
config.d1_databases[0].database_id = database.uuid;
config.r2_buckets[0].bucket_name = process.env.TUPA_BUCKET || 'tupa-cloud-assets-dev';
addWebApps(config, '..');
const filename = 'wrangler.generated.json';
writeFileSync(filename, JSON.stringify(config), { mode: 0o600 });
const base = ['--config', filename];
run(['d1', 'migrations', 'apply', name, '--remote', ...base]);
if (!process.argv.includes('--migrate-only')) {
  const args = ['deploy', '--keep-vars', ...note(), ...base];
  if (process.argv.includes('--dev-secrets')) {
    if (
      !sandbox &&
      !review &&
      (name !== 'tupa-cloud-dev' || config.r2_buckets[0].bucket_name !== 'tupa-cloud-assets-dev')
    )
      throw Error('Development secrets require the development resources');
    const secrets = resolve(
      `.wrangler/${sandbox ? 'sandbox' : review ? 'review' : 'dev'}-secrets.json`,
    );
    const values = JSON.parse(readFileSync(secrets, 'utf8'));
    if (
      Object.keys(values).length !== 2 ||
      ![values.TUPA_PEPPER, values.TUPA_BOOTSTRAP].every(
        (v) => typeof v === 'string' && /^[0-9a-f]{64,}$/.test(v),
      )
    )
      throw Error('Invalid development secrets');
    args.push('--secrets-file', secrets);
  }
  run(args);
}
