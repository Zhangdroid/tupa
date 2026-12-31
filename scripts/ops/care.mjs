// Operator-only. Home reads receipts but cannot start a restore, see credentials or choose a path.
import { execFile } from 'node:child_process';
import { lstat, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { rehearsalReport } from './rehearse.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('./vault.mjs', import.meta.url));
const [action, ...args] = process.argv.slice(2);
const dir = process.env.TUPA_RECOVERY_STATUS;
const drill = action === 'drill';
const save = ['save', 'save-s3', 'save-d1'].includes(action);
const restore = action === 'restore' || action === 'restore-s3';
process.umask(0o077);

async function vault() {
  const { stdout } = await execute(process.execPath, [cli, action, ...args], {
    maxBuffer: 1024 * 1024,
  });
  return JSON.parse(stdout);
}

async function run() {
  if (restore && args.length === 2) return vault();
  if (!((save && args.length === 1) || (drill && !args.length))) throw Error();
  if (!dir || !isAbsolute(dir)) throw Error();
  const stat = await lstat(dir);
  if (!stat.isDirectory() || (process.platform !== 'win32' && stat.mode & 0o077)) throw Error();
  const root = await realpath(dir);
  let unavailable = false;
  for (const parent of [
    save && action !== 'save-d1' ? args[0] : process.env.TUPA_DATA,
    process.env.RESTIC_REPOSITORY,
  ]) {
    if (!parent || !isAbsolute(parent)) continue;
    const resolved = await realpath(parent).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (resolved === null) {
      unavailable = true;
      continue;
    }
    const path = relative(resolved, root);
    if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) throw Error();
  }
  const target = join(root, drill ? 'drill.json' : 'backup.json');
  let previous = null;
  try {
    const value = JSON.parse(await readFile(target, 'utf8')).success;
    if (Number.isSafeInteger(value) && value > 0 && value <= Date.now()) previous = value;
  } catch (error) {
    if (error.code !== 'ENOENT') throw Error();
  }
  const started = Date.now();
  const record = async (state) => {
    const temp = target + '.' + crypto.randomUUID();
    await writeFile(
      temp,
      JSON.stringify({ state, started, success: state === 'verified' ? started : previous }),
      { flag: 'wx', mode: 0o600, flush: true },
    );
    await rename(temp, target);
  };
  if (unavailable) {
    await record('failed');
    throw Error();
  }
  await record('running');
  try {
    const result = drill
      ? await rehearsalReport([
          '--vault-latest',
          '--max-age-hours',
          process.env.TUPA_MAX_BACKUP_AGE_HOURS ?? '36',
        ])
      : await vault();
    if (drill ? !result.ok : !result.snapshot) throw Error();
    await record('verified');
    return result;
  } catch {
    await record('failed');
    throw Error();
  }
}

try {
  console.log(JSON.stringify(await run()));
} catch {
  console.error(
    'Recovery job failed. Check the private status directory, repository and installation. See docs/operate/recovery.md.',
  );
  process.exitCode = 1;
}
