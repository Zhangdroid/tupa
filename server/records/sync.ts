import { z } from 'zod';
import { mutation } from '@tupa/schemas';
import { json } from '../api/request';
import type { Principal } from '../core/platform';
import { Records } from './records';
import { count, page } from './query';
import type { CloudApp } from '../api/types';
import type { Platform } from '../core/platform';

export function syncRoutes(app: CloudApp, platform: Platform) {
  const db = platform.db;
  const records = (p: Principal) => new Records(db, p, platform.catalog);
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
    const { operations } = z
      .object({ operations: z.array(mutation).min(1).max(10) })
      .parse(await json(c));
    const items = [];
    for (const op of operations) items.push(await r.mutate(op));
    return c.json({ items });
  });
}
