import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { environment } from '../server/runtime/environment.ts';
import { awsSetup } from './start/aws.mjs';
const env = environment();
const dev = process.argv.includes('--dev');
const worker = process.argv.includes('--worker');
const nas = process.argv.includes('--nas');
const aws = process.argv.includes('--aws') ? await awsSetup() : null;
// Prints a link to the setup page instead of asking for the account here.
const link = process.argv.includes('--link');
// Keeps that link open for a day, for a person who opens it later.
const day = process.argv.includes('--day');
// Talks to the server on this machine and names its public address in the link. The Docker image uses it.
const here = process.argv.includes('--here');
if (day && !link) throw Error('--day belongs to --link.');
if ([dev, worker, nas, aws, here].filter(Boolean).length > 1)
  throw Error('Select one setup target.');
// The container has the key and knows its address, also when the NAS has no Node.js.
if (nas) {
  const { status } = spawnSync(
    'docker',
    [
      ...['compose', 'exec', ...(process.stdin.isTTY ? [] : ['-T'])],
      ...['cloud', 'node', 'setup.mjs', '--here'],
      ...(link ? ['--link'] : []),
      ...(day ? ['--day'] : []),
    ],
    { stdio: 'inherit' },
  );
  if (status !== 0) console.error('Start Tupa from this folder with docker compose first.');
  process.exit(status ?? 1);
}
const config =
  dev || worker ? JSON.parse(await readFile('server/wrangler.generated.json', 'utf8')) : null;
if (
  dev &&
  (config.name !== 'tupa-cloud-dev' || !/^https:\/\/[a-z0-9.-]+$/.test(config.vars?.TUPA_ORIGIN))
)
  throw Error('Deploy with TUPA_ORIGIN set to the address of your development Worker first.');
if (
  worker &&
  (await readFile('server/.wrangler/verified-origin', 'utf8')) !== config.vars?.TUPA_ORIGIN
)
  throw Error('The deployed origin could not be verified.');
const origin = aws
  ? aws.origin
  : dev || worker
    ? config.vars.TUPA_ORIGIN
    : env.TUPA_ORIGIN || 'http://localhost:' + (env.PORT || '8787');
const url = new URL(origin);
if (
  url.origin !== origin ||
  !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'))
)
  throw Error('Use a trusted HTTPS origin or http://localhost:8787.');
const bootstrap = aws
  ? aws.bootstrap
  : worker
    ? JSON.parse(await readFile('server/.wrangler/install-secrets.json', 'utf8')).TUPA_BOOTSTRAP
    : dev
      ? JSON.parse(await readFile('server/.wrangler/dev-secrets.json', 'utf8')).TUPA_BOOTSTRAP
      : (env.TUPA_BOOTSTRAP ??
        (await readFile(join(env.TUPA_DATA || '.tupa-cloud', 'bootstrap'), 'utf8')).trim());
if (!bootstrap) throw Error('Missing setup key');
const server = here ? 'http://127.0.0.1:' + (env.PORT || '8787') : origin;
async function post(path, body, token) {
  return fetch(server + '/v1/auth/' + path, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}
async function ask(label, hidden = false) {
  const output = hidden
    ? new Writable({ write: (chunk, encoding, done) => done() })
    : process.stdout;
  // Creating the prompt turns terminal echo off. Show the label only after that.
  const prompt = createInterface({ input: process.stdin, output, terminal: true });
  prompt.on('SIGINT', () => process.exit(130));
  if (hidden) process.stdout.write(label);
  const answer = await prompt.question(label);
  prompt.close();
  if (hidden) process.stdout.write('\n');
  return answer;
}
async function credentials() {
  // Without a terminal, read the email and password from two lines of standard input.
  if (!process.stdin.isTTY) {
    const [email = '', password = ''] = (await text(process.stdin)).split(/\r?\n/);
    return { email: email.trim(), password };
  }
  const email = (await ask('Email: ')).trim();
  const password = await ask('Password (at least 8 characters): ', true);
  if (password !== (await ask('Repeat password: ', true))) throw Error('The passwords differ.');
  return { email, password };
}

// The short-lived ticket proves that setup is still open before asking for a password.
const res = await post('setup', { bootstrap, ...(day ? { minutes: 24 * 60 } : {}) });
if (res.status === 409) {
  console.log('Already initialized at ' + origin);
  process.exit(0);
}
if (!res.ok) throw Error('Setup unavailable for ' + origin + ' (HTTP ' + res.status + ').');
const { ticket, expires } = await res.json();
if (!/^[a-f0-9]{64}$/.test(ticket)) throw Error('Invalid setup ticket');
if (link) {
  const time = new Date(expires).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'long',
  });
  console.log(`Open this link before ${time} to create the owner account:`);
  console.log(origin + '/setup#' + ticket);
  process.exit(0);
}
const account = await credentials();
if (!account.email.includes('@') || account.password.length < 8 || account.password.length > 1024)
  throw Error('Use a valid email and a password of 8 to 1,024 characters.');
const created = await post('register', { ...account, bootstrap: 'setup_' + ticket });
if (!created.ok) {
  const { error } = await created.json().catch(() => ({}));
  throw Error('Account not created (' + (error ?? 'HTTP ' + created.status) + ').');
}
// Registration signs in. End that session, since no client will use it.
await post('logout', {}, (await created.json()).accessToken);
console.log('Created the owner account at ' + origin + '. Sign in from a Tupa app or the API.');
