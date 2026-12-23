// Runs the checks that match a change: pnpm verify [--all | --backend | --frontend]
// With --report <folder> it also keeps what report.mjs shows to others: every result, also of each flow,
// and which lines the tests ran.
// `--group code` leaves out the checks that open pages in a browser, and `--group pages` runs only those.
// On GitHub each group has a computer of its own: a browser without a graphics card needs all of it.
// Without an option it compares the working tree with origin/main. CI runs this same file.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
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
    group: { type: 'string' },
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
    ? ` --coverage.enabled --coverage.reporter=json-summary --coverage.reportsDirectory='${reports}/coverage/${name}' --coverage.include='{server,packages,apps,design}/**/*.{ts,tsx}' --coverage.exclude='**/{generated,dist}/**'`
    : '';

// Add a package here when only the frontend uses it.
const frontendPackages = ['account', 'account-apple', 'app-android', 'assistant'];
const isFrontendPackage = (path) =>
  frontendPackages.some((name) => path.startsWith(`packages/${name}/`));
const shared = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'vite.config.ts',
  '.nvmrc',
  'scripts/verify/changes.mjs',
  'scripts/verify/browser.mjs',
  'scripts/verify/abilities.mjs',
  'scripts/verify/app.mjs',
  'scripts/verify/assistant.mjs',
  'scripts/verify/buttons.mjs',
  'scripts/verify/demo.mjs',
  'scripts/verify/flows.mjs',
  'scripts/verify/motion-rules.mjs',
  'scripts/verify/quiet.mjs',
  'scripts/verify/screens.mjs',
  'scripts/verify/serve.mjs',
  'scripts/verify/screen-rules.mjs',
];
const affectsFrontend = (path) =>
  /^(design|apps|packages|scripts\/new-app)\//.test(path) ||
  shared.includes(path) ||
  path.includes('build-web');
// Anything unknown counts as backend, so a new folder is tested by default.
const affectsBackend = (path) =>
  path.startsWith('conformance/') ||
  !(
    /^(design|apps|docs|\.github|scripts\/new-app)\//.test(path) ||
    path.endsWith('.md') ||
    isFrontendPackage(path)
  );

// What the apps for Android are built from.
const affectsAndroid = (path) =>
  /^((apps\/[^/]+|scripts\/new-app\/template)\/(android|shared)|design\/(android|fonts|icons|tokens)|packages\/(app-android|messages))\//.test(
    path,
  );

const works = (name, ...args) => spawnSync(name, args, { stdio: 'ignore' }).status === 0;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
function changed() {
  const base = git('merge-base', 'origin/main', 'HEAD');
  return [
    git('diff', '--name-only', '--no-renames', base),
    git('ls-files', '--others', '--exclude-standard'),
  ]
    .flatMap((list) => list.split('\n'))
    .filter(Boolean);
}

