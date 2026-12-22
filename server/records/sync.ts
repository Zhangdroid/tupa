import { syncWatchQuery } from '@tupa/schemas/sync-watch';
import { recheckPrincipal } from '../auth/credentials';
import { memberPrincipal } from '../sharing/members';
import { guestPrincipal } from '../sharing/routes';
import { changeHints } from './sync-watch';
import { z } from 'zod';
import { mutation } from '@tupa/schemas';
import { json } from '../api/request';
import { Failure, requireThat, type Principal } from '../core/platform';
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
      changed = await changeHints(db).wait(p.zoneId, seen, left, signal);
      if (!changed || !p.app) break;
      // Keep waiting through changes to types this app cannot see. Read the
      // head first, so a change that lands in between is checked next time.
      const [head] = await db.all<{ seq: number }>(
        'SELECT max(seq) AS seq FROM changes WHERE zone=?',
        p.zoneId,
      );
      changed = (await records(p).pull(cursor, 1)).items.length > 0;
      if (changed) break;
      seen = head!.seq;
    }
    // Check authorization at release, even for a timeout with no changes.
    if (p.member) {
      const raw = c.req.header('authorization')!.slice('Bearer '.length);
      const current = await memberPrincipal(platform, raw, p.zoneId, 'GET', c.req.path);
      requireThat(current, 404, 'zone_not_found');
    } else if (p.guest) {
      const raw = c.req.header('authorization')?.match(/^Bearer (guest_[a-f0-9]{64})$/)?.[1];
      requireThat(raw, 401, 'invalid_guest');
      const current = await guestPrincipal(platform, raw, p.zoneId, 'GET', c.req.path);
      requireThat(current.user === p.user && current.token === p.token, 403, 'access_changed');
    } else await recheckPrincipal(platform, p);
    return c.json({ changed });
  });
  app.get('/v1/sync', async (c) => {
    const p = c.get('principal');
    const result = await records(p).pull(
      page.parse(c.req.query('cursor')),
      count.parse(c.req.query('limit')),
    );
    return c.json({ ...result, zoneId: p.zoneId });
  });
  app.post('/v1/sync', async (c) => {
    const r = records(c.get('principal'));
    const batch = z
      .object({ operations: z.array(mutation).min(1).max(10) })
      .safeParse(await json(c));
    if (!batch.success) {
      const path = batch.error.issues[0]?.path;
      if (path?.[0] === 'operations' && typeof path[1] === 'number')
        return c.json({ error: 'invalid_request', failedIndex: path[1] }, 400);
      throw batch.error;
    }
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
    return c.json({ items });
  });
}
