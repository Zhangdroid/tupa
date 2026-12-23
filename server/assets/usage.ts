import type { CloudApp } from '../api/types';
import type { Platform } from '../core/platform';
import { quotaOf } from './quota';

export function storageUsageRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  app.get('/v1/storage', async (c) => {
    const p = c.get('principal');
    const [totals] = await db.all(
      `SELECT count(*) AS assets,coalesce(sum(size),0) AS bytes FROM blobs WHERE zone=?`,
      p.zoneId,
    );
    if (p.scope !== 'session') return c.json({ zone: p.zoneId, ...totals });
    const [owner] = await db.all(
      `SELECT coalesce(sum(blobs.size),0) AS used FROM users JOIN spaces ON spaces.owner=users.id JOIN zones ON zones.space=spaces.id LEFT JOIN blobs ON blobs.zone=zones.id WHERE users.id=? GROUP BY users.id`,
      p.user,
    );
    return c.json({
      zone: p.zoneId,
      ...totals,
      account: { ...owner, quota: await quotaOf(platform, p.user) },
    });
  });
}
