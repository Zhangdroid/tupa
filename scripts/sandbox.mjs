// A server for trying the first setup again and again. It has its own Worker,
// database, file storage and secrets, and never touches another installation.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const name = 'tupa-sandbox';
const [action] = process.argv.slice(2);
const { TUPA_ORIGIN: origin } = process.env;
if (!['deploy', 'link', 'reset'].includes(action) || !origin)
  throw Error('Usage: TUPA_ORIGIN=https://sandbox.example.com node scripts/sandbox.mjs deploy');
if (new URL(origin).origin !== origin || !origin.startsWith('https://'))
  throw Error('Use a canonical HTTPS origin');

const secrets = resolve('server/.wrangler/sandbox-secrets.json');
const wrangler = (args) =>
  execFileSync(resolve('node_modules/.bin/wrangler'), args, {
    cwd: 'server',
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });

function deploy() {
  if (!existsSync(secrets)) {
    mkdirSync(resolve('server/.wrangler'), { recursive: true });
    const key = () => randomBytes(32).toString('hex');
    writeFileSync(secrets, JSON.stringify({ TUPA_PEPPER: key(), TUPA_BOOTSTRAP: key() }), {
      mode: 0o600,
      flag: 'wx',
    });
  }
  const databases = JSON.parse(wrangler(['d1', 'list', '--json']));
  if (!databases.some((row) => row.name === name)) wrangler(['d1', 'create', name]);
  const buckets = wrangler(['r2', 'bucket', 'list']);
  if (!new RegExp(`^name:\\s*${name}$`, 'm').test(buckets))
    wrangler(['r2', 'bucket', 'create', name]);
  execFileSync(process.execPath, ['scripts/deploy.mjs', '--dev-secrets'], {
    env: { ...process.env, TUPA_CLOUD_NAME: name, TUPA_BUCKET: name },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}

async function printLink(path) {
  const { TUPA_BOOTSTRAP: bootstrap } = JSON.parse(readFileSync(secrets, 'utf8'));
  const response = await fetch(`${origin}/v1/auth/${path}`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bootstrap }),
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 409) return console.log(`${origin} already has an owner.`);
  if (!response.ok) throw Error(`${origin} answered HTTP ${response.status}.`);
  const { ticket } = await response.json();
  console.log('Open this link within 10 minutes to create the owner account:');
  console.log(`${origin}/setup#${ticket}`);
}

if (action === 'deploy') {
  deploy();
  console.log(`Deployed. A new domain can take a few minutes to answer. Then run:
TUPA_ORIGIN=${origin} node scripts/sandbox.mjs link`);
} else await printLink(action === 'link' ? 'setup' : 'sandbox/reset');
