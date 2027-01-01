// The live branch can skip intermediate commits. Only the Report job which advanced it for this
// exact revision is evidence. Films and publishing the report may still fail independently.
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

async function read(path) {
  const response = await fetch(
    'https://api.github.com/repos/' + process.env.GITHUB_REPOSITORY + path,
    {
      headers: { authorization: 'Bearer ' + process.env.GH_TOKEN },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw Error('Cannot verify the Report run: GitHub answered ' + response.status);
  return response.json();
}

export async function checked(commit, ask = read) {
  const { workflow_runs: runs } = await ask(
    '/actions/workflows/report.yml/runs?branch=main&head_sha=' + commit,
  );
  const run = runs.find(
    (item) =>
      item.head_sha === commit &&
      item.head_branch === 'main' &&
      ['push', 'schedule', 'workflow_dispatch'].includes(item.event),
  );
  if (!run) return false;
  const { jobs } = await ask('/actions/runs/' + run.id + '/jobs?per_page=100');
  const job = jobs.find((item) => item.name === 'Release what passed' && item.head_sha === commit);
  if (job?.conclusion === 'success') return true;
  if (run.status === 'completed' || job?.conclusion)
    throw Error(
      `No successful release check for ${commit}: ${run.html_url}. Use a checked commit of main or rerun Report.`,
    );
  return false;
}

export async function waitForChecks() {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  console.log('Waiting for Report on main at ' + commit);
  for (let minute = 0; minute < 75; minute++) {
    if (await checked(commit)) return;
    await sleep(60_000);
  }
  throw Error('No successful release check for ' + commit + '. Run Report on main and retry.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await waitForChecks();
