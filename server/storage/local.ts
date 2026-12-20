import { connectStorage, type MetadataAdapter, type ObjectAdapter } from './contracts';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { readFile, writeFile, unlink, mkdir, rename } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { random, type DB, type Storage, type Arg } from '../core/platform';

export function sqliteDatabase(root: string, migrations: string): MetadataAdapter {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const sqlite = new DatabaseSync(join(root, 'cloud.sqlite'));
  sqlite.exec(
    'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY)',
  );
  function atomic(fn: () => void) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      fn();
      sqlite.exec('COMMIT');
    } catch (e) {
      sqlite.exec('ROLLBACK');
      throw e;
    }
  }
  try {
    // A failed release must not leave a partly migrated installation behind.
    atomic(() => {
      for (const name of readdirSync(migrations)
        .filter((n) => n.endsWith('.sql'))
        .sort()) {
        if (sqlite.prepare('SELECT 1 FROM migrations WHERE name=?').get(name)) continue;
        sqlite.exec(readFileSync(join(migrations, name), 'utf8'));
        sqlite.prepare('INSERT INTO migrations VALUES(?)').run(name);
      }
    });
  } catch (error) {
    sqlite.close();
    throw error;
  }
  const db: DB = {
    async all<T>(sql: string, ...args: Arg[]) {
      return sqlite.prepare(sql).all(...args) as T[];
    },
    async run(sql, ...args) {
      return Number(sqlite.prepare(sql).run(...args).changes);
    },
    async batch(statements) {
      atomic(() => {
        for (const [q, ...params] of statements) sqlite.prepare(q).run(...params);
      });
    },
  };
  return { protocol: 'tupa.sqlite.v1', db, close: () => sqlite.close() };
}
export function localFiles(root: string): ObjectAdapter {
  function path(key: string) {
    if (!/^(assets\/)?[a-f0-9-]{36}\/[a-f0-9]{64}(\/[a-f0-9]{64})?$/.test(key))
      throw Error('invalid_key');
    return join(root, 'files', key);
  }
  const storage: Storage = {
    async get(key) {
      try {
        return new Uint8Array(await readFile(path(key))).buffer;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async put(key, value) {
      const file = path(key),
        tmp = file + '.' + random();
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(tmp, new Uint8Array(value), { mode: 0o600 });
      await rename(tmp, file);
    },
    async delete(key) {
      try {
        await unlink(path(key));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    },
  };
  return { protocol: 'tupa.objects.v1', storage };
}
export function local(root: string, migrations: string) {
  return connectStorage(sqliteDatabase(root, migrations), localFiles(root));
}
