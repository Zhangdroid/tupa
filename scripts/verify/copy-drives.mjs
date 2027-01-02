// Exercise real rclone configuration, encryption and serve restic over stdio without a cloud account.
// Redirect only the transport to disposable directories. Never use credentials from the host.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chmod, mkdir, realpath, writeFile } from 'node:fs/promises';
import { join, delimiter } from 'node:path';
import assert from 'node:assert/strict';
import { driveSettings } from '../ops/copy-drives.mjs';

export async function testDrive(vars, directory, type) {
  const bin = directory + '-bin';
  const file = directory + '.conf';
  const transport = directory + '.local';
  const pass = 'fixture-only';
  await mkdir(bin, { mode: 0o700 });
  const execute = promisify(execFile);
  async function configure(options) {
    await writeFile(file, '[fixture]\n' + options + '\n', { mode: 0o600 });
    await execute('rclone', ['config', 'encryption', 'set', '--password-command', 'echo ' + pass], {
      env: { HOME: vars.HOME, PATH: vars.PATH, RCLONE_CONFIG: file },
    });
    await chmod(file, 0o600);
  }
  await writeFile(transport, '[fixture]\ntype = alias\nremote = ' + directory + '\n', {
    mode: 0o600,
  });
  const drive = {
    ...vars,
    RESTIC_REPOSITORY: 'rclone:fixture:Tupa/copies',
    RCLONE_CONFIG: file,
    RCLONE_CONFIG_PASS: pass,
  };
  await writeFile(file, '[fixture]\ntype = ' + type + '\n', { mode: 0o600 });
  await assert.rejects(driveSettings(drive), /drive_unavailable/);
  await assert.rejects(
    driveSettings({ ...drive, TUPA_DATA: vars.HOME }),
    /invalid_drive_configuration/,
  );
  if (type === 'iclouddrive') {
    await configure('type = iclouddrive\nservice = photos');
    await assert.rejects(driveSettings(drive), /invalid_drive_configuration/);
  }
  await configure('type = ' + type);
  await assert.rejects(
    driveSettings({ ...drive, RCLONE_CONFIG_PASS: 'wrong' }),
    /drive_unavailable/,
  );
  await assert.rejects(driveSettings({ ...drive, RESTIC_REPOSITORY: 'rclone:fixture:../other' }));
  await chmod(file, 0o644);
  await assert.rejects(driveSettings(drive), /invalid_drive_configuration/);
  await chmod(file, 0o600);
  await writeFile(
    join(bin, 'rclone'),
    `#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const env = process.env;
if (env.TUPA_COPY_TOKEN || env.AWS_SECRET_ACCESS_KEY || env.RCLONE_CONFIG !== ${JSON.stringify(await realpath(file))}) process.exit(2);
env.PATH = ${JSON.stringify(vars.PATH)};
if (args[0] === 'serve' && args[1] === 'restic') {
  env.RCLONE_CONFIG = ${JSON.stringify(transport)};
  delete env.RCLONE_CONFIG_PASS;
} else if (!['config', 'listremotes'].includes(args[0])) process.exit(2);
process.exit(spawnSync('rclone', args, { env, stdio: 'inherit' }).status ?? 2);
`,
    { mode: 0o700 },
  );
  return { ...drive, PATH: bin + delimiter + vars.PATH, AWS_SECRET_ACCESS_KEY: 'must-not-pass' };
}
