// Retry pending installations even if nobody has pushed since Apple finished.
import { appendFileSync } from 'node:fs';
import { targets } from './targets.mjs';
import { revision, sites } from './status.mjs';

async function behind(target) {
  try {
    const response = await fetch(target.origin + '/web-apps.json', {
      signal: AbortSignal.timeout(10000),
      cache: 'no-store',
    });
    if (!response.ok) return true;
    return !['current', 'unchanged'].includes(revision(target, (await response.json()).version));
  } catch {
    return true;
  }
}

const needed =
  process.env.GITHUB_EVENT_NAME !== 'schedule' ||
  (await Promise.all(sites.map((name) => behind(targets[name])))).some(Boolean);
appendFileSync(process.env.GITHUB_OUTPUT, 'needed=' + needed + '\n');
