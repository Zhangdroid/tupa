import { upgrade, type CloudRecord } from '@tupa/schemas';
import { removeAsset } from '../assets/routes';
import { id, type Platform, type Principal, type Statement } from '../core/platform';
import { tick } from './records';

/** Some hosts limit the statements of one request, so a trip goes in steps. */
const step = 10;

/**
 * Erases one deleted record, or without an ID everything in a deleted zone. What stays is an empty
 * mark that it is gone, because a copy on a device that was offline has to learn of it. True when
 * nothing is left.
 */
export async function erase(
  platform: Pick<Platform, 'db' | 'storage'>,
  who: Principal,
  zone: string,
  record?: string,
) {
  const { db } = platform;
  // The first record names the zone in the bin. It goes last, so that an interruption can be repeated.
  const rows = await db.all<{ doc: string }>(
    `SELECT doc FROM records WHERE zone=? ${record ? 'AND id=?' : ''}
     AND json_extract(doc,'$.payload')<>'{}'
     ORDER BY type<>'tupa.relation',id DESC LIMIT ?`,
    zone,
    ...(record ? [record] : []),
    step + 1,
  );
  const batch = rows
    .slice(0, step)
    .map(({ doc }) => ({ doc, old: upgrade(JSON.parse(doc) as CloudRecord) }));
  const ids = JSON.stringify(batch.map(({ old }) => old.id));
  const files = await db.all<{ hash: string }>(
    `SELECT DISTINCT json_extract(doc,'$.payload.assetId') AS hash FROM changes
     WHERE zone=? AND id IN (SELECT value FROM json_each(?))
       AND json_type(doc,'$.payload.assetId')='text'`,
    zone,
    ids,
  );
  const statements = batch.flatMap(({ doc, old }): Statement[] => {
    const stamp = tick(old.updatedAt, who.user);
    const op = id();
    const mark: CloudRecord = {
      id: old.id,
      zoneId: zone,
      type: old.type,
      schemaVersion: 1,
      createdAt: old.createdAt,
      updatedAt: stamp,
      updatedBy: who.user,
      clocks: { deleted: stamp },
      deleted: true,
      payload: {},
    };
    return [
      // Someone may have brought a single thing back in the meantime.
      [
        `UPDATE records SET doc=?,op=?,stamp=?,deleted=1,search='',source=NULL
         WHERE zone=? AND id=? AND doc=?`,
        JSON.stringify(mark),
        op,
        stamp,
        zone,
        old.id,
        doc,
      ],
      [
        `DELETE FROM changes WHERE zone=? AND id=? AND op<>?
         AND EXISTS(SELECT 1 FROM records WHERE zone=? AND id=? AND op=?)`,
        zone,
        old.id,
        op,
        zone,
        old.id,
        op,
      ],
      // Suggested edits name what they changed.
      ['DELETE FROM change_sets WHERE zone=? AND instr(writes||items,?)>0', zone, old.id],
    ];
  });
  if (statements.length) await db.batch(statements);
  for (const { hash } of files) await removeAsset(platform, zone, hash);
  if (rows.length > step) return false;
  if (!record)
    await db.batch([
      ['DELETE FROM grants WHERE zone=?', zone],
      ['DELETE FROM zone_members WHERE zone=?', zone],
      ['DELETE FROM zone_invites WHERE zone=?', zone],
      ['DELETE FROM change_sets WHERE zone=?', zone],
    ]);
  return true;
}
