import { upgrade, type CloudRecord, type Payload } from '@tupa/schemas';
import { changeSet, type ChangeSet } from '@tupa/schemas/change-sets';
import { rateLimit } from '../auth/credentials';
import {
  bytes,
  day,
  Failure,
  id,
  requireThat,
  type Platform,
  type Principal,
  type Statement,
} from '../core/platform';
import { Records, type Staging } from '../records/records';
import { personalSet, checkDeclaration, checkPrivateUndo } from './declared';
import { changeHints } from '../records/sync-watch';
import type { AppToolSet, Plan, Proposed, Write } from './contracts';

const lifetime = day;
const maximumWrites = 200;
const maximumBytes = 512 * 1024;

type Status = 'proposed' | 'applied' | 'dismissed' | 'undone';
/** What is left of a write once it was applied. The change feed has the content. */
type Applied = { kind: Write['kind']; id: string; base?: string; op: string; fields?: string[] };
interface Row {
  id: string;
  app: string;
  client: string | null;
  zone: string;
  zoneName: string | null;
  title: string;
  items: string;
  writes: string;
  state: Status;
  created: number;
  expires: number;
}
const columns =
  'id,app,client,zone,zone_name AS zoneName,title,items,writes,state,created,expires FROM change_sets';

function view(row: Row): ChangeSet {
  const expired = row.state === 'proposed' && row.expires <= Date.now();
  return changeSet.parse({
    id: row.id,
    app: row.app,
    zoneId: row.zone,
    status: expired ? 'expired' : row.state,
    title: row.title,
    items: JSON.parse(row.items),
    ...(row.client ? { clientName: row.client } : {}),
    createdAt: row.created,
    expiresAt: row.expires,
  });
}

// The owner's session sees every set. A credential sees only what it proposed.
const visible = 'owner=? AND (?=1 OR grant_id=?)';
const viewer = (p: Principal) => [p.user, Number(p.scope === 'session'), p.device] as const;

async function find(platform: Platform, p: Principal, key: string) {
  const [row] = await platform.db.all<Row>(
    `SELECT ${columns} WHERE id=? AND ${visible}`,
    key,
    ...viewer(p),
  );
  requireThat(row, 404, 'change_set_not_found');
  return row;
}

export const readChangeSet = async (platform: Platform, p: Principal, key: string) =>
  view(await find(platform, p, key));

export async function listChangeSets(
  platform: Platform,
  p: Principal,
  { before, limit = 20 }: { before?: string | undefined; limit?: number | undefined },
) {
  const rows = await platform.db.all<Row>(
    `SELECT ${columns} WHERE ${visible} AND id<? ORDER BY id DESC LIMIT ?`,
    ...viewer(p),
    before ?? 'g',
    limit + 1,
  );
  return {
    items: rows.slice(0, limit).map(view),
    ...(rows.length > limit ? { next: rows[limit - 1]!.id } : {}),
  };
}

interface Prepared {
  /** The last change of the zone these statements were checked against. */
  head: number;
  statements: Statement[];
  applied: Applied[];
}

/**
 * Turn edits into checked statements. Everything a normal record write checks is checked here too,
 * including the rules for money. The owner accepted these edits, so they are made in the owner's name.
 */
