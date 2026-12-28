// Says whether main is sound: the newest run of all checks on GitHub that ended, what failed in it, and
// the commits that came since everything last passed. Exits with 1 while main is broken.
//
//   pnpm main-status
//
// Everything it reads is public, so it needs no account.
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const REPOSITORY = 'repos/Zhangdroid/tupa';
const ask = promisify(execFile);
export const read = async (path) => {
  const response = await fetch(`https://api.github.com/${REPOSITORY}${path}`, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000),
  });
  if (response.ok) return response.json();
  // An address that asked too often waits an hour, unless GitHub's own tool is signed in.
  const answer = await ask('gh', ['api', REPOSITORY + path], { maxBuffer: 2 ** 26 }).catch(
    () => {},
  );
  if (!answer) throw Error(`GitHub answered ${response.status}. Try again later.`);
  return JSON.parse(answer.stdout);
};

/** The newest result, and the last run in which every check passed. Stopped runs say nothing. */
export const judge = (runs) => {
  const ended = runs.filter(({ conclusion }) => ['success', 'failure'].includes(conclusion));
  return { newest: ended[0], sound: ended.find(({ conclusion }) => conclusion === 'success') };
};

/** The newest run when it was stopped, such as by its time limit. It must not pass for a sound one. */
export const cutOff = ([newest]) => (newest?.conclusion === 'cancelled' ? newest : undefined);

/** When the run of everything was last due: 11:17 UTC, as in `report.yml`. */
const lastNight = (now) => {
  const due = new Date(now);
  due.setUTCHours(11, 17, 0, 0);
  if (due > now) due.setUTCDate(due.getUTCDate() - 1);
  return due;
};

/**
 * The commit that a push to main is compared with: the last one that passed. What failed since then is
 * checked again until it passes. When the run of everything failed at night, though each change before
 * had passed, the rules missed something, or it depends on the hour. Then everything runs until it is
 * mended, and there is no such commit.
 *
 * GitHub often leaves out what a workflow has planned for an hour. So what passed before the last night
 * does not count either, and the first push after it runs everything.
 */
export const baseOf = (runs, now = new Date()) => {
  const { sound } = judge(runs);
  if (sound && new Date(sound.created_at) < lastNight(now)) return;
  const later = sound ? runs.slice(0, runs.indexOf(sound)) : [];
  const whole = ({ conclusion, event }) => conclusion === 'failure' && event !== 'push';
  return later.some(whole) ? undefined : sound?.head_sha;
};

/** A commit in one line, with the session that wrote it when Claude did. */
export const describe = ({ sha, commit }) => {
  const [title] = commit.message.split('\n');
  const session = commit.message.match(/^Claude-Session: (\S+)$/m)?.[1];
  return `${sha.slice(0, 8)} ${commit.author.name}: ${title}${session ? `\n           ${session}` : ''}`;
};

export const readRuns = async () =>
  (await read('/actions/workflows/report.yml/runs?branch=main&status=completed&per_page=100'))
    .workflow_runs;

export const status = async () => {
  const runs = await readRuns();
  const { newest, sound } = judge(runs);
  if (!newest) return { sound: true, text: 'No run of main has ended yet.' };
  const at = `${newest.head_sha.slice(0, 8)}, ${newest.updated_at}`;
  const cut = cutOff(runs);
  const unknown = cut
    ? [
        '',
        `The checks of ${cut.head_sha.slice(0, 8)} were stopped before they ended, so nothing is known`,
        `about it. Start them again if no newer ones run: ${cut.html_url}`,
      ]
    : [];
  if (newest === sound)
    return { sound: true, text: [`main is sound (${at}).`, ...unknown].join('\n') };

  const { jobs } = await read(`/actions/runs/${newest.id}/jobs?per_page=50`);
  const failed = [];
  for (const { id, name, conclusion } of jobs) {
    if (conclusion !== 'failure') continue;
    // The checks name themselves, see changes.mjs. Any other job is named as a whole.
    const notes = (await read(`/check-runs/${id}/annotations`)).filter(({ title }) => title);
    if (!notes.length) failed.push(name);
    for (const { title, message } of notes) failed.push(`${title}\n${message}`);
  }
  const commits = sound
    ? (await read(`/compare/${sound.head_sha}...${newest.head_sha}`)).commits
    : [];
  const lines = [
    `main is broken (${at}). ${newest.html_url}`,
    '',
    'Failed:',
    ...failed.map((text) => `  ${text.replaceAll('\n', '\n    ')}`),
  ];
  if (commits.length)
    lines.push(
      '',
      `Since everything passed at ${sound.head_sha.slice(0, 8)}:`,
      ...commits.toReversed().map((commit) => `  ${describe(commit)}`),
    );
  return { sound: false, text: [...lines, ...unknown].join('\n') };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { sound, text } = await status();
  console.log(text);
  process.exitCode = sound ? 0 : 1;
}
