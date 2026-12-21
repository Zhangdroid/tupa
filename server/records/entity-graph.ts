import { knowledgeQuery, type KnowledgeGraph } from '@tupa/schemas/knowledge-graph';
import { uuid } from '@tupa/schemas';
import { duplicateCandidate, duplicateKind } from '@tupa/schemas/entities';
import {
  entityIdentityQuery,
  entityRelationsQuery,
  entityTimelineQuery,
  type EntityGraphItem,
  type EntityGraphPage,
  type EntityGraphView,
} from '@tupa/schemas/entity-graph';
import { session } from '../api/request';
import { recheckPrincipal } from '../auth/credentials';
import { digest, requireThat, type Arg, type Platform, type Principal } from '../core/platform';

const queries = {
  identity: entityIdentityQuery,
  relations: entityRelationsQuery,
  timeline: entityTimelineQuery,
};
const generation = 'SELECT coalesce(max(seq),0) AS seq FROM changes WHERE zone=?';
type Root = EntityGraphPage['entity'] & { seq: number; stamp: string };
type Row = Pick<
  EntityGraphItem,
  'direction' | 'origin' | 'kind' | 'relationId' | 'relationRevision'
> & {
  withdrawn: number;
  deleted: number;
  id: string;
  type: string;
  revision: string;
  stamp: string;
  occurred: string;
  label: string | null;
  evidence: string | null;
  confidence: number | null;
  fromRevision: string;
  toRevision: string;
  fromClock: string;
  toClock: string;
  fromSeq: number | null;
  toSeq: number | null;
};

// Reuse the directional expression indexes without returning payloads or app-private references.
function links(direction: 'in' | 'out', many = false) {
  const [field, neighbor, index] =
    direction === 'in' ? ['to', 'from', 'reverse_link'] : ['from', 'to', 'forward_link'];
  return `SELECT zone,id,op,doc,deleted,'${direction}' AS direction,
    json_extract(doc,'$.payload.${field}') AS parent, json_extract(doc,'$.payload.${neighbor}') AS neighbor FROM records INDEXED BY ${index}
    WHERE type='tupa.relation' AND zone=? AND json_extract(doc,'$.payload.${field}')${many ? ' IN (SELECT value FROM json_each(?))' : '=?'}`;
}

// Archive creation timestamps can carry explicit offsets. Normalize once per
// comparison to keep the cursor and range boundaries on the same UTC scale.
const occurred = "strftime('%Y-%m-%dT%H:%M:%fZ',n.occurred)";
const select = (
  extra = '',
) => `SELECT ${extra}e.id AS relationId,e.op AS relationRevision,e.direction,e.deleted AS withdrawn,
  json_extract(e.doc,'$.payload.kind') AS kind,json_extract(e.doc,'$.payload.origin') AS origin,
  json_extract(e.doc,'$.payload.evidence') AS evidence,json_extract(e.doc,'$.payload.confidence') AS confidence,
  n.id,n.type,n.op AS revision,n.stamp,n.deleted,${occurred} AS occurred,
  CASE WHEN n.type IN ('tupa.person','tupa.place','tupa.organization','tupa.contact')
       THEN json_extract(n.doc,'$.payload.name')
       WHEN n.type IN ('tupa.event','tupa.note','tupa.trip','tupa.book','tupa.booking','tupa.task')
       THEN json_extract(n.doc,'$.payload.title') END AS label,
  CASE WHEN json_extract(e.doc,'$.payload.kind')='${duplicateKind}' THEN json_extract(e.doc,'$.payload.fromRevision') END AS fromRevision,
  CASE WHEN json_extract(e.doc,'$.payload.kind')='${duplicateKind}' THEN json_extract(e.doc,'$.payload.toRevision') END AS toRevision,
  CASE WHEN json_extract(e.doc,'$.payload.kind')='${duplicateKind}' THEN json_extract(e.doc,'$.payload.fromClock') END AS fromClock,
  CASE WHEN json_extract(e.doc,'$.payload.kind')='${duplicateKind}' THEN json_extract(e.doc,'$.payload.toClock') END AS toClock,
  f.seq AS fromSeq,t.seq AS toSeq
  FROM adjacent e JOIN records n ON n.zone=e.zone AND n.id=e.neighbor
  LEFT JOIN changes f ON f.zone=e.zone AND f.op=json_extract(e.doc,'$.payload.fromRevision') AND f.id=json_extract(e.doc,'$.payload.from')
  LEFT JOIN changes t ON t.zone=e.zone AND t.op=json_extract(e.doc,'$.payload.toRevision') AND t.id=json_extract(e.doc,'$.payload.to')`;

