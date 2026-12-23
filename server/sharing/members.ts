import {
  createdZoneInvite,
  joinInput,
  memberRoleInput,
  zoneInviteInput,
  type MemberRole,
} from '@tupa/schemas/members';
import { uuid, type CloudRecord } from '@tupa/schemas';
import type { Context } from 'hono';
import { json, session } from '../api/request';
import type { CloudApp } from '../api/types';
import { photoResponse } from '../auth/profile';
import { audit, findPrincipal, rateLimit, recheckPrincipal } from '../auth/credentials';
import {
  day,
  digest,
  Failure,
  id,
  random,
  requireThat,
  type Platform,
  type Principal,
  type Statement,
} from '../core/platform';

/** How many people one link can bring in, and how many links a zone can have at once. */
export const peoplePerLink = 30;
const linksPerZone = 20;
/** Storage for someone who came through a link. Files in a shared zone count toward its owner. */
export const invitedQuota = 200 * 1024 ** 2;

// A link is live until it expires, is revoked, is used up or its owner leaves.
const live = `FROM zone_invites i JOIN zones z ON z.id=i.zone JOIN spaces s ON s.id=z.space
  JOIN users o ON o.id=s.owner WHERE i.hash=? AND i.expires>? AND o.deleting=0
  AND i.joined<${peoplePerLink}`;

interface LiveInvite {
  zone: string;
  role: MemberRole;
  label: string;
  app: string;
  expires: number;
  owner: string;
  name: string;
  admin: number;
}
async function liveInvite(platform: Platform, hash: string) {
  const [row] = await platform.db.all<LiveInvite>(
    `SELECT i.zone,i.role,i.label,i.app,i.expires,s.owner,o.name,o.admin ${live}`,
    hash,
    Date.now(),
  );
  requireThat(row, 404, 'invalid_invite');
  return row;
}

/**
 * Lets someone without an account make one. Only the administrator decides who gets an account on
 * the server, so a link from anyone else works for people who already have one.
 */
export async function admitJoiner(platform: Platform, secret: string) {
  const hash = await digest(secret);
  requireThat((await liveInvite(platform, hash)).admin, 403, 'registration_closed');
  return hash;
}
/** Checked again in the transaction that creates the account. */
export const joinerCondition = `EXISTS(SELECT 1 ${live} AND o.admin=1)`;

/** Does nothing for the owner, for someone who is a member already, and once the link has ended. */
export function memberInsert(hash: string, user: string, now = Date.now()): Statement {
  return [
    `INSERT INTO zone_members(zone,user,role,app,record,invite,joined)
     SELECT i.zone,u.id,i.role,i.app,i.record,i.id,? FROM users u,(SELECT i.*,s.owner ${live}) i
     WHERE u.id=? AND u.deleting=0 AND u.id<>i.owner ON CONFLICT(zone,user) DO NOTHING`,
    now,
    hash,
    now,
    user,
  ];
}

// What a member needs to show and edit the records of one zone. Everything else stays with the
// owner: search across zones, AI, MCP, exports, download links and the zone itself.
const readable =
  /^\/v1\/(records(\/[a-f0-9-]+(\/related)?)?|search|timeline|sync(\/watch)?|assets\/(capabilities|[a-f0-9]{64}))$/;
function permitted(role: MemberRole, method: string, path: string) {
  if (method === 'GET' || method === 'HEAD') return readable.test(path);
  if (role !== 'edit') return false;
  if (method === 'POST') return path === '/v1/records' || path === '/v1/sync';
  if (method === 'PUT') return /^\/v1\/assets\/[a-f0-9]{64}$/.test(path);
  return ['PATCH', 'DELETE'].includes(method) && /^\/v1\/records\/[a-f0-9-]+$/.test(path);
}

