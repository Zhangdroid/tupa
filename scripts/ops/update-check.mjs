import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { rehearsalReport } from './rehearse.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sha = /^[0-9a-f]{40}$/;
const folder = 'server/storage/migrations';
function git(cwd, ...args) {
  return execFileSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 15000,
    env: {
      PATH: process.env.PATH,
      GIT_NO_LAZY_FETCH: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  }).trimEnd();
}
function manifest(cwd, commit) {
  const lines = git(cwd, 'ls-tree', '-r', commit, '--', folder).split('\n');
  for (const [i, line] of lines.entries()) {
    const entry =
      /^100644 blob [0-9a-f]{40}\tserver\/storage\/migrations\/(\d{4})_[a-z0-9_]+\.sql$/.exec(line);
    if (!entry || Number(entry[1]) !== i + 1) throw Error('invalid_migrations');
  }
  return lines;
}

export function compareRelease(cwd, installed) {
  if (!sha.test(installed)) throw Error('invalid_revision');
  const candidate = git(cwd, 'rev-parse', '--verify', 'HEAD');
  if (!sha.test(candidate) || git(cwd, 'cat-file', '-t', installed) !== 'commit')
    throw Error('invalid_history');
  if (git(cwd, 'merge-base', installed, candidate) !== installed) throw Error('not_forward');
  const before = manifest(cwd, installed);
  const after = manifest(cwd, candidate);
  if (before.some((line, i) => line !== after[i])) throw Error('rewritten_migrations');
  const changed = git(
    cwd,
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--name-only',
    '-z',
    installed,
    candidate,
    '--',
  ).split('\0');
  return {
    installed,
    candidate,
    updateAvailable: candidate !== installed,
    addedMigrations: after.length - before.length,
    dependenciesChanged: changed.some((path) =>
      /(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.nvmrc)$/.test(path),
    ),
    contractChanged: changed.some((path) => path.startsWith('conformance/v1/')),
  };
}

export async function updateCheck(args) {
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: { installed: { type: 'string' }, archive: { type: 'string' } },
  });
  if (
    tokens.length !== new Set(tokens.map((t) => t.name)).size ||
    !sha.test(values.installed) ||
    values.archive === ''
  )
    throw Error('invalid_options');
  const report = { version: 1, ok: false };
  try {
    Object.assign(report, compareRelease(root, values.installed));
    if (
      git(root, 'status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none') ||
      git(root, 'ls-files', '--others', '--ignored', '--exclude-standard', '--', folder)
    )
      throw Error('dirty_checkout');
    if (values.archive) {
      report.rehearsal = await rehearsalReport(['--archive', values.archive]);
      if (!report.rehearsal.ok) throw Error('rehearsal_failed');
    }
    if (git(root, 'rev-parse', 'HEAD') !== report.candidate) throw Error('checkout_changed');
    report.ok = true;
  } catch (error) {
    const known = [
      'not_forward',
      'rewritten_migrations',
      'invalid_migrations',
      'dirty_checkout',
      'rehearsal_failed',
      'checkout_changed',
    ];
    report.issue = known.includes(error.message) ? error.message : 'history_unavailable';
  }
  return report;
}
