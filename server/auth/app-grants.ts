import {
  appGrantInput,
  appGrantPreviewInput,
  evidencePolicies,
  revokeAppGrantsInput,
  storedGrant,
  type AppGrant,
} from '@tupa/schemas/evidence';
import { uuid } from '@tupa/schemas';
import type { CloudApp } from '../api/types';
import { json } from '../api/request';
import { day, digest, id, random, requireThat, type Platform } from '../core/platform';
import { policyEvidence, resolveEvidence } from '../memory/evidence';
import { audit, rateLimit, recheckPrincipal } from './credentials';

// Mounted under the session-only account router. App IDs describe the intended
// recipient. Possession of a distinct revocable credential proves the grant.
export function appGrantRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  async function requireOwnedZone(zoneId: string, space: string) {
    const [zone] = await db.all('SELECT id FROM zones WHERE id=? AND space=?', zoneId, space);
    requireThat(zone, 404, 'zone_not_found');
  }
  me.get('/app-grants/policies', (c) => c.json({ version: 1, items: evidencePolicies }));
  me.post('/app-grants/preview', async (c) => {
    const p = c.get('principal');
    const { zoneId, policy, limit, after } = appGrantPreviewInput.parse(await json(c));
    await requireOwnedZone(zoneId, p.space);
    const page = await policyEvidence(db, zoneId, policy, limit, after);
    await recheckPrincipal(platform, p);
    return c.json({ version: 1, ...page });
  });
  me.post('/app-grants', async (c) => {
    const p = c.get('principal');
    const { expiresInDays, ...grant } = appGrantInput.parse(await json(c));
    const { zoneId } = grant;
    if ('sources' in grant) {
      const { sources } = grant;
      requireThat(
        sources.every((ref) => ref.zoneId === zoneId) &&
          new Set(sources.map((ref) => ref.digest)).size === sources.length,
        400,
        'invalid_sources',
      );
    }
    await rateLimit(platform, 'app-grant', p.user, 20);
    await requireOwnedZone(zoneId, p.space);
    if ('sources' in grant) {
      const resolved = await resolveEvidence(db, zoneId, grant.sources);
      requireThat(resolved.length === grant.sources.length, 409, 'evidence_changed');
    }
    const token = random();
    const createdAt = Date.now();
    const info: AppGrant = {
      ...grant,
      id: id(),
      createdAt,
      expiresAt: createdAt + expiresInDays * day,
    };
    const inserted = await db.run(
      `INSERT INTO sessions(token,user,device,expires,until_ms,scope,zone,created,app_grant)
       SELECT ?,t.user,?,?,?,'evidence',?,?,? FROM sessions t JOIN users u ON t.user=u.id
       WHERE t.token=? AND t.scope='session' AND t.expires>? AND u.deleting=0`,
      await digest(token),
      info.id,
      info.expiresAt,
      info.expiresAt,
      zoneId,
      createdAt,
      JSON.stringify(grant),
      p.token,
      createdAt,
    );
    requireThat(inserted, 401, 'invalid_token');
    await audit(platform, p.user, 'app_grant_created', info.id);
    return c.json({ ...info, token }, 201);
  });
  me.get('/app-grants', async (c) => {
    const rows = await db.all<{ id: string; createdAt: number; expiresAt: number; config: string }>(
      `SELECT device AS id,created AS createdAt,expires AS expiresAt,app_grant AS config
       FROM sessions WHERE user=? AND scope='evidence' AND expires>? ORDER BY created DESC,device`,
      c.get('principal').user,
      Date.now(),
    );
    return c.json({
      items: rows.map(({ config, ...row }) => ({
        ...row,
        ...storedGrant.parse(JSON.parse(config)),
      })),
    });
  });
  me.delete('/app-grants', async (c) => {
    const p = c.get('principal');
    const { appId, zoneId } = revokeAppGrantsInput.parse(c.req.query());
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    await requireOwnedZone(zoneId, p.space);
    const matching = `FROM sessions WHERE user=? AND scope='evidence'
      AND zone=? AND json_extract(app_grant,'$.appId')=?`;
    const args = [p.user, zoneId, appId];
    await db.batch([
      [
        `INSERT INTO audit(user,action,at,device)
        SELECT user,'app_grant_revoked',?,device ` + matching,
        Date.now(),
        ...args,
      ],
      ['DELETE ' + matching, ...args],
    ]);
    return c.body(null, 204);
  });
  me.delete('/app-grants/:id', async (c) => {
    const grantId = uuid.parse(c.req.param('id'));
    const p = c.get('principal');
    const revoked = await db.run(
      "DELETE FROM sessions WHERE user=? AND device=? AND scope='evidence'",
      p.user,
      grantId,
    );
    if (revoked) await audit(platform, p.user, 'app_grant_revoked', grantId);
    return c.body(null, 204);
  });
}
