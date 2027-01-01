import sqlite, { type Database, type SqlValue } from '@sqlite.org/sqlite-wasm';
import { createApp } from '../../../server/api/app';
import { services } from '../../../server/core/extensions';
import type { Platform } from '../../../server/core/platform';
import type { OfflineSQLite } from '@tupa/sdk/offline';
import type { Arg, MetadataAdapter, ObjectAdapter } from '../../../server/storage/contracts';

/*
 * A real Tupa server that runs in a browser: the same routes, permissions and database as on a
 * machine, with SQLite in memory. Nothing leaves the browser. The developer site shows it in a page,
 * and the public demo runs it in a service worker.
 */

const migrations = import.meta.glob<string>('../../../server/storage/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

let starting: ReturnType<typeof sqlite> | undefined;
/** The engine is loaded once, however many servers follow. */
const engine = () => (starting ??= sqlite());

/** Loads the engine before anyone needs it. */
export const warmEngine = () => void engine();

/** Brings a database up to date, as the start of a real server does. */
function migrate(db: Database) {
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY)');
  const done = new Set(db.selectValues('SELECT name FROM migrations'));
  for (const path of Object.keys(migrations).toSorted()) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (done.has(name)) continue;
    db.transaction('IMMEDIATE', () => {
      db.exec(migrations[path]!);
      db.exec({ sql: 'INSERT INTO migrations VALUES(?)', bind: [name] });
    });
  }
}

function metadata(db: Database, about: Partial<MetadataAdapter>): MetadataAdapter {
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
    ...about,
  };
}

export const memoryObjects = (): ObjectAdapter => {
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

/** A database for the copy that an app keeps on a device. */
export async function deviceDatabase(): Promise<OfflineSQLite & { close(): void }> {
  const { oo1 } = await engine();
  const db = new oo1.DB(':memory:');
  return {
    close: () => db.close(),
    exec: (sql) => void db.exec(sql),
    run: (sql, ...bind) => void db.exec({ sql, bind }),
    all: (sql, ...bind) => db.selectObjects(sql, bind),
  };
}

export interface EngineOptions {
  origin: string;
  /** What `save` returned before. Without it the server starts empty. */
  data?: Uint8Array | undefined;
  /** Changes the records before the server starts on them. */
  adapt?: ((db: Database) => void) | undefined;
  objects?: ObjectAdapter;
  /** Says where the records are, for the status of the server. */
  records?: Partial<MetadataAdapter>;
  /** What the host and its services add. */
  platform?: Partial<Platform>;
}

export async function startEngine({
  origin,
  data,
  adapt,
  objects = memoryObjects(),
  records = {},
  platform = {},
}: EngineOptions) {
  const { oo1, capi, wasm } = await engine();
  const db = new oo1.DB(':memory:');
  if (data) {
    const at = wasm.allocFromTypedArray(data);
    const { SQLITE_DESERIALIZE_FREEONCLOSE: free, SQLITE_DESERIALIZE_RESIZEABLE: grows } = capi;
    db.checkRc(
      capi.sqlite3_deserialize(db.pointer!, 'main', at, data.length, data.length, free | grows),
    );
  }
  migrate(db);
  adapt?.(db);
  const parts = services({}, { metadata: () => metadata(db, records), objects: () => objects });
  const full: Platform = {
    ...parts,
    origin,
    registration: 'open',
    passwordIterations: 100_000,
    pepper: crypto.randomUUID(),
  };
  let now: Platform = { ...full, ...platform };
  let app = createApp(now);
  return {
    get platform() {
      return now;
    },
    /** The same records on another host, or with other services. */
    change(next: Partial<Platform>) {
      now = { ...full, ...next };
      app = createApp(now);
    },
    request: (path: string, init?: RequestInit) =>
      Promise.resolve(app.request(new URL(path, origin).href, init)),
    /** The whole database, to start from it another time. */
    save: () => capi.sqlite3_js_db_export(db.pointer!),
    close: () => db.close(),
  };
}
export type Engine = Awaited<ReturnType<typeof startEngine>>;
