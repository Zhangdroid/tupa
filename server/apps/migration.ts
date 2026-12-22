import type { AppDeclaration, AppMigrationInput } from '@tupa/schemas/apps';
import { upgrade, type CloudRecord } from '@tupa/schemas';
import { recheckPrincipal } from '../auth/credentials';
import { id, Failure, requireThat, type Platform, type Principal } from '../core/platform';
import { applyInitial, orderedJson, Records, tick, type Staging } from '../records/records';
import { changeHints } from '../records/sync-watch';
import { installedManifest } from './declarations';

type Previous = Awaited<ReturnType<typeof installedManifest>>;

export function validateUpgrade(before: Previous, next: AppDeclaration) {
  if (!before || (next.revision === undefined && before.manifest.revision === undefined))
    return JSON.stringify(next);
  const prior = before.manifest;
  if (orderedJson(prior) === orderedJson(next)) return before.raw;
  requireThat(
    next.revision !== undefined && next.revision > (prior.revision ?? 0),
    409,
    'app_revision_conflict',
  );
  // A field's storage type is stable. New required keys need a value for
  // old clients. Existing optional keys may become required with a default.
  for (const [type, old] of Object.entries(prior.types)) {
    const spec = next.types[type];
    requireThat(spec, 422, 'incompatible_app_schema');
    for (const [key, rule] of Object.entries(old.fields ?? {})) {
      const current = spec.fields?.[key];
      requireThat(
        current?.type === rule.type &&
          (rule.initial === undefined || current.initial === rule.initial),
        422,
        'incompatible_app_schema',
      );
    }
    for (const [key, rule] of Object.entries(spec.fields ?? {}))
      requireThat(
        !rule.required || old.fields?.[key]?.required || rule.initial !== undefined,
        422,
        'incompatible_app_schema',
      );
  }
  return JSON.stringify(next);
}

const pageSize = 8;

// Each bounded page is atomic. A retry skips already initialized records.
// The writer checks record size, field rules, catalog extensions and indexes.
export async function migrate(
  platform: Platform,
  p: Principal,
  app: string,
  input: AppMigrationInput,
) {
  const { db } = platform;
  const { revision, zoneId, after = '' } = input;
  const installed = await installedManifest(db, p.user, app);
  requireThat(installed, 404, 'app_not_installed');
  requireThat(installed.manifest.revision === revision, 409, 'app_revision_conflict');
  const [zone] = await db.all('SELECT 1 FROM zones WHERE id=? AND space=?', zoneId, p.space);
  requireThat(zone, 404, 'zone_not_found');
  const specs = installed.manifest.types;
  const types = Object.keys(specs).filter((type) =>
    Object.values(specs[type]!.fields ?? {}).some((rule) => rule.initial !== undefined),
  );
  const rows = await db.all<{ id: string; doc: string; op: string }>(
    `SELECT id,doc,op FROM records
    WHERE zone=? AND deleted=0 AND id>? AND type IN (SELECT value FROM json_each(?))
    ORDER BY id LIMIT ?`,
    zoneId,
    after,
    JSON.stringify(types),
    pageSize + 1,
  );
  const staging: Staging = {
    known: new Map(),
    statements: [
      [
        `INSERT INTO change_set_guard(valid) SELECT EXISTS(SELECT 1 FROM apps a
       JOIN sessions s ON s.user=a.owner JOIN users u ON u.id=s.user
       JOIN spaces h ON h.owner=u.id JOIN zones z ON z.space=h.id
       WHERE a.owner=? AND a.app=? AND a.manifest=? AND z.id=? AND s.scope='session'
       AND s.token=? AND min(s.until_ms,s.expires)>unixepoch('subsec')*1000 AND u.deleting=0)`,
        p.user,
        app,
        installed.raw,
        zoneId,
        p.token,
      ],
    ],
  };
  const records = new Records(db, { ...p, zoneId }, platform.catalog, staging);
  let changed = 0;
  for (const row of rows.slice(0, pageSize)) {
    const old = upgrade(JSON.parse(row.doc) as CloudRecord);
    const next = { ...old, payload: { ...old.payload }, clocks: { ...old.clocks } };
    if (!applyInitial(next, specs[old.type]!)) continue;
    next.updatedAt = tick(old.updatedAt, p.user);
    next.updatedBy = p.user;
    const op = id();
    staging.statements.push(['INSERT INTO app_default_writes(op) VALUES(?)', op]);
    await records.write(next, op, old, undefined, row.op);
    staging.statements.push(['DELETE FROM app_default_writes WHERE op=?', op]);
    staging.statements.push([
      'INSERT INTO change_set_guard(valid) SELECT EXISTS(SELECT 1 FROM records WHERE zone=? AND id=? AND op=?)',
      zoneId,
      row.id,
      op,
    ]);
    changed++;
  }
  if (changed) {
    try {
      await db.batch(staging.statements);
    } catch (error) {
      if (String(error).includes('change_set_stale')) throw new Failure(409, 'migration_changed');
      throw error;
    }
    changeHints(db).wake(zoneId);
  }
  await recheckPrincipal(platform, p);
  return {
    revision,
    zoneId,
    changed,
    scanned: Math.min(pageSize, rows.length),
    ...(rows.length > pageSize ? { next: rows[pageSize - 1]!.id } : {}),
  };
}
