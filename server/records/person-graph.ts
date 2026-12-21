import { normalizedEntityName } from '@tupa/schemas/entities';
import {
  personGraphInput,
  isolatePerson,
  type PersonGraph,
  type PersonGraphInput,
} from '@tupa/schemas/person-graph';
import { json } from '../api/request';
import type { CloudApp } from '../api/types';
import { rateLimit, recheckPrincipal } from '../auth/credentials';
import { requireThat, type Platform, type Principal, type DB } from '../core/platform';
import { graphNeighborhood } from './entity-graph';

type Proof = NonNullable<PersonGraph['members'][number]['proof']>;
type Match = Proof & {
  zoneId: string;
  personId: string;
  name: string;
  email: string;
  isolated: number;
};
const fields = `SELECT p.zone AS zoneId,p.id AS personId,json_extract(p.doc,'$.payload.name') AS name,
    c.id AS contactId,c.op AS contactRevision,e.id AS relationId,e.op AS relationRevision,
    json_extract(c.doc,'$.payload.email') AS email,
    EXISTS(SELECT 1 FROM identity_isolation i WHERE i.owner=? AND i.zone=p.zone AND i.person=p.id) AS isolated`;
const manual = `e.type='tupa.relation' AND e.deleted=0 AND json_extract(e.doc,'$.payload.kind')='tupa.entity.v1.identity'
  AND json_extract(e.doc,'$.payload.origin')='manual'
  AND p.deleted=0 AND p.type='tupa.person' AND c.deleted=0 AND c.type='tupa.contact'`;
const fromContact = `e.zone=c.zone AND json_extract(e.doc,'$.payload.from')=c.id`;
const toPerson = `p.zone=e.zone AND json_extract(e.doc,'$.payload.to')=p.id`;

// Read only contact and person attributes needed for matching. Recheck zone
// revisions and isolation after traversing all selected neighborhoods.
async function select(db: DB, p: Principal, input: PersonGraphInput) {
  const { zoneIds, zoneId, personId } = input;
  const zones = JSON.stringify(zoneIds);
  const versions = await db.all<{ id: string; seq: number }>(
    `SELECT z.id,coalesce((SELECT max(seq) FROM changes WHERE zone=z.id),0) AS seq
   FROM zones z WHERE z.space=? AND z.id IN (SELECT value FROM json_each(?)) ORDER BY z.id`,
    p.space,
    zones,
  );
  requireThat(versions.length === zoneIds.length, 404, 'zone_not_found');
  const [root] = await db.all<{ isolated: number }>(
    `SELECT EXISTS(SELECT 1 FROM identity_isolation WHERE owner=? AND zone=? AND person=?) AS isolated
  FROM records WHERE zone=? AND id=? AND type='tupa.person' AND deleted=0`,
    p.user,
    zoneId,
    personId,
    zoneId,
    personId,
  );
  requireThat(root, 404, 'record_not_found');
  const result = { versions, isolated: !!root.isolated, group: [] as Match[] };
  if (root.isolated || zoneIds.length === 1) return result;
  // Multiple identity assertions, even two identical ones, require review.
  const links = await db.all<Match>(
    fields +
      ` FROM records p JOIN records e ON ${toPerson}
  JOIN records c ON ${fromContact} WHERE ${manual} AND p.zone=? AND p.id=? LIMIT 2`,
    p.user,
    zoneId,
    personId,
  );
  const seed = links[0];
  if (links.length !== 1 || !seed?.email) return result;
  const rows = await db.all<Match>(
    fields +
      ` FROM records c INDEXED BY identity_contact
  JOIN records e ON ${fromContact} JOIN records p ON ${toPerson}
  WHERE ${manual} AND c.zone IN (SELECT value FROM json_each(?))
  AND json_extract(c.doc,'$.payload.email')=? ORDER BY c.zone,p.id,e.id LIMIT 7`,
    p.user,
    zones,
    seed.email,
  );
  if (
    rows.length < 2 ||
    new Set(rows.map((r) => r.zoneId)).size !== rows.length ||
    !rows.some((r) => r.zoneId === zoneId && r.personId === personId) ||
    rows.some((r) => normalizedEntityName(r.name) !== normalizedEntityName(seed.name))
  )
    return result;
  // A second contact with a different address on any candidate would make
  // reverse lookups disagree. Refuse that component in both directions.
  const [extra] = await db.all(
    `SELECT 1 FROM json_each(?) a JOIN records e ON e.zone=json_extract(a.value,'$[0]')
   AND json_extract(e.doc,'$.payload.to')=json_extract(a.value,'$[1]')
   JOIN records c ON ${fromContact} JOIN records p ON ${toPerson}
   WHERE ${manual} AND e.id<>json_extract(a.value,'$[2]') LIMIT 1`,
    JSON.stringify(rows.map((r) => [r.zoneId, r.personId, r.relationId])),
  );
  if (!extra) result.group = rows.filter((r) => !r.isolated);
  return result;
}

export function personGraphRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.post('/people/isolation', async (c) => {
    const p = c.get('principal');
    const { zoneId, personId, isolated } = isolatePerson.parse(await json(c));
    if (isolated) {
      const [row] = await db.all(
        `INSERT INTO identity_isolation(owner,zone,person)
      SELECT ?,r.zone,r.id FROM records r JOIN zones z ON z.id=r.zone
      WHERE z.space=? AND r.zone=? AND r.id=? AND r.type='tupa.person' AND r.deleted=0
      ON CONFLICT(owner,zone,person) DO UPDATE SET person=excluded.person RETURNING person`,
        p.user,
        p.space,
        zoneId,
        personId,
      );
      requireThat(row, 404, 'record_not_found');
    } else
      await db.run(
        'DELETE FROM identity_isolation WHERE owner=? AND zone=? AND person=?',
        p.user,
        zoneId,
        personId,
      );
    return c.body(null, 204);
  });
  me.post('/people/graph', async (c) => {
    const p = c.get('principal');
    const input = personGraphInput.parse(await json(c));
    await rateLimit(platform, 'person-graph', p.user, 90);
    const before = await select(db, p, input);
    const members: PersonGraph['members'] = [];
    const selected = [input, ...before.group.filter((row) => row.zoneId !== input.zoneId)];
    for (const { zoneId, personId } of selected) {
      const graph = await graphNeighborhood(platform, { ...p, zoneId }, personId, {
        depth: input.depth ?? 2,
        limit: input.limit ?? 20,
      });
      const row = before.group.find((r) => r.zoneId === zoneId);
      const proof =
        row && selected.length > 1
          ? {
              contactId: row.contactId,
              contactRevision: row.contactRevision,
              relationId: row.relationId,
              relationRevision: row.relationRevision,
            }
          : undefined;
      members.push({
        basis: zoneId === input.zoneId ? 'root' : 'contact_and_name',
        graph,
        ...(proof && { proof }),
      });
    }
    requireThat(
      JSON.stringify(before) === JSON.stringify(await select(db, p, input)),
      409,
      'graph_changed',
    );
    await recheckPrincipal(platform, p);
    return c.json({ version: 1, isolated: before.isolated, members });
  });
}
