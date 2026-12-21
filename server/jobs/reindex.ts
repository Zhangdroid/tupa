import type { DB } from '../core/platform';
import { queue } from './queue';

export const reindexQueue = (db: DB) => queue(db, 'memory.reindex');
const size = 64;

// Record writes already enqueue their latest revision transactionally. A
// concurrent edit or tombstone therefore supersedes a scan without data loss.
export function scheduleIndexBatch(db: DB, zone?: string) {
  return reindexQueue(db).run(async (job) => {
    const selected = await db.all<{ id: string }>(
      'SELECT id FROM records WHERE zone=? AND deleted=0 AND id>? ORDER BY id LIMIT ?',
      job.zone,
      job.cursor,
      size + 1,
    );
    const ids = selected.slice(0, size).map(({ id }) => id);
    return {
      scheduled: ids.length,
      ...(selected.length > size ? { next: ids.at(-1)! } : {}),
      writes: ([guard, ...args]) => [
        [
          `INSERT INTO memory_jobs(zone,id,op)
         SELECT zone,id,op FROM records WHERE zone=? AND deleted=0
           AND id IN (SELECT value FROM json_each(?)) AND ${guard}
         ON CONFLICT(zone,id) DO UPDATE SET op=excluded.op,attempts=0,due=0,lease=NULL
           WHERE memory_jobs.attempts>=4`,
          job.zone,
          JSON.stringify(ids),
          ...args,
        ],
      ],
    };
  }, zone);
}
