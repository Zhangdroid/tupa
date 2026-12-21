import { prepareEntityKeys } from './entity-index';
import { z } from 'zod';
import { clock, uuid, type CloudRecord } from '@tupa/schemas';
import {
  duplicateCandidate,
  duplicateConfirmation,
  duplicateKind,
  entityMatcher,
  type DuplicateCandidate,
  type EntityKind,
} from '@tupa/schemas/entities';
import { session } from '../api/request';
import { Failure, id, requireThat, type DB, type Principal } from '../core/platform';
import type { Records } from './records';

const query = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  after: uuid.optional(),
});
const assertion = z.strictObject({
  kind: z.literal(duplicateKind),
  origin: z.literal('manual'),
  from: uuid,
  to: uuid,
  fromRevision: uuid,
  toRevision: uuid,
  fromClock: clock,
  toClock: clock,
  evidence: duplicateCandidate.shape.basis,
});
export const columns = `r.id,r.type,r.op AS revision,r.stamp,
  CASE r.type WHEN 'tupa.event' THEN json_extract(r.doc,'$.payload.title')
  ELSE json_extract(r.doc,'$.payload.name') END AS label,
  coalesce(json_extract(r.doc,'$.payload.entityV1.aliases'),'[]') AS aliases`;
export type Row = {
  id: string;
  type: EntityKind;
  revision: string;
  stamp: string;
  label: string;
  aliases: string;
};

export function matcher(row: Row) {
  const match = entityMatcher(row.label, JSON.parse(row.aliases));
  return (other: Row) => match(other.label, JSON.parse(other.aliases));
}

export function source(a: string, b: string) {
  return duplicateKind + ':' + (a < b ? a + ':' + b : b + ':' + a);
}

export async function candidates(records: Records, key: string, filter: unknown) {
  session(records.who);
  const { after, limit } = query.parse(filter);
  const [entity] = await records.db.all<Row>(
    `SELECT ${columns} FROM records r WHERE r.zone=? AND r.id=? AND r.deleted=0`,
    records.zone,
    uuid.parse(key),
  );
  requireThat(entity, 404, 'record_not_found');
  requireThat(
    duplicateCandidate.shape.type.safeParse(entity.type).success,
    422,
    'invalid_entity_type',
  );
  const match = matcher(entity);
  // Keep the existing record-ID cursor while the derived index is warming.
  const building = await prepareEntityKeys(records.db, records.zone, entity.type);
  const selected = building
    ? ''
    : `AND r.id IN (SELECT b.id FROM entity_keys a JOIN entity_keys b
    ON a.zone=b.zone AND a.type=b.type AND a.value=b.value WHERE a.zone=? AND a.type=? AND a.id=?)`;
  const rows = await records.db.all<Row>(
    `SELECT ${columns} FROM records r
     WHERE r.zone=? AND r.type=? AND r.deleted=0 AND r.id!=? AND r.id>? ${selected}
       AND NOT EXISTS (SELECT 1 FROM records e WHERE e.zone=r.zone AND e.type='tupa.relation'
         AND e.deleted=0 AND e.source=? || CASE WHEN r.id<? THEN r.id||':'||? ELSE ?||':'||r.id END)
     ORDER BY r.id LIMIT ?`,
    records.zone,
    entity.type,
    key,
    after ?? '',
    ...(building ? [] : [records.zone, entity.type, key]),
    duplicateKind + ':',
    key,
    key,
    key,
    limit + 1,
  );
  const items: DuplicateCandidate[] = [];
  for (const row of rows.slice(0, limit)) {
    const basis = match(row);
    if (basis)
      items.push({
        id: key,
        type: entity.type,
        revision: entity.revision,
        otherId: row.id,
        otherRevision: row.revision,
        basis,
      });
  }
  return rows.length > limit ? { items, next: rows[limit - 1]!.id } : { items };
}

