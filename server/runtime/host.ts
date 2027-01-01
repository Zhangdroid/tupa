import { isAbsolute, join } from 'node:path';
import { lstat, readFile, statfs } from 'node:fs/promises';
import { emptyBackupReport, type BackupCommand } from '@tupa/schemas/backups';
import { report, requestJob } from './backup-state';
import type { Host } from '../core/platform';

/** A server on a machine of its own. `TUPA_PLACE` names the kind of place, such as `aws`. */
export function machine(root: string, place = 'local', status?: string, control = false): Host {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(place)) throw Error('invalid_place');
  return {
    place,
    async backups() {
      return status ? report(status, control) : emptyBackupReport('unconfigured');
    },
    ...(control &&
      status && { requestBackup: async (command: BackupCommand) => requestJob(status, command) }),
    async receipt(name) {
      if (!status) return undefined;
      if (!isAbsolute(status)) throw Error('invalid_status_directory');
      const dir = await lstat(status);
      if (!dir.isDirectory() || (process.platform !== 'win32' && dir.mode & 0o077))
        throw Error('invalid_status_directory');
      const file = join(status, name + '.json');
      try {
        const info = await lstat(file);
        if (!info.isFile() || info.size > 1024) throw Error('invalid_receipt');
        return JSON.parse(await readFile(file, 'utf8')) as unknown;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      }
    },
    async disk() {
      const { bavail, blocks, bsize } = await statfs(root);
      return { free: bavail * bsize, total: blocks * bsize };
    },
  };
}
