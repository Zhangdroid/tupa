// Runs the checks and packs what they leave behind for dev.tupa.one: results, films, pictures of every
// screen, and which lines the tests ran.
//
//   pnpm report                    everything, into dist/report/<id>
//   pnpm report --frontend         one side
//   pnpm report --films /tmp/films only films that are there already, such as those of an iPhone
//   pnpm report --screens /tmp/a --screens /tmp/b   only pictures that phone-flows.mjs screens took
//
// Filming takes the longest, so several computers can share the work and join it at the end:
//
//   pnpm report --part code        the checks that open no page
//   pnpm report --part pages       those that do, and the pictures of the screens
//   pnpm report --part films:2/4   the second quarter of them
//   pnpm report --part pages:1/2   once the apps are too many for one computer
//   pnpm report --join <report> <report> …
//
// With `--since <commit>` it runs only what the changes since then can break. The join then takes the
// rest from the report of that commit, and says so.
//
// `node scripts/deploy/dev-site.mjs publish dist/report/<id>` puts it on the site. Needs ffmpeg and Chrome.
// Everything here uses made-up data. docs/testing/dev-site.md explains the parts.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { affected, changedSince, describe, serverPackages } from './affected.mjs';
import { flowsOf } from './plan.mjs';

process.chdir(fileURLToPath(new URL('../..', import.meta.url)));
const run = promisify(execFile);
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    all: { type: 'boolean' },
    backend: { type: 'boolean' },
    frontend: { type: 'boolean' },
    films: { type: 'string' },
    screens: { type: 'string', multiple: true },
    part: { type: 'string' },
    join: { type: 'boolean' },
    since: { type: 'string' },
  },
});
/** Made elsewhere, so nothing runs here. */
const given = Boolean(values.films || values.screens);
const began = Date.now();
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const succeeds = (name, ...args) => spawnSync(name, args, { stdio: 'ignore' }).status === 0;
if (!values.join && !succeeds('ffmpeg', '-version')) throw Error('Install ffmpeg.');

const readJson = (path, otherwise) =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : otherwise;

const commit = git('rev-parse', 'HEAD');
const clean = !git('status', '--porcelain');
const at = new Date(began).toISOString();
const id = `${at.slice(0, 16).replaceAll(/[-:]/g, '').replace('T', '-')}-${commit.slice(0, 7)}${values.part ? `-${values.part.replaceAll(/\W/g, '-')}` : ''}${values.screens ? '-screens' : ''}`;
const output = resolve('dist/report', id);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

const raw = mkdtempSync(join(tmpdir(), 'tupa-report-'));
const node = (...args) => spawnSync(process.execPath, args, { stdio: 'inherit' }).status === 0;
let pictured = true;
const [part, shard = '1/1'] = values.part?.split(':') ?? [];
const parts = affected(values.since && changedSince(values.since));
const which = values.since ? ['--since', values.since] : ['--all'];
if (part && !['code', 'pages', 'films'].includes(part))
  throw Error('--part is code, pages:1/2 or films:1/4.');
if (!given && !values.join && part !== 'films') {
  const side = ['backend', 'frontend'].filter((name) => values[name]).map((name) => `--${name}`);
  node(
    ...['scripts/verify/changes.mjs', ...(side.length ? side : which), '--report', raw],
    ...(part ? ['--group', part, '--shard', shard] : []),
  );
  const [number, of] = shard.split('/').map(Number);
  const apps = parts.web.filter((app, at) => app !== 'sample' && at % of === number - 1);
  if (existsSync('dist/demo/apps.json') && !values.backend && part !== 'code' && apps.length)
    pictured = node(
      ...[
        'scripts/verify/screens.mjs',
        ...apps,
        '--language',
        'en-US',
        '--pictures',
        join(raw, 'screens'),
      ],
      ...['--photo', 'packages/web/controls-preview/src/language/photo-temple.webp'],
    );
}
/**
 * A film shows the drawn surfaces, which take so long without a graphics card that a short message can
 * be gone before the next step. What fails for that reason is filmed again without them. Whether a
 * flow passes is known from the check, which draws nothing.
 */
