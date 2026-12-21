import {
  indexIssue,
  indexRecordPage,
  indexRecordQuery,
  indexRecordRetry,
  indexRetryReceipt,
} from '@tupa/schemas/index-diagnostics';
import { json, session } from '../api/request';
import type { CloudApp } from '../api/types';
import { recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform } from '../core/platform';

type Row = {
  id: string;
  revision: string;
  attempts: number | null;
  due: number | null;
  leased: number;
  indexed: number;
  partial: number | null;
  issue: unknown;
  skipped: unknown;
};

function describe(row: Row, now: number, enabled: boolean) {
  const { id, revision, due, attempts } = row;
  const state =
    attempts !== null
      ? attempts >= 4
        ? 'failed'
        : 'pending'
      : !row.indexed
        ? 'missing'
        : row.partial
          ? 'partial'
          : 'indexed';
  const diagnostic =
    state === 'failed'
      ? 'attempts_exhausted'
      : state !== 'pending'
        ? state
        : row.leased
          ? due! <= now
            ? 'lease_expired'
            : 'running'
          : due! > now
            ? 'retry_wait'
            : 'ready';
  const issue = indexIssue.safeParse(row.issue ?? row.skipped);
  return {
    id,
    revision,
    state,
    diagnostic,
    attempts: attempts ?? 0,
    issue: issue.success ? issue.data : attempts || state === 'partial' ? 'indexing' : null,
    retryAt: diagnostic === 'retry_wait' ? due : null,
    expectedDue: enabled && state === 'failed' && !row.leased ? due : null,
  };
}

export function recordDiagnostics(app: CloudApp, platform: Platform) {
  const { db } = platform;
  app.get('/v1/memory/index/records', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const { state, recordId, after, limit = 20 } = indexRecordQuery.parse(c.req.query());
    requireThat(!recordId || (!state && !after && !c.req.query('limit')));
    const filter = recordId
      ? 'r.id=?'
      : state === 'partial'
        ? "j.id IS NULL AND json_extract(d.details,'$.partial')=1"
        : state === 'pending'
          ? 'j.attempts<4'
          : 'j.attempts>=4';
    // Read only the current revision. Never return a lease, payload, raw
    // metadata, provider error or a record belonging to another zone.
    const rows = await db.all<Row>(
      `SELECT r.id,r.op AS revision,j.attempts,j.due,j.lease IS NOT NULL AS leased,
        d.id IS NOT NULL AS indexed,json_extract(d.details,'$.partial') AS partial,
        json_extract(d.details,'$.issue') AS issue,json_extract(d.details,'$.metadata.skipped') AS skipped
      FROM records r LEFT JOIN memory_jobs j ON j.zone=r.zone AND j.id=r.id AND j.op=r.op
        LEFT JOIN memory_docs d ON d.zone=r.zone AND d.id=r.id AND d.op=r.op
      WHERE r.zone=? AND r.deleted=0 AND ${filter} AND r.id>? ORDER BY r.id LIMIT ?`,
      p.zoneId,
      ...(recordId ? [recordId] : []),
      after ?? '',
      limit + 1,
    );
    await recheckPrincipal(platform, p);
    const now = Date.now();
    const items = rows.slice(0, limit).map((row) => describe(row, now, !!platform.memory));
    return c.json(
      indexRecordPage.parse({
        version: 1,
        zoneId: p.zoneId,
        items,
        ...(rows.length > limit ? { next: items.at(-1)!.id } : {}),
      }),
    );
  });

  app.post('/v1/memory/index/records/retry', async (c) => {
    const p = c.get('principal');
    session(p);
    requireThat(platform.memory, 503, 'memory_unavailable');
    requireThat(!Object.keys(c.req.query()).length);
    const { zoneId, items } = indexRecordRetry.parse(await json(c));
    requireThat(zoneId === p.zoneId, 403, 'zone_forbidden');
    // Materialize the entire reviewed set before the first write. An old
    // request cannot reset a lease or a later round of failures.
    const rows = await db.all(
      `WITH eligible AS MATERIALIZED (
      SELECT j.id FROM json_each(?) request
        JOIN memory_jobs j ON j.zone=? AND j.id=json_extract(request.value,'$.id')
        JOIN records r ON r.zone=j.zone AND r.id=j.id AND r.op=j.op
      WHERE r.deleted=0 AND j.attempts>=4 AND j.lease IS NULL
        AND j.op=json_extract(request.value,'$.revision')
        AND j.due=json_extract(request.value,'$.expectedDue')
    )
    UPDATE memory_jobs SET attempts=0,due=0
    WHERE zone=? AND id IN (SELECT id FROM eligible) AND (SELECT count(*) FROM eligible)=?
      AND EXISTS(SELECT 1 FROM sessions a JOIN users u ON a.user=u.id JOIN spaces s ON s.owner=u.id
        JOIN zones z ON z.space=s.id WHERE a.token=? AND a.user=? AND a.scope='session'
        AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000 AND u.deleting=0 AND z.id=?)
    RETURNING id`,
      JSON.stringify(items),
      zoneId,
      zoneId,
      items.length,
      p.token,
      p.user,
      zoneId,
    );
    await recheckPrincipal(platform, p);
    requireThat(rows.length === items.length, 409, 'index_retry_changed');
    return c.json(indexRetryReceipt.parse({ version: 1, queued: rows.length }), 202);
  });
}