function describe(root: Pick<Root, 'revision' | 'stamp'>, row: Row): EntityGraphItem {
  const { relationId, relationRevision, direction, origin, kind } = row;
  const assessment =
    kind === duplicateKind
      ? 'confirmed'
      : origin === 'ai'
        ? 'inferred'
        : origin === 'import'
          ? 'imported'
          : 'asserted';
  const item: EntityGraphItem = {
    relationId,
    relationRevision,
    direction,
    origin,
    kind: kind.trim(),
    assessment,
    status: row.withdrawn ? 'revoked' : row.deleted ? 'deleted' : 'unverified',
    record: { id: row.id, type: row.type, revision: row.revision },
  };
  if (row.withdrawn || row.deleted) return item;
  item.record.occurredAt = row.occurred;
  if (row.label) item.record.label = row.label.trim();
  if (row.evidence) item.evidence = row.evidence.trim();
  if (row.confidence !== null) item.confidence = row.confidence;
  if (kind === duplicateKind) {
    const out = direction === 'out';
    const entitySeq = out ? row.fromSeq : row.toSeq;
    const otherSeq = out ? row.toSeq : row.fromSeq;
    const review = {
      entityRevision: out ? row.fromRevision : row.toRevision,
      entityClock: out ? row.fromClock : row.toClock,
      otherRevision: out ? row.toRevision : row.fromRevision,
      otherClock: out ? row.toClock : row.fromClock,
      ...(entitySeq !== null ? { entitySeq } : {}),
      ...(otherSeq !== null ? { otherSeq } : {}),
    };
    item.review = review;
    item.status =
      review.entityRevision === root.revision &&
      review.entityClock === root.stamp &&
      review.otherRevision === row.revision &&
      review.otherClock === row.stamp
        ? 'current'
        : 'stale';
  }
  return item;
}

function instant(value: string) {
  const ms = Date.parse(value);
  requireThat(Number.isFinite(ms));
  return new Date(ms).toISOString();
}

async function graphRoot({ db }: Platform, zone: string, id: string) {
  const [root] = await db.all<Root>(
    `SELECT id,zone AS zoneId,type,op AS revision,stamp,(${generation}) AS seq,
       CASE type WHEN 'tupa.event' THEN json_extract(doc,'$.payload.title')
       ELSE json_extract(doc,'$.payload.name') END AS label
     FROM records WHERE zone=? AND id=? AND deleted=0`,
    zone,
    zone,
    id,
  );
  requireThat(root, 404, 'record_not_found');
  requireThat(
    duplicateCandidate.shape.type.safeParse(root.type).success,
    422,
    'invalid_entity_type',
  );

  return root;
}

export async function entityGraph(
  platform: Platform,
  p: Principal,
  view: EntityGraphView,
  key: string,
  input: unknown,
): Promise<EntityGraphPage> {
  session(p);
  const { db } = platform;
  const id = uuid.parse(key);
  const zone = p.zoneId;
  const {
    limit,
    after,
    kind,
    origin,
    direction,
    from,
    to,
  }: ReturnType<typeof entityTimelineQuery.parse> = queries[view].parse(input);
  const start = from && instant(from);
  const end = to && instant(to);
  requireThat(!start || !end || start < end);
  const root = await graphRoot(platform, zone, id);
  // A cursor is a consistency check only. Every page independently authenticates
  // the caller, authorizes the zone and applies all filters.
  const cursor = async (edge: string, ms: number) => {
    const fingerprint = await digest(
      JSON.stringify([zone, id, view, root.seq, kind, origin, direction, start, end, edge, ms]),
    );
    return edge + '.' + ms + '.' + fingerprint;
  };
  const timeline = view === 'timeline';
  const where: string[] = [];
  const params: Arg[] = [];
  const branches = (direction ? [direction] : (['in', 'out'] as const)).map((side) => {
    params.push(zone, id);
    return links(side);
  });
  if (view === 'identity') {
    where.push("json_extract(e.doc,'$.payload.kind') IN (?,?)");
    params.push(duplicateKind, 'tupa.entity.v1.identity');
  } else where.push('e.deleted=0 AND n.deleted=0');
  if (kind) {
    where.push("json_extract(e.doc,'$.payload.kind')=?");
    params.push(kind);
  }
  if (origin) {
    where.push("json_extract(e.doc,'$.payload.origin')=?");
    params.push(origin);
  }
  if (start) {
    where.push(`${occurred}>=?`);
    params.push(start);
  }
  if (end) {
    where.push(`${occurred}<?`);
    params.push(end);
  }
  if (after) {
    const [last, stamp] = after.split('.');
    const edge = uuid.parse(last);
    const ms = Number(stamp);
    requireThat(Number.isFinite(new Date(ms).getTime()));
    requireThat(after === (await cursor(edge, ms)), 409, 'graph_changed');
    if (timeline) {
      const at = new Date(ms).toISOString();
      where.push(`(${occurred}<? OR (${occurred}=? AND e.id>?))`);
      params.push(at, at, edge);
    } else {
      where.push('e.id>?');
      params.push(edge);
    }
  }
  const rows = await db.all<Row>(
    `WITH adjacent AS (${branches.join(' UNION ALL ')}) ${select()}
     WHERE ${where.join(' AND ')} ORDER BY ${timeline ? 'occurred DESC,' : ''} e.id LIMIT ?`,
    ...params,
    limit + 1,
  );
  const page: EntityGraphPage = {
    entity: {
      zoneId: zone,
      id,
      type: root.type,
      revision: root.revision,
      label: root.label.trim(),
    },
    items: rows.slice(0, limit).map((row) => describe(root, row)),
  };
  if (rows.length > limit) {
    const last = rows[limit - 1]!;
    page.next = await cursor(last.relationId, timeline ? Date.parse(last.occurred) : 0);
  }
  const [now] = await db.all<{ seq: number }>(generation, zone);
  requireThat(now?.seq === root.seq, 409, 'graph_changed');
  await recheckPrincipal(platform, p);
  return page;
}

