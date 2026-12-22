import {
  appPurpose,
  appProjectionPurpose,
  appProjectionContract,
} from '@tupa/schemas/app-projections';
import { writeDeclaration } from '../apps/declarations';
import type { ProjectionRequest } from '@tupa/schemas/projections';
import {
  proofInput,
  acceptance,
  bindingInput,
  policyInput,
  projectionInput,
} from '@tupa/schemas/projections';
import { uuid } from '@tupa/schemas';
import { audit, rateLimit } from '../auth/credentials';
import { json } from '../api/request';
import type { CloudApp } from '../api/types';
import { day, digest, id, random, requireThat, type Platform, type DB } from '../core/platform';

export const projectionBodies = {
  'POST /v1/shared/bindings/{id}/prove': proofInput,
  'POST /v1/me/bindings': bindingInput,
  'POST /v1/me/bindings/{id}/accept': acceptance,
  'POST /v1/me/projection-policy': policyInput,
  'POST /v1/me/projection-grants': projectionInput,
};
export interface Access {
  subject: string;
  id: string;
  bindingId: string;
  zone: string;
  participant: string;
  appId: string;
  expiresAt: number;
  seed: string;
  purpose: ProjectionRequest['purpose'];
  generation: number;
}
export const activeProjectionGrants = `SELECT (SELECT coalesce(max(seq),0) FROM changes WHERE zone=b.zone) AS generation,v.id, b.subject, b.id AS bindingId, b.zone, b.participant,n.app AS appId,
  min(v.expires,coalesce(b.until_ms,v.expires)) AS expiresAt,n.seed,v.purpose
  FROM projection_grants v JOIN active_bindings b ON b.id=v.binding AND b.zone=v.zone
  JOIN projection_policies p ON p.zone=b.zone AND p.purpose=v.purpose
  JOIN projection_namespaces n ON n.seed=v.namespace AND n.subject=b.subject AND n.zone=b.zone
    AND n.participant=b.participant AND n.purpose=v.purpose
  WHERE v.expires>unixepoch('subsec')*1000`;
export async function access(db: DB, token: string) {
  const [row] = await db.all<Access>(activeProjectionGrants + ' AND v.token=?', token);
  requireThat(row, 401, 'projection_unavailable');
  return row;
}
export async function describe(row: Access) {
  const { id, bindingId, appId, expiresAt, purpose } = row;
  return { id, bindingId, appId, expiresAt, purpose, scope: await digest('scope:' + row.seed) };
}

// Exchange a guest-only credential on its own origin. Only a short-lived
// single-use proof crosses from the guest surface to the signed-in account.
export function bindingProof(app: CloudApp, platform: Platform) {
  app.post('/v1/shared/bindings/:id/prove', async (c) => {
    const guest = c.req.header('authorization')?.match(/^Bearer (guest_[a-f0-9]{64})$/)?.[1];
    requireThat(guest, 401, 'guest_required');
    const binding = uuid.parse(c.req.param('id'));
    const { challenge } = proofInput.parse(await json(c));
    const proof = random();
    const rows = await platform.db.all<{ zoneId: string; participantId: string }>(
      `UPDATE participant_bindings SET proof=?
      WHERE id=? AND subject IS NULL AND challenge=? AND deadline>unixepoch('subsec')*1000
        AND EXISTS(SELECT 1 FROM contacts c JOIN grants g ON g.contact=c.id
          WHERE c.id=participant_bindings.contact AND g.zone=participant_bindings.zone
          AND c.secret=? AND c.temporary=0 AND c.state='active' AND min(g.expires,c.expires)>unixepoch('subsec')*1000)
      RETURNING zone AS zoneId,participant AS participantId`,
      await digest(proof),
      binding,
      await digest(challenge),
      await digest(guest),
    );
    requireThat(rows[0], 403, 'binding_unavailable');
    return c.json({ ...rows[0], proof });
  });
}

