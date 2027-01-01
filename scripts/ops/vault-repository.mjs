import { execFile } from 'node:child_process';
import { lstat, realpath, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';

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

export async function repository(env, source, uploadKiB = 0) {
  const { RESTIC_REPOSITORY: repository, RESTIC_PASSWORD_FILE: password } = env;
  requireValue(
    repository &&
      password &&
      isAbsolute(password) &&
      !env.RESTIC_PASSWORD &&
      !env.RESTIC_PASSWORD_COMMAND &&
      !env.RESTIC_REPOSITORY_FILE,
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

  async function restic(cwd, ...args) {
    const clean = Object.fromEntries(
      Object.entries(env).filter(([k]) => !k.startsWith('TUPA_') && k !== 'CLOUDFLARE_API_TOKEN'),
    );
    try {
      const { stdout } = await execute(
        'restic',
        [
          '--no-cache',
          '--quiet',
          ...(uploadKiB ? ['--limit-upload', String(uploadKiB)] : []),
          ...args,
        ],
        {
          cwd,
          env: clean,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        },
      );
      return stdout;
    } catch {
      // stderr may include locations or secrets.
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

  async function save(archive) {
    const output = await restic(archive, 'backup', '--json', '--tag', tag, '.');
    const summary = JSON.parse(output.trim().split('\n').at(-1));
    requireValue(
      summary.message_type === 'summary' && /^[a-f0-9]{8,64}$/.test(summary.snapshot_id),
      'missing_snapshot',
    );
    const matching = (await snapshots(archive)).filter((row) =>
      row.id.startsWith(summary.snapshot_id),
    );
    requireValue(matching.length === 1, 'ambiguous_snapshot');

    return matching[0].id;
  }
  async function extract(root, snapshot, original) {
    requireValue(
      fullId.test(snapshot) && (await snapshots(root)).some((row) => row.id === snapshot),
      'unknown_snapshot',
    );
    const copy = join(root, 'copy');
    await restic(root, 'restore', snapshot, '--target', copy, '--verify');
    if (original) {
      const manifest = await readFile(join(original, 'manifest.json'));
      requireValue(
        manifest.equals(await readFile(join(copy, 'manifest.json'))),
        'archive_mismatch',
      );
    }
    return copy;
  }
  return {
    save,
    extract,
    snapshots,
    init: () => restic(tmpdir(), 'init'),
    check: async () => {
      const config = JSON.parse(await restic(tmpdir(), 'cat', 'config'));
      requireValue(fullId.test(config.id), 'invalid_repository');
      return config.id;
    },
  };
}
