import { projectionIndex } from './projection-index';
import type { Context } from 'hono';
import { json } from '../api/request';
import { deltaReader, visibleSnapshot } from './delta';
import { audited } from '../auth/access-audit';
import { definitionFor, type Projection } from './catalog';
import { pageInput, projectionAuditPurpose } from '@tupa/schemas/projections';
import type { CloudApp } from '../api/types';
import { digest, requireThat, type DB } from '../core/platform';
import { access, describe, type Access } from './access';

interface SourceRow {
  id: string;
  type: string;
  data: string;
  label?: string;
}

async function sources(db: DB, viewer: Access, definition: Projection<object>, ids?: string[]) {
  const selected = ids ? [JSON.stringify(ids)] : [];
  const { link } = definition;
  if (!link)
    return db.all<SourceRow>(
      `SELECT id,type,json_extract(doc,'$.payload') AS data FROM records
      WHERE zone=? AND deleted=0 AND type IN (SELECT value FROM json_each(?))
      ${ids ? 'AND id IN (SELECT value FROM json_each(?))' : ''} ORDER BY id`,
      viewer.zone,
      JSON.stringify(definition.types),
      ...selected,
    );
  const field = '$.payload.' + link.field + '.';
  return db.all<SourceRow>(
    `SELECT r.id,r.type,json_extract(r.doc,'$.payload') AS data,json_extract(target.doc,?) AS label
    FROM records r JOIN records target ON target.zone=r.zone AND target.id=json_extract(r.doc,?)
    WHERE r.zone=? AND r.type=? AND r.deleted=0 AND target.deleted=0 AND target.type=?
      AND json_extract(r.doc,?)=? AND json_extract(r.doc,?)=1
      ${ids ? 'AND r.id IN (SELECT value FROM json_each(?))' : ''} ORDER BY r.id`,
    '$.payload.' + link.label,
    field + link.reference,
    viewer.zone,
    link.type,
    link.target,
    field + 'participantId',
    viewer.participant,
    field + 'selected',
    ...selected,
  );
}
export async function render<T extends object>(
  definition: Projection<T>,
  rows: SourceRow[],
  viewer: Pick<Access, 'participant' | 'seed'>,
) {
  const items = [];
  for (const row of rows) {
    if (!definition.types.includes(row.type)) continue;
    const value = definition.project(row.type, JSON.parse(row.data), viewer.participant, row.label);
    if (value === undefined) continue;
    const fields = definition.output.parse(value);
    const key = await digest('entry:' + viewer.seed + ':' + row.id);
    const revision = await digest(
      'revision:' + viewer.seed + ':' + key + ':' + JSON.stringify(fields),
    );
    items.push({ ...fields, key, revision });
  }
  return items;
}

export function projectionReader(app: CloudApp, db: DB) {
  // Separate credential surface. A projection token never resolves to an
  // account or guest principal and cannot select a source zone.
  const load = async (viewer: Access) => {
    const definition = definitionFor(viewer.purpose);
    return render(definition, await sources(db, viewer, definition), viewer);
  };
  const index = projectionIndex(db, async (viewer, ids) => {
    const definition = definitionFor(viewer.purpose);
    const values = [];
    for (const row of await sources(db, viewer, definition, ids)) {
      const [item] = await render(definition, [row], viewer);
      if (item) values.push({ source: row.id, item });
    }
    return values;
  });
  const delta = deltaReader(index.headers, index.hydrate);
  async function read(c: Context, incremental: boolean) {
    const raw = c.req.header('authorization')?.match(/^Bearer (view_[a-f0-9]{64})$/i)?.[1];
    requireThat(raw, 401, 'projection_required');
    const hash = await digest(raw);
    const viewer = await access(db, hash);
    return audited(
      db,
      {
        user: viewer.subject,
        recipient: 'projection',
        source: 'http',
        appId: viewer.appId,
        grantId: viewer.id,
        purpose: projectionAuditPurpose(viewer.purpose),
      },
      async () => {
        requireThat(c.req.header('x-zone-id') === undefined, 403, 'zone_forbidden');
        if (incremental) {
          requireThat(!Object.keys(c.req.query()).length);
          return c.json(await delta(viewer, await json(c)));
        }
        const page = pageInput.parse(c.req.query());
        requireThat(Object.values(c.req.queries()).every((args) => args?.length === 1));
        const items = await load(viewer);
        const { scope } = await describe(viewer);
        const snapshot = await visibleSnapshot(scope, items);
        const offset = page.after ? items.findIndex((i) => i.key === page.after) + 1 : 0;
        const end = offset + Number(page.limit ?? 100);
        requireThat(
          !page.snapshot || (page.snapshot === snapshot && offset > 0),
          409,
          'snapshot_changed',
        );
        return c.json({
          version: 1,
          purpose: viewer.purpose,
          scope,
          snapshot,
          expiresAt: viewer.expiresAt,
          items: items.slice(offset, end),
          ...(end < items.length ? { next: items[end - 1]!.key } : {}),
        });
      },
      async () => {
        const current = await access(db, hash);
        requireThat(
          current.seed === viewer.seed && current.id === viewer.id,
          403,
          'access_changed',
        );
        requireThat(current.generation === viewer.generation, 409, 'snapshot_changed');
        requireThat(current.expiresAt === viewer.expiresAt, 403, 'access_changed');
      },
    );
  }
  app.get('/v1/projections', (c) => read(c, false));
  app.post('/v1/projections/delta', (c) => read(c, true));
}
