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
  if (type.startsWith('tupa.')) return;
  const [row] = await db.all<{ declaration: string }>(
    `SELECT t.value AS declaration FROM zones z JOIN spaces s ON s.id=z.space
     JOIN apps a ON a.owner=s.owner JOIN json_each(a.manifest,'$.types') t
     WHERE z.id=? AND t.key=?`,
    zone,
    type,
  );
  return row && recordTypeDeclaration.parse(JSON.parse(row.declaration));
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
export function reindexTypes(owner: string, types: string[]): Statement {
  return [
    `INSERT INTO memory_jobs(zone,id,op) SELECT r.zone,r.id,r.op
     FROM spaces s JOIN zones z ON z.space=s.id JOIN records r ON r.zone=z.id
     WHERE s.owner=? AND r.deleted=0 AND r.type IN (SELECT value FROM json_each(?))
     ON CONFLICT(zone,id) DO UPDATE SET op=excluded.op,attempts=0,due=0,lease=NULL`,
    owner,
    JSON.stringify(types),
  ];
}