if (!given && !values.join && !values.backend && (!part || part === 'films')) {
  const [number, of] = shard.split('/').map(Number);
  const all = flowsOf(parts.web).filter((_, i) => i % of === number - 1);
  const results = join(raw, 'filmed.json');
  const film = (ids, ...more) =>
    node(
      ...['scripts/verify/flows.mjs', ...ids, '--film', join(raw, 'films')],
      ...['--results', results, ...more],
    );
  // Without a name it would play all of them.
  if (all.length) film(all);
  const again = readJson(results, []).filter(({ passed }) => !passed);
  for (const { id } of again)
    rmSync(join(raw, 'films', id.replace('/', '-')), { recursive: true, force: true });
  if (again.length)
    film(
      again.map(({ id }) => id),
      '--plain',
    );
}

/** Several at a time, each with a part of the processor. */
async function each(list, work) {
  const waiting = [...list];
  await Promise.all(
    Array.from({ length: Math.max(1, availableParallelism() - 1) }, async () => {
      for (let one = waiting.shift(); one !== undefined; one = waiting.shift()) await work(one);
    }),
  );
}
const picture = (from, to, width) =>
  run('ffmpeg', [
    ...['-v', 'error', '-y', '-i', from, '-vf', `scale='min(${width},iw)':-2`],
    ...['-quality', '82', to],
  ]);

const flows = [];
const films = resolve(values.films ?? join(raw, 'films'));
const folders = !existsSync(films)
  ? []
  : existsSync(join(films, 'report.json'))
    ? [films]
    : readdirSync(films)
        .map((name) => join(films, name))
        .filter((folder) => existsSync(join(folder, 'report.json')));
await each(folders, async (folder) => {
  const report = readJson(join(folder, 'report.json'));
  if (!report.frames.length) return console.log(`${basename(folder)} has no pictures.`);
  if (!existsSync(join(folder, 'screen.mp4')))
    await run(process.execPath, ['scripts/verify/film.mjs', folder]);
  const flow = report.id ?? basename(folder).replace('-', '/');
  const name = `${flow.replace('/', '-')}-${report.platform.toLowerCase()}`;
  copyFileSync(join(folder, 'screen.mp4'), join(output, `${name}.mp4`));
  await picture(join(folder, report.frames.at(-1).file), join(output, `${name}.webp`), 584);
  flows.push({
    id: flow,
    name: report.name,
    platform: report.platform,
    passed: !report.problems.length,
    film: `${name}.mp4`,
    cover: `${name}.webp`,
    steps: readJson(join(folder, 'film.json')),
  });
});

const screens = [];
const pictures = (values.screens ?? [join(raw, 'screens')]).flatMap((folder) =>
  readJson(join(folder, 'pictures.json'), []).map((shown) => ({
    ...shown,
    file: resolve(folder, shown.file),
  })),
);
if (values.screens && !pictures.length) throw Error('No pictures were found.');
await each(pictures.entries(), async ([index, shown]) => {
  const { file, screen, size, scheme, platform } = shown;
  const to = `screen-${shard.replace('/', '-')}-${index}.webp`;
  await picture(file, join(output, to), platform ? 900 : 1440);
  // Such as "trip: Kyoto 2027 (en-US)".
  const [, app, name] = /^(\w+): (.*) \(.*\)$/.exec(screen) ?? [null, 'home', screen];
  const words = name.replace(/ \?view=\w+$/, '');
  const title = words[0].toUpperCase() + words.slice(1);
  screens.push({
    index,
    ...(platform && { platform }),
    app,
    name: title,
    size,
    scheme,
    picture: to,
  });
});

