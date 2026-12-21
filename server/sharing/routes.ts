import {
  day,
  digest,
  id,
  random,
  requireThat,
  type Platform,
  type Principal,
} from '../core/platform';
import { uuid } from '@tupa/schemas';
import { z } from 'zod';
import { displayName, tokenInput } from '../auth/validation';
import { rateLimit, sessionPrincipal } from '../auth/credentials';
import type { CloudApp } from '../api/types';
import type { Context } from 'hono';

const grant = z.object({
  zoneId: uuid,
  role: z.enum(['view', 'edit']).default('view'),
  days: z.int().min(1).max(90).default(30),
});
export const shareBodies = {
  'POST /v1/shares': grant.extend({ label: displayName, temporary: z.boolean().default(false) }),
  'POST /v1/shares/claim': z.object({ invitation: tokenInput, name: displayName }),
  'POST /v1/shares/{id}/approve': z.object({ code: z.string().regex(/^[0-9a-f]{8}$/) }),
  'POST /v1/shares/{id}/grants': grant,
};
const active = `FROM contacts c JOIN users u ON u.id=c.owner
 WHERE c.secret=? AND c.expires>? AND u.deleting=0`;
async function visitor(c: Context, platform: Platform) {
  const match = c.req.header('Authorization')?.match(/^Bearer (guest_[a-f0-9]{64})$/);
  requireThat(match?.[1], 401, 'invalid_guest');
  const [row] = await platform.db.all<{ id: string; state: string; owner: string }>(
    `SELECT c.id,c.state,u.name AS owner ` + active,
    await digest(match[1]),
    Date.now(),
  );
  requireThat(row, 401, 'invalid_guest');
  return row;
}
export async function guestPrincipal(
  platform: Platform,
  token: string,
  zone: string | undefined,
  method: string,
  path: string,
): Promise<Principal> {
  requireThat(zone, 403, 'zone_required');
  const now = Date.now(),
    hash = await digest(token);
  const [row] = await platform.db.all<{ id: string; space: string; role: string }>(
    `SELECT c.id,z.space,g.role FROM contacts c
    JOIN grants g ON g.contact=c.id JOIN zones z ON z.id=g.zone JOIN spaces s ON s.id=z.space AND s.owner=c.owner
    JOIN users u ON u.id=c.owner WHERE c.secret=? AND c.state='active' AND c.expires>? AND g.expires>? AND g.zone=?
    AND u.deleting=0 AND z.name!='Personal'`,
    hash,
    now,
    now,
    zone,
  );
  requireThat(row, 403, 'share_unavailable');
  const read =
    method === 'GET' &&
    /^\/v1\/(records(\/[a-f0-9-]+(\/related)?)?|search|timeline|sync(\/watch)?|assets\/[a-f0-9]{64})$/.test(
      path,
    );
  const write =
    row.role === 'edit' &&
    ((method === 'POST' && ['/v1/records', '/v1/sync'].includes(path)) ||
      (['PATCH', 'DELETE'].includes(method) && /^\/v1\/records\/[a-f0-9-]+$/.test(path)));
  requireThat(read || write, 403, 'share_forbidden');
  if (write) await rateLimit(platform, 'shared-write', row.id, 180);
  return {
    user: row.id,
    device: row.id,
    scope: row.role === 'edit' ? 'write' : 'read',
    token: hash,
    zone,
    zoneId: zone,
    space: row.space,
    admin: 0,
    verified: 0,
    guest: true,
  };
}

