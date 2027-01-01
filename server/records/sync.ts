import { syncWatchQuery } from '@tupa/schemas/sync-watch';
import { recheckPrincipal } from '../auth/credentials';
import { changeHints } from './sync-watch';
import { z } from 'zod';
import { mutation } from '@tupa/schemas';
import { json } from '../api/request';
import { Failure, requireThat, type Principal } from '../core/platform';
import { followLook } from '../sharing/looks';
import { Records } from './records';
import { count, page } from './query';
import type { CloudApp } from '../api/types';
import type { Platform } from '../core/platform';

export function syncRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  const records = (p: Principal) => new Records(db, p, platform.catalog);
  app.get('/v1/sync/watch', async (c) => {
    const p = c.get('principal');
    requireThat(['session', 'read', 'write', 'app'].includes(p.scope), 403, 'watch_forbidden');
    const { cursor, waitMs } = syncWatchQuery.parse(c.req.query());
    requireThat(Object.values(c.req.queries()).every((args) => args?.length === 1));
    const { signal } = c.req.raw;
    const deadline = Date.now() + waitMs;
    let seen = cursor;
    let changed: boolean;
    for (;;) {
      const left = Math.max(0, deadline - Date.now());
      if (!p.app || left > 0) {
        changed = await changeHints(db).wait(p.zoneId, seen, left, signal);
        if (!changed || !p.app) break;
      }
      // Read the zone head and visibility in the same snapshot. Each type
      // probes the feed_by_type index without loading a document or advancing
      // the caller's cursor. A zero-wait request needs just this one query.
      requireThat(!signal.aborted, 499, 'watch_cancelled');
      const [snapshot] = await db.all<{ seq: number; visible: number }>(
        `SELECT coalesce(max(seq),0) AS seq, EXISTS(
           SELECT 1 FROM json_each(?) t WHERE EXISTS(
             SELECT 1 FROM changes c WHERE c.zone=? AND json_extract(c.doc,'$.type')=t.value
               AND c.seq>?
           )
         ) AS visible FROM changes WHERE zone=?`,
        JSON.stringify(p.app.read),
        p.zoneId,
        seen,
        p.zoneId,
      );
      requireThat(!signal.aborted, 499, 'watch_cancelled');
      changed = !!snapshot!.visible;
      if (changed || Date.now() >= deadline) break;
      seen = snapshot!.seq;
    }
    // The shared-zone middleware rechecks members and guests at release.
    if (!p.guest) await recheckPrincipal(platform, p);
    return c.json({ changed });
  });
  const readMark = async (zoneId: string, seq: number) => {
    const [row] = await db.all<{ mark: string }>(
      'SELECT m.mark FROM changes c JOIN change_marks m ON m.seq=c.seq WHERE c.zone=? AND c.seq=?',
      zoneId,
      seq,
    );
    return row?.mark;
  };
  const checkMark = async (p: Principal, value: string) => {
    requireThat(p.scope === 'session' && !p.guest && !p.app, 403, 'session_required');
    const proof = z
      .string()
      .regex(/^[1-9][0-9]*[.][0-9a-f]{32}$/)
      .parse(value);
    const [at, mark] = proof.split('.');
    // A projection backfill can read older pages below this committed cursor.
    const position = page.parse(at);
    requireThat((await readMark(p.zoneId, position)) === mark, 409, 'history_changed');
    return { position, mark };
  };
  app.get('/v1/sync', async (c) => {
    const p = c.get('principal');
    const cursor = page.parse(c.req.query('cursor'));
    const requested = c.req.query('checkpoint');
    // A mark conveys no authority. Scope the lookup to a previously authorized
    // account zone. App grants and guests never see hidden history positions.
    const supported = requested !== undefined && p.scope === 'session' && !p.guest && !p.app;
    const proof = supported && requested !== '1' ? await checkMark(p, requested) : undefined;
    const result = await records(p).pull(cursor, count.parse(c.req.query('limit')));
    if (supported) {
      const checkpoint =
        proof && result.cursor <= proof.position
          ? proof.mark
          : result.items.length
            ? await readMark(p.zoneId, result.cursor)
            : undefined;
      await recheckPrincipal(platform, p);
      return c.json({ ...result, zoneId: p.zoneId, checkpoint: checkpoint ?? null });
    }
    return c.json({ ...result, zoneId: p.zoneId });
  });
  app.post('/v1/sync', async (c) => {
    const r = records(c.get('principal'));
    const batch = z
      .object({ operations: z.array(mutation).min(1).max(10), checkpoint: z.string().optional() })
      .safeParse(await json(c));
    if (!batch.success) {
      const path = batch.error.issues[0]?.path;
      if (path?.[0] === 'operations' && typeof path[1] === 'number')
        return c.json({ error: 'invalid_request', failedIndex: path[1] }, 400);
      throw batch.error;
    }
    if (batch.data.checkpoint !== undefined) await checkMark(r.who, batch.data.checkpoint);
    const items = [];
    for (const [failedIndex, op] of batch.data.operations.entries()) {
      try {
        items.push(await r.mutate(op));
      } catch (error) {
        // Return only the batch position. Do not echo user data or validation details.
        if (error instanceof z.ZodError)
          return c.json({ error: 'invalid_request', failedIndex }, 400);
        if (error instanceof Failure && error.status >= 400 && error.status < 500)
          return c.json({ error: error.message, failedIndex }, error.status as 400);
        throw error;
      }
    }
    if (items.some(({ type }) => type === 'tupa.participant'))
      await followLook(platform, r.who.user);
    return c.json({ items });
  });
}