/** The caller of a request for a zone of someone else, or nothing if they may not know of it. */
export async function memberPrincipal(
  platform: Platform,
  rawToken: string,
  zone: string,
  method: string,
  path: string,
): Promise<Principal | undefined> {
  const own = await findPrincipal(platform, rawToken);
  // Personal tokens and app credentials were approved for the zones of their owner only.
  if (own.scope !== 'session') return;
  const [row] = await platform.db.all<{
    space: string;
    role: MemberRole;
    joined: number;
    invite: string;
  }>(
    `SELECT z.space,m.role,m.joined,m.invite FROM zone_members m JOIN zones z ON z.id=m.zone
     JOIN spaces s ON s.id=z.space JOIN users o ON o.id=s.owner
     WHERE m.zone=? AND m.user=? AND o.deleting=0`,
    zone,
    own.user,
  );
  if (!row) return;
  requireThat(permitted(row.role, method, path), 403, 'member_forbidden');
  if (method !== 'GET' && method !== 'HEAD')
    await rateLimit(platform, 'member-write', own.user, 1200);
  return {
    user: own.user,
    device: own.device,
    token: own.token,
    scope: row.role === 'edit' ? 'write' : 'read',
    zone,
    zoneId: zone,
    space: row.space,
    admin: 0,
    verified: own.verified,
    guest: true,
    member: { joined: row.joined, invite: row.invite },
  };
}

// A fresh membership must not authorize work started under a previous one.
// Use the same predicate for reads at release and writes inside the transaction.
export function sharedGuard(p: Principal, edit = true): Statement {
  if (!p.member)
    return [
      `EXISTS(SELECT 1 FROM grants g JOIN contacts c ON c.id=g.contact
     JOIN zones z ON z.id=g.zone JOIN spaces s ON s.id=z.space AND s.owner=c.owner
     JOIN users u ON u.id=s.owner WHERE c.id=? AND g.zone=? AND c.secret=?
     AND c.state='active' AND u.deleting=0 AND z.name!='Personal' ${edit ? "AND g.role='edit'" : ''}
     AND min(g.expires,c.expires)>unixepoch('subsec')*1000)`,
      p.user,
      p.zoneId,
      p.token,
    ];
  return [
    `EXISTS(SELECT 1 FROM zone_members m JOIN sessions a ON a.user=m.user JOIN users u ON u.id=m.user
     JOIN zones z ON z.id=m.zone JOIN spaces s ON s.id=z.space JOIN users o ON o.id=s.owner
     WHERE m.zone=? AND m.user=? AND m.joined=? AND m.invite=? AND o.deleting=0
     ${edit ? "AND m.role='edit'" : ''} AND a.token=? AND a.scope='session' AND u.deleting=0
     AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000)`,
    p.zoneId,
    p.user,
    p.member.joined,
    p.member.invite,
    p.token,
  ];
}

export async function recheckShared(platform: Platform, p: Principal, edit = false) {
  const [guard, ...args] = sharedGuard(p, edit);
  const [valid] = await platform.db.all('SELECT 1 WHERE ' + guard, ...args);
  if (p.member && !edit) requireThat(valid, 404, 'zone_not_found');
  else requireThat(valid, 403, p.member ? 'member_forbidden' : 'share_unavailable');
}

export async function mayDelete(platform: Pick<Platform, 'db'>, p: Principal, record: string) {
  const kept = await platform.db.all(
    'SELECT 1 FROM zone_members WHERE zone=? AND user=? AND record=?',
    p.zoneId,
    p.user,
    record,
  );
  return !kept.length;
}

/** Whether a record was gone before this member came. Its content then stays with the owner. */
export const goneBefore = (p: Principal, r: CloudRecord) =>
  !!p.member && r.deleted && Number(r.clocks.deleted?.split('-')[0] ?? 0) < p.member.joined;

/** What a person can do before they have an account. */
export function joinPreviewRoute(app: CloudApp, platform: Platform) {
  app.post('/v1/join/preview', async (c) => {
    await rateLimit(platform, 'join-preview', c.req.header('CF-Connecting-IP') ?? 'local', 120);
    const { secret } = joinInput.parse(await json(c));
    const { label, app, role, expires, name, admin } = await liveInvite(
      platform,
      await digest(secret),
    );
    return c.json({ label, app, role, expires, inviter: { name }, newAccounts: admin === 1 });
  });
}