async function prepare(
  platform: Platform,
  p: Principal,
  set: AppToolSet,
  target: { zone: string; created: boolean },
  edits: (Write | (Applied & { undo: true }))[],
): Promise<Prepared> {
  const { db } = platform;
  const { zone } = target;
  const [at] = await db.all<{ head: number; live: number }>(
    `SELECT (SELECT coalesce(max(seq),0) FROM changes WHERE zone=?) AS head,
       EXISTS(SELECT 1 FROM zones z WHERE z.id=? AND z.space=? AND
         CASE WHEN ? IS NULL THEN 1 ELSE EXISTS(
           SELECT 1 FROM records r WHERE r.zone=z.id AND r.type=? AND r.deleted=0) END) AS live`,
    zone,
    zone,
    p.space,
    set.header,
    set.header,
  );
  requireThat(target.created || at?.live, 409, 'changed_since');
  // Undoing an edit needs the values from before it.
  const rows = await db.all<{ id: string; op: string; doc: string; before: string | null }>(
    `SELECT r.id,r.op,r.doc,c.doc AS before FROM json_each(?) e
     JOIN records r ON r.zone=? AND r.id=json_extract(e.value,'$.id')
     LEFT JOIN changes c ON c.zone=r.zone AND c.op=json_extract(e.value,'$.base')`,
    JSON.stringify(edits.map((edit) => ({ id: edit.id, base: 'base' in edit ? edit.base : null }))),
    zone,
  );
  const current = new Map(rows.map((row) => [row.id, row]));
  const read = (doc: string) => upgrade(JSON.parse(doc) as CloudRecord);
  const staging: Staging = {
    known: new Map(rows.map((row) => [row.id, read(row.doc)])),
    statements: [],
  };
  const owner: Principal = {
    user: p.user,
    device: p.device,
    token: p.token,
    scope: 'session',
    zone: null,
    space: p.space,
    zoneId: zone,
    admin: 0,
    verified: p.verified,
  };
  const records = new Records(db, owner, platform.catalog, staging);
  if (set.header === null) {
    const edit = edits[0];
    requireThat(p.scope === 'session' && !p.guest && edit, 403, 'app_forbidden');
    if (edit.kind === 'update') {
      const [type] = set.types;
      requireThat(
        !target.created &&
          type &&
          set.types.every((t) => t === type) &&
          edits.every((item) => item.kind === 'update'),
        422,
        'invalid_plan',
      );
      const updates = edits.filter(
        (item): item is Extract<Write, { kind: 'update' }> =>
          item.kind === 'update' && !('undo' in item),
      );
      if (updates.length) {
        requireThat(updates.length === edits.length, 422, 'invalid_plan');
        staging.statements.push(await checkDeclaration(platform, p, set.app, type, updates, zone));
      } else staging.statements.push(await checkPrivateUndo(platform, zone));
    } else {
      requireThat(
        edits.length === (target.created ? 2 : 1) &&
          edits.every((item) => item.kind === 'create') &&
          edit.kind === 'create',
        403,
        'app_forbidden',
      );
      if (!('undo' in edit)) {
        const header = edits[1];
        if (target.created)
          requireThat(
            header?.kind === 'create' && !('undo' in header) && !Object.keys(header.payload).length,
            422,
            'invalid_plan',
          );
        staging.statements.push(
          await checkDeclaration(
            platform,
            p,
            set.app,
            edit.type,
            [edit],
            zone,
            header && 'type' in header ? header.type : undefined,
          ),
        );
      }
    }
  }
  const applied: Applied[] = [];
  for (const edit of edits) {
    const op = id();
    const row = current.get(edit.id);
    if (edit.kind === 'create' && !('undo' in edit)) {
      requireThat(!row && set.types.includes(edit.type), 422, 'invalid_plan');
      await records.mutate({ id: edit.id, op, type: edit.type, patch: edit.payload }, 'create');
      applied.push({ kind: 'create', id: edit.id, op });
      continue;
    }
    const record = staging.known.get(edit.id);
    requireThat(
      row && record && row.op === ('undo' in edit ? edit.op : edit.base),
      409,
      'changed_since',
    );
    requireThat(set.types.includes(record.type), 422, 'invalid_plan');
    const change = { id: edit.id, op, expected: record.updatedAt };
    if ('undo' in edit) {
      if (edit.kind === 'update') {
        requireThat(row.before, 409, 'changed_since');
        const { payload } = read(row.before);
        const fields = edit.fields ?? [];
        const kept = fields.filter((name) => Object.hasOwn(payload, name));
        await records.mutate(
          {
            ...change,
            patch: Object.fromEntries(kept.map((name) => [name, payload[name]])) as Payload,
            unset: fields.filter((name) => !kept.includes(name)),
          },
          'edit',
        );
      } else await records.mutate({ ...change, deleted: edit.kind === 'create' }, 'edit');
    } else if (edit.kind === 'update') {
      requireThat(!record.deleted, 409, 'changed_since');
      await records.mutate({ ...change, patch: edit.patch, unset: edit.unset }, 'edit');
      const fields = [...Object.keys(edit.patch), ...edit.unset];
      applied.push({ kind: 'update', id: edit.id, base: edit.base, op, fields });
    } else {
      requireThat(!record.deleted, 409, 'changed_since');
      await records.mutate({ ...change, deleted: true }, 'edit');
      applied.push({ kind: 'remove', id: edit.id, base: edit.base, op });
    }
  }
  return { head: at!.head, statements: staging.statements, applied };
}

