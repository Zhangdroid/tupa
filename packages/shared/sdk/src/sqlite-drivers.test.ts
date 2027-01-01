/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vite-plus/test';
import { expoSQLiteDriver, sqlJsDriver } from './sqlite-drivers';
import { OfflineReplica } from './offline';

function expo(db: DatabaseSync) {
  return expoSQLiteDriver({
    execSync(sql) {
      db.exec(sql);
    },
    runSync(sql, ...args) {
      return db.prepare(sql).run(...args);
    },
    getAllSync<T>(sql: string, ...args: (string | number | Uint8Array)[]) {
      return db.prepare(sql).all(...args) as T[];
    },
  });
}

function wasm(db: DatabaseSync) {
  return sqlJsDriver({
    exec: (sql) => db.exec(sql),
    run: (sql, args) => db.prepare(sql).run(...args),
    prepare(sql) {
      const query = db.prepare(sql);
      let rows: Record<string, unknown>[] = [];
      let index = -1;
      return {
        bind(args) {
          rows = query.all(...args);
          return true;
        },
        step() {
          return ++index < rows.length;
        },
        getAsObject() {
          return rows[index]!;
        },
        free() {
          rows = [];
          return true;
        },
      };
    },
  });
}

it.each([expo, wasm])(
  'round-trips binds, transactions, triggers and pending blobs with %s',
  async (make) => {
    const db = new DatabaseSync(':memory:');
    try {
      const driver = make(db);
      const scope = {
        origin: 'https://example.test',
        accountId: 'owner',
        zoneId: '018f0553-d644-7777-bb00-ae3a56c4e3a9',
      };
      const replica = new OfflineReplica(driver, scope, {
        async pull() {
          throw Error('offline');
        },
        async push() {
          throw Error('offline');
        },
        async upload() {
          throw Error('offline');
        },
      });
      const bytes = new Uint8Array([0, 242, 128, 255]);
      const file = await replica.createWithAsset(
        'tupa.file',
        { title: "Kyoto's receipts" },
        bytes.buffer,
      );
      const hash = file.payload.assetId;
      if (typeof hash !== 'string') throw Error('missing_hash');
      expect(replica.pendingAsset(hash)).toEqual(bytes.buffer);
      expect(replica.get(file.id)).toEqual(file);
      driver.exec('BEGIN IMMEDIATE');
      driver.run('DELETE FROM tupa_outbox_v1 WHERE id=?', file.id);
      expect(replica.pendingAsset(hash)).toBeUndefined();
      driver.exec('ROLLBACK');
      expect(replica.pendingAsset(hash)).toEqual(bytes.buffer);
      expect(replica.status().pending).toBe(1);
    } finally {
      db.close();
    }
  },
);

it('releases sql.js statements even if binding or reading a row fails', () => {
  const free = vi.fn(() => true);
  const bind = vi.fn(() => false);
  const driver = sqlJsDriver({
    exec: vi.fn(),
    run: vi.fn(),
    prepare: () => ({
      bind,
      step: () => true,
      getAsObject() {
        throw Error('invalid_row');
      },
      free,
    }),
  });
  expect(() => driver.all('SELECT 1')).toThrow('sqlite_bind_failed');
  bind.mockReturnValue(true);
  expect(() => driver.all('SELECT 1')).toThrow('invalid_row');
  expect(free).toHaveBeenCalledTimes(2);
});
