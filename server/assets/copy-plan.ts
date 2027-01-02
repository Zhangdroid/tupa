import { z } from 'zod';
import { copyRule, type CopyRule, copyView } from '@tupa/schemas/copies';
import { targetId } from '@tupa/schemas/backups';
import { requireThat, type DB } from '../core/platform';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const config = z.array(
  z.strictObject({
    owner: z.uuidv7(),
    id: targetId,
    kind: copyView.shape.targets.element.shape.kind,
    repository: hash,
    tokenHash: hash,
  }),
);
export type Target = z.infer<typeof config>[number];
export function destinations(value?: string) {
  if (!value) return [];
  try {
    const list = config.parse(JSON.parse(value));
    for (const key of ['id', 'repository', 'tokenHash'] as const)
      if (new Set(list.map((t) => t[key])).size !== list.length) throw Error();
    return list;
  } catch {
    throw Error('invalid_copy_targets');
  }
}

const bills = ['tupa.purchase', 'tupa.participant', 'tupa.repayment', 'tupa.repaymentReversal'];
// These are shortcuts for record types. App grants and projections never confer ownership.
export const apps: Record<string, string[]> = {
  book: ['tupa.book', 'tupa.highlight', 'tupa.participant'],
  clip: ['tupa.bookmark'],
  habits: [],
  home: ['tupa.task', ...bills],
  money: ['tupa.expense', 'tupa.projectionNote', ...bills],
  note: ['tupa.note'],
  people: ['tupa.person'],
  photos: ['tupa.photo', 'tupa.video'],
  todo: ['tupa.task'],
  trip: [
    'tupa.trip',
    'tupa.event',
    'tupa.booking',
    'tupa.place',
    'tupa.visit',
    'tupa.task',
    'tupa.file',
    ...bills,
  ],
};

export async function appTypes(db: DB, owner: string) {
  const groups = { ...apps };
  const types = await db.all<{ type: string }>(
    `SELECT DISTINCT r.type FROM records r
    JOIN zones z ON r.zone=z.id JOIN spaces s ON s.id=z.space WHERE s.owner=? AND r.type LIKE 'app.%'`,
    owner,
  );
  for (const { type } of types) {
    const app = targetId.safeParse(type.split('.')[1]);
    if (app.success && !Object.hasOwn(groups, app.data)) groups[app.data] = [];
  }
  return groups;
}

export async function planFor(db: DB, owner: string) {
  const [row] = await db.all<{ revision: number; rules: string }>(
    'SELECT revision,rules FROM copy_plans WHERE owner=?',
    owner,
  );
  const rules = z.record(z.string(), z.array(copyRule)).parse(JSON.parse(row?.rules ?? '{}'));
  return { rules, revision: row?.revision ?? 0 };
}

// A different drive must not inherit consent, old receipts or completed runs.
export function repositoryKey(t: Target) {
  return t.kind === 'google-drive' || t.kind === 'icloud-drive'
    ? t.kind + '/' + t.repository
    : t.repository;
}
export function binding(t: Target) {
  return t.id + '/' + repositoryKey(t);
}
export function rulesFor(plan: Awaited<ReturnType<typeof planFor>>, t: Target) {
  return [...(plan.rules[binding(t)] ?? []), ...(plan.rules.excluded ?? [])];
}

export async function zonesFor(db: DB, owner: string) {
  return db.all<{ id: string; name: string; cursor: number }>(
    `SELECT z.id,z.name,
    coalesce((SELECT max(seq) FROM changes WHERE zone=z.id),0) cursor
    FROM zones z JOIN spaces s ON z.space=s.id JOIN users u ON s.owner=u.id
    WHERE u.id=? AND u.deleting=0 ORDER BY z.id`,
    owner,
  );
}

