import { uuid } from '@tupa/schemas';
import {
  reindexQuery,
  reindexPage,
  reindexJob,
  resumeReindex,
  type ReindexJob,
  type ReindexPage,
} from '@tupa/schemas/reindex';
import { json, session } from '../api/request';
import type { CloudApp } from '../api/types';
import { recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform } from '../core/platform';
import { reindexQueue } from './reindex';

const clock = "CAST(unixepoch('subsec')*1000 AS INTEGER)";
const fields = 'id,key,kind,state,scheduled,attempts,created AS createdAt,updated AS updatedAt';
type Row = ReindexPage['counts'] & {
  pendingRecords: number;
  failedRecords: number;
} & (ReindexJob & { due: number; now: number; singleton: number | null });

export function reindexManagement(app: CloudApp, platform: Platform) {
  const { db } = platform;
  app.get('/v1/memory/reindex/jobs', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(Object.values(c.req.queries()).every((items) => items?.length === 1));
    const { limit = 20, after, state } = reindexQuery.parse(c.req.query());
    // Counts and page come from one database snapshot, including empty pages.
    const rows = await db.all<Row>(
      `WITH scoped AS (
        SELECT ${fields},due,singleton FROM jobs WHERE zone=? AND kind='memory.reindex'
      ), totals AS (
        SELECT count(*) FILTER(WHERE state='queued') AS queued,
          count(*) FILTER(WHERE state='running') AS running,
          count(*) FILTER(WHERE state='succeeded') AS succeeded,
          count(*) FILTER(WHERE state='failed') AS failed,
          count(*) FILTER(WHERE state='cancelled') AS cancelled FROM scoped
      ), records AS (
        SELECT count(*) FILTER(WHERE attempts<4) AS pendingRecords,
          count(*) FILTER(WHERE attempts>=4) AS failedRecords FROM memory_jobs WHERE zone=?
      ), page AS (
        SELECT * FROM scoped WHERE 1 ${state ? ' AND state=?' : ''}${after ? ' AND id<?' : ''} ORDER BY id DESC LIMIT ?
      )
      SELECT totals.*,records.*,page.*,${clock} AS now FROM totals CROSS JOIN records LEFT JOIN page ON 1 ORDER BY page.id DESC`,
      p.zoneId,
      p.zoneId,
      ...(state ? [state] : []),
      ...(after ? [after] : []),
      limit + 1,
    );
    const { queued, running, succeeded, failed, cancelled, pendingRecords, failedRecords } =
      rows[0]!;
    const items = rows
      .filter((row) => row.id)
      .slice(0, limit)
      .map((row) => {
        const { id, key, kind, state, scheduled, attempts, createdAt, updatedAt, due, now } = row;
        const diagnostic =
          state === 'failed'
            ? 'attempts_exhausted'
            : state === 'cancelled'
              ? 'cancelled'
              : state === 'succeeded'
                ? 'finished'
                : state === 'running'
                  ? due <= now
                    ? 'lease_expired'
                    : 'running'
                  : due > now
                    ? 'retry_wait'
                    : 'ready';
        return {
          id,
          key,
          kind,
          state,
          scheduled,
          attempts,
          createdAt,
          updatedAt,
          diagnostic,
          retryAt: diagnostic === 'retry_wait' ? due : null,
          canResume:
            state === 'failed' &&
            row.singleton === 1 &&
            queued + running === 0 &&
            !!platform.memory,
        };
      });
    await recheckPrincipal(platform, p);
    return c.json(
      reindexPage.parse({
        version: 1,
        counts: { queued, running, succeeded, failed, cancelled },
        recordQueue: { pending: pendingRecords, failed: failedRecords },
        items,
        ...(rows.length > limit ? { next: items.at(-1)!.id } : {}),
      }),
    );
  });

  app.post('/v1/memory/reindex/jobs/:id/resume', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(platform.memory, 503, 'memory_unavailable');
    requireThat(!Object.keys(c.req.query()).length);
    const jobId = uuid.parse(c.req.param('id'));
    const { expectedUpdatedAt } = resumeReindex.parse(await json(c));
    // Preserve the last committed cursor, scheduled count and idempotency key.
    // Only one reviewed failure may transition back to a fresh retry budget.
    const [row] = await db.all<ReindexJob>(
      `UPDATE jobs SET state='queued',attempts=0,due=0,lease=NULL,updated=max(updated+1,${clock})
       WHERE id=? AND zone=? AND kind='memory.reindex' AND singleton=1 AND state='failed' AND updated=?
       AND NOT EXISTS(SELECT 1 FROM jobs other WHERE other.zone=jobs.zone AND other.kind=jobs.kind
         AND other.state IN ('queued','running'))
       AND EXISTS(SELECT 1 FROM sessions actor JOIN users u ON actor.user=u.id JOIN spaces s ON s.owner=u.id
         JOIN zones z ON z.space=s.id WHERE actor.token=? AND actor.user=? AND actor.scope='session'
           AND min(actor.expires,actor.until_ms)>${clock} AND u.deleting=0 AND z.id=jobs.zone)
       RETURNING ${fields}`,
      jobId,
      p.zoneId,
      expectedUpdatedAt,
      p.token,
      p.user,
    );
    await recheckPrincipal(platform, p);
    if (!row) await reindexQueue(db).get(p.zoneId, jobId);
    requireThat(row, 409, 'job_not_resumable');
    return c.json(reindexJob.parse(row), 202);
  });
}