// The history of main is one straight line. On GitHub a pull request is checked as a merge, and lands
// as one commit.
if (!process.env.CI && existsSync('.git')) {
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

/** The website, or the controls that it is made of. */
const affectsWebsite = (path) => /^(apps\/site|design\/web|scripts\/verify\/website)/.test(path);
/** The developer site, or the controls that it is made of. */
const affectsDevSite = (path) => /^(apps\/dev|design\/web|scripts\/verify\/dev-pages)/.test(path);

let { all = false, backend = all, frontend = all } = values;
let android = frontend;
let website = frontend;
let devSite = frontend;
if (!backend && !frontend) {
  let files;
  try {
    files = changed();
  } catch {
    console.error('Cannot compare with origin/main. Fetch it, or pass --all.');
    process.exit(1);
  }
  backend = files.some(affectsBackend);
  frontend = files.some(affectsFrontend);
  android = files.some(affectsAndroid);
  website = files.some(affectsWebsite);
  devSite = files.some(affectsDevSite);
  console.log(`${files.length} changed files compared with origin/main.`);
}
console.log(
  `Checking: ${['format, lint and types', backend && 'backend', frontend && 'frontend', android && 'Android'].filter(Boolean).join(', ')}.`,
);

/** Steps that wait for one another, as the first of them. */
const inTurn = (...steps) =>
  steps.filter(Boolean).reduceRight((then, step) => ({ ...step, then }), undefined);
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
const androidApps = [
  ...readdirSync('apps').map((app) => `apps/${app}/android`),
  'scripts/new-app/template/android',
].filter(existsSync);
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
const packages = readdirSync('packages')
  .map((name) => `packages/${name}/`)
  .filter((path) => !isFrontendPackage(path));
const first = [
  ...(runs('code') ? [{ name: 'Format, lint and types', run: 'vp check' }] : []),
  // Some flows need one, so it is there for a change of the frontend too.
  { name: 'Build the server', run: 'node scripts/build.mjs' },
];
// Longest first. These run side by side, so none may write to a path that another one reads.
const steps = [
  ...(backend && runs('code')
    ? [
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
          run: `vp test server/ apps/demo/ ${packages.join(' ')}${counted('backend')}`,
        },
        {
          name: 'Container',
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
          name: 'Operator tools',
          run: `node --test ${['start', 'ops', 'release', 'verify']
            .flatMap((folder) =>
              readdirSync(join('scripts', folder)).map((file) => `scripts/${folder}/${file}`),
            )
            .filter((path) => path.endsWith('.test.mjs') && !path.endsWith('vault.test.mjs'))
            .join(' ')}`,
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
      ]
    : []),
  ...(frontend && runs('code')
    ? [
        {
          name: 'Frontend tests',
          run: `node --test scripts/new-app/create.test.mjs
node scripts/verify/app.mjs
vp test design/ apps/ scripts/new-app/ ${frontendPackages.map((name) => `packages/${name}/`).join(' ')}${counted('frontend')}`,
        },
      ]
    : []),
  ...(frontend && runs('pages')
    ? [
        {
          name: 'Build the web apps and website',
          run: `node scripts/build-web.mjs
node scripts/build-web.mjs --demo
(cd scripts/new-app/template && VITE_TUPA_DEMO=1 node ../../../node_modules/vite/bin/vite.js build)
pnpm --filter @tupa/site build
pnpm --filter @tupa/dev-site build`,
          // It opens what was just built.
          then: {
            name: 'Every page in the demo',
            needs: () => (findBrowser() ? '' : 'install Chrome'),
            run: 'node scripts/verify/demo.mjs',
            then: {
              name: 'Every screen in every size',
              needs: () => (findBrowser() ? '' : 'install Chrome'),
              run: "node scripts/verify/screens.mjs home $(node -p \"JSON.parse(fs.readFileSync('dist/demo/apps.json')).map((app) => app.path).join(' ')\") sample",
              then: {
                name: 'Every flow in a browser',
                needs: () => (findBrowser() ? '' : 'install Chrome'),
                run: `node scripts/verify/flows.mjs${reports ? ` --results '${reports}/flows.json'` : ''}`,
                then: {
                  name: 'Every button once',
                  run: 'node scripts/verify/buttons.mjs',
                  then: inTurn(
                    {
                      name: 'Pages at rest draw nothing',
                      run: 'node scripts/verify/quiet.mjs',
                    },
                    website && {
                      name: 'From page to page on the website',
                      run: 'node scripts/verify/website.mjs',
                    },
                    devSite && {
                      name: 'From page to page on the developer site',
                      run: 'node scripts/verify/dev-pages.mjs',
                    },
                  ),
                },
              },
            },
          },
        },
      ]
    : []),
  ...(android && runs('code')
    ? [
        {
          name: 'The apps for Android',
          needs: androidTools,
          // One after the other, because they build the shared parts in the same place.
          run: androidApps
            .map((folder) => `(cd ${folder} && ./gradlew --console=plain -q test lintDebug)`)
            .join(' && '),
        },
      ]
    : []),
];

const logs = mkdtempSync(join(tmpdir(), 'tupa-verify-'));
const failed = [];
const skipped = [];
/** Every check with its result, in the order in which they ended. */
const results = [];
/** The lines that say what went wrong, or else the last ones. */
const summaryOf = (lines) => {
  const plain = lines.map((line) => stripVTControlCharacters(line).trimEnd()).filter(Boolean);
  const telling = plain.filter((line) =>
    /^\s*(FAIL|not ok|✖|×|error\b|Error\b|AssertionError)/.test(line),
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
