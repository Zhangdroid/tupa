import { upgrade, type CloudRecord } from '@tupa/schemas';
import { removeAsset } from '../assets/routes';
import { changeHints } from './sync-watch';
import { id, Failure, type Platform, type Principal, type Statement } from '../core/platform';
import { tick } from './records';

/** Some hosts limit the statements of one request, so a trip goes in steps. */
const step = 10;

/**
 * Erases one deleted personal record or one page of a deleted zone. What stays is an empty
 * mark that it is gone, because a copy on a device that was offline has to learn of it. True when
 * nothing is left.
 */
export async function erase(
  platform: Pick<Platform, 'db' | 'storage'>,
  who: Principal,
  zone: string,
  anchor: string,
  snapshot: { personal: number; op: string; head: number },
) {
  const { db } = platform;
  const record = snapshot.personal ? anchor : undefined;
  // The first record names the zone in the bin. It goes last, so that an interruption can be repeated.
  const rows = await db.all<{ doc: string }>(
    `SELECT doc FROM records WHERE zone=? ${record ? 'AND id=?' : ''}
     AND (deleted=0 OR json_extract(doc,'$.payload')<>'{}' OR source IS NOT NULL
       OR EXISTS(SELECT 1 FROM changes c WHERE c.zone=records.zone AND c.id=records.id AND c.op<>records.op))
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
  // The bin lookup and this batch must refer to the same deletion. For a
  // whole zone, also reject any write or restore since the page was authorized.
  // A personal item need not conflict with edits to other personal records.
  statements.unshift([
    `INSERT INTO change_set_guard(valid) SELECT EXISTS(
      SELECT 1 FROM records r JOIN zones z ON z.id=r.zone JOIN spaces s ON s.id=z.space
      JOIN users u ON u.id=s.owner JOIN sessions a ON a.user=u.id
      WHERE r.zone=? AND r.id=? AND r.deleted=1 AND r.op=?
        AND u.id=? AND u.deleting=0 AND a.token=? AND a.scope='session'
        AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000
        ${record ? '' : 'AND (SELECT max(seq) FROM changes WHERE zone=r.zone)=?'})`,
    zone,
    anchor,
    snapshot.op,
    who.user,
    who.token,
    ...(record ? [] : [snapshot.head]),
  ]);
  const done = rows.length <= step;
  if (!record && done)
    statements.push(
      ['DELETE FROM grants WHERE zone=?', zone],
      ['DELETE FROM zone_members WHERE zone=?', zone],
      ['DELETE FROM zone_invites WHERE zone=?', zone],
      ['DELETE FROM change_sets WHERE zone=?', zone],
    );
  try {
    await db.batch(statements);
  } catch (error) {
    if (String(error).includes('change_set_stale')) throw new Failure(409, 'erase_conflict');
    throw error;
  }
  changeHints(db).wake(zone);
  for (const { hash } of files) await removeAsset(platform, zone, hash);
  return done;
}
