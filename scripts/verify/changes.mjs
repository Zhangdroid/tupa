// Runs the checks that match a change: pnpm verify [--all | --backend | --frontend]
// Without an option it compares the working tree with origin/main. affected.mjs knows what a file can
// break. The workflow Report runs this same file with --since <commit>, the last one that was sound.
// With --report <folder> it also keeps what report.mjs shows to others: every result, also of each flow,
// and which lines the tests ran.
// `--group code` leaves out the checks that open pages in a browser, and `--group pages` runs only those.
// On GitHub each group has a computer of its own: a browser without a graphics card needs all of it.
// `--shard 2/3` takes the second third of the apps, once they are too many for one computer.
// `--list` only prints every check as JSON, and whether it would run.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  globSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { affected, changedSince, describe, serverPackages } from './affected.mjs';
import { findBrowser } from './browser.mjs';

process.chdir(fileURLToPath(new URL('../..', import.meta.url)));
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 24 || (major === 24 && minor < 11)) {
  console.error('Needs Node.js 24.11 or later. Try: npx -y -p node@24 -c "pnpm verify"');
  process.exit(1);
}
const jobs = Number(process.env.TUPA_VERIFY_JOBS ?? Math.max(2, availableParallelism() - 1));
if (!Number.isSafeInteger(jobs) || jobs < 1) {
  console.error('TUPA_VERIFY_JOBS must be a positive integer.');
  process.exit(1);
}
const { values } = parseArgs({
  options: {
    all: { type: 'boolean' },
    backend: { type: 'boolean' },
    frontend: { type: 'boolean' },
    site: { type: 'boolean' },
    group: { type: 'string' },
    list: { type: 'boolean' },
    shard: { type: 'string', default: '1/1' },
    since: { type: 'string' },
    report: { type: 'string' },
  },
});
if (values.group && !['code', 'pages'].includes(values.group))
  throw Error('--group is code or pages.');
/** Whether this computer runs a group. Without a choice it runs both. */
const runs = (group) => !values.group || values.group === group;
const reports = values.report && resolve(values.report);
if (reports) mkdirSync(reports, { recursive: true });
/** Counts the lines of each file that the tests ran, also those of files without a test. */
const counted = (name) =>
  reports
    ? ` --coverage.enabled --coverage.reporter=json-summary --coverage.reportsDirectory='${reports}/coverage/${name}' --coverage.include='{server,packages,apps,services}/**/*.{ts,tsx}' --coverage.exclude='**/{generated,dist}/**'`
    : '';

const works = (name, ...args) => spawnSync(name, args, { stdio: 'ignore' }).status === 0;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
// The history of main is one straight line. On GitHub a pull request is checked as a merge, and lands
// as one commit.
if (!process.env.CI && !values.list && existsSync('.git')) {
  if (!works('git', 'config', 'core.hooksPath')) git('config', 'core.hooksPath', 'scripts/hooks');
  let merges = '';
  try {
    merges = git('log', '--merges', '--format=  %h %s', 'origin/main..HEAD');
  } catch {
    // Without origin/main there is nothing to compare with, which is said below.
  }
  if (merges) {
    console.error(
      `main takes no merge commits:\n${merges}\nPut your own commits on top of main instead: git pull --rebase origin main`,
    );
    process.exit(1);
  }
}

const { all, backend, frontend, since } = values;
let parts;
let flowsChanged = false;
// Every check that looks at the website, whatever changed: the workflow Website releases it after these.
if (values.site) parts = affected(['services/site/index.html']);
else if (all || backend || frontend) {
  parts = affected();
  if (!all && !frontend)
    parts = { ...affected(['server']), backend: true, tools: true, unknown: [] };
  if (!all && !backend) parts = { ...parts, backend: false, tools: false };
} else {
  let files;
  try {
    files = changedSince(since ?? git('merge-base', 'origin/main', 'HEAD'));
  } catch {
    console.error(`Cannot compare with ${since ?? 'origin/main'}. Fetch it, or pass --all.`);
    process.exit(1);
  }
  parts = affected(files);
  flowsChanged = files.some((file) =>
    /^apps\/[^/]+\/flows\/|^scripts\/verify\/flows\.mjs$/.test(file),
  );
  if (!values.list)
    console.log(
      `${files.length} changed files compared with ${since?.slice(0, 8) ?? 'origin/main'}.`,
    );
}
if (!values.list) {
  // A kind of file that comes to stay needs a rule in affected.mjs.
  if (parts.unknown.length)
    console.log(`No rule knows these, so everything is checked: ${parts.unknown.join(', ')}`);
  console.log(`Checking: ${['format, lint and types', ...describe(parts)].join(', ')}.`);
}
const [shard, shards] = values.shard.split('/').map(Number);
const isFirst = shard === 1;
const mine = (apps) => apps.filter((_, at) => at % shards === shard - 1);
const web = mine(parts.web);
const demo = mine(parts.demo);
const { site, dev } = isFirst ? parts : { site: false, dev: false };

