import sqlite, { type Database, type SqlValue } from '@sqlite.org/sqlite-wasm';
import { createApp } from '../../../../server/api/app';
import { services } from '../../../../server/core/extensions';
import type { Arg, MetadataAdapter, ObjectAdapter } from '../../../../server/storage/contracts';

/*
 * A real Tupa server that runs in the page: the same routes, permissions and database as on a machine,
 * with SQLite in memory. Nothing leaves the page, and closing it forgets everything.
 */

const migrations = import.meta.glob<string>('../../../../server/storage/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const metadata = (db: Database): MetadataAdapter => {
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of Object.keys(migrations).toSorted()) db.exec(migrations[name]!);
  const run = (sql: string, args: Arg[]) => {
    db.exec({ sql, bind: args });
    return db.changes();
  };
  return {
    protocol: 'tupa.sqlite.v1',
    name: 'SQLite',
    db: {
      all: async <T>(sql: string, ...args: Arg[]) =>
        db.exec({
          sql,
          bind: args as SqlValue[],
          rowMode: 'object',
          returnValue: 'resultRows',
        }) as T[],
      run: async (sql, ...args) => run(sql, args),
      batch: async (statements) => {
        db.transaction('IMMEDIATE', () => {
          for (const [sql, ...args] of statements) run(sql, args);
        });
      },
    },
  };
};

const objects = (): ObjectAdapter => {
  const files = new Map<string, ArrayBuffer>();
  return {
    protocol: 'tupa.objects.v1',
    name: 'Memory',
    storage: {
      get: async (key) => files.get(key)?.slice(0) ?? null,
      put: async (key, body) => void files.set(key, body.slice(0)),
      delete: async (key) => void files.delete(key),
    },
  };
};

export const ORIGIN = 'http://localhost:8787';

export const startServer = async () => {
  const { oo1 } = await sqlite();
  const store = services({}, { metadata: () => metadata(new oo1.DB(':memory:')), objects });
  const app = createApp({
    ...store,
    origin: ORIGIN,
    registration: 'open',
    passwordIterations: 100_000,
    pepper: crypto.randomUUID(),
  });
  return (path: string, init?: RequestInit) => Promise.resolve(app.request(ORIGIN + path, init));
};
