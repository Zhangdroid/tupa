// The server where a reviewer of the App Store signs in. It holds only invented trips and stays apart
// from every other server. See docs/operate/release.md.
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { ownServer } from './release/own-server.mjs';

const { TUPA_ORIGIN: origin = 'https://review.tupa.one' } = process.env;
const [action] = process.argv.slice(2);
/** The passwords stay on this computer. */
const file = process.env.TUPA_REVIEW_FILE ?? join(homedir(), '.tupa/review.json');

const { secrets, deploy } = ownServer('tupa-review', 'review');

function accounts() {
  if (!existsSync(file)) {
    const letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const password = () => Array.from({ length: 20 }, () => letters[randomInt(letters.length)]);
    const person = (name, email) => ({ name, email, password: password().join('') });
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const made = {
      origin,
      reviewer: person('Alex', 'appreview@tupa.one'),
      owner: person('Tupa', 'owner@tupa.one'),
    };
    writeFileSync(file, JSON.stringify(made, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  }
  const found = JSON.parse(readFileSync(file, 'utf8'));
  if (found.origin !== origin) throw Error(`${file} belongs to ${found.origin}.`);
  return found;
}

async function prepare() {
  const output = resolve('dist/reviewer.mjs');
  await build({
    entryPoints: ['scripts/release/reviewer.ts'],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    logLevel: 'warning',
  });
  const { prepare } = await import(output);
  const { TUPA_BOOTSTRAP: bootstrap } = JSON.parse(readFileSync(secrets, 'utf8'));
  // A trip of a week starts today, so it is still under way when the review comes days later.
  const tomorrow = new Date(Date.now() + 86_400_000);
  const trips = await prepare(origin, bootstrap, accounts(), tomorrow);
  console.log(`${origin} has these trips: ${trips.join(', ')}.`);
  console.log(`The reviewer's email and password are in ${file}.`);
}

if (action === 'deploy') {
  process.env.TUPA_ORIGIN = origin;
  deploy();
  console.log('Deployed. A new domain can take a few minutes to answer. Then run it with "trips".');
} else if (action === 'trips') await prepare();
else throw Error('Usage: node scripts/review.mjs deploy, or node scripts/review.mjs trips');
