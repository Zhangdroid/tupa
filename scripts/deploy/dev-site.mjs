// The site for developers: how Tupa is built and tested, with every film and result. See
// docs/testing/dev-site.md.
//
//   node scripts/deploy/dev-site.mjs start [<report>…]     on this computer, at http://127.0.0.1:8788
//   node scripts/deploy/dev-site.mjs publish <report>…     a report that `pnpm report` made
//   node scripts/deploy/dev-site.mjs publish site          the pages, once built
//   node scripts/deploy/dev-site.mjs publish apps          what scripts/ops/app-status.mjs found out
//   node scripts/deploy/dev-site.mjs deploy                the Worker, once and after it changes
//
// TUPA_ORIGIN names another address than https://dev.tupa.one.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { note } from '../release/note.mjs';

const [action, ...what] = process.argv.slice(2);
if (!['start', 'publish', 'deploy'].includes(action) || (action === 'publish' && !what.length))
  throw Error(
    'Usage: node scripts/deploy/dev-site.mjs start|publish|deploy, see the top of the file.',
  );

const LOCAL = 'http://127.0.0.1:8788';
const origin = action === 'start' ? LOCAL : (process.env.TUPA_ORIGIN ?? 'https://dev.tupa.one');
const pages = resolve('services/dev/dist');
/** Lets this computer publish. It opens nothing else. */
const keyFile = join(homedir(), '.config/tupa/report-key');
const buildPages = () =>
  execFileSync(resolve('node_modules/.bin/vp'), ['build'], {
    cwd: 'services/dev',
    stdio: 'inherit',
  });

const { ACTIONS_ID_TOKEN_REQUEST_URL: ask, ACTIONS_ID_TOKEN_REQUEST_TOKEN: right } = process.env;
let ticket = { text: '', until: 0 };
/** A workflow shows who it is, so the repository needs no secret. Its ticket lasts five minutes. */
async function pass() {
  if (process.env.TUPA_REPORT_KEY) return process.env.TUPA_REPORT_KEY;
  if (!ask) {
    if (existsSync(keyFile)) return readFileSync(keyFile, 'utf8').trim();
    throw Error(`This computer has no key. Put it into ${keyFile} or TUPA_REPORT_KEY.`);
  }
  if (Date.now() > ticket.until) {
    const answer = await fetch(`${ask}&audience=${encodeURIComponent(origin)}`, {
      headers: { Authorization: `Bearer ${right}` },
    });
    if (!answer.ok) throw Error(`GitHub gave no ticket (${answer.status}).`);
    ticket = { text: (await answer.json()).value, until: Date.now() + 120_000 };
  }
  return ticket.text;
}

async function send(method, path, body) {
  for (let attempt = 1; ; attempt++) {
    const answer = await fetch(origin + path, {
      method,
      body,
      headers: { Authorization: `Bearer ${await pass()}` },
    }).catch((error) => ({ status: 0, text: () => error.message }));
    if (answer.ok) return;
    const said = `${path}: ${answer.status} ${await answer.text()}`;
    // What was refused stays refused.
    if (attempt === 4 || (answer.status >= 400 && answer.status < 409)) throw Error(said);
    await wait(attempt * 1500);
  }
}

/** Files go out together: each request counts, and all sites of the account share what a day allows. */
const TOGETHER = { files: 40, bytes: 8 * 2 ** 20 };
/** Many files as one body, see `unpack` in services/dev/src/worker/index.ts. */
const pack = (files) => {
  const list = Buffer.from(
    JSON.stringify(files.map(({ name, body }) => ({ name, size: body.length }))),
  );
  const length = Buffer.alloc(4);
  length.writeUInt32BE(list.length);
  return Buffer.concat([length, list, ...files.map(({ body }) => body)]);
};

