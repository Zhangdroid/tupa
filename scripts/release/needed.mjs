// Retry pending installations even if nobody has pushed since Apple finished.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { affects, targets } from './targets.mjs';

async function behind(target) {
  try {
    const response = await fetch(target.origin + '/web-apps.json', {
      signal: AbortSignal.timeout(10000),
      cache: 'no-store',
    });
    if (!response.ok) return true;
    const commit = / ([a-f0-9]{8,40})$/.exec((await response.json()).version)?.[1];
    if (!commit) return true;
    const changes = execFileSync('git', ['diff', '--no-renames', '--name-only', commit, 'HEAD'], {
      encoding: 'utf8',
    });
    return affects(target, changes.split('\n'));
  } catch {
    return true;
  }
}

const needed =
  process.env.GITHUB_EVENT_NAME !== 'schedule' ||
  (await Promise.all([targets.demo, targets.sandbox, targets.my, targets.review].map(behind))).some(
    Boolean,
  );
appendFileSync(process.env.GITHUB_OUTPUT, 'needed=' + needed + '\n');
