import { z } from 'zod';
import { accessAuditQuery, type AccessAuditEvent } from '@tupa/schemas/access-audit';
import type { StoredGrant } from '@tupa/schemas/evidence';
import { Failure, requireThat, type DB, type Platform, type Principal } from '../core/platform';
import type { CloudApp } from '../api/types';
import { recheckPrincipal } from './credentials';

type Access = Omit<AccessAuditEvent, 'seq' | 'at' | 'result'> & { user: string };
type Result = AccessAuditEvent['result'];

export function evidenceAccess(p: Principal, grant: StoredGrant, source: Access['source']): Access {
  return {
    user: p.user,
    recipient: 'evidence',
    appId: grant.appId,
    grantId: p.device,
    purpose: 'policy' in grant ? grant.policy.kind : 'fixed',
    source,
  };
}

export async function recordAccess(db: DB, event: Access, result: Result) {
  // A single SQLite write serializes sequence allocation with the insert.
  // Keep credential IDs after revocation but never retain bearer hashes.
  const [inserted] = await db
    .all<{ seq: number }>(
      `INSERT INTO access_audit(user,seq,at,source,recipient,app,grant_id,purpose,result)
     SELECT id,(SELECT coalesce(max(seq),0)+1 FROM access_audit WHERE user=users.id),?,?,?,?,?,?,?
     FROM users WHERE id=? AND deleting=0 RETURNING seq`,
      Date.now(),
      event.source,
      event.recipient,
      event.appId,
      event.grantId,
      event.purpose,
      result,
      event.user,
    )
    .catch(() => {
      throw new Failure(503, 'audit_unavailable');
    });
  requireThat(inserted, 401, 'invalid_token');
  return inserted.seq;
}

function failureResult(error: unknown): Result {
  return error instanceof z.ZodError || (error instanceof Failure && error.status < 500)
    ? 'denied'
    : 'error';
}

// A failed audit write must not release the data or retry the operation.
export async function audited<T>(
  db: DB,
  event: Access,
  perform: () => Promise<T>,
  verify: () => Promise<void>,
  classify: (value: T) => Result = () => 'ok',
): Promise<T> {
  let value: T;
  try {
    value = await perform();
  } catch (error) {
    await recordAccess(db, event, failureResult(error));
    throw error;
  }
  const result = classify(value);
  const seq = await recordAccess(db, event, result);
  // A database write can itself wait behind a revocation or outlive a token.
  // Make authorization the last awaited operation before releasing data.
  if (result === 'ok') {
    try {
      await verify();
    } catch (error) {
      await db.run(
        'UPDATE access_audit SET result=? WHERE user=? AND seq=?',
        failureResult(error),
        event.user,
        seq,
      );
      throw error;
    }
  }
  return value;
}

export function accessAuditRoutes(me: CloudApp, platform: Platform) {
  me.get('/access-audit', async (c) => {
    const p = c.get('principal');
    const {
      before = Number.MAX_SAFE_INTEGER,
      limit = 50,
      appId,
      grantId,
    } = accessAuditQuery.parse(c.req.query());
    requireThat(Object.values(c.req.queries()).every((args) => args?.length === 1));
    const rows = await platform.db.all<AccessAuditEvent>(
      `SELECT seq,at,source,recipient,app AS appId,grant_id AS grantId,purpose,result
       FROM access_audit WHERE user=? AND seq<?` +
        (appId ? ' AND app=?' : '') +
        (grantId ? ' AND grant_id=?' : '') +
        ' ORDER BY seq DESC LIMIT ?',
      p.user,
      before,
      ...(appId ? [appId] : []),
      ...(grantId ? [grantId] : []),
      limit + 1,
    );
    await recheckPrincipal(platform, p);
    return c.json({
      version: 1,
      items: rows.slice(0, limit),
      ...(rows.length > limit ? { next: rows[limit - 1]!.seq } : {}),
    });
  });
}
