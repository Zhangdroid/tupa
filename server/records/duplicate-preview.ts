import { duplicateCandidate } from '@tupa/schemas/entities';
import { duplicatePreviewInput, type DuplicatePreview } from '@tupa/schemas/duplicate-preview';
import { session } from '../api/request';
import { recheckPrincipal } from '../auth/credentials';
import { digest, requireThat, type Platform, type Principal } from '../core/platform';
import { columns, matcher, source, type Row } from './duplicates';

const size = 16;
const generation = 'SELECT coalesce(max(seq),0) AS seq FROM changes WHERE zone=?';
interface Edge {
  id: string;
  source: string;
  deleted: number;
  fromRevision: string;
  toRevision: string;
  fromClock: string;
  toClock: string;
}

export async function previewDuplicates(platform: Platform, p: Principal, raw: unknown) {
  session(p);
  const input = duplicatePreviewInput.parse(raw);
  const { db } = platform;
  const zone = p.zoneId;
  const head = async () => (await db.all<{ seq: number }>(generation, zone))[0]!.seq;
  const seq = await head();
  const result: DuplicatePreview = { version: 1, zoneId: zone, scanned: 0, items: [] };
  let left: Row[], right: Row[];
  if ('ids' in input) {
    left = right = await db.all<Row>(
      `SELECT ${columns} FROM records r WHERE r.zone=? AND r.deleted=0 AND r.id IN (SELECT value FROM json_each(?)) ORDER BY r.id`,
      zone,
      JSON.stringify(input.ids),
    );
    requireThat(left.length === input.ids.length, 404, 'record_not_found');
    requireThat(
      left.every((row) => duplicateCandidate.shape.type.safeParse(row.type).success),
      422,
      'invalid_entity_type',
    );
  } else {
    const { type, after } = input;
    // Visit the upper triangle, including all cross-block pairs, with at
    // most two blocks of entity names resident per request.
    const cursor = async (a: string, b: string) =>
      (a || '-') +
      '.' +
      b +
      '.' +
      (await digest(JSON.stringify(['duplicates', zone, type, seq, a, b])));
    const block = (last: string) =>
      db.all<Row>(
        `SELECT ${columns} FROM records r WHERE r.zone=? AND r.type=? AND r.deleted=0 AND r.id>? ORDER BY r.id LIMIT ?`,
        zone,
        type,
        last,
        size + 1,
      );
    const parts = after?.split('.');
    const a = parts && parts[0] !== '-' ? parts[0]! : '';
    const b = parts?.[1] ?? '';
    if (after) requireThat(a <= b && after === (await cursor(a, b)), 409, 'preview_changed');
    const first = await block(a);
    const second = a === b ? first : await block(b);
    left = first.slice(0, size);
    right = second.slice(0, size);
    if (second.length > size) result.next = await cursor(a, right.at(-1)!.id);
    else if (first.length > size) result.next = await cursor(left.at(-1)!.id, left.at(-1)!.id);
  }
  const matches = new Map<string, { row: Row; other: Row; basis: 'name' | 'alias' }>();
  for (const row of left) {
    const match = matcher(row);
    for (const other of right) {
      if (row.id >= other.id || row.type !== other.type) continue;
      result.scanned++;
      const basis = match(other);
      if (basis) matches.set(source(row.id, other.id), { row, other, basis });
    }
  }
  const edges = new Map<string, Edge>();
  if (matches.size) {
    const rows = await db.all<Edge>(
      `SELECT id,source,deleted,json_extract(doc,'$.payload.fromRevision') AS fromRevision,
       json_extract(doc,'$.payload.toRevision') AS toRevision,json_extract(doc,'$.payload.fromClock') AS fromClock,
       json_extract(doc,'$.payload.toClock') AS toClock
       FROM records WHERE zone=? AND type='tupa.relation' AND source IN (SELECT value FROM json_each(?))`,
      zone,
      JSON.stringify([...matches.keys()]),
    );
    for (const edge of rows) edges.set(edge.source, edge);
  }
  for (const [key, { row, other, basis }] of matches) {
    const edge = edges.get(key);
    const fresh =
      edge &&
      edge.fromRevision === row.revision &&
      edge.toRevision === other.revision &&
      edge.fromClock === row.stamp &&
      edge.toClock === other.stamp;
    const pair = { revision: row.revision, otherId: other.id, otherRevision: other.revision };
    result.items.push({
      id: row.id,
      type: row.type,
      ...pair,
      basis,
      status: !edge ? 'candidate' : edge.deleted ? 'revoked' : fresh ? 'current' : 'stale',
      ...(edge ? { relationId: edge.id } : {}),
      ...(!edge || edge.deleted ? { confirmation: pair } : {}),
    });
  }
  requireThat(seq === (await head()), 409, 'preview_changed');
  await recheckPrincipal(platform, p);
  return result;
}
