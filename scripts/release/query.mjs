// The caller can dispatch the reader, but has no access to Apple's credentials.
import { setTimeout as wait } from 'node:timers/promises';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { canDeployReview, github, queryTag } from './guards.mjs';

export async function query(request) {
  const { workflow_run_id: id } = await github('/actions/workflows/review-query.yml/dispatches', {
    ref: queryTag,
    inputs: { request },
    return_run_details: true,
  });
  if (!Number.isSafeInteger(id)) throw Error('No review query ID');
  console.log('Review query: https://github.com/Zhangdroid/tupa/actions/runs/' + id);
  for (let attempt = 0; attempt < 40; attempt++) {
    await wait(6000);
    const run = await github('/actions/runs/' + id);
    if (run.status !== 'completed') continue;
    if (run.conclusion !== 'success') throw Error('Could not query Apple.');
    return (await canDeployReview({ id, request })) ? id : 0;
  }
  throw Error('Timed out waiting for Apple review status.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const request = process.env.GITHUB_RUN_ID + '-' + process.env.GITHUB_RUN_ATTEMPT;
  const id = await query(request);
  if (!id) console.log('Review is frozen. Other deployments can continue.');
  appendFileSync(process.env.GITHUB_OUTPUT, 'proof=' + id + '\n');
}