async function reviewed(
  db: DB,
  zone: string,
  a: string,
  b: string,
  revision: string,
  otherRevision: string,
) {
  requireThat(a !== b, 422, 'self_relation');
  const [from, to] = await db.all<Row & { seq: number }>(
    `SELECT ${columns},(SELECT coalesce(max(seq),0) FROM changes WHERE zone=?) AS seq
     FROM records r WHERE r.zone=? AND r.deleted=0 AND r.id IN (?,?) ORDER BY r.id`,
    zone,
    zone,
    a,
    b,
  );
  requireThat(from && to, 404, 'record_not_found');
  requireThat(
    from.type === to.type && duplicateCandidate.shape.type.safeParse(from.type).success,
    422,
    'invalid_entity_type',
  );
  requireThat(
    from.revision === (a < b ? revision : otherRevision) &&
      to.revision === (a < b ? otherRevision : revision),
    409,
    'revision_conflict',
  );
  const evidence = matcher(from)(to);
  requireThat(evidence, 422, 'not_duplicate_candidate');
  return {
    seq: from.seq,
    payload: {
      kind: duplicateKind,
      origin: 'manual',
      from: from.id,
      to: to.id,
      fromRevision: from.revision,
      toRevision: to.revision,
      fromClock: from.stamp,
      toClock: to.stamp,
      evidence,
    },
  };
}

export type DuplicateAction = 'confirm' | 'revoke' | 'restore';

export function protectedDuplicate(r?: CloudRecord) {
  return (
    r?.type === 'tupa.relation' &&
    (r.payload.kind === duplicateKind || r.source?.startsWith(duplicateKind + ':'))
  );
}

// Generic record writes, sync and history replays cannot impersonate a review.
// The conditional write uses this generation to close the check/write race.
export async function validateDuplicateWrite(
  db: DB,
  p: Principal,
  r: CloudRecord,
  action?: DuplicateAction,
) {
  session(p);
  requireThat(action, 403, 'duplicate_review_required');
  const claim = assertion.parse(r.payload);
  requireThat(
    claim.from < claim.to && r.source === source(claim.from, claim.to),
    422,
    'invalid_duplicate',
  );
  // A portable snapshot can refer to older revisions or tombstoned endpoints.
  if (action === 'restore') return;
  if (action === 'revoke') {
    requireThat(r.deleted, 409, 'revision_conflict');
    return;
  }
  const { payload, seq } = await reviewed(
    db,
    r.zoneId,
    claim.from,
    claim.to,
    claim.fromRevision,
    claim.toRevision,
  );
  requireThat(
    !r.deleted &&
      payload.evidence === claim.evidence &&
      claim.fromClock === payload.fromClock &&
      claim.toClock === payload.toClock,
    409,
    'revision_conflict',
  );
  return seq;
}

async function existing(records: Records, key: string) {
  const [edge] = await records.db.all<{ doc: string }>(
    "SELECT doc FROM records WHERE zone=? AND type='tupa.relation' AND source=?",
    records.zone,
    key,
  );
  if (!edge) return;
  const record = JSON.parse(edge.doc) as CloudRecord;
  requireThat(record.payload.kind === duplicateKind, 409, 'duplicate_source');
  return record;
}

export async function confirmDuplicate(records: Records, key: string, input: unknown) {
  session(records.who);
  const { otherId, revision, otherRevision } = duplicateConfirmation.parse(input);
  const { payload } = await reviewed(
    records.db,
    records.zone,
    uuid.parse(key),
    otherId,
    revision,
    otherRevision,
  );
  const pair = source(key, otherId);
  const edge = await existing(records, pair);
  if (edge && !edge.deleted) return edge;
  try {
    return await records.mutate(
      {
        id: edge?.id ?? id(),
        op: id(),
        source: pair,
        type: 'tupa.relation',
        patch: payload,
        deleted: false,
      },
      'confirm',
    );
  } catch (error) {
    if (error instanceof Failure && error.message === 'duplicate_source') {
      const concurrent = await existing(records, pair);
      if (concurrent && !concurrent.deleted) return concurrent;
    }
    throw error;
  }
}

export async function revokeDuplicate(records: Records, key: string, other: string) {
  session(records.who);
  const edge = await existing(records, source(uuid.parse(key), uuid.parse(other)));
  requireThat(edge, 404, 'record_not_found');
  if (edge.deleted) return edge;
  return records.mutate({ id: edge.id, op: id(), deleted: true }, 'revoke');
}
