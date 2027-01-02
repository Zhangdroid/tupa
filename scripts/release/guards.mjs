import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const queryTag = 'review-query-v1';
export const queryCommit = '7fd771f6d4d72ba1d50b998c95ca1a016de7aace';
const repo = 'https://api.github.com/repos/Zhangdroid/tupa';

// A verdict must come from the immutable reader for this deployment. Skipped steps,
// errors, old runs and other workflows with a similar job name never count as clearance.
export function clear(run, job, request, now = Date.now()) {
  const step = job?.steps?.find((item) => item.name === 'Review server available');
  const age = now - Date.parse(step?.completed_at);
  return (
    run.event === 'workflow_dispatch' &&
    run.path === '.github/workflows/review-query.yml' &&
    run.display_title === 'Review check ' + request &&
    run.head_branch === queryTag &&
    run.head_sha === queryCommit &&
    run.conclusion === 'success' &&
    job?.head_sha === queryCommit &&
    job.name === 'Read Apple review state' &&
    job.conclusion === 'success' &&
    step?.conclusion === 'success' &&
    age >= 0 &&
    age < 15 * 60_000
  );
}

export async function github(path, body) {
  const token = process.env.GH_TOKEN;
  const answer = await fetch(repo + path, {
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
    },
    signal: AbortSignal.timeout(15000),
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
  });
  if (!answer.ok) throw Error('GitHub answered ' + answer.status + ' at ' + path);
  return answer.json();
}

export async function canDeployReview(proof, ask = github) {
  if (!Number.isSafeInteger(proof?.id) || !proof.request) return false;
  const path = '/actions/runs/' + proof.id;
  const run = await ask(path);
  const { jobs } = await ask(path + '/jobs');
  if (jobs.length !== 1 || !clear(run, jobs[0], proof.request)) return false;
  // A submission may have started since the reader checked Apple.
  const { workflow_runs: releases } = await ask('/actions/workflows/iphone.yml/runs?per_page=10');
  return !releases.some(
    (item) =>
      item.status !== 'completed' || Date.parse(item.updated_at) >= Date.parse(run.created_at),
  );
}

// Any edit requires fresh review. Only these exact migration contents are approved.
const reviewed = new Map([
  // Only new changes receive a side-table mark. Existing changes are untouched.
  ['0044_change_marks.sql', 'b0adcb39ed549dcd5d6576beb1be6e1c074c88c32d03fae6cd4750e8f3752eca'],
  // Creates an empty table. ON DELETE CASCADE removes only steps of a finished job.
  ['0046_background_steps.sql', 'b3afdec688dcafad22979380355c8774a76b84a98e932242f677d96755c72fd7'],
  // Only newly inserted large blobs receive block receipts. No existing rows change.
  ['0047_media.sql', 'db8271865928baaa727a9fe77f7ce0999e5e52dc551f941284181eafb2ad095d'],
  // Adds empty tables. Cascades remove only copy metadata for a deleted owner or zone.
  ['0048_copies.sql', 'a6e21234dae869ebbabb3ad516f6026c5a2d5ea041f87911ed81d00c7097567d'],
]);

// Auto-apply only additive migrations. Anything requiring data rewrites stays with
// an operator. Existing migrations must still match the D1 ledger, in order.
export function checkMigrations(applied, files) {
  const names = Object.keys(files).sort();
  if (!applied?.length || applied.some((name, i) => name !== names[i]))
    throw Error('The D1 migration history differs from the repository.');
  for (const name of names.slice(applied.length)) {
    if (reviewed.has(name)) {
      if (createHash('sha256').update(files[name]).digest('hex') !== reviewed.get(name))
        throw Error('Reviewed migration changed: ' + name);
      continue;
    }
    const statements = files[name]
      .replace(/--[^\n]*/g, '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      !statements.length ||
      statements.some(
        (sql) =>
          !/^(CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s|ALTER\s+TABLE\s+\w+\s+ADD\s+COLUMN\s)/i.test(
            sql,
          ) ||
          /\b(?:DROP|DELETE|UPDATE|REPLACE|RENAME|TRIGGER|INSERT|ATTACH|DETACH|PRAGMA)\b/i.test(
            sql,
          ),
      )
    )
      throw Error('Review this migration before deploying My: ' + name);
  }
}

export function protectMy(run, folder = 'server/storage/migrations') {
  const db = 'tupa-cloud-dev';
  const files = Object.fromEntries(
    readdirSync(folder)
      .filter((file) => file.endsWith('.sql'))
      .map((file) => [file, readFileSync(join(folder, file), 'utf8')]),
  );
  const [result] = run(
    'd1',
    'execute',
    db,
    '--remote',
    '--command',
    'SELECT name FROM d1_migrations ORDER BY id',
    '--json',
  );
  checkMigrations(
    result.results.map((row) => row.name),
    files,
  );
  const { bookmark } = run('d1', 'time-travel', 'info', db, '--json');
  if (typeof bookmark !== 'string' || !bookmark.trim()) throw Error('No D1 recovery point for My.');
  // The bookmark is useful to the operator, never to a public GitHub Actions log.
  console.log(
    'My D1 recovery point before migration at ' + new Date().toISOString() + ': ' + bookmark,
  );
}
