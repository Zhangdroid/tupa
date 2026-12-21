import { execFile } from 'node:child_process';
import { lstat, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { backup, restore, verify } from './recovery-core.mjs';
import { backupD1 } from './recovery-d1.mjs';
import { backupRemote, restoreObjects } from './recovery-store.mjs';

const execute = promisify(execFile);
const tag = 'tupa-installation-v1';
const fullId = /^[a-f0-9]{64}$/;
function requireValue(ok, code) {
  if (!ok) throw Error(code);
}
function outside(dir, path) {
  const distance = relative(dir, path);
  return isAbsolute(distance) || distance === '..' || distance.startsWith('..' + sep);
}

async function configuration(source) {
  const { RESTIC_REPOSITORY: repository, RESTIC_PASSWORD_FILE: password } = process.env;
  requireValue(
    repository &&
      password &&
      isAbsolute(password) &&
      !process.env.RESTIC_PASSWORD &&
      !process.env.RESTIC_PASSWORD_COMMAND &&
      !process.env.RESTIC_REPOSITORY_FILE,
    'invalid_configuration',
  );
  const secret = await lstat(password);
  requireValue(
    secret.isFile() &&
      secret.nlink === 1 &&
      secret.size > 0 &&
      (process.platform === 'win32' || !(secret.mode & 0o077)),
    'unsafe_password_file',
  );
  const canonical = await realpath(password);
  const local = isAbsolute(repository);
  requireValue(
    local || /^(s3|sftp|rest|b2|gs|azure|rclone):.+/.test(repository),
    'invalid_repository',
  );
  const directory = local ? await realpath(repository) : undefined;
  if (directory) requireValue(outside(directory, canonical), 'password_in_repository');
  if (source) {
    const data = await realpath(source);
    requireValue(
      outside(data, canonical) && outside(data, await realpath(tmpdir())),
      'unsafe_staging',
    );
    if (directory) requireValue(outside(data, directory) && outside(directory, data), 'overlap');
  }
}

async function restic(cwd, ...args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => !k.startsWith('TUPA_') && k !== 'CLOUDFLARE_API_TOKEN',
    ),
  );
  try {
    const { stdout } = await execute('restic', ['--no-cache', '--quiet', ...args], {
      cwd,
      env,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch {
    // Never surface stderr, repository names, command lines or partial success.
    throw Error('restic_failed');
  }
}

async function snapshots(root) {
  const list = JSON.parse(await restic(root, 'snapshots', '--json', '--tag', tag));
  requireValue(Array.isArray(list), 'invalid_snapshot_list');
  return list
    .filter((row) => row.tags?.includes(tag) && fullId.test(row.id))
    .map(({ id, time }) => ({ id, time }))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

async function run(root, operation, source, destination) {
  const archive = join(root, 'archive');
  const copy = join(root, 'copy');
  const saving = new Map([
    ['save', backup],
    ['save-s3', backupRemote],
    ['save-d1', backupD1],
  ]).get(operation);
  const restoring = operation === 'restore' || operation === 'restore-s3';
  requireValue(
    (saving || restoring || operation === 'verify' || operation === 'list') &&
      (operation === 'list' ? source === undefined : !!source) &&
      (restoring ? !!destination : destination === undefined),
    'invalid_arguments',
  );
  await configuration(saving && saving !== backupD1 ? source : undefined);
  if (operation === 'list') return { items: await snapshots(root) };
  let snapshot = source;
  if (saving) {
    await saving(source, archive);
    const output = await restic(archive, 'backup', '--json', '--tag', tag, '.');
    const summary = JSON.parse(output.trim().split('\n').at(-1));
    requireValue(
      summary.message_type === 'summary' && /^[a-f0-9]{8,64}$/.test(summary.snapshot_id),
      'missing_snapshot',
    );
    const matching = (await snapshots(root)).filter((row) =>
      row.id.startsWith(summary.snapshot_id),
    );
    requireValue(matching.length === 1, 'ambiguous_snapshot');
    snapshot = matching[0].id;
  } else {
    requireValue(
      fullId.test(snapshot) && (await snapshots(root)).some((row) => row.id === snapshot),
      'unknown_snapshot',
    );
  }
  await restic(root, 'restore', snapshot, '--target', copy, '--verify');
  const result = restoring
    ? await (operation === 'restore' ? restore : restoreObjects)(copy, destination)
    : await verify(copy);
  return { snapshot, ...result };
}

try {
  process.umask(0o077);
  requireValue(process.argv.length <= 5, 'invalid_arguments');
  const root = await mkdtemp(join(tmpdir(), 'tupa-vault-'));
  try {
    const result = await run(root, ...process.argv.slice(2));
    console.log(JSON.stringify(result));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
} catch (error) {
  const reason = /^[a-z_]+$/.test(error.message) ? error.message : 'check_configuration_and_data';
  console.error('Vault failed (' + reason + '). See docs/operate/recovery.md.');
  process.exitCode = 1;
}