/** The parts of the code, as people think of them: an area of the server, a package or an app. */
const areaOf = (file) => {
  const [top, second, third] = file.split('/');
  if (top === 'packages' && third) return `${top}/${second}/${third}`;
  if (top === 'apps' && third !== 'web' && third !== 'shared') return undefined;
  return third ? `${top}/${second}` : undefined;
};
/** Only the folders whose own tests ran say how much of them is tested. */
const measured = [...(parts.backend ? ['server', ...serverPackages()] : []), ...parts.tests];
const isMeasured = (area) =>
  measured.some((folder) => area === folder || area.startsWith(`${folder}/`));
const areas = new Map();
// Both sides count the same files. The one whose tests are about a file ran more of its lines.
const files = new Map();
// With one side only, the code of the other would look as if nothing tested it.
for (const side of values.backend || values.frontend ? [] : ['backend', 'frontend'])
  for (const [path, { lines }] of Object.entries(
    readJson(join(raw, 'coverage', side, 'coverage-summary.json'), {}),
  )) {
    if (path === 'total') continue;
    const file = path.slice(process.cwd().length + 1);
    if (lines.covered >= (files.get(file)?.covered ?? 0)) files.set(file, lines);
  }
for (const [file, { total, covered }] of files) {
  const area = areaOf(file);
  if (!area || !total || !isMeasured(area)) continue;
  const sum = areas.get(area) ?? { area, files: 0, lines: 0, covered: 0 };
  areas.set(area, {
    area,
    files: sum.files + 1,
    lines: sum.lines + total,
    covered: sum.covered + covered,
  });
}

/** One entry for each check, in the order of changes.mjs, also when several computers shared it. */
function joinChecks(found) {
  const args = ['scripts/verify/changes.mjs', '--list', ...which];
  const list = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
  return list.flatMap(({ name, runs }) => {
    if (!runs) return [];
    const own = found.filter((check) => check.name === name);
    // What waits for a check that failed never begins.
    if (!own.length) return { name, result: 'skipped', reason: 'an earlier check failed' };
    const worst = ['failed', 'skipped', 'passed'].find((one) =>
      own.some(({ result }) => result === one),
    );
    const shown = own.find(({ result }) => result === worst);
    const seconds = own.flatMap((check) => check.seconds ?? []);
    return worst === 'skipped' ? shown : { ...shown, seconds: Math.max(...seconds) };
  });
}

/**
 * What did not run holds since the commit that everything is compared with. Its results come from there,
 * each with the run it is from, so that nobody takes them for new.
 */
async function keepTheRest(report) {
  report.only = describe(parts);
  const site = process.env.TUPA_ORIGIN ?? 'https://dev.tupa.one';
  const read = async (path) => {
    const answer = await fetch(`${site}/data/${path}`, { signal: AbortSignal.timeout(30_000) });
    if (!answer.ok) throw Error(`${path}: ${answer.status}`);
    return answer.json();
  };
  let before;
  try {
    const { runs } = await read('index.json');
    const whole = runs.filter((run) => run.main && !run.platforms && run.checks.passed);
    const found =
      whole.find((run) => run.commit === values.since) ?? whole.find((run) => !run.checks.failed);
    before = found && (await read(`runs/${found.id}/run.json`));
  } catch (error) {
    // The new results matter more than the old ones.
    console.log(`The earlier results are missing: ${error.message}`);
  }
  if (!before) return;
  const from = { run: before.id, commit: before.commit };
  const args = ['scripts/verify/changes.mjs', '--list', '--all'];
  const names = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
  report.checks = names.flatMap(({ name }) => {
    const own = report.checks.find((check) => check.name === name);
    if (own) return own;
    const old = before.checks.find((check) => check.name === name);
    return old ? { ...old, kept: old.kept ?? from } : [];
  });
  const areas = new Set(report.coverage.map(({ area }) => area));
  report.coverage.push(
    ...before.coverage.filter(({ area }) => !areas.has(area) && existsSync(area)),
  );
  report.coverage.sort((a, b) => a.area.localeCompare(b.area));
  const apps = new Set(report.screens.map(({ app }) => app));
  report.screens.push(
    ...before.screens
      .filter(({ app }) => !apps.has(app) && existsSync(`apps/${app}`))
      .map((screen) => ({ ...screen, run: screen.run ?? before.id })),
  );
}