// Query a complete frontier per hop. Only live, current duplicate reviews
// may bridge nodes. Ordinary active links preserve their asserted origin.
const expand = `WITH adjacent AS (${links('in', true)} UNION ALL ${links('out', true)})
  ${select('e.parent AS parentId,a.op AS parentRevision,a.stamp AS parentStamp,')}
  JOIN records a ON a.zone=e.zone AND a.id=e.parent
  WHERE e.deleted=0 AND n.deleted=0 AND a.deleted=0
    AND e.id NOT IN (SELECT value FROM json_each(?))
    AND (e.direction='out' OR e.neighbor NOT IN (SELECT value FROM json_each(?)))
    AND (?=1 OR json_extract(e.doc,'$.payload.origin')!='ai')
    AND (json_extract(e.doc,'$.payload.kind')!=? OR (
      json_extract(e.doc,'$.payload.origin')='manual' AND n.type=a.type
      AND json_extract(e.doc,'$.payload.fromRevision')=CASE e.direction WHEN 'out' THEN a.op ELSE n.op END
      AND json_extract(e.doc,'$.payload.toRevision')=CASE e.direction WHEN 'out' THEN n.op ELSE a.op END
      AND json_extract(e.doc,'$.payload.fromClock')=CASE e.direction WHEN 'out' THEN a.stamp ELSE n.stamp END
      AND json_extract(e.doc,'$.payload.toClock')=CASE e.direction WHEN 'out' THEN n.stamp ELSE a.stamp END
    ))
  ORDER BY e.id LIMIT ?`;

export async function graphNeighborhood(
  platform: Platform,
  p: Principal,
  key: string,
  input: unknown,
): Promise<KnowledgeGraph> {
  session(p);
  const { depth, limit, includeInferred } = knowledgeQuery.parse(input);
  const zone = p.zoneId;
  const { seq, stamp: _, ...entity } = await graphRoot(platform, zone, uuid.parse(key));
  entity.label = entity.label.trim();
  const items: KnowledgeGraph['items'] = [];
  const visited = new Set([entity.id]);
  let frontier = [entity.id],
    truncated = false;
  for (let level = 1; level <= depth && frontier.length; level++) {
    const batch = JSON.stringify(frontier);
    const available = limit - items.length;
    const rows = await platform.db.all<
      Row & { parentId: string; parentStamp: string; parentRevision: string }
    >(
      expand,
      zone,
      batch,
      zone,
      batch,
      JSON.stringify(items.map((item) => item.relationId)),
      batch,
      includeInferred === 'yes' ? 1 : 0,
      duplicateKind,
      available + 1,
    );
    frontier = [];
    for (const row of rows.slice(0, available)) {
      const edge = describe({ revision: row.parentRevision, stamp: row.parentStamp }, row);
      const status = edge.status;
      requireThat(status === 'current' || status === 'unverified', 409, 'graph_changed');
      items.push({ ...edge, status, parentId: row.parentId, depth: level });
      if (!visited.has(row.id)) {
        visited.add(row.id);
        frontier.push(row.id);
      }
    }
    if (rows.length > available) {
      truncated = true;
      break;
    }
  }
  const [now] = await platform.db.all<{ seq: number }>(generation, zone);
  requireThat(now?.seq === seq, 409, 'graph_changed');
  await recheckPrincipal(platform, p);
  return { entity, items, truncated };
}
