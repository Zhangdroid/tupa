// The drive login stays on the runner. Only a provider name and a repository ID go to Tupa.
import { execFile } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const location = /^rclone:([a-zA-Z][a-zA-Z0-9_-]*):[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/;

function requireDrive(ok) {
  if (!ok) throw Error('invalid_drive_configuration');
}

export async function driveSettings(env) {
  const remote = location.exec(env.RESTIC_REPOSITORY)?.[1];
  const file = env.RCLONE_CONFIG;
  requireDrive(remote && file && isAbsolute(file) && env.RCLONE_CONFIG_PASS);
  const stat = await lstat(file);
  requireDrive(
    stat.isFile() &&
      stat.nlink === 1 &&
      (process.platform === 'win32' || (stat.uid === process.getuid() && !(stat.mode & 0o077))),
  );
  const path = await realpath(file);
  requireDrive(path !== (await realpath(env.RESTIC_PASSWORD_FILE)));
  if (env.TUPA_DATA) {
    const distance = relative(await realpath(env.TUPA_DATA), path);
    requireDrive(isAbsolute(distance) || distance === '..' || distance.startsWith('..' + sep));
  }
  const settings = {
    RCLONE_CONFIG: path,
    RCLONE_CONFIG_PASS: env.RCLONE_CONFIG_PASS,
    RCLONE_ASK_PASSWORD: 'false',
  };
  async function inspect(...args) {
    try {
      const { stdout } = await execute('rclone', args, {
        env: { PATH: env.PATH, HOME: env.HOME, TMPDIR: env.TMPDIR, ...settings },
        timeout: 30000,
        windowsHide: true,
      });
      return stdout;
    } catch {
      // Neither OAuth diagnostics nor config details belong in the timer log.
      throw Error('drive_unavailable');
    }
  }
  await inspect('config', 'encryption', 'check');
  const entries = JSON.parse(await inspect('listremotes', '--json'));
  const [entry] = entries;
  requireDrive(entries.length === 1 && entry.source === 'file' && entry.name === remote);
  if (entry.type === 'drive') return { kind: 'google-drive', settings };
  requireDrive(entry.type === 'iclouddrive');
  // The same backend also has a read-only Photos service.
  const redacted = await inspect('config', 'redacted', remote);
  const service = /^service\s*=\s*(.*)$/im.exec(redacted)?.[1].trim();
  requireDrive(!service || service === 'drive');
  return { kind: 'icloud-drive', settings };
}
