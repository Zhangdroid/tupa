import type { MetadataAdapter, ObjectAdapter } from './contracts';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import type { DB, Storage, Arg } from '../core/platform';
export function d1(database: D1Database): MetadataAdapter {
  const stmt = (sql: string, args: Arg[]) =>
    args.length ? database.prepare(sql).bind(...args) : database.prepare(sql);
  const db: DB = {
    async all<T>(sql: string, ...args: Arg[]) {
      return (await stmt(sql, args).all<T>()).results;
    },
    async run(sql, ...args) {
      return (await stmt(sql, args).run()).meta.changes;
    },
    async batch(queries) {
      if (queries.length) await database.batch(queries.map(([sql, ...args]) => stmt(sql, args)));
    },
  };
  return { protocol: 'tupa.sqlite.v1', db };
}
export function r2(bucket: R2Bucket): ObjectAdapter {
  const storage: Storage = {
    async get(key) {
      return (await bucket.get(key))?.arrayBuffer() ?? null;
    },
    async put(key, value) {
      await bucket.put(key, value);
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
  return { protocol: 'tupa.objects.v1', storage };
}