const { GITHUB_ACTIONS, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_REF_NAME } = process.env;
let report = {
  id,
  at,
  seconds: Math.round((Date.now() - began) / 1000),
  commit,
  subject: git('log', '-1', '--format=%s'),
  branch: GITHUB_REF_NAME ?? git('branch', '--show-current'),
  // Only this tells how the published code is doing.
  main: clean && succeeds('git', 'merge-base', '--is-ancestor', commit, 'origin/main'),
  clean,
  where: GITHUB_ACTIONS ? 'github' : 'computer',
  ...(GITHUB_ACTIONS && {
    url: `https://github.com/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`,
  }),
  // Films and pictures from elsewhere say nothing about the rest.
  ...(given && {
    platforms: [...new Set([...flows, ...screens].map(({ platform }) => platform))].toSorted(),
  }),
  checks: readJson(join(raw, 'checks.json'), []),
  results: Object.fromEntries(
    readJson(join(raw, 'flows.json'), []).map(({ id, passed }) => [id, passed]),
  ),
  flows,
  coverage: [...areas.values()].toSorted((a, b) => a.area.localeCompare(b.area)),
  screens: screens.toSorted((a, b) => a.index - b.index).map(({ index: _, ...rest }) => rest),
};
if (values.join) {
  const parts = positionals.map((folder) => ({
    folder,
    run: readJson(join(folder, 'run.json')),
  }));
  if (!parts.length || parts.some(({ run }) => run?.commit !== parts[0].run.commit))
    throw Error('Only reports of one commit can be joined.');
  const first = parts.toSorted((a, b) => a.run.at.localeCompare(b.run.at))[0].run;
  const all = (key) => parts.flatMap(({ run }) => run[key]);
  for (const { folder } of parts)
    for (const file of readdirSync(folder))
      if (file !== 'run.json') copyFileSync(join(folder, file), join(output, file));
  const [flows, coverage, screens] = ['flows', 'coverage', 'screens'].map(all);
  report = { ...first, id, checks: joinChecks(all('checks')), flows, coverage, screens };
  if (values.since) await keepTheRest(report);
  report.seconds = Math.max(...parts.map(({ run }) => run.seconds));
  report.results = Object.assign({}, ...parts.map(({ run }) => run.results));
}
// The check knows better than a film, which a slow computer can spoil.
for (const flow of report.flows)
  if (flow.id in report.results && flow.platform === 'Web') {
    // A film that shows a failure which is none would only mislead.
    flow.spoiled = report.results[flow.id] && !flow.passed;
    flow.passed = report.results[flow.id];
  }
report.flows = report.flows
  .filter(({ spoiled }) => !spoiled)
  .map(({ spoiled: _, ...flow }) => flow)
  .toSorted((a, b) => a.id.localeCompare(b.id));
// Everyone can read it, so nothing in it may tell where this computer keeps its files.
const text = JSON.stringify(report)
  .replaceAll(process.cwd(), '.')
  .replaceAll(tmpdir(), 'tmp')
  .replaceAll(homedir(), '~');
writeFileSync(join(output, 'run.json'), text);
rmSync(raw, { recursive: true, force: true });
const bad = [
  ...(pictured ? [] : ['Pictures of the screens']),
  ...report.checks.filter(({ result }) => result === 'failed').map(({ name }) => name),
  ...Object.keys(report.results).filter((id) => !report.results[id]),
];
console.log(`\n${output}\n${bad.length ? `Failed: ${bad.join(', ')}` : 'Everything passed.'}`);
process.exitCode = bad.length ? 1 : 0;
