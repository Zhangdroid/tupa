// Read-only, including on an operator's machine. Never sign in to any hosted app.
//   node scripts/release/status.mjs [--json]
//   node scripts/release/status.mjs --watch <release request SHA>   (GitHub Actions)
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { checkApps } from '../verify/apps.mjs';
import { github } from './guards.mjs';
import { affects, targets } from './targets.mjs';

export const sites = ['demo', 'sandbox', 'my', 'review'];
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// A documentation change can leave an earlier build current.
export function revision(target, version, source) {
  const sha =
    typeof version === 'string' && /^\d{4}-\d\d-\d\d ([a-f0-9]{8,40})$/.exec(version)?.[1];
  if (!sha) return 'unknown';
  try {
    const head = source ?? git('rev-parse', 'HEAD');
    const deployed = git('rev-parse', '--verify', sha + '^{commit}');
    if (head === deployed) return 'current';
    if (git('merge-base', head, deployed) !== deployed) return 'different history';
    const changes = git('diff', '--no-renames', '--name-only', deployed, head);
    return affects(target, changes.split('\n')) ? 'behind' : 'unchanged';
  } catch {
    return 'unknown';
  }
}

async function read(url) {
  const response = await fetch(url, {
    headers: { 'Cache-Control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.text();
}

export async function probe(name, expected, get = read, compare = revision) {
  const target = targets[name];
  const result = {
    name,
    version: 'unknown',
    state: 'unavailable',
    checked: 0,
    inventory: [],
    issues: [],
  };
  const load = async (path) => get(target.origin + path);
  try {
    const { version, apps } = JSON.parse(await load('/web-apps.json'));
    if (
      typeof version !== 'string' ||
      !/^\d{4}-\d\d-\d\d [a-f0-9]{8,40}$/.test(version) ||
      !Array.isArray(apps) ||
      !apps.includes('home') ||
      new Set(apps).size !== apps.length ||
      apps.some((id) => typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id))
    ) {
      result.issues.push('invalid manifest');
      return result;
    }
    result.version = version;
    result.state = compare(target, version);
    if (expected.some((id) => !apps.includes(id)) || apps.length !== expected.length)
      result.inventory.push('inventory differs');
    // Use only local, known IDs to construct requests. Never visit a link supplied by a host.
    for (const id of expected) {
      if (!apps.includes(id)) {
        result.inventory.push('missing ' + id);
        continue;
      }
      try {
        const html = await load(id === 'home' ? '/' : '/' + id + '/');
        if (
          !html.includes('<meta name="tupa-app" content="' + id + '"/>') ||
          !html.includes('<meta name="tupa-version" content="' + version + '"/>')
        ) {
          result.issues.push('wrong page or build for ' + id);
        } else result.checked++;
      } catch {
        result.issues.push('cannot open ' + id);
      }
    }
    if (name !== 'demo') {
      try {
        if (JSON.parse(await load('/health')).service !== 'tupa-cloud')
          result.issues.push('wrong health response');
      } catch {
        result.issues.push('health check failed');
      }
    }
  } catch {
    result.issues.push('cannot read manifest');
  }
  return result;
}

export function verdict(report, gate) {
  if (gate === 'frozen' && !report.issues.length) return 'frozen';
  if (gate === 'blocked') return 'checks failed';
  return report.issues.length || report.inventory.length ? 'failed' : report.state;
}

// A healthy API alone cannot prove the release reached the staging server.
export async function checkSandbox(ids, source, get) {
  const report = await probe('sandbox', ids, get, (target, version) =>
    revision(target, version, source),
  );
  if (!['current', 'unchanged'].includes(verdict(report)))
    throw Error(
      'Sandbox did not verify: ' + [report.state, ...report.inventory, ...report.issues].join(', '),
    );
}

export function table(reports, total, gates = {}) {
  return [
    '| Site | Live version | Apps verified | Result | Details |',
    '| --- | --- | ---: | --- | --- |',
    ...reports.map(
      (row) =>
        '| ' +
        [
          targets[row.name].origin,
          row.version,
          row.checked + '/' + total,
          verdict(row, gates[row.name]),
          [...row.inventory, ...row.issues].join(', ') || '—',
        ].join(' | ') +
        ' |',
    ),
  ].join('\n');
}

export async function buildStatus(sha, ask = github, pause = wait) {
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha))
    throw Error('Invalid deployment request');
  for (let i = 0; i < 48; i++) {
    const { check_runs: runs } = await ask('/commits/' + sha + '/check-runs');
    const build = runs.find(
      (r) =>
        r.app?.id === 85455 &&
        r.app?.slug === 'cloudflare-workers-and-pages' &&
        r.head_sha === sha &&
        r.name === 'Workers Builds: tupa-demo',
    );
    if (build?.status === 'completed') return build.conclusion;
    await pause(15000);
  }
  return 'timed out';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const ids = checkApps()
    .map((app) => app.id)
    .sort();
  const gates = {};
  let build;
  if (args[0] === '--watch') {
    const { DEMO, SERVER, REVIEW, PROOF } = process.env;
    if (DEMO !== 'success') gates.demo = 'blocked';
    if (SERVER !== 'success') gates.sandbox = gates.my = gates.review = 'blocked';
    else if (REVIEW !== 'success') gates.review = 'blocked';
    else if (!Number(PROOF)) gates.review = 'frozen';
    build = await buildStatus(args[1]);
  } else if (args.length && args[0] !== '--json') throw Error('Use --json or --watch <sha>.');
  let reports;
  for (let attempt = 0; attempt < 3; attempt++) {
    reports = await Promise.all(sites.map((name) => probe(name, ids)));
    if (
      !build ||
      reports.every(
        (row) =>
          gates[row.name] === 'blocked' ||
          ['current', 'unchanged', 'frozen'].includes(verdict(row, gates[row.name])),
      )
    )
      break;
    if (attempt < 2) await wait(10000);
  }
  const summary =
    (build ? 'Cloudflare build **' + build + '**\n\n' : '') + table(reports, ids.length, gates);
  console.log(args[0] === '--json' ? JSON.stringify(reports) : summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  if (
    (build && build !== 'success') ||
    reports.some(
      (row) => !['current', 'unchanged', 'frozen'].includes(verdict(row, gates[row.name])),
    )
  )
    process.exitCode = 1;
}
