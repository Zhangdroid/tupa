import type { Evidence, EvidencePolicy, EvidenceRef } from '@tupa/schemas/evidence';
import { digest, type DB } from '../core/platform';

type Source = Pick<EvidenceRef, 'zoneId' | 'recordId' | 'revision'>;
type Method = EvidenceRef['method'];

function excerptMethod(anchor: string): Method {
  if (anchor.startsWith('payload.')) return 'field';
  if (anchor === 'exif') return 'metadata';
  if (anchor === 'transcript' || anchor.startsWith('audio:')) return 'transcribe';
  return anchor.endsWith(':ocr') ? 'ocr' : 'vision';
}

async function evidence(
  source: Source,
  kind: EvidenceRef['kind'],
  anchor: string,
  method: Method,
  value: string,
): Promise<Evidence> {
  // Serialize only allowlisted fields. The calling object can contain private source data.
  const { zoneId, recordId, revision } = source;
  const key = await digest(
    JSON.stringify([1, zoneId, recordId, revision, kind, anchor, method, value]),
  );
  return {
    ref: { version: 1, zoneId, recordId, revision, kind, anchor, method, digest: key },
    value,
  };
}

type Event = { start: string | null; status: string; source?: string | undefined };

function eventTime(source: Source, event: Event | null) {
  if (!event?.start || event.status === 'cancelled') return;
  if (event.source !== 'field' && event.source !== 'text') return;
  return evidence(source, 'event.time', 'event.start', event.source, event.start);
}

function excerpt(source: Source, anchor: string, text: string) {
  return evidence(source, 'excerpt', anchor, excerptMethod(anchor), text.slice(0, 1200));
}

export async function searchEvidence(
  item: Source & { anchor: string; excerpt: string; event: Event | null },
) {
  const passage = await excerpt(item, item.anchor, item.excerpt);
  const time = await eventTime(item, item.event);
  return time ? [passage, time] : [passage];
}

// Use the same series rule for discovery and for already issued grants.
export const currentSeries = `(d.series IS NULL OR NOT EXISTS(
 SELECT 1 FROM memory_docs newer WHERE newer.zone=d.zone AND newer.series=d.series AND newer.changed>d.changed))`;

export async function resolveEvidence(db: DB, zone: string, sources: EvidenceRef[]) {
  // Keep the small selection first in SQLite's join order. With an ordinary
  // JOIN, SQLite can walk all live records in the zone before checking IDs.
  const rows = await db.all<{
    position: number;
    excerpt: string | null;
    start: number | null;
    status: string | null;
    source: string | null;
  }>(
    `SELECT requested.key AS position,m.excerpt,d.start,d.status,
      json_extract(d.details,'$.event.source') AS source
    FROM json_each(?) requested
    CROSS JOIN records r ON r.zone=? AND r.id=json_extract(requested.value,'$.recordId')
      AND r.op=json_extract(requested.value,'$.revision') AND r.deleted=0
    CROSS JOIN memory_docs d ON d.zone=r.zone AND d.id=r.id AND d.op=r.op
    LEFT JOIN memory_parts m ON m.zone=d.zone AND m.id=d.id
      AND json_extract(requested.value,'$.kind')='excerpt'
      AND m.anchor=json_extract(requested.value,'$.anchor')
    WHERE ` +
      currentSeries +
      ' ORDER BY requested.key',
    JSON.stringify(sources),
    zone,
  );
  const items: Evidence[] = [];
  for (const row of rows) {
    const ref = sources[row.position]!;
    if (ref.zoneId !== zone) continue;
    const item =
      ref.kind === 'excerpt'
        ? row.excerpt && (await excerpt(ref, ref.anchor, row.excerpt))
        : await eventTime(
            ref,
            row.start !== null && row.status && row.source
              ? { start: new Date(row.start).toISOString(), status: row.status, source: row.source }
              : null,
          );
    if (
      item &&
      item.ref.digest === ref.digest &&
      item.ref.method === ref.method &&
      item.ref.anchor === ref.anchor
    )
      items.push(item);
  }
  return items;
}

// One structured time per record makes the last visible record ID a stable
// cursor. Restrict the query before pagination so other records consume no slots.
export async function policyEvidence(
  db: DB,
  zoneId: string,
  policy: EvidencePolicy,
  limit: number,
  after = '',
) {
  const rows = await db.all<{ recordId: string; revision: string; start: number }>(
    `SELECT r.id AS recordId, r.op AS revision, d.start
     FROM records r JOIN memory_docs d ON d.zone=r.zone AND d.id=r.id AND d.op=r.op
     WHERE r.zone=? AND r.id>? AND r.deleted=0 AND r.type IN (SELECT value FROM json_each(?))
       AND d.start IS NOT NULL AND d.status IN ('scheduled','rescheduled')
       AND json_extract(d.details,'$.event.source')='field' AND ` +
      currentSeries +
      ' ORDER BY r.id LIMIT ?',
    zoneId,
    after,
    JSON.stringify(policy.recordTypes),
    limit + 1,
  );
  const items = await Promise.all(
    rows
      .slice(0, limit)
      .map(({ recordId, revision, start }) =>
        evidence(
          { zoneId, recordId, revision },
          policy.kind,
          'event.start',
          'field',
          new Date(start).toISOString(),
        ),
      ),
  );
  return rows.length > limit ? { items, next: rows[limit - 1]!.recordId } : { items };
}