/** Steps that wait for one another, as the first of them. */
const inTurn = (...steps) => steps.reduceRight((then, step) => ({ ...step, then }), undefined);
const portIsFree = (port) =>
  new Promise((done) => {
    const server = createServer()
      .once('error', () => done(false))
      .listen(port, '127.0.0.1', () => server.close(() => done(true)));
  });
const tools = () =>
  !works('restic', 'version')
    ? 'install restic'
    : !works('pdftoppm', '-v')
      ? 'install poppler-utils'
      : '';
const history = () =>
  git('rev-parse', '--is-shallow-repository') === 'true' ? 'run git fetch --unshallow' : '';
const androidTools = () =>
  process.env.ANDROID_HOME || existsSync('apps/trip/android/local.properties')
    ? ''
    : 'install the Android SDK, see docs/build/android.md';
// The container gets its own project and volume. It would read the settings in .env.
const container = async () =>
  !works('docker', 'info')
    ? 'start Docker'
    : existsSync('.env')
      ? '.env holds the settings of a real installation'
      : !(await portIsFree(8787))
        ? 'port 8787 is in use'
        : '';

const python = 'python3 -I -B';
const ofServer = serverPackages();
/** Unit tests of apps and packages that start the real server: a change of it can break them. */
const withServer = () =>
  globSync([
    'apps/*/web/**/*.test.ts',
    'services/*/src/**/*.test.ts',
    'packages/web/{core,ui,map}/**/*.test.ts',
    'packages/{shared,web}/*/src/**/*.test.ts',
    'scripts/new-app/template/web/**/*.test.ts',
  ]).filter(
    (path) =>
      !ofServer.some((folder) => path.startsWith(folder)) &&
      /from '[^']*(\/server\/|records\/testing')/.test(readFileSync(path, 'utf8')),
  );
const chrome = () => (findBrowser() ? '' : 'install Chrome');
/** The home page is needed for every app, and its flows open the others. */
const built = (apps) => (apps.includes('home') ? '' : ` ${['home', ...apps].join(' ')}`);
const first = [
  { name: 'App structure and store metadata', run: 'node scripts/verify/app.mjs' },
  ...(runs('code') ? [{ name: 'Format, lint and types', run: 'vp check' }] : []),
  // Some flows need one, so it is there for a change of the frontend too.
  { name: 'Build the server', run: 'node scripts/build.mjs' },
];
const tested = parts.tests.filter((folder) => !ofServer.includes(folder));
const alsoTested = withServer().filter((path) => !tested.some((folder) => path.startsWith(folder)));
/** Builds and tests an app for Android, and again if a server with its parts did not answer just then. */
const gradle = (folder) => `(cd ${folder}/android
  log="$(mktemp)"
  # Quiet mode hides the failing test name and source line.
  build() { ./gradlew --console=plain test lintDebug 2>&1 | tee "$log"; }
  build || { grep -qiE 'could not (resolve|get|head|download)' "$log" && sleep 30 && build; })`;
