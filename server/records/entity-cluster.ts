import { uuid } from '@tupa/schemas';
import { duplicateCandidate, duplicateKind } from '@tupa/schemas/entities';
import { entityClusterQuery, type EntityCluster } from '@tupa/schemas/entity-cluster';
import { session } from '../api/request';
import { recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform, type Principal } from '../core/platform';

const generation = 'SELECT coalesce(max(seq),0) AS seq FROM changes WHERE zone=?';
function expand(parent: 'from' | 'to') {
  const child = parent === 'from' ? 'to' : 'from';
  const index = parent === 'from' ? 'forward_link' : 'reverse_link';
  return `SELECT id,op,zone,doc,json_extract(doc,'$.payload.${parent}') AS parent,
    json_extract(doc,'$.payload.${child}') AS child
    FROM records INDEXED BY ${index}
    WHERE type='tupa.relation' AND zone=? AND deleted=0
    AND json_extract(doc,'$.payload.${parent}') IN (SELECT value FROM json_each(?))
    AND json_extract(doc,'$.payload.kind')=? AND json_extract(doc,'$.payload.origin')='manual'`;
}
// Traverse each direction through the zone's link indexes. Only current direct
// reviews may bridge nodes. Choose one deterministic parent per shortest path.
const expandSql = `WITH edges AS (${expand('from')} UNION ALL ${expand('to')}),
  candidates AS (
    SELECT e.id AS relationId,e.op AS relationRevision,e.parent AS parentId,e.child AS id,
      json_extract(e.doc,'$.payload.evidence') AS basis,
      row_number() OVER (PARTITION BY e.child ORDER BY e.parent,e.id) AS rank
    FROM edges e
    JOIN records a ON a.zone=e.zone AND a.id=json_extract(e.doc,'$.payload.from')
    JOIN records b ON b.zone=e.zone AND b.id=json_extract(e.doc,'$.payload.to')
    WHERE a.deleted=0 AND b.deleted=0 AND a.type=? AND b.type=?
      AND a.op=json_extract(e.doc,'$.payload.fromRevision') AND b.op=json_extract(e.doc,'$.payload.toRevision')
      AND a.stamp=json_extract(e.doc,'$.payload.fromClock') AND b.stamp=json_extract(e.doc,'$.payload.toClock')
      AND e.child NOT IN (SELECT value FROM json_each(?))
  )
  SELECT c.id,c.parentId,c.relationId,c.relationRevision,c.basis,r.op AS revision,
    CASE r.type WHEN 'tupa.event' THEN json_extract(r.doc,'$.payload.title') ELSE json_extract(r.doc,'$.payload.name') END AS label
  FROM candidates c JOIN records r ON r.zone=? AND r.id=c.id
  WHERE c.rank=1 ORDER BY c.id LIMIT ?`;
type Member = EntityCluster['items'][number];
type Row = Pick<Member, 'id' | 'revision' | 'label'> & Member['via'];

export async function identityCluster(
  platform: Platform,
  p: Principal,
  key: string,
  input: unknown,
): Promise<EntityCluster> {
  session(p);
  const { db } = platform;
  const { depth, limit } = entityClusterQuery.parse(input);
  const zone = p.zoneId;
  const [root] = await db.all<EntityCluster['entity'] & { seq: number }>(
    `SELECT id,zone AS zoneId,type,op AS revision,(${generation}) AS seq,
      CASE type WHEN 'tupa.event' THEN json_extract(doc,'$.payload.title') ELSE json_extract(doc,'$.payload.name') END AS label
      FROM records WHERE zone=? AND id=? AND deleted=0`,
    zone,
    zone,
    uuid.parse(key),
  );
  requireThat(root, 404, 'record_not_found');
  const { seq, ...entity } = root;
  requireThat(
    duplicateCandidate.shape.type.safeParse(entity.type).success,
    422,
    'invalid_entity_type',
  );
  entity.label = entity.label.trim();
  const items: Member[] = [];
  const seen = [entity.id];
  let frontier = seen.slice();
  let complete = true;
  for (let distance = 1; frontier.length; distance++) {
    // Probe one additional member at the depth or size boundary. Do not give
    // a representative to a partial component, even if its minimum looks stable.
    const available = distance > depth ? 0 : limit - items.length;
    const filter = [zone, JSON.stringify(frontier), duplicateKind];
    const rows = await db.all<Row>(
      expandSql,
      ...filter,
      ...filter,
      entity.type,
      entity.type,
      JSON.stringify(seen),
      zone,
      available + 1,
    );
    frontier = [];
    for (const { id, revision, label, ...via } of rows.slice(0, available)) {
      seen.push(id);
      frontier.push(id);
      items.push({
        id,
        revision,
        label: label.trim(),
        via,
        distance,
        assessment: distance === 1 ? 'direct' : 'transitive',
      });
    }
    if (rows.length > available) {
      complete = false;
      break;
    }
  }
  const [now] = await db.all<{ seq: number }>(generation, zone);
  requireThat(now?.seq === seq, 409, 'graph_changed');
  await recheckPrincipal(platform, p);
  return { entity, items, complete, ...(complete ? { representativeId: seen.sort()[0]! } : {}) };
}
