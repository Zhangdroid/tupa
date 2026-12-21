import {
  evidencePolicies,
  evidenceRef,
  type StoredGrant,
  type Evidence,
  type EvidencePolicy,
  type EvidencePolicyDescriptor,
  type EvidenceRef,
} from '@tupa/schemas/evidence';
import { digest, type DB } from '../core/platform';

type Source = Pick<EvidenceRef, 'zoneId' | 'recordId' | 'revision'>;
type Method = EvidenceRef['method'];

function excerptMethod(anchor: string): Method {
  if (/^pdf:\d+:ocr:/.test(anchor)) return 'ocr';
  if (anchor.startsWith('pdf:') || anchor.startsWith('text:')) return 'text';
  if (anchor.startsWith('payload.')) return 'field';
  if (anchor === 'exif' || anchor.startsWith('exif:window:') || anchor === 'exif.location')
    return 'metadata';
  if (
    anchor === 'transcript' ||
    anchor.startsWith('transcript:window:') ||
    anchor.startsWith('audio:')
  )
    return 'transcribe';
  return /:ocr(?::window:\d+)?$/.test(anchor) ? 'ocr' : 'vision';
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

function fieldPolicy(kind: EvidenceRef['kind']) {
  return evidencePolicies.find((entry) => entry.kind === kind && entry.kind !== 'event.time');
}

function selectedTypes(policy: EvidencePolicy) {
  const descriptor = evidencePolicies.find((entry) => entry.kind === policy.kind);
  return descriptor?.recordTypes.filter((type) => policy.recordTypes.includes(type)) ?? [];
}

// SQLite's -> returns the JSON encoding, retaining false and distinguishing
// strings from objects. Trim the same way as the built-in name/title schemas.
function fieldValue(format: EvidencePolicyDescriptor['format'], encoded: string | null) {
  if (encoded === null) return;
  const value: unknown = JSON.parse(encoded);
  if (format === 'boolean' && typeof value === 'boolean') return String(value);
  if (format === 'text' && typeof value === 'string') {
    const text = value.trim();
    if (text && text.length <= 1024) return text;
  }
}

// Use the same series rule for discovery and for already issued grants.
export const currentSeries = `(d.series IS NULL OR NOT EXISTS(
 SELECT 1 FROM memory_docs newer WHERE newer.zone=d.zone AND newer.series=d.series AND newer.changed>d.changed))`;

const referenceKeys = evidenceRef.keyof().options;

// The caller authenticates the grant and rechecks its lifetime and revocation.
// Resolve just this record, applying the same live projection rules as a page.
export async function resolveGrantedEvidence(
  db: DB,
  grant: StoredGrant,
  ref: EvidenceRef,
): Promise<Evidence | undefined> {
  if (grant.zoneId !== ref.zoneId || ref.version !== 1) return;
  if ('sources' in grant) {
    if (!grant.sources.some((source) => referenceKeys.every((key) => source[key] === ref[key])))
      return;
    return (await resolveEvidence(db, grant.zoneId, [ref]))[0];
  }
  if (ref.kind !== grant.policy.kind || ref.method !== 'field') return;
  return (await resolveEvidence(db, grant.zoneId, [ref], grant.policy))[0];
}

export async function resolveEvidence(
  db: DB,
  zone: string,
  sources: EvidenceRef[],
  policy?: EvidencePolicy,
) {
  // Keep the small selection first in SQLite's join order. With an ordinary
  // JOIN, SQLite can walk all live records in the zone before checking IDs.
  const rows = await db.all<{
    position: number;
    field: string | null;
    excerpt: string | null;
    start: number | null;
    status: string | null;
    source: string | null;
  }>(
    `SELECT requested.key AS position,m.excerpt,d.start,d.status,
      r.doc -> json_extract(requested.value,'$.fieldPath') AS field,
      json_extract(d.details,'$.event.source') AS source
    FROM json_each(?) requested
    CROSS JOIN records r ON r.zone=? AND r.id=json_extract(requested.value,'$.recordId')
      AND r.op=json_extract(requested.value,'$.revision') AND r.deleted=0
    LEFT JOIN memory_docs d ON d.zone=r.zone AND d.id=r.id AND d.op=r.op
      AND json_extract(requested.value,'$.fieldPath') IS NULL
    LEFT JOIN memory_parts m ON m.zone=d.zone AND m.id=d.id
      AND json_extract(requested.value,'$.kind')='excerpt'
      AND m.anchor=json_extract(requested.value,'$.anchor')
    WHERE (json_extract(requested.value,'$.allowedTypes') IS NULL
        OR r.type IN (SELECT value FROM json_each(requested.value,'$.allowedTypes')))
      AND (json_extract(requested.value,'$.fieldPath') IS NOT NULL
        OR (d.id IS NOT NULL AND ` +
      currentSeries +
      ')) ORDER BY requested.key',
    JSON.stringify(
      sources.map((ref) => {
        const field = fieldPolicy(ref.kind);
        // Never use a submitted anchor as a SQL path, even with a matching digest.
        return {
          recordId: ref.recordId,
          revision: ref.revision,
          kind: ref.kind,
          anchor: ref.anchor,
          fieldPath: field && '$.' + field.anchor,
          allowedTypes: policy ? selectedTypes(policy) : field?.recordTypes,
        };
      }),
    ),
    zone,
  );
  const items: Evidence[] = [];
  for (const row of rows) {
    const ref = sources[row.position]!;
    if (ref.zoneId !== zone) continue;
    let item: Evidence | undefined;
    if (ref.kind === 'excerpt') {
      if (row.excerpt) item = await excerpt(ref, ref.anchor, row.excerpt);
    } else if (ref.kind === 'event.time') {
      if (
        row.start !== null &&
        row.status &&
        row.source &&
        (!policy || row.status === 'scheduled' || row.status === 'rescheduled')
      )
        item = await eventTime(ref, {
          start: new Date(row.start).toISOString(),
          status: row.status,
          source: row.source,
        });
    } else {
      const field = fieldPolicy(ref.kind);
      if (!field) continue;
      const value = fieldValue(field.format, row.field);
      if (value !== undefined) item = await evidence(ref, field.kind, field.anchor, 'field', value);
    }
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

// One projection per record makes the last visible record ID a stable
// cursor. Restrict the query before pagination so other records consume no slots.
export async function policyEvidence(
  db: DB,
  zoneId: string,
  policy: EvidencePolicy,
  limit: number,
  after = '',
) {
  const field = fieldPolicy(policy.kind);
  if (field) {
    const path = '$.' + field.anchor;
    const rows = await db.all<{ recordId: string; revision: string; field: string }>(
      `SELECT r.id AS recordId,r.op AS revision,r.doc -> ? AS field
       FROM records r WHERE r.zone=? AND r.id>? AND r.deleted=0
         AND r.type IN (SELECT value FROM json_each(?))
         AND json_type(r.doc,?) IN (SELECT value FROM json_each(?))
       ORDER BY r.id LIMIT ?`,
      path,
      zoneId,
      after,
      JSON.stringify(selectedTypes(policy)),
      path,
      JSON.stringify(field.format === 'boolean' ? ['true', 'false'] : ['text']),
      limit + 1,
    );
    const items = await Promise.all(
      rows.slice(0, limit).map(({ recordId, revision, field: encoded }) => {
        const value = fieldValue(field.format, encoded);
        if (value === undefined) throw Error('invalid_field_projection');
        return evidence({ zoneId, recordId, revision }, field.kind, field.anchor, 'field', value);
      }),
    );
    return rows.length > limit ? { items, next: rows[limit - 1]!.recordId } : { items };
  }
  if (policy.kind !== 'event.time') throw Error('unknown_evidence_policy');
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
    JSON.stringify(selectedTypes(policy)),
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
