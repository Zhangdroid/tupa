import { requireThat, type DB, type Principal } from '../core/platform';

// Resolve the intersection again at commit time. Issuance pins the type list,
// while an uninstall, type withdrawal, token revocation or expiry takes effect
// even if the client is still sending bytes.
const authorized = `
  FROM sessions s JOIN users u ON u.id=s.user
  JOIN apps a ON a.owner=s.user AND a.app=json_extract(s.app_access,'$.appId')
  JOIN json_each(a.manifest,'$.types') t
  WHERE s.token=? AND s.scope='app' AND s.zone=? AND u.deleting=0
    AND min(s.until_ms,s.expires)>unixepoch('subsec')*1000
    AND json_extract(t.value,'$.attachments')=1
    AND t.key IN (SELECT value FROM json_each(s.app_access,'$.assetTypes'))`;

export function appAttachment(db: DB, p: Principal, hash: string) {
  const args = [p.token, p.zoneId] as const;
  const guard = `EXISTS(SELECT 1 ${authorized})`;
  return {
    guard,
    args,
    async check() {
      requireThat((await db.all('SELECT 1 WHERE ' + guard, ...args)).length, 403, 'app_forbidden');
    },
    // Only call after verifying the full digest, including on deduplication.
    async remember() {
      const accepted = await db.run(
        `INSERT INTO app_asset_uploads(owner,app,zone,hash,type)
        SELECT a.owner,a.app,s.zone,?,t.key ${authorized}
          AND EXISTS(SELECT 1 FROM blobs WHERE zone=s.zone AND hash=?)
        ON CONFLICT(owner,app,zone,hash,type) DO UPDATE SET hash=excluded.hash`,
        hash,
        ...args,
        hash,
      );
      requireThat(accepted, 403, 'app_forbidden');
    },
    async readable() {
      const [visible] = await db.all(
        `SELECT 1 ${authorized}
          AND EXISTS(SELECT 1 FROM app_asset_uploads h JOIN records r
            ON r.zone=h.zone AND r.type=h.type AND json_extract(r.doc,'$.payload.assetId')=h.hash
            WHERE h.owner=a.owner AND h.app=a.app AND h.zone=s.zone AND h.hash=?
              AND h.type=t.key AND r.deleted=0) LIMIT 1`,
        ...args,
        hash,
      );
      requireThat(visible, 404, 'asset_not_found');
    },
  };
}
