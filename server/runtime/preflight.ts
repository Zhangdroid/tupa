import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backup, verify } from '../../scripts/ops/recovery-core.mjs';

// Run before opening any writable storage or loading extensions. Operators
// must stop all previous writers before starting the new Node process.
export async function backupBeforeMigration(
  root: string,
  migrations: string,
  env: NodeJS.ProcessEnv,
) {
  if (!env.TUPA_BACKUP_DIR) return;
  if (env.TUPA_EXTENSION || (env.TUPA_OBJECTS && env.TUPA_OBJECTS !== 'default'))
    throw Error('backup_requires_local_storage');
  const directory = realpathSync(env.TUPA_BACKUP_DIR);
  const path = relative(realpathSync(root), directory);
  if (
    !statSync(directory).isDirectory() ||
    (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep))
  )
    throw Error('invalid_backup_directory');

  const file = join(root, 'cloud.sqlite');
  if (!existsSync(file)) return;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const applied = db.prepare('SELECT name FROM migrations ORDER BY name').all();
    const names = readdirSync(migrations)
      .filter((name) => name.endsWith('.sql'))
      .sort();
    if (applied.some((row, i) => row.name !== names[i])) throw Error('incompatible_migrations');
    if (names.length === applied.length) return;
  } finally {
    db.close();
  }

  const destination = join(directory, 'pre-migration-' + Date.now() + '-' + randomUUID());
  await backup(root, destination);
  await verify(destination);
  return destination;
}
