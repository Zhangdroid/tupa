import { uuid } from '@tupa/schemas';
import { evidenceRef, storedGrant } from '@tupa/schemas/evidence';
import { referenceInput, referenceQuery, type ReferencePage } from '@tupa/schemas/references';
import type { CloudApp } from '../api/types';
import { json } from '../api/request';
import { id, requireThat, type Platform } from '../core/platform';
import { currentSeries, resolveGrantedEvidence } from '../memory/evidence';
import { recheckPrincipal } from './credentials';

function target(appId?: string, targetType?: string) {
  // App IDs only narrow an owner's existing grant. Never use one as authority.
  const filter = appId
    ? "t.type=? AND json_extract(s.app_grant,'$.appId')=?"
    : "t.type IN ('tupa.person','tupa.place','tupa.organization','tupa.event')";
  return {
    sql: `JOIN records t ON t.zone=? AND t.id=? AND t.deleted=0 AND ${filter}
     JOIN zones tz ON tz.id=t.zone AND tz.space=sz.space`,
    args: appId && targetType ? [targetType, appId] : [],
  };
}
const live = `s.scope='evidence' AND s.expires>? AND s.user=? AND sz.space=?
 AND EXISTS(SELECT 1 FROM sessions actor JOIN users u ON actor.user=u.id
   WHERE actor.user=s.user AND actor.scope='session' AND actor.token=? AND actor.expires>? AND u.deleting=0)`;

export function privateReferences(me: CloudApp, platform: Platform) {
  const { db } = platform;
  const path = '/entity-references';
  me.post(path, async (c) => {
    const p = c.get('principal');
    const { zoneId, entityId, grantId, ref, expectedTargetOp, appId, targetType } =
      referenceInput.parse(await json(c));
    const selection = target(appId, targetType);
    requireThat(zoneId !== ref.zoneId);
    const [grant] = await db.all<{ config: string; token: string }>(
      `SELECT s.app_grant AS config,s.token FROM sessions s JOIN zones sz ON sz.id=s.zone
       WHERE s.device=? AND s.zone=? AND ` + live,
      grantId,
      ref.zoneId,
      Date.now(),
      p.user,
      p.space,
      p.token,
      Date.now(),
    );
    requireThat(grant, 404, 'grant_not_found');
    const scope = storedGrant.parse(JSON.parse(grant.config));
    requireThat(!appId || appId === scope.appId, 404, 'grant_not_found');
    const item = await resolveGrantedEvidence(db, scope, ref);
    requireThat(item, 409, 'evidence_unavailable');
    // Recheck the session, grant, target and pinned source in the write itself.
    const [result] = await db.all<{ id: string }>(
      `INSERT INTO private_references(id,owner,zone,entity,grant_token,source_zone,source_id,ref,digest)
      SELECT ?,s.user,t.zone,t.id,s.token,r.zone,r.id,?,?
      FROM sessions s JOIN zones sz ON sz.id=s.zone
      JOIN records r ON r.zone=s.zone AND r.id=? AND r.op=? AND r.deleted=0
      ` +
        selection.sql +
        ` WHERE s.token=? AND (? IS NULL OR t.op=?) AND ` +
        live +
        `
      ON CONFLICT(owner,zone,entity,grant_token,digest) DO UPDATE SET digest=excluded.digest RETURNING id`,
      id(),
      JSON.stringify(item.ref),
      item.ref.digest,
      ref.recordId,
      ref.revision,
      zoneId,
      entityId,
      ...selection.args,
      grant.token,
      expectedTargetOp ?? null,
      expectedTargetOp ?? null,
      Date.now(),
      p.user,
      p.space,
      p.token,
      Date.now(),
    );
    requireThat(result, 409, 'reference_unavailable');
    return c.json({ id: result.id });
  });
  me.get(path, async (c) => {
    const p = c.get('principal');
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const { zoneId, entityId, after, limit, appId, targetType } = referenceQuery.parse(
      c.req.query(),
    );
    const selection = target(appId, targetType);
    const page = () =>
      db.all<{ id: string; grantId: string; config: string; ref: string }>(
        `SELECT a.id,s.device AS grantId,s.app_grant AS config,a.ref
     FROM private_references a JOIN sessions s ON s.token=a.grant_token AND s.user=a.owner
     JOIN zones sz ON sz.id=s.zone AND sz.id=a.source_zone
     JOIN records r ON r.zone=a.source_zone AND r.id=a.source_id AND r.deleted=0 AND r.op=json_extract(a.ref,'$.revision')
     LEFT JOIN memory_docs d ON d.zone=r.zone AND d.id=r.id AND d.op=r.op
     ` +
          selection.sql +
          ` WHERE a.zone=t.zone AND a.entity=t.id AND a.owner=? AND a.id>?
     AND (json_extract(a.ref,'$.kind') NOT IN ('excerpt','event.time') OR (d.id IS NOT NULL AND ` +
          currentSeries +
          `))
     AND ` +
          live +
          ` ORDER BY a.id LIMIT ?`,
        zoneId,
        entityId,
        ...selection.args,
        p.user,
        after ?? '',
        Date.now(),
        p.user,
        p.space,
        p.token,
        Date.now(),
        limit + 1,
      );
    const rows = await page();
    const items: ReferencePage['items'] = [];
    for (const { id, grantId, config, ref } of rows.slice(0, limit)) {
      const evidence = await resolveGrantedEvidence(
        db,
        storedGrant.parse(JSON.parse(config)),
        evidenceRef.parse(JSON.parse(ref)),
      );
      if (evidence) items.push({ id, grantId, ...evidence });
    }
    await recheckPrincipal(platform, p);
    // Discard a page touched by concurrent edits or revocation. The caller can retry.
    if (rows.length)
      requireThat(JSON.stringify(rows) === JSON.stringify(await page()), 409, 'references_changed');
    return c.json({ items, ...(rows.length > limit ? { next: rows[limit - 1]!.id } : {}) });
  });
  me.delete(path + '/:id', async (c) => {
    await db.run(
      'DELETE FROM private_references WHERE id=? AND owner=?',
      uuid.parse(c.req.param('id')),
      c.get('principal').user,
    );
    return c.body(null, 204);
  });
}