export function sharingRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  const owner = (c: Context) => sessionPrincipal(platform, c.req.header('Authorization'));
  async function checkZone(p: Principal, zone: string) {
    requireThat(
      (
        await db.all(
          "SELECT 1 FROM zones WHERE id=? AND space=? AND name!='Personal'",
          zone,
          p.space,
        )
      ).length,
      403,
      'dedicated_zone_required',
    );
  }
  app.post('/v1/shares', async (c) => {
    const p = await owner(c);
    const { zoneId, role, days, label, temporary } = shareBodies['POST /v1/shares'].parse(
      await c.req.json(),
    );
    await checkZone(p, zoneId);
    requireThat(!temporary || role === 'view', 400, 'temporary_read_only');
    await rateLimit(platform, 'share', p.user, 60);
    const contact = id(),
      invitation = random(),
      now = Date.now(),
      redeemBy = now + day;
    const expires = now + (temporary ? 1 : 90) * day;
    await db.batch([
      [
        'DELETE FROM contacts WHERE owner=? AND (expires<=? OR (state!=? AND redeem_by<=?))',
        p.user,
        now,
        'active',
        now,
      ],
      [
        `INSERT INTO contacts(id,owner,label,invitation,redeem_by,state,created,expires,temporary)
        VALUES(?,?,?,?,?,'invited',?,?,?)`,
        contact,
        p.user,
        label,
        await digest(invitation),
        redeemBy,
        now,
        expires,
        Number(temporary),
      ],
      [
        'INSERT INTO grants(contact,zone,role,expires) VALUES(?,?,?,?)',
        contact,
        zoneId,
        role,
        Math.min(expires, now + days * day),
      ],
    ]);
    return c.json(
      {
        id: contact,
        invitation,
        redeemBy,
        expires,
        link: (platform.shareOrigin ?? platform.origin ?? '') + '/share#' + invitation,
      },
      201,
    );
  });
  app.post('/v1/shares/claim', async (c) => {
    const { invitation, name } = shareBodies['POST /v1/shares/claim'].parse(await c.req.json());
    await rateLimit(platform, 'share-claim', c.req.header('CF-Connecting-IP') ?? 'local', 120);
    const secret = 'guest_' + random(),
      code = random().slice(0, 8);
    const [row] = await db.all<{ id: string; state: string; expires: number }>(
      `UPDATE contacts SET
      state=CASE temporary WHEN 1 THEN 'active' ELSE 'pending' END,invitation=NULL,guest_name=?,secret=?,proof=?
      WHERE invitation=? AND state='invited' AND redeem_by>? AND EXISTS(SELECT 1 FROM grants WHERE contact=contacts.id)
      RETURNING id,state,expires`,
      name,
      await digest(secret),
      await digest(code),
      await digest(invitation),
      Date.now(),
    );
    requireThat(row, 404, 'invalid_invitation');
    return c.json(
      { ...row, accessToken: secret, ...(row.state === 'pending' ? { code } : {}) },
      201,
    );
  });
  app.get('/v1/shares', async (c) => {
    const p = await owner(c);
    const items = await db.all(
      `SELECT c.id,c.label,c.guest_name AS guestName,c.state,c.temporary,c.expires,c.redeem_by AS redeemBy,
      g.zone AS zoneId,g.role,g.expires AS grantExpires,z.name FROM contacts c LEFT JOIN grants g ON g.contact=c.id
      LEFT JOIN zones z ON g.zone=z.id WHERE c.owner=? AND c.expires>? AND (c.state='active' OR c.redeem_by>?) ORDER BY c.created DESC`,
      p.user,
      Date.now(),
      Date.now(),
    );
    return c.json({ items });
  });
  app.post('/v1/shares/:id/approve', async (c) => {
    const p = await owner(c),
      contact = uuid.parse(c.req.param('id'));
    const { code } = shareBodies['POST /v1/shares/{id}/approve'].parse(await c.req.json());
    await rateLimit(platform, 'pair', p.user, 20);
    requireThat(
      await db.run(
        `UPDATE contacts SET state='active',proof=NULL WHERE id=? AND owner=? AND state='pending' AND redeem_by>? AND proof=?`,
        contact,
        p.user,
        Date.now(),
        await digest(code),
      ),
      403,
      'pairing_failed',
    );
    return c.body(null, 204);
  });
  app.post('/v1/shares/:id/grants', async (c) => {
    const p = await owner(c);
    const { zoneId, role, days } = grant.parse(await c.req.json());
    await checkZone(p, zoneId);
    requireThat(
      await db.run(
        `INSERT INTO grants(contact,zone,role,expires)
      SELECT id,?,?,min(?,expires) FROM contacts WHERE id=? AND owner=? AND state='active' AND expires>? AND temporary=0
      ON CONFLICT(contact,zone) DO UPDATE SET role=excluded.role,expires=excluded.expires`,
        zoneId,
        role,
        Date.now() + days * day,
        c.req.param('id'),
        p.user,
        Date.now(),
      ),
      404,
      'contact_unavailable',
    );
    return c.body(null, 204);
  });
  app.delete('/v1/shares/:id/grants/:zone', async (c) => {
    const p = await owner(c);
    await db.run(
      'DELETE FROM grants WHERE contact=? AND zone=? AND contact IN (SELECT id FROM contacts WHERE owner=?)',
      c.req.param('id'),
      c.req.param('zone'),
      p.user,
    );
    return c.body(null, 204);
  });
  app.delete('/v1/shares/:id', async (c) => {
    const p = await owner(c);
    await db.run('DELETE FROM contacts WHERE id=? AND owner=?', c.req.param('id'), p.user);
    return c.body(null, 204);
  });
  app.get('/v1/shared', async (c) => {
    const contact = await visitor(c, platform);
    const items =
      contact.state === 'active'
        ? await db.all(
            `SELECT g.zone AS zoneId,z.name,g.role,g.expires FROM grants g JOIN zones z ON z.id=g.zone
      WHERE g.contact=? AND g.expires>? ORDER BY z.name`,
            contact.id,
            Date.now(),
          )
        : [];
    return c.json({ ...contact, items });
  });
  app.delete('/v1/shared', async (c) => {
    const contact = await visitor(c, platform);
    await db.run('DELETE FROM contacts WHERE id=?', contact.id);
    return c.body(null, 204);
  });
}