export async function checkRule(db: DB, owner: string, rule: CopyRule) {
  if (rule.scope === 'app') requireThat(Object.hasOwn(await appTypes(db, owner), rule.app));
  if (!('zone' in rule)) return;
  requireThat(
    (await zonesFor(db, owner)).some((z) => z.id === rule.zone),
    404,
    'zone_not_found',
  );
  if (!('id' in rule)) return;
  const [row] = await db.all<{ type: string }>(
    'SELECT type FROM records WHERE zone=? AND id=?',
    rule.zone,
    rule.id,
  );
  requireThat(
    row && (rule.scope !== 'collection' || row.type === 'tupa.collection'),
    404,
    'record_not_found',
  );
}

// The preview, owner, asset reader and receipt all use the very same selection.
export function selection(owner: string, rules: CopyRule[]) {
  const args = [
    JSON.stringify(rules.map((r) => (r.scope === 'app' ? { ...r, types: apps[r.app] ?? [] } : r))),
    owner,
  ];
  const sql = `WITH policy AS (
    SELECT CAST(key AS INTEGER) idx, value->>'scope' scope,value->>'zone' zone,value->>'id' id,
      value->>'type' type,value->>'app' app,value->'types' types FROM json_each(?)
  ), links AS (
    SELECT r.zone,r.id,r.doc->>'$.payload.from' parent,r.doc->>'$.payload.to' child
    FROM records r WHERE r.type='tupa.relation' AND r.deleted=0
      AND r.doc->>'$.payload.kind'='tupa.entity.v1.collectionMember'
  ), denied AS (
    SELECT r.zone,r.id,r.doc->>'$.payload.assetId' asset FROM records r JOIN policy p
      ON p.scope='exclude' AND p.zone=r.zone AND p.id=r.id
  ), candidates AS NOT MATERIALIZED (
    SELECT r.zone,r.id,r.type,r.doc,r.deleted,r.op,r.doc->>'$.payload.assetId' asset,
      EXISTS(SELECT 1 FROM denied d WHERE d.zone=r.zone AND
        (r.id=d.id OR (d.asset IS NOT NULL AND d.asset=r.doc->>'$.payload.assetId')
        OR (r.type='tupa.relation' AND d.id IN (r.doc->>'$.payload.from',r.doc->>'$.payload.to')))) excluded,
      (SELECT json_group_array(p.idx) FROM policy p WHERE
        p.scope='all' OR (p.scope='type' AND p.type=r.type) OR
        (p.scope='app' AND (r.type IN (SELECT value FROM json_each(p.types))
          OR r.type LIKE 'app.'||p.app||'.%')) OR
        (p.zone=r.zone AND (p.scope='zone' OR (p.scope='item' AND p.id=r.id)
          OR (p.scope='collection' AND (p.id=r.id OR EXISTS
           (SELECT 1 FROM links l WHERE l.zone=r.zone AND l.parent=p.id AND r.id IN (l.id,l.child))))))
      ) reasons
    FROM records r JOIN zones z ON z.id=r.zone JOIN spaces s ON s.id=z.space
    WHERE s.owner=?
  ), chosen AS NOT MATERIALIZED (SELECT * FROM candidates WHERE excluded=0 AND reasons!='[]')`;
  return { sql, args };
}

export async function totals(db: DB, t: Target, rules: CopyRule[]) {
  const { sql, args } = selection(t.owner, rules);
  const [result] = await db.all<{ count: number; bytes: number; current: number }>(
    sql +
      `
    SELECT count(*) count, count(cr.id) current,
      coalesce((SELECT sum(b.size) FROM blobs b JOIN (SELECT DISTINCT zone,asset FROM chosen WHERE asset IS NOT NULL) a
       ON b.zone=a.zone AND b.hash=a.asset),0) bytes
    FROM chosen c LEFT JOIN copy_receipts cr ON cr.repository=? AND cr.zone=c.zone AND cr.id=c.id AND cr.op=c.op`,
    ...args,
    repositoryKey(t),
  );
  return result!;
}
