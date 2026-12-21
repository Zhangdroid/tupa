import { afterEach, expect, it } from 'vite-plus/test';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { restore } from '../../scripts/ops/recovery-core.mjs';
import { sqliteDatabase } from '../storage/local';
import { environment } from './environment';
import { backupBeforeMigration } from './preflight';

const migrations = fileURLToPath(new URL('../storage/migrations/', import.meta.url));
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function installation() {
  const root = mkdtempSync(join(tmpdir(), 'tupa-preflight-'));
  roots.push(root);
  const data = join(root, 'data');
  const directory = join(root, 'backups');
  const previous = join(root, 'previous');
  for (const dir of [data, directory, previous]) mkdirSync(dir);
  for (const name of readdirSync(migrations).filter((f) => f.endsWith('.sql') && f < '0008'))
    copyFileSync(join(migrations, name), join(previous, name));
  const config = join(root, 'config');
  writeFileSync(config, 'TUPA_BACKUP_DIR="' + directory + '"');
  return { data, directory, previous, env: environment(config, {}), root };
}

function versions(data: string) {
  const db = new DatabaseSync(join(data, 'cloud.sqlite'), { readOnly: true });
  try {
    return db
      .prepare('SELECT name FROM migrations ORDER BY name')
      .all()
      .map((row) => row.name);
  } finally {
    db.close();
  }
}

it('takes a restorable pre-migration snapshot only when an existing install needs one', async () => {
  const { root, data, previous, directory, env } = installation();
  await expect(backupBeforeMigration(data, migrations, env)).resolves.toBeUndefined();
  sqliteDatabase(data, previous).close?.();
  await expect(backupBeforeMigration(data, migrations, {})).resolves.toBeUndefined();
  const before = versions(data);
  const snapshot = await backupBeforeMigration(data, migrations, env);
  expect(snapshot).toBeTruthy();
  expect(versions(data)).toEqual(before);
  sqliteDatabase(data, migrations).close?.();
  expect(versions(data)).toContain('0008_app_grants.sql');
  await expect(backupBeforeMigration(data, migrations, env)).resolves.toBeUndefined();
  expect(readdirSync(directory)).toHaveLength(1);
  const copy = join(root, 'restored');
  await restore(snapshot!, copy);
  expect(versions(copy)).toEqual(before);
});

it('blocks migrations on unsafe backup settings or an invalid local snapshot', async () => {
  const { data, previous, directory, env } = installation();
  sqliteDatabase(data, previous).close?.();
  const before = versions(data);
  for (const unsupported of [{ TUPA_OBJECTS: 's3' }, { TUPA_EXTENSION: 'other' }]) {
    await expect(
      backupBeforeMigration(data, migrations, { ...env, ...unsupported }),
    ).rejects.toThrow('backup_requires_local_storage');
  }
  await expect(backupBeforeMigration(data, migrations, { TUPA_BACKUP_DIR: data })).rejects.toThrow(
    'invalid_backup_directory',
  );
  writeFileSync(join(data, 'cloud.sqlite-journal'), '');
  await expect(backupBeforeMigration(data, migrations, env)).rejects.toThrow('unclean_database');
  expect(readdirSync(directory)).toEqual([]);
  expect(versions(data)).toEqual(before);
});

it('rolls back every pending migration on startup failure and permits a clean retry', async () => {
  const { data, previous, env } = installation();
  sqliteDatabase(data, previous).close?.();
  const before = versions(data);
  await expect(backupBeforeMigration(data, previous, env)).resolves.toBeUndefined();
  writeFileSync(join(previous, '0008_probe.sql'), 'CREATE TABLE release_probe(id INTEGER);');
  const failing = join(previous, '0009_retry.sql');
  writeFileSync(failing, 'INSERT INTO missing_table VALUES(1);');
  expect(() => sqliteDatabase(data, previous)).toThrow();
  expect(versions(data)).toEqual(before);
  writeFileSync(failing, 'INSERT INTO release_probe VALUES(1);');
  sqliteDatabase(data, previous).close?.();
  expect(versions(data)).toEqual([...before, '0008_probe.sql', '0009_retry.sql']);
  await expect(backupBeforeMigration(data, migrations, env)).rejects.toThrow(
    'incompatible_migrations',
  );
});