/** Store a plan. Checking it now means that a person is never asked about something that cannot work. */
export async function propose(
  platform: Platform,
  p: Principal,
  set: AppToolSet,
  plan: Plan,
): Promise<ChangeSet> {
  const { db } = platform;
  const { items, title, writes } = plan;
  requireThat(writes.length && items.length, 422, 'nothing_to_change');
  const encoded = JSON.stringify(writes);
  requireThat(
    writes.length <= maximumWrites && bytes(encoded).length <= maximumBytes,
    413,
    'too_many_changes',
  );
  requireThat(new Set(writes.map((write) => write.id)).size === writes.length, 422, 'invalid_plan');
  await rateLimit(platform, 'change-set', p.user, 120);
  const zone = plan.zoneId ?? id();
  await prepare(platform, p, set, { zone, created: !plan.zoneId }, writes);
  const now = Date.now();
  await db.run(
    `DELETE FROM change_sets WHERE id IN (
       SELECT id FROM change_sets WHERE state='proposed' AND expires<=? LIMIT 32)`,
    now - lifetime,
  );
  const row: Row = {
    id: id(),
    app: set.app,
    client: p.app?.credential.connection?.clientName ?? null,
    zone,
    // Zone names are unique. The offline SDK names a new one in the same way.
    zoneName: plan.zoneId ? null : `${set.label} · ${zone.slice(-10)}`,
    title,
    items: JSON.stringify(items),
    writes: encoded,
    state: 'proposed',
    created: now,
    expires: now + lifetime,
  };
  const result = view(row);
  await db.run(
    `INSERT INTO change_sets(id,owner,app,grant_id,client,zone,zone_name,title,items,writes,created,expires)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    row.id,
    p.user,
    row.app,
    p.scope === 'session' ? null : p.device,
    row.client,
    zone,
    row.zoneName,
    title,
    row.items,
    encoded,
    now,
    row.expires,
  );
  return result;
}

/** Add facts to a proposal that nobody has decided about. What the person reads stays the same. */
export async function complete(
  platform: Platform,
  p: Principal,
  set: AppToolSet,
  key: string,
  edit: (plan: Proposed) => Promise<Pick<Plan, 'writes' | 'known'>>,
) {
  const row = await find(platform, p, key);
  requireThat(row.app === set.app, 403, 'app_forbidden');
  const { status, items } = view(row);
  requireThat(status === 'proposed', 409, 'change_set_' + status);
  await rateLimit(platform, 'change-set', p.user, 120);
  const { writes, known } = await edit({
    writes: JSON.parse(row.writes) as Write[],
    items,
    zoneId: row.zone,
  });
  const encoded = JSON.stringify(writes);
  requireThat(bytes(encoded).length <= maximumBytes, 413, 'too_many_changes');
  await prepare(platform, p, set, { zone: row.zone, created: row.zoneName !== null }, writes);
  const saved = await platform.db.run(
    `UPDATE change_sets SET writes=? WHERE id=? AND owner=? AND state='proposed' AND writes=?`,
    encoded,
    row.id,
    p.user,
    row.writes,
  );
  requireThat(saved, 409, 'changed_since');
  return { changeSet: view(row), writes, known };
}

const goals = { apply: 'applied', undo: 'undone', dismiss: 'dismissed' } as const;

/** Save, undo or refuse a whole set. Repeating a decision that was already made changes nothing. */
export async function decide(
  platform: Platform,
  p: Principal,
  sets: readonly AppToolSet[],
  key: string,
  action: keyof typeof goals,
): Promise<ChangeSet> {
  const { db } = platform;
  const goal = goals[action];
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await find(platform, p, key);
    const set =
      sets.find(({ app }) => app === row.app) ??
      (p.scope === 'session' && row.app.includes('.')
        ? personalSet(
            row.app,
            view(row).items.map((item) => item.type),
          )
        : undefined);
    requireThat(set, 403, 'app_forbidden');
    if (row.state === goal) return view(row);
    requireThat(
      row.state === (action === 'undo' ? 'applied' : 'proposed'),
      409,
      'change_set_' + row.state,
    );
    const now = Date.now();
    requireThat(action !== 'apply' || row.expires > now, 409, 'change_set_expired');
    const created = row.zoneName !== null;
    let prepared: Prepared | undefined;
    if (action === 'apply')
      prepared = await prepare(
        platform,
        p,
        set,
        { zone: row.zone, created },
        JSON.parse(row.writes) as Write[],
      );
    if (action === 'undo') {
      const applied = JSON.parse(row.writes) as Applied[];
      // Later edits win. A new space must not lose its header while something else is in it.
      if (created) {
        const [other] = await db.all(
          `SELECT 1 FROM records WHERE zone=? AND deleted=0
           AND id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?)) LIMIT 1`,
          row.zone,
          row.writes,
        );
        requireThat(!other, 409, 'changed_since');
      }
      prepared = await prepare(
        platform,
        p,
        set,
        { zone: row.zone, created },
        applied.toReversed().map((edit) => ({ ...edit, undo: true as const })),
      );
    }
    const statements: Statement[] = [
      // The state, the credential and the zone must still be what they were a moment ago.
      [
        `INSERT INTO change_set_guard(valid) SELECT
           EXISTS(SELECT 1 FROM change_sets WHERE id=? AND owner=? AND state=?)
           AND EXISTS(SELECT 1 FROM sessions a JOIN users u ON u.id=a.user WHERE a.token=? AND a.user=?
             AND u.deleting=0 AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000)
           AND (?<0 OR (SELECT coalesce(max(seq),0) FROM changes WHERE zone=?)=?)`,
        row.id,
        p.user,
        row.state,
        p.token,
        p.user,
        prepared?.head ?? -1,
        row.zone,
        prepared?.head ?? -1,
      ],
    ];
    if (action === 'apply' && row.zoneName !== null)
      statements.push([
        'INSERT INTO zones(id,space,name) VALUES(?,?,?)',
        row.zone,
        p.space,
        row.zoneName,
      ]);
    statements.push(...(prepared?.statements ?? []), [
      `UPDATE change_sets SET state=?,writes=?,items=?,
         decided=coalesce(decided,?),undone=CASE ? WHEN 'undone' THEN ? END WHERE id=?`,
      goal,
      action === 'apply'
        ? JSON.stringify(prepared!.applied)
        : action === 'undo'
          ? row.writes
          : '[]',
      action === 'dismiss' ? '[]' : row.items,
      now,
      goal,
      now,
      row.id,
    ]);
    try {
      await db.batch(statements);
    } catch (error) {
      if (!String(error).includes('change_set_stale')) throw error;
      continue;
    }
    if (prepared) changeHints(db).wake(row.zone);
    return view(await find(platform, p, key));
  }
  throw new Failure(409, 'retry_write');
}
