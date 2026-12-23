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
/** The main app has a reviewer of its own, so two reviews never touch each other. */
const homeFile = join(dirname(file), 'review-home.json');

const { secrets, deploy } = ownServer('tupa-review', 'review');

const letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const person = (name, email) => ({
  name,
  email,
  password: Array.from({ length: 20 }, () => letters[randomInt(letters.length)]).join(''),
});

function keep(path, make) {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(make(), null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  }
  const found = JSON.parse(readFileSync(path, 'utf8'));
  if (found.origin !== origin) throw Error(`${path} belongs to ${found.origin}.`);
  return found;
}
const accounts = () =>
  keep(file, () => ({
    origin,
    reviewer: person('Alex', 'appreview@tupa.one'),
    owner: person('Tupa', 'owner@tupa.one'),
  }));
/** The same person runs the server and invites both reviewers. */
const homeAccounts = () => {
  if (!existsSync(file)) throw Error(`${file} is missing, and it holds who runs the server.`);
  const { owner } = accounts();
  return keep(homeFile, () => ({ origin, reviewer: person('Alex', 'homereview@tupa.one'), owner }));
};

async function prepare(people, path, files) {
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
  const { prepare: fill } = await import(output);
  const { TUPA_BOOTSTRAP: bootstrap } = JSON.parse(readFileSync(secrets, 'utf8'));
  // A trip of a week starts today, so it is still under way when the review comes days later.
  const tomorrow = new Date(Date.now() + 86_400_000);
  const trips = await fill(origin, bootstrap, people, tomorrow, files);
  console.log(`${origin} has these trips: ${trips.join(', ')}.`);
  console.log(`The reviewer's email and password are in ${path}.`);
}

if (action === 'deploy') {
  process.env.TUPA_ORIGIN = origin;
  deploy();
  console.log('Deployed. A new domain can take a few minutes to answer. Then run it with "trips".');
} else if (action === 'trips') await prepare(accounts(), file);
else if (action === 'home')
  await prepare(homeAccounts(), homeFile, resolve('apps/demo/public/demo'));
else throw Error('Usage: node scripts/review.mjs deploy, trips or home');
