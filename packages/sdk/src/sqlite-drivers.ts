import type { OfflineSQLite } from './offline';

type Bind = string | number | Uint8Array;
type Row = Record<string, unknown>;

/** Use the synchronous methods of one expo-sqlite SQLiteDatabase. */
export function expoSQLiteDriver(db: {
  execSync(sql: string): void;
  runSync(sql: string, ...args: Bind[]): unknown;
  getAllSync<T>(sql: string, ...args: Bind[]): T[];
}): OfflineSQLite {
  return {
    exec: (sql) => db.execSync(sql),
    run(sql, ...args) {
      db.runSync(sql, ...args);
    },
    all: (sql, ...args) => db.getAllSync<Row>(sql, ...args),
  };
}

/** Wrap one sql.js Database. The caller owns persistence and writer coordination. */
export function sqlJsDriver(db: {
  exec(sql: string): unknown;
  run(sql: string, args: Bind[]): unknown;
  prepare(sql: string): {
    bind(args: Bind[]): boolean;
    step(): boolean;
    getAsObject(): Row;
    free(): boolean;
  };
}): OfflineSQLite {
  return {
    exec(sql) {
      db.exec(sql);
    },
    run(sql, ...args) {
      db.run(sql, args);
    },
    all(sql, ...args) {
      const statement = db.prepare(sql);
      try {
        if (!statement.bind(args)) throw Error('sqlite_bind_failed');
        const rows: Row[] = [];
        while (statement.step()) rows.push(statement.getAsObject());
        return rows;
      } finally {
        statement.free();
      }
    },
  };
}