export function memberRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;
  const caller = (c: Context) => {
    const p = c.get('principal') as Principal;
    session(p);
    return p;
  };
  async function ownZone(p: Principal, zone: string) {
    const [row] = await db.all<{ name: string }>(
      'SELECT name FROM zones WHERE id=? AND space=?',
      uuid.parse(zone),
      p.space,
    );
    requireThat(row, 404, 'zone_not_found');
    return row;
  }
  /** Members may see who else is there. For anyone else the zone does not exist. */
  async function visibleZone(p: Principal, zone: string) {
    const [row] = await db.all<{ owner: string }>(
      `SELECT s.owner FROM zones z JOIN spaces s ON s.id=z.space JOIN users o ON o.id=s.owner
       WHERE z.id=? AND o.deleting=0
       AND (s.owner=? OR EXISTS(SELECT 1 FROM zone_members WHERE zone=z.id AND user=?))`,
      uuid.parse(zone),
      p.user,
      p.user,
    );
    requireThat(row, 404, 'zone_not_found');
    return row.owner;
  }

  app.post('/v1/join', async (c) => {
    const p = caller(c);
    await rateLimit(platform, 'join', p.user, 60);
    const hash = await digest(joinInput.parse(await json(c)).secret);
    const [known] = await db.all<{ zoneId: string; app: string; role: string }>(
      `SELECT i.zone AS zoneId,i.app,CASE WHEN s.owner=? THEN 'owner' ELSE m.role END AS role
       FROM zone_invites i JOIN zones z ON z.id=i.zone JOIN spaces s ON s.id=z.space
       LEFT JOIN zone_members m ON m.zone=i.zone AND m.user=?
       WHERE i.hash=? AND i.expires>? AND (s.owner=? OR m.user IS NOT NULL)`,
      p.user,
      p.user,
      hash,
      Date.now(),
      p.user,
    );
    if (known) return c.json(known);
    const { zone } = await liveInvite(platform, hash);
    await db.run(...memberInsert(hash, p.user));
    const [member] = await db.all<{ zoneId: string; app: string; role: string }>(
      'SELECT zone AS zoneId,app,role FROM zone_members WHERE zone=? AND user=?',
      zone,
      p.user,
    );
    requireThat(member, 404, 'invalid_invite');
    await audit(platform, p.user, 'zone_joined', p.device);
    return c.json(member);
  });

  app.post('/v1/zones/:id/invites', async (c) => {
    const p = caller(c);
    const zone = c.req.param('id');
    const { role, label, app, recordId, days } = zoneInviteInput.parse(await json(c));
    requireThat((await ownZone(p, zone)).name !== 'Personal', 403, 'dedicated_zone_required');
    await rateLimit(platform, 'share', p.user, 60);
    const secret = random();
    const invite = id();
    const now = Date.now();
    const expires = now + days * day;
    await db.run('DELETE FROM zone_invites WHERE zone=? AND expires<=?', zone, now);
    const created = await db.run(
      `INSERT INTO zone_invites(id,hash,zone,role,label,app,record,created,expires)
       SELECT ?,?,?,?,?,?,?,?,?
       WHERE EXISTS(SELECT 1 FROM records WHERE zone=? AND id=? AND deleted=0)
         AND (SELECT count(*) FROM zone_invites WHERE zone=?)<?
         AND EXISTS(SELECT 1 FROM sessions a JOIN users u ON u.id=a.user
           WHERE a.token=? AND a.user=? AND a.scope='session' AND u.deleting=0
           AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000)`,
      invite,
      await digest(secret),
      zone,
      role,
      label,
      app,
      recordId,
      now,
      expires,
      zone,
      recordId,
      zone,
      linksPerZone,
      p.token,
      p.user,
    );
    if (!created) {
      await recheckPrincipal(platform, p);
      const [record] = await db.all(
        'SELECT 1 FROM records WHERE zone=? AND id=? AND deleted=0',
        zone,
        recordId,
      );
      requireThat(record, 404, 'record_not_found');
      throw new Failure(409, 'too_many_invites');
    }
    await audit(platform, p.user, 'zone_invite_created', p.device);
    // After the # it never reaches a server log or the preview of a chat app.
    const link = `${platform.origin ?? ''}/join#${secret}`;
    return c.json(createdZoneInvite.parse({ id: invite, role, label, app, expires, link }), 201);
  });
  app.get('/v1/zones/:id/invites', async (c) => {
    const p = caller(c);
    const zone = c.req.param('id');
    await ownZone(p, zone);
    const items = await db.all(
      `SELECT id,role,label,app,expires,joined FROM zone_invites WHERE zone=? AND expires>? ORDER BY created DESC,id DESC`,
      zone,
      Date.now(),
    );
    return c.json({ items });
  });
  app.delete('/v1/zones/:id/invites/:invite', async (c) => {
    const p = caller(c);
    const zone = c.req.param('id');
    await ownZone(p, zone);
    await db.run('DELETE FROM zone_invites WHERE zone=? AND id=?', zone, c.req.param('invite'));
    return c.body(null, 204);
  });

  app.get('/v1/zones/:id/members', async (c) => {
    const zone = c.req.param('id');
    const owner = await visibleZone(caller(c), zone);
    const photo = '(SELECT id FROM user_photos WHERE user=u.id) AS photo';
    const items = await db.all(
      `SELECT id,name,photo,role FROM (
         SELECT u.id,u.name,${photo},'owner' AS role,0 AS joined FROM users u WHERE u.id=?
         UNION ALL
         SELECT u.id,u.name,${photo},m.role,m.joined FROM zone_members m JOIN users u ON u.id=m.user
         WHERE m.zone=? AND u.deleting=0
       ) ORDER BY joined,id`,
      owner,
      zone,
    );
    return c.json({ items });
  });
  app.get('/v1/zones/:id/members/:user/photo', async (c) => {
    const zone = c.req.param('id');
    const owner = await visibleZone(caller(c), zone);
    const [photo] = await db.all<{ id: string; type: string; data: string }>(
      `SELECT id,type,data FROM user_photos WHERE user=?
       AND (user=? OR EXISTS(SELECT 1 FROM zone_members WHERE zone=? AND user=user_photos.user))`,
      c.req.param('user'),
      owner,
      zone,
    );
    requireThat(photo, 404, 'not_found');
    return photoResponse(c, photo);
  });
  app.patch('/v1/zones/:id/members/:user', async (c) => {
    const p = caller(c);
    const zone = c.req.param('id');
    await ownZone(p, zone);
    const { role } = memberRoleInput.parse(await json(c));
    const changed = await db.run(
      'UPDATE zone_members SET role=? WHERE zone=? AND user=?',
      role,
      zone,
      c.req.param('user'),
    );
    requireThat(changed, 404, 'member_not_found');
    return c.body(null, 204);
  });
  /** The owner removes someone, or a member leaves. */
  app.delete('/v1/zones/:id/members/:user', async (c) => {
    const p = caller(c);
    const zone = c.req.param('id');
    const user = c.req.param('user');
    const leaving = user === p.user && (await visibleZone(p, zone)) !== p.user;
    if (!leaving) await ownZone(p, zone);
    await db.batch([
      // Someone who was removed must not come back through a link they still have.
      ...(leaving ? [] : ([['DELETE FROM zone_invites WHERE zone=?', zone]] satisfies Statement[])),
      ['DELETE FROM zone_members WHERE zone=? AND user=?', zone, user],
    ]);
    await audit(platform, p.user, leaving ? 'zone_left' : 'member_removed', p.device);
    return c.body(null, 204);
  });
}
