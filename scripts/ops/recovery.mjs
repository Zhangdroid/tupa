import { backupD1 } from './recovery-d1.mjs';
import { backupRemote, restoreObjects } from './recovery-store.mjs';
import { backup, restore, upgrade, verify } from './recovery-core.mjs';

const [operation, source, destination, ...extra] = process.argv.slice(2);
const run = new Map(
  Object.entries({
    backup,
    restore,
    upgrade,
    verify,
    'backup-d1': backupD1,
    'backup-s3': backupRemote,
    'restore-s3': restoreObjects,
  }),
).get(operation);
if (
  !run ||
  !source ||
  (operation === 'verify' ? destination !== undefined : !destination) ||
  extra.length
) {
  console.error(
    'Usage: node scripts/ops/recovery.mjs backup|restore|backup-s3|restore-s3|upgrade SOURCE NEW_DIRECTORY or backup-d1 DATABASE_ID NEW_DIRECTORY or verify ARCHIVE',
  );
  process.exitCode = 2;
} else {
  try {
    const result = await run(source, destination);
    console.log(JSON.stringify({ operation, ...result }));
  } catch (error) {
    // Avoid printing paths, file contents, SQLite statements or manifest fragments.
    const reason = /^[a-z_]+$/.test(error.message) ? error.message : 'check_data_and_paths';
    console.error('Recovery failed (' + reason + '). See docs/operate/recovery.md.');
    process.exitCode = 1;
  }
}
