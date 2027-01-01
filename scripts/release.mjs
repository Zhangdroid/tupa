// Brings the sites up to date with this commit: only those that it changes, and the version before
// comes back when a site does not answer as it should. See docs/operate/release.md.
//
//   node scripts/release.mjs                 every site that changed
//   node scripts/release.mjs demo sandbox    these, changed or not
//   node scripts/release.mjs --plan          says what it would do
//   node scripts/release.mjs --only site     this one, if it changed. `--but site` means all others
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { canDeployReview, protectMy } from './release/guards.mjs';
import { requestFrom, selected } from './release/request.mjs';
import { checkApps } from './verify/apps.mjs';
import { commitIn } from './release/note.mjs';
import { webChecks } from './release/web.mjs';
import { affects, targets } from './release/targets.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    plan: { type: 'boolean' },
    only: { type: 'string', multiple: true, default: [] },
    but: { type: 'string', multiple: true, default: [] },
  },
});
for (const name of [...positionals, ...values.only, ...values.but])
  if (!targets[name]) throw Error(`There is no site ${name}.`);

// Cloudflare builds every site in one go, and would give each the name of the Worker it builds for.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('WRANGLER_CI_')),
);
const capture = (command, ...args) =>
  execFileSync(command, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const show = (more, [command, ...args]) =>
  execFileSync(command, args, {
    env: { ...env, ...more },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
const wrangler = resolve('node_modules/.bin/wrangler');

const head = capture('git', 'rev-parse', 'HEAD');
const isQueue =
  process.env.WORKERS_CI_BRANCH === 'live' ||
  (values.but.includes('site') &&
    (process.env.WORKERS_CI || capture('git', 'log', '-1', '--format=%s').startsWith('deploy: {')));
const readRequest = () => {
  const message = capture('git', 'log', '-1', '--format=%s');
  const source = /^deploy: \{"source":"([a-f0-9]{40})"/.exec(message)?.[1];
  if (!source) throw Error('Missing release source');
  capture('git', 'fetch', '--quiet', 'origin', source);
  return requestFrom(
    message,
    capture('git', 'rev-parse', source + '^{tree}'),
    capture('git', 'rev-parse', 'HEAD^{tree}'),
  );
};
const request = isQueue ? readRequest() : undefined;
const allowed = request && selected(request);
const commit = request?.source ?? head;
if (request) env.TUPA_VERSION = request.date + ' ' + commit.slice(0, 8);
if (process.env.WORKERS_CI) {
  // Two builds may overlap. The newer one brings everything that is missing, so this one can stop.
  const [newest] = capture(
    'git',
    'ls-remote',
    'origin',
    `refs/heads/${process.env.WORKERS_CI_BRANCH}`,
  ).split('\t');
  if (newest && newest !== head) {
    console.log(`${newest.slice(0, 7)} is newer and has its own release.`);
    process.exit();
  }
} else if (!values.plan && capture('git', 'status', '--porcelain'))
  throw Error('Commit your changes first. A release is always a commit.');

/** What is live: the version, and the commit that it was made from. */
function live({ worker }) {
  let list;
  try {
    list = JSON.parse(capture(wrangler, 'deployments', 'list', '--name', worker, '--json'));
  } catch (error) {
    // Without this Worker there is nothing to compare with or to go back to.
    if (/\b10007\b/.test(`${error.stdout}${error.stderr}`)) return {};
    throw Error(`Cannot see what is live of ${worker}: ${error.stderr}`, { cause: error });
  }
  const newest = list.toSorted((a, b) => b.created_on.localeCompare(a.created_on))[0];
  return {
    version: newest?.versions[0]?.version_id,
    commit: commitIn(newest?.annotations?.['workers/message']),
  };
}

/**
 * What this commit brings over the one that is live: the files that differ, or nothing when that cannot
 * be told. `older` says that the live one already has everything in it.
 */
function since(before) {
  if (!before) return {};
  try {
    // The clone of a build holds only its own commit. The history comes without the files.
    const shallow = capture('git', 'rev-parse', '--is-shallow-repository') === 'true';
    capture(
      ...['git', 'fetch', '--quiet', ...(shallow ? ['--unshallow', '--filter=tree:0'] : [])],
      ...['origin', before],
    );
    const older = before !== commit && capture('git', 'merge-base', before, commit) === commit;
    const files = capture('git', 'diff', '--name-only', '--no-renames', before, commit);
    return { older, files: files.split('\n').filter(Boolean) };
  } catch {
    throw Error('Cannot verify the deployed revision.');
  }
}

/** Opens the site until it shows this build. Cloudflare needs a while to bring it everywhere. */
async function check({ origin, shell, pages }) {
  const files = shell
    ? [...readFileSync(shell, 'utf8').matchAll(/(?:src|href)="[^"]*?(assets\/[^"]+)"/g)].map(
        ([, path]) => path,
      )
    : [];
  if (shell && !files.length) throw Error(`${shell} names no files.`);
  const expected = [
    ...(shell
      ? [
          ['/', 200, files[0]],
          [`/${files[0]}`, 200, ''],
        ]
      : []),
    ...pages,
    ...(shell === 'dist/demo/index.html' || shell === 'dist/web/index.html'
      ? webChecks(shell)
      : []),
  ];
  let wrong;
  for (let attempt = 1; attempt <= 12; attempt++) {
    if (attempt > 1) await wait(10_000);
    wrong = [];
    for (const [path, status, words] of expected) {
      try {
        const answer = await fetch(origin + path, {
          headers: { 'Cache-Control': 'no-cache' },
          signal: AbortSignal.timeout(20_000),
        });
        const text = await answer.text();
        if (answer.status !== status) wrong.push(`${path} answers ${answer.status}`);
        else if (!text.includes(words)) wrong.push(`${path} lacks ${words}`);
      } catch (error) {
        wrong.push(`${path}: ${error.cause?.code ?? error.message}`);
      }
    }
    if (!wrong.length) return;
  }
  throw Error(`${origin} is not right: ${wrong.join(', ')}.`);
}

// The manual release command and the automatic builds enforce the same inventory.
const products = checkApps();
const failed = [];
const built = new Set();
for (const [name, target] of Object.entries(targets)) {
  const named = positionals.includes(name);
  if (allowed && !allowed.has(name)) continue;
  if (!named && (positionals.length || (!request && !values.plan && target.guard))) continue;
  if (values.but.includes(name) || (values.only.length && !values.only.includes(name))) continue;
  try {
    const before = live(target);
    const { older, files } = since(before.commit);
    if (older) {
      console.log(`${name}: ${before.commit.slice(0, 7)} is live and newer.`);
      continue;
    }
    if (!named && files && !affects(target, files)) {
      console.log(`${name}: nothing new since ${before.commit.slice(0, 7)}.`);
      continue;
    }
    const from = before.commit?.slice(0, 7) ?? before.version ?? 'nothing';
    console.log(`${name}: ${from} → ${commit.slice(0, 7)}`);
    if (values.plan) continue;

    if (target.shell?.startsWith('dist/')) {
      const blocked = products.filter((item) => item.policy.web !== 'ready');
      if (blocked.length)
        throw Error('Web apps in development: ' + blocked.map((item) => item.id).join(', '));
    }
    if (target.guard === 'apple' && !request?.id && !process.env.TUPA_REVIEW_RUN)
      throw Error('A fresh protected Apple review check is required.');
    if (target.guard === 'recovery' && failed.includes('sandbox'))
      throw Error('Sandbox failed. Leaving My untouched.');
    if (target.build && !built.has(target.shell)) show({}, target.build);
    built.add(target.shell);
    if (request && capture('git', 'ls-remote', 'origin', 'refs/heads/live').split('\t')[0] !== head)
      throw Error('Superseded release request.');
    if (target.guard === 'apple') {
      const proof = request ?? {
        id: Number(process.env.TUPA_REVIEW_RUN),
        request: process.env.TUPA_REVIEW_REQUEST,
      };
      if (!(await canDeployReview(proof)))
        throw Error('Review frozen. No current clearance from Apple.');
    }
    if (target.guard === 'recovery') {
      if (!before.version) throw Error('My has no rollback version.');
      const response = await fetch(targets.sandbox.origin + '/health', {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok || (await response.json()).service !== 'tupa-cloud')
        throw Error('Sandbox is unavailable.');
      protectMy((...args) => JSON.parse(capture(wrangler, ...args)));
    }
    show({ ...target.env, TUPA_ORIGIN: target.origin, TUPA_RELEASE_COMMIT: commit }, [
      process.execPath,
      ...target.run,
    ]);
    try {
      await check(target);
    } catch (error) {
      if (!before.version) throw error;
      const current = live(target);
      if (current.commit !== commit || current.version === before.version)
        throw Error(error.message + ' No matching new deployment to roll back.');
      // The database keeps its new columns. They are only ever added, so the older version can live
      // with them.
      const message = `Went back from ${commit.slice(0, 7)}`;
      show({}, [
        ...[wrangler, 'rollback', before.version],
        ...['--name', target.worker, '--message', message, '--yes'],
      ]);
      throw Error(`${error.message} The version before is back.`, { cause: error });
    }
    console.log(`${name}: ${target.origin} shows ${commit.slice(0, 7)}.`);
  } catch (error) {
    failed.push(name);
    console.error(`${name}: ${error.message}`);
  }
}
if (failed.length) {
  console.error(`Not released: ${failed.join(', ')}`);
  process.exitCode = 1;
}
