// Decides for the workflow Report what a push to main has to check, and on how many computers. It writes
// its answers where GitHub Actions reads them: `since`, `checks` and `films`.
//
//   node scripts/verify/plan.mjs            in the workflow
//   node scripts/verify/plan.mjs <commit>   what a change since then would start
//   node scripts/verify/plan.mjs --site     whether the website changed since it last went out
import { spawnSync } from 'node:child_process';
import { appendFileSync, globSync } from 'node:fs';
import { sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { baseOf, readRuns } from '../ops/main-status.mjs';
import { affected, changedSince, describe } from './affected.mjs';

/** The flows of these apps, such as `trip/new-trip`. Those of the template have no film. */
export const flowsOf = (apps) =>
  apps
    .flatMap((app) => globSync(`apps/${app}/flows/*.yaml`))
    .map((path) =>
      path
        .split(sep)
        .join('/')
        .replace(/^apps\/(.+)\/flows\/(.+)\.yaml$/, '$1/$2'),
    )
    .toSorted();

/** As many computers as it takes to end in time, and none for nothing. */
const share = (name, count, each, most) => {
  const of = Math.min(most, Math.ceil(count / each));
  return Array.from({ length: of }, (_, at) => `${name}:${at + 1}/${of}`);
};
export const partsOf = ({ web, demo, site, dev }) => ({
  // One computer opens the pages of two apps in a quarter of an hour.
  checks: ['code', ...share('pages', Math.max(demo.length, site || dev ? 1 : 0), 2, 10)],
  films: share('films', flowsOf(web).length, 11, 12),
});

/** The branch of the website, or the one of all sites while that is ahead or the only one. */
const siteBase = () => {
  const known = ['origin/live-site', 'origin/live'].filter(
    (ref) => spawnSync('git', ['rev-parse', '--verify', '--quiet', ref]).status === 0,
  );
  return known.find((ref) =>
    known.every(
      (other) => spawnSync('git', ['merge-base', '--is-ancestor', other, ref]).status === 0,
    ),
  );
};

const isAsked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isAsked && process.argv[2] === '--site') {
  const since = siteBase();
  const changed = affected(since && changedSince(since)).site;
  console.log(`changed=${changed}, compared with ${since ?? 'nothing'}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
} else if (isAsked) {
  let since = process.argv[2];
  // At night and by hand everything runs.
  if (!since && process.env.GITHUB_EVENT_NAME === 'push') since = baseOf(await readRuns());
  const isBefore = () =>
    spawnSync('git', ['merge-base', '--is-ancestor', since, 'HEAD']).status === 0;
  if (since && !isBefore()) since = undefined;
  const parts = affected(since && changedSince(since));
  const { checks, films } = partsOf(parts);
  const answers = {
    since: since ?? '',
    checks: JSON.stringify(checks),
    films: JSON.stringify(films),
  };
  for (const [name, value] of Object.entries(answers)) {
    console.log(`${name}=${value}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
  const text = since
    ? `Compared with ${since}, the last commit that passed: ${describe(parts).join(', ') || 'format, lint and types only'}.`
    : 'Everything.';
  console.log(text);
  if (parts.unknown.length)
    console.log(`No rule in affected.mjs knows ${parts.unknown.join(', ')}.`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}