/** Longest first. These run side by side, so none may write to a path that another one reads. */
const codeSteps = [
  ...[
    {
      name: 'Contract on Workers with S3 files',
      run: 'node scripts/verify/roundtrip.mjs --conformance --s3',
    },
    {
      name: 'Contract on Node.js and Workers',
      run: 'node scripts/verify/roundtrip.mjs --conformance',
    },
    {
      name: 'Backend tests',
      // The demo runs the same server on its examples.
      run: `vp test server/ services/demo/ ${ofServer.map((folder) => `${folder}/`).join(' ')}${counted('backend')}`,
    },
    {
      name: 'Container',
      // It builds the web apps too, from only those files that .dockerignore lets in.
      when: parts.backend || parts.web.length > 0,
      needs: container,
      env: { COMPOSE_PROJECT_NAME: 'tupa-verify' },
      run: `trap 'docker compose down --volumes' EXIT
node scripts/start.mjs nas --apply
node scripts/start.mjs nas --check
TUPA_DISPOSABLE=1 TUPA_BOOTSTRAP="$(docker compose exec -T cloud cat /data/bootstrap)" node scripts/verify/smoke.mjs`,
    },
    {
      name: 'Older contract releases',
      needs: history,
      run: `${python} scripts/verify/contract-history.py`,
    },
    { name: 'Move from Workers to Node.js', run: 'node scripts/verify/roundtrip.mjs' },
    { name: 'Recover D1 and R2', run: 'node scripts/verify/roundtrip.mjs --recovery' },
    { name: 'Move from Workers with S3 files', run: 'node scripts/verify/roundtrip.mjs --s3' },
    {
      name: 'Recover and upgrade an older server',
      needs: history,
      run: `${python} scripts/verify/recovery-smoke.py --previous`,
    },
    {
      name: 'Encrypted backups and PDF text',
      needs: tools,
      run: `node --test scripts/ops/vault.test.mjs
node scripts/verify/memory-smoke.mjs --pdf`,
    },
    {
      name: 'Install the last commit from scratch',
      run: `${python} scripts/verify/install-smoke.py`,
    },
    {
      name: 'Adapters and small runners',
      run: `${python} conformance/adapters/test_runner.py
for host in node workers; do
  for suite in sqlite objects; do
    ${python} conformance/adapters/run.py --suite "$suite" -- node "$PWD/scripts/verify/adapter-bridge.mjs" "$host"
  done
done
for suite in tasks vectors; do
  ${python} conformance/adapters/run.py --suite "$suite" -- node "$PWD/scripts/verify/retrieval-bridge.mjs"
done
${python} conformance/minimal-server/check.py
${python} conformance/test_matrix.py
${python} conformance/test_benchmark.py`,
    },
    {
      name: 'Edits from an older SDK',
      needs: history,
      run: 'node scripts/verify/mixed-sdk.mjs',
    },
  ].map((step) => ({ when: parts.backend, ...step })),
  {
    name: 'Operator tools',
    when: parts.tools,
    run: `node --test ${['start', 'ops', 'release', 'verify']
      .flatMap((folder) =>
        readdirSync(join('scripts', folder)).map((file) => `scripts/${folder}/${file}`),
      )
      .filter((path) => path.endsWith('.test.mjs') && !path.endsWith('vault.test.mjs'))
      .join(' ')}`,
  },
  {
    name: 'Apps with the real server',
    // The rest of what they do does not change with it.
    when: parts.backend && alsoTested.length > 0,
    run: `vp test ${alsoTested.join(' ')} services/dev/`,
  },
  {
    name: 'Frontend tests',
    when: tested.length > 0,
    run: `${parts.web.includes('sample') ? 'node --test scripts/new-app/create.test.mjs' : ''}
vp test ${tested.map((folder) => `${folder}/`).join(' ')}${counted('frontend')}`,
  },
  {
    name: 'The apps for Android',
    when: parts.android.length > 0,
    needs: androidTools,
    // One after the other, because they build the shared parts in the same place.
    run: parts.android.map(gradle).join(' && '),
  },
];
/** One after the other, because each opens what the first one built. */
const pageSteps = [
  {
    name: 'Build the web apps and website',
    when: demo.length > 0 || site || dev,
    run: [
      web.length && `node scripts/build-web.mjs${built(web)}`,
      // Shard the checks, not the demo routes. Money opens Trip and other apps link to Note.
      demo.length && 'node scripts/build-web.mjs --demo',
      demo.includes('sample') &&
        '(cd scripts/new-app/template && VITE_TUPA_DEMO=1 node ../../../node_modules/vite/bin/vite.js build)',
      site && 'pnpm --filter @tupa/site build',
      dev && 'pnpm --filter @tupa/dev-site build',
    ]
      .filter(Boolean)
      .join('\n'),
  },
  {
    name: 'Every page in the demo',
    when: demo.length > 0,
    // The second time as in the browser inside another app, which has no service workers.
    run: `node scripts/verify/demo.mjs ${demo.join(' ')}
node scripts/verify/demo.mjs ${demo.join(' ')} --in-app`,
  },
  {
    name: 'Every screen in every size',
    when: web.length > 0,
    run: `node scripts/verify/screens.mjs ${web.join(' ')}`,
  },
  {
    name: 'Every flow in a browser',
    when: web.length > 0,
    run: `node scripts/verify/flows.mjs ${web.join(' ')}${reports ? ` --results '${reports}/flows.json'` : ''}`,
  },
  {
    // By day the plans of today lie open, in the evening they are folded: other steps, other files.
    name: 'Changed flows half a day later',
    when: flowsChanged && web.some((app) => app !== 'home'),
    run: `node scripts/verify/flows.mjs ${web.filter((app) => app !== 'home').join(' ')} --plain --clock ${new Date(Date.now() + 43_200_000).toISOString()}`,
  },
  {
    name: 'Every button once',
    // It begins at the apps, also when nobody names one.
    when: web.some((app) => app !== 'home'),
    run: `node scripts/verify/buttons.mjs ${web.filter((app) => app !== 'home').join(' ')}`,
  },
  {
    name: 'Pages at rest draw nothing',
    when: web.length > 0 || site || dev,
    run: `node scripts/verify/quiet.mjs ${[...web, site && 'site', dev && 'dev'].filter(Boolean).join(' ')}`,
  },
  {
    name: 'Every page keeps up with the screen',
    when: demo.length > 0,
    run: `node scripts/verify/speed.mjs ${web.join(' ')}`,
  },
  {
    name: 'Everything scrolls together',
    when: demo.length > 0,
    run: `node scripts/verify/scroll.mjs ${web.join(' ')}`,
  },
  {
    name: 'From the start page into every app',
    when: demo.length > 0,
    run: `node scripts/verify/crossing.mjs ${web.join(' ')}`,
  },
  {
    name: 'From page to page on the website',
    when: site,
    run: 'node scripts/verify/website.mjs',
  },
  {
    name: 'From page to page on the developer site',
    when: dev,
    run: 'node scripts/verify/dev-pages.mjs',
  },
].map((step, at) => (at ? { ...step, needs: chrome } : step));
if (values.list) {
  const all = [...first.map((step) => ({ ...step, when: true })), ...codeSteps, ...pageSteps];
  console.log(JSON.stringify(all.map(({ name, when }) => ({ name, runs: when }))));
  process.exit(0);
}
const steps = [
  ...(runs('code') ? codeSteps.filter(({ when }) => when) : []),
  ...(runs('pages') ? [inTurn(...pageSteps.filter(({ when }) => when))] : []),
].filter(Boolean);