async function publish(folder, path) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  let some = [];
  let bytes = 0;
  const flush = async () => {
    if (some.length) await send('PUT', path, pack(some));
    some = [];
    bytes = 0;
  };
  for (const file of files) {
    const body = readFileSync(file);
    if (some.length === TOGETHER.files || bytes + body.length > TOGETHER.bytes) await flush();
    some.push({ name: relative(folder, file).split(sep).join('/'), body });
    bytes += body.length;
  }
  await flush();
  // Nobody sees it before all of it is there.
  await send('POST', path);
  console.log(`${origin} has ${basename(path)}, ${files.length} files.`);
}
async function publishAll(names) {
  for (const name of names)
    if (name === 'apps') {
      await send('PUT', '/data/apps.json', readFileSync('dist/app-status.json'));
      console.log(`${origin} knows where each app can be used.`);
    } else if (name === 'site') {
      if (!existsSync(join(pages, 'index.html'))) buildPages();
      await publish(pages, `/data/site/${Date.now().toString(36)}`);
    } else {
      const { id } = JSON.parse(readFileSync(join(name, 'run.json'), 'utf8'));
      await publish(resolve(name), `/data/runs/${id}`);
    }
}

/** Writes the settings of the Worker into server/, where Wrangler is installed. */
function configure() {
  const { compatibility_date } = JSON.parse(readFileSync('server/wrangler.json', 'utf8'));
  const { protocol, hostname, origin: canonical } = new URL(origin);
  if (canonical !== origin || (action === 'deploy' && protocol !== 'https:'))
    throw Error('Use a canonical HTTPS origin.');
  const file = 'dev.wrangler.generated.json';
  writeFileSync(
    join('server', file),
    JSON.stringify({
      name: 'tupa-dev',
      main: '../services/dev/src/worker/index.ts',
      compatibility_date,
      workers_dev: false,
      preview_urls: false,
      observability: { enabled: false },
      // The number of this repository on GitHub. Its workflows may publish.
      vars: { REPOSITORY_ID: process.env.TUPA_REPOSITORY_ID ?? '1502438387' },
      // An empty list takes away the timer that earlier versions had.
      triggers: { crons: [] },
      r2_buckets: [{ binding: 'FILES', bucket_name: 'tupa-dev' }],
      // The zone must already be in the same Cloudflare account.
      ...(action === 'deploy' && { routes: [{ pattern: hostname, custom_domain: true }] }),
    }),
  );
  return file;
}
const wrangler = (...args) => [resolve('node_modules/.bin/wrangler'), args];

if (action === 'publish') await publishAll(what);
if (action === 'deploy') {
  const file = configure();
  try {
    execFileSync(...wrangler('r2', 'bucket', 'info', 'tupa-dev'), { cwd: 'server', stdio: 'pipe' });
  } catch {
    execFileSync(...wrangler('r2', 'bucket', 'create', 'tupa-dev'), {
      cwd: 'server',
      stdio: 'inherit',
    });
  }
  // A release from main passes no key on. The Worker keeps the one it has.
  const secrets = process.env.TUPA_RELEASE_COMMIT
    ? undefined
    : resolve('server/dev-secrets.wrangler.generated.json');
  if (secrets) {
    if (!existsSync(keyFile)) {
      mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 });
      writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 });
    }
    writeFileSync(
      secrets,
      JSON.stringify({ TUPA_REPORT_KEY: readFileSync(keyFile, 'utf8').trim() }),
      { mode: 0o600 },
    );
  }
  try {
    execFileSync(
      ...wrangler(
        ...['deploy', '--config', file, ...note()],
        ...(secrets ? ['--secrets-file', secrets] : []),
      ),
      { cwd: 'server', stdio: 'inherit' },
    );
  } finally {
    if (secrets) rmSync(secrets);
  }
}
if (action === 'start') {
  const file = configure();
  process.env.TUPA_REPORT_KEY = 'local';
  buildPages();
  const child = spawn(
    ...wrangler(
      ...['dev', '--config', file, '--ip', '127.0.0.1', '--port', new URL(LOCAL).port],
      ...['--var', 'TUPA_REPORT_KEY:local'],
    ),
    { cwd: 'server', stdio: 'inherit' },
  );
  child.once('exit', (code) => process.exit(code ?? 1));
  while (!(await fetch(`${LOCAL}/data/index.json`).catch(() => undefined))) await wait(300);
  await publishAll(['site', ...what]);
}