export function projectionManagement(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.post('/bindings', async (c) => {
    const p = c.get('principal');
    const { zoneId, participantId, contactId } = bindingInput.parse(await json(c));
    const binding = id(),
      challenge = contactId ? random() : undefined;
    const now = Date.now(),
      deadline = now + 10 * 60 * 1000;
    await rateLimit(platform, 'binding', p.user, 60);
    await db.run(
      'DELETE FROM participant_bindings WHERE zone=? AND deadline<=? AND zone IN (SELECT id FROM zones WHERE space=?)',
      zoneId,
      now,
      p.space,
    );
    const inserted = await db.run(
      `INSERT OR IGNORE INTO participant_bindings(id,zone,participant,subject,contact,challenge,deadline)
      SELECT ?,z.id,r.id,?,?,?,? FROM zones z JOIN records r ON r.zone=z.id AND r.id=? AND r.type='tupa.participant' AND r.deleted=0
      WHERE z.id=? AND z.space=? AND (? IS NULL OR EXISTS(
        SELECT 1 FROM contacts c JOIN grants g ON g.contact=c.id
        WHERE c.id=? AND c.owner=? AND c.state='active' AND c.temporary=0 AND g.zone=z.id AND min(c.expires,g.expires)>?))`,
      binding,
      contactId ? null : p.user,
      contactId ?? null,
      challenge ? await digest(challenge) : null,
      challenge ? deadline : null,
      participantId,
      zoneId,
      p.space,
      contactId ?? null,
      contactId ?? null,
      p.user,
      now,
    );
    requireThat(inserted, 409, 'binding_unavailable');
    await audit(platform, p.user, 'binding_created', binding);
    return c.json(
      {
        id: binding,
        zoneId,
        participantId,
        contactId: contactId ?? null,
        pending: !!challenge,
        ...(challenge ? { challenge, deadline } : {}),
      },
      201,
    );
  });
  me.post('/bindings/:id/accept', async (c) => {
    const p = c.get('principal'),
      binding = uuid.parse(c.req.param('id'));
    const { proof, zoneId, participantId } = acceptance.parse(await json(c));
    await rateLimit(platform, 'binding-accept', p.user, 30);
    const updated = await db.run(
      `UPDATE OR IGNORE participant_bindings SET subject=?,challenge=NULL,proof=NULL,deadline=NULL
      WHERE id=? AND zone=? AND participant=? AND subject IS NULL AND proof=? AND deadline>unixepoch('subsec')*1000 AND EXISTS (
        SELECT 1 FROM contacts c JOIN grants g ON g.contact=c.id JOIN users u ON u.id=c.owner
        WHERE c.id=participant_bindings.contact AND g.zone=participant_bindings.zone AND c.owner!=? AND u.deleting=0
          AND c.temporary=0 AND c.state='active' AND min(g.expires,c.expires)>unixepoch('subsec')*1000)`,
      p.user,
      binding,
      zoneId,
      participantId,
      await digest(proof),
      p.user,
    );
    requireThat(updated, 403, 'binding_unavailable');
    await audit(platform, p.user, 'binding_accepted', binding);
    return c.body(null, 204);
  });
  me.get('/bindings', async (c) => {
    const p = c.get('principal');
    const rows = await db.all<{
      id: string;
      zoneId: string;
      participantId: string;
      contactId: string | null;
      pending: number;
    }>(
      `SELECT b.id,b.zone AS zoneId,b.participant AS participantId,
      b.contact AS contactId,b.subject IS NULL AS pending FROM participant_bindings b JOIN zones z ON z.id=b.zone
      WHERE (z.space=? OR b.subject=?) AND (b.deadline IS NULL OR b.deadline>?)`,
      p.space,
      p.user,
      Date.now(),
    );
    return c.json({ items: rows.map((row) => ({ ...row, pending: !!row.pending })) });
  });
  me.delete('/bindings/:id', async (c) => {
    const p = c.get('principal'),
      binding = uuid.parse(c.req.param('id'));
    if (
      await db.run(
        'DELETE FROM participant_bindings WHERE id=? AND (subject=? OR zone IN (SELECT id FROM zones WHERE space=?))',
        binding,
        p.user,
        p.space,
      )
    )
      await audit(platform, p.user, 'binding_removed', binding);
    return c.body(null, 204);
  });
  me.post('/projection-policy', async (c) => {
    const p = c.get('principal');
    const { zoneId, purpose, enabled } = policyInput.parse(await json(c));
    requireThat(
      (await db.all('SELECT 1 FROM zones WHERE id=? AND space=?', zoneId, p.space)).length,
      404,
      'zone_not_found',
    );
    const custom = appPurpose.safeParse(purpose);
    if (enabled && custom.success) {
      const { type } = appProjectionContract(purpose);
      const snapshot = await writeDeclaration(db, zoneId, type);
      requireThat(
        snapshot?.declaration?.projects &&
          appProjectionPurpose(type, snapshot.declaration) === purpose,
        422,
        'projection_not_declared',
      );
      await db.run(
        'INSERT OR IGNORE INTO projection_policies(zone,purpose) SELECT ?,? WHERE ' +
          snapshot.guard,
        zoneId,
        purpose,
        ...snapshot.args,
      );
      requireThat(
        (
          await db.all(
            'SELECT 1 FROM projection_policies WHERE zone=? AND purpose=?',
            zoneId,
            purpose,
          )
        ).length,
        409,
        'app_changed',
      );
    } else if (enabled)
      await db.run(
        'INSERT OR IGNORE INTO projection_policies(zone,purpose) VALUES(?,?)',
        zoneId,
        purpose,
      );
    else
      await db.run('DELETE FROM projection_policies WHERE zone=? AND purpose=?', zoneId, purpose);
    await audit(platform, p.user, enabled ? 'projection_enabled' : 'projection_disabled', zoneId);
    return c.body(null, 204);
  });
  me.get('/projection-policy', async (c) => {
    const items = await db.all(
      'SELECT zone AS zoneId,purpose FROM projection_policies WHERE zone IN (SELECT id FROM zones WHERE space=?)',
      c.get('principal').space,
    );
    return c.json({ items });
  });
  me.post('/projection-grants', async (c) => {
    const p = c.get('principal');
    const { bindingId, purpose, appId, expiresInDays } = projectionInput.parse(await json(c));
    await rateLimit(platform, 'projection-grant', p.user, 30);
    const grant = id(),
      token = 'view_' + random(),
      hash = await digest(token);
    await db.batch([
      [
        `INSERT OR IGNORE INTO projection_namespaces(seed,zone,participant,subject,app,purpose)
        SELECT ?,b.zone,b.participant,b.subject,?,? FROM active_bindings b
        JOIN projection_policies policy ON policy.zone=b.zone AND policy.purpose=?
        WHERE b.id=? AND b.subject=?`,
        random(),
        appId,
        purpose,
        purpose,
        bindingId,
        p.user,
      ],
      [
        `INSERT INTO projection_grants(id,token,binding,namespace,zone,purpose,expires)
        SELECT ?,?,b.id,n.seed,b.zone,n.purpose,min(?,coalesce(b.until_ms,?))
        FROM active_bindings b JOIN projection_namespaces n ON n.zone=b.zone AND n.participant=b.participant AND n.subject=b.subject
        JOIN projection_policies policy ON policy.zone=b.zone AND policy.purpose=n.purpose
        JOIN sessions t ON t.user=b.subject AND t.token=? AND t.scope='session' AND t.expires>unixepoch('subsec')*1000
        WHERE b.id=? AND b.subject=? AND n.app=? AND n.purpose=?`,
        grant,
        hash,
        Date.now() + expiresInDays * day,
        Number.MAX_SAFE_INTEGER,
        p.token,
        bindingId,
        p.user,
        appId,
        purpose,
      ],
    ]);
    const [row] = await db.all<Access>(activeProjectionGrants + ' AND v.token=?', hash);
    requireThat(row, 403, 'delegation_denied');
    await audit(platform, p.user, 'projection_granted', grant);
    return c.json({ ...(await describe(row)), token }, 201);
  });
  me.get('/projection-grants', async (c) => {
    const rows = await db.all<Access>(
      activeProjectionGrants + ' AND b.subject=?',
      c.get('principal').user,
    );
    return c.json({ items: await Promise.all(rows.map(describe)) });
  });
  me.delete('/projection-grants/:id', async (c) => {
    const p = c.get('principal'),
      grant = uuid.parse(c.req.param('id'));
    if (
      await db.run(
        'DELETE FROM projection_grants WHERE id=? AND binding IN (SELECT id FROM participant_bindings WHERE subject=?)',
        grant,
        p.user,
      )
    )
      await audit(platform, p.user, 'projection_revoked', grant);
    return c.body(null, 204);
  });
}