const logs = mkdtempSync(join(tmpdir(), 'tupa-verify-'));
const failed = [];
const skipped = [];
/** Every check with its result, in the order in which they ended. */
const results = [];
/** The lines that say what went wrong, or else the last ones. */
const summaryOf = (lines) => {
  const plain = lines.map((line) => stripVTControlCharacters(line).trimEnd()).filter(Boolean);
  const telling = plain.filter(
    (line) =>
      /^\s*(FAIL|not ok|✖|×|error\b|Error\b|AssertionError)/.test(line) ||
      / > .+ FAILED$/.test(line) ||
      / at [\w$]+\.(kt|java):\d+$/.test(line),
  );
  return [...new Set(telling.length ? telling.slice(0, 12) : plain.slice(-12))].join('\n');
};
async function runStep({ name, run, needs, env, then }) {
  const missing = (await needs?.()) || '';
  if (missing) {
    // CI prepares everything, so a missing tool there is a mistake.
    if (process.env.CI) failed.push(name);
    else skipped.push(`${name} (${missing})`);
    results.push({ name, result: 'skipped', reason: missing });
    console.log(`- ${name}: not run, ${missing}`);
    return;
  }
  const started = Date.now();
  const path = join(logs, name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-') + '.log');
  const log = openSync(path, 'w');
  const status = await new Promise((done) => {
    spawn('bash', ['-e', '-o', 'pipefail', '-c', run], {
      stdio: ['ignore', log, log],
      env: {
        ...process.env,
        PATH: `${join(process.cwd(), 'node_modules/.bin')}:${process.env.PATH}`,
        TUPA_BUILT: '1',
        ...env,
      },
    })
      .once('error', () => done(1))
      .once('close', done);
  });
  closeSync(log);
  const seconds = Math.round((Date.now() - started) / 1000);
  results.push({ name, result: status === 0 ? 'passed' : 'failed', seconds });
  console.log(`${status === 0 ? '✓' : '✗'} ${name} ${seconds}s`);
  if (status === 0) return then && runStep(then);
  failed.push(name);
  const lines = readFileSync(path, 'utf8').trimEnd().split('\n');
  // GitHub shows this beside the commit, and `pnpm main-status` reads it from there.
  if (process.env.GITHUB_ACTIONS)
    console.log(
      `::error title=${name}::${summaryOf(lines).replaceAll('%', '%25').replaceAll('\n', '%0A')}`,
    );
  console.log(
    lines
      .slice(-60)
      .map((line) => `    ${line}`)
      .join('\n') + `\n    Full output: ${path}`,
  );
}

for (const step of first) await runStep(step);
if (!failed.length) {
  const queue = [...steps];
  await Promise.all(
    Array.from({ length: Math.min(jobs, queue.length) }, async () => {
      while (queue.length) await runStep(queue.shift());
    }),
  );
}
if (reports) writeFileSync(join(reports, 'checks.json'), JSON.stringify(results));
if (skipped.length) console.log(`Not run here: ${skipped.join('; ')}`);
console.log(failed.length ? `Failed: ${failed.join(', ')}` : 'Passed.');
process.exitCode = failed.length ? 1 : 0;
