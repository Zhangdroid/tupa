// A server for trying the first setup again and again. It has its own Worker,
// database, file storage and secrets, and never touches another installation.
import { readFileSync } from 'node:fs';
import { ownServer } from '../release/own-server.mjs';

const name = 'tupa-sandbox';
const [action] = process.argv.slice(2);
const { TUPA_ORIGIN: origin } = process.env;
if (!['deploy', 'link', 'reset'].includes(action) || !origin)
  throw Error(
    'Usage: TUPA_ORIGIN=https://sandbox.example.com node scripts/deploy/sandbox.mjs deploy',
  );
if (new URL(origin).origin !== origin || !origin.startsWith('https://'))
  throw Error('Use a canonical HTTPS origin');

const { secrets, deploy } = ownServer(name, 'sandbox');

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
  console.log('Open this link within a day to create the owner account:');
  console.log(`${origin}/setup#${ticket}`);
}

if (action === 'deploy') {
  deploy();
  console.log(`Deployed. A new domain can take a few minutes to answer. Then run:
TUPA_ORIGIN=${origin} node scripts/deploy/sandbox.mjs link`);
} else await printLink(action === 'link' ? 'setup' : 'sandbox/reset');
