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
      // D1 meta.changes includes rows written by triggers. Read the direct
      // count on the same connection before another write can intervene.
      const [, count] = await database.batch<{ affected: number }>([
        stmt(sql, args),
        database.prepare('SELECT changes() AS affected'),
      ]);
      const affected = count?.results[0]?.affected;
      if (affected === undefined || !Number.isSafeInteger(affected) || affected < 0)
        throw Error('invalid_change_count');
      return affected;
    },
    async batch(queries) {
      if (queries.length) await database.batch(queries.map(([sql, ...args]) => stmt(sql, args)));
    },
  };
  return {
    protocol: 'tupa.sqlite.v1',
    name: 'D1',
    // https://developers.cloudflare.com/d1/platform/limits/
    included: 500e6,
    db,
    async size() {
      const { meta } = await database.prepare('SELECT 1').all();
      return meta.size_after;
    },
  };
}
export function r2(bucket: R2Bucket): ObjectAdapter {
  const storage: Storage = {
    async get(key) {
      return (await bucket.get(key))?.arrayBuffer() ?? null;
    },
    async put(key, value) {
      await bucket.put(key, value);
    },
    async deleteMany(keys) {
      await bucket.delete([...keys]);
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
  return {
    protocol: 'tupa.objects.v1',
    name: 'R2',
    // https://developers.cloudflare.com/r2/pricing/
    included: 10e9,
    // The free amount is for the whole account, so a part of it stays for other projects.
    limit: async () => 9e9,
    storage,
  };
}
