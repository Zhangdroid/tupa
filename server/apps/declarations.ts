import {
  appDeclaration,
  recordTypeDeclaration,
  type RecordTypeDeclaration,
} from '@tupa/schemas/apps';
import type { DB, Statement } from '../core/platform';

export async function installedManifest(db: DB, owner: string, app: string) {
  const [row] = await db.all<{ manifest: string }>(
    'SELECT manifest FROM apps WHERE owner=? AND app=?',
    owner,
    app,
  );
  return row && { raw: row.manifest, manifest: appDeclaration.parse(JSON.parse(row.manifest)) };
}

// Built-in types have fixed meanings. A declaration can never redefine them.
export async function declaredType(
  db: DB,
  zone: string,
  type: string,
): Promise<RecordTypeDeclaration | undefined> {
  return (await declaredTypes(db, zone, [type])).get(type);
}

// A credential can span dozens of types. Resolve one consistent snapshot and
// use the (owner, app) key to skip unrelated publishers, including nested IDs.
export async function declaredTypes(db: DB, zone: string, types: string[]) {
  const custom = types.filter((type) => !type.startsWith('tupa.'));
  const found = new Map<string, RecordTypeDeclaration>();
  if (!custom.length) return found;
  const [sql, ...values] = declarationRows(zone, custom);
  const rows = await db.all<{ type: string; declaration: string }>(sql, ...values);
  for (const row of rows)
    found.set(row.type, recordTypeDeclaration.parse(JSON.parse(row.declaration)));
  return found;
}

function declarationRows(zone: string, custom: string[], owner?: string) {
  const prefixes = new Set<string>();
  for (const type of custom)
    for (let i = type.indexOf('.'); i >= 0; i = type.indexOf('.', i + 1))
      prefixes.add(type.slice(0, i));
  return [
    `SELECT t.key AS type,t.value AS declaration FROM apps a JOIN json_each(a.manifest,'$.types') t
     WHERE a.owner=${owner ? '?' : '(SELECT s.owner FROM zones z JOIN spaces s ON s.id=z.space WHERE z.id=?)'} AND a.app IN (SELECT value FROM json_each(?))
       AND t.key IN (SELECT value FROM json_each(?))`,
    owner ?? zone,
    JSON.stringify([...prefixes]),
    JSON.stringify(custom),
  ] as const;
}

// Compare the exact stored JSON again at commit, including the absence of
// a declaration. A concurrent install must cause a retry with the new rules.
export async function writeDeclaration(db: DB, zone: string, type: string, owner?: string) {
  if (type.startsWith('tupa.')) return;
  const [sql, ...params] = declarationRows(zone, [type], owner);
  const [row] = await db.all<{ declaration: string }>(sql, ...params);
  return {
    declaration: row && recordTypeDeclaration.parse(JSON.parse(row.declaration)),
    guard: `(SELECT declaration FROM (${sql})) IS ?`,
    args: [...params, row?.declaration ?? null],
  };
}

export async function datedTypes(db: DB, owner: string) {
  const rows = await db.all<{ type: string }>(
    `SELECT t.key AS type FROM apps a JOIN json_each(a.manifest,'$.types') t
     WHERE a.owner=? AND json_extract(t.value,'$.start') IS NOT NULL`,
    owner,
  );
  return rows.map(({ type }) => type);
}

// Rebuild derived search data after the meaning of a field changes.
export function reindexTypes(
  owner: string,
  app: string,
  expected: string | null,
  types: string[],
): Statement[] {
  if (!types.length) return [];
  // Discard old titles and dates in the same transaction. A pending job alone
  // would leave private metadata searchable under its new field permissions.
  const affected = `FROM spaces s JOIN zones z ON z.space=s.id JOIN records r ON r.zone=z.id
     WHERE s.owner=? AND r.deleted=0 AND r.type IN (SELECT value FROM json_each(?))
       AND (SELECT manifest FROM apps WHERE owner=? AND app=?) IS ?`;
  const args = [owner, JSON.stringify(types), owner, app, expected];
  return [
    [`DELETE FROM memory_docs WHERE (zone,id) IN (SELECT r.zone,r.id ${affected})`, ...args],
    [
      `INSERT INTO memory_jobs(zone,id,op) SELECT r.zone,r.id,r.op ${affected}
     ON CONFLICT(zone,id) DO UPDATE SET op=excluded.op,attempts=0,due=0,lease=NULL`,
      ...args,
    ],
  ];
}
